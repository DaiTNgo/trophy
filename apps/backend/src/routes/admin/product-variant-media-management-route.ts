import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "../../db/client";
import {
  productAssets,
  productMedia,
  productVariantCustomizationMedia,
  productVariantMedia,
  products,
} from "../../db/schema";
import { allowedMimeTypes, extensionForMimeType, MAX_ASSET_BYTES } from "../../lib/asset-utils";
import type { AppEnv } from "../../lib/env";
import { resolveAssetDimensions } from "../../lib/image-dimensions";
import {
  buildCatalogVariantCustomizationBackgroundKey,
  buildCatalogVariantMediaKey,
} from "../../lib/storage-keys";
import { jsonError, parseParams } from "../../lib/validation";
import { readProduct } from "./product-reader";
import { variantParamsSchema } from "./product-schemas";

type UploadedMedia = {
  id: string;
  fileName: string;
  mimeType: string;
  widthPx: number;
  heightPx: number;
  byteSize: number;
  buffer: ArrayBuffer;
  previewBuffer?: ArrayBuffer;
  previewMimeType?: string;
};

async function variantResponse(
  c: Parameters<typeof readProduct>[0],
  db: ReturnType<typeof getDb>,
  productId: number,
  variantId: number,
) {
  const product = await readProduct(c, db, productId);
  const variant = product?.variants.find((item) => item.id === variantId);
  if (!variant) return null;
  return c.json({ variant }, 200);
}

async function parseFiles(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return { error: "Multipart form data is required" } as const;
  const files = form.getAll("files").filter((value): value is File => value instanceof File);
  const preview = form.get("preview");
  const previewFile = preview instanceof File ? preview : null;
  const totalFiles = [...form.values()].filter((value) => value instanceof File).length;
  const expectedTotal = files.length + (previewFile ? 1 : 0);
  if (files.length === 0 || totalFiles !== expectedTotal)
    return { error: "One or more files are required" } as const;
  const result: UploadedMedia[] = [];
  for (const file of files) {
    const mimeType = file.type.trim().toLowerCase();
    if (!allowedMimeTypes.has(mimeType))
      return { error: "Only PNG, JPEG, WEBP, and PDF product assets are supported" } as const;
    if (file.size <= 0 || file.size > MAX_ASSET_BYTES)
      return { error: "Product asset exceeds the 20 MB limit" } as const;
    const buffer = await file.arrayBuffer();
    let previewBuffer: ArrayBuffer | undefined;
    let previewMimeType: string | undefined;
    if (previewFile && mimeType === "application/pdf") {
      previewBuffer = await previewFile.arrayBuffer();
      previewMimeType = previewFile.type.trim().toLowerCase();
    }
    const widthStr = form.get("width") || form.get("widthPx");
    const heightStr = form.get("height") || form.get("heightPx");
    const clientWidth = widthStr ? Number(widthStr) : NaN;
    const clientHeight = heightStr ? Number(heightStr) : NaN;
    const declared =
      Number.isFinite(clientWidth) &&
      Number.isFinite(clientHeight) &&
      clientWidth > 0 &&
      clientHeight > 0
        ? { widthPx: clientWidth, heightPx: clientHeight }
        : null;
    const dimensions = resolveAssetDimensions({
      declared,
      mimeType,
      buffer,
      previewBuffer,
      previewMimeType,
    });
    if (!dimensions) return { error: "Media data is invalid or unsupported" } as const;
    result.push({
      id: crypto.randomUUID(),
      fileName: file.name,
      mimeType,
      widthPx: dimensions.width,
      heightPx: dimensions.height,
      byteSize: buffer.byteLength,
      buffer,
      previewBuffer,
      previewMimeType,
    });
  }
  return { files: result } as const;
}

export const productVariantMediaManagementRoute = new Hono<AppEnv>()
  .post("/:id/variants/:variantId/media/upload", async (c) => {
    const params = parseParams(c, variantParamsSchema);
    if (!params.success) return params.response;
    const parsedFiles = await parseFiles(c.req.raw);
    if ("error" in parsedFiles)
      return jsonError(c, 400, parsedFiles.error ?? "Invalid media upload");
    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    const variant = product?.variants.find((item) => item.id === params.output.variantId);
    if (!product) return jsonError(c, 404, "Product not found");
    if (!variant) return jsonError(c, 404, "Variant not found");
    const current = await db
      .select()
      .from(productVariantMedia)
      .where(eq(productVariantMedia.variantId, variant.id))
      .orderBy(asc(productVariantMedia.position));
    const nextPosition =
      current.reduce((highest, media) => Math.max(highest, media.position), -1) + 1;
    const objectKeys: string[] = [];
    try {
      for (const file of parsedFiles.files) {
        const objectKey = buildCatalogVariantMediaKey({
          productId: product.id,
          variantId: variant.id,
          assetId: file.id,
          extension: extensionForMimeType(file.mimeType),
        });
        await c.env.CUSTOMIZATION_ASSETS.put(objectKey, file.buffer, {
          httpMetadata: { contentType: file.mimeType },
        });
        objectKeys.push(objectKey);
        let previewObjectKey: string | null = null;
        if (file.previewBuffer && file.previewMimeType) {
          previewObjectKey = `catalog/${product.id}/variants/${variant.id}/media/${file.id}/preview.${extensionForMimeType(file.previewMimeType)}`;
          await c.env.CUSTOMIZATION_ASSETS.put(previewObjectKey, file.previewBuffer, {
            httpMetadata: { contentType: file.previewMimeType },
          });
          objectKeys.push(previewObjectKey);
        }
        await db.insert(productAssets).values({
          id: file.id,
          ownerKey: `catalog:${product.id}`,
          objectKey,
          previewObjectKey,
          fileName: file.fileName,
          mimeType: file.mimeType,
          widthPx: file.widthPx,
          heightPx: file.heightPx,
          byteSize: file.byteSize,
        });
        await db.insert(productVariantMedia).values({
          variantId: variant.id,
          assetId: file.id,
          position: nextPosition + objectKeys.length - 1,
        });
      }
    } catch (error) {
      await Promise.allSettled(objectKeys.map((key) => c.env.CUSTOMIZATION_ASSETS.delete(key)));
      console.error("variant gallery upload cleanup", {
        productId: product.id,
        variantId: variant.id,
        objectKeys,
      });
      throw error;
    }
    return (
      (await variantResponse(c, db, product.id, variant.id)) ??
      jsonError(c, 404, "Variant not found")
    );
  })
  .delete("/:id/variants/:variantId/media/:assetId", async (c) => {
    const params = parseParams(c, variantParamsSchema);
    if (!params.success) return params.response;
    const assetId = c.req.param("assetId");
    const db = getDb(c.env);
    const association = (
      await db
        .select()
        .from(productVariantMedia)
        .where(
          and(
            eq(productVariantMedia.variantId, params.output.variantId),
            eq(productVariantMedia.assetId, assetId),
          ),
        )
        .limit(1)
    )[0];
    if (!association) return jsonError(c, 404, "Variant Media not found");
    const asset = (
      await db.select().from(productAssets).where(eq(productAssets.id, assetId)).limit(1)
    )[0];
    if (!asset) return jsonError(c, 404, "Variant Media asset not found");
    await c.env.CUSTOMIZATION_ASSETS.delete(asset.objectKey);
    if (asset.previewObjectKey) {
      await c.env.CUSTOMIZATION_ASSETS.delete(asset.previewObjectKey).catch(() => undefined);
    }
    await db
      .delete(productVariantMedia)
      .where(
        and(
          eq(productVariantMedia.variantId, params.output.variantId),
          eq(productVariantMedia.assetId, assetId),
        ),
      );
    await db
      .delete(productMedia)
      .where(and(eq(productMedia.productId, params.output.id), eq(productMedia.assetId, assetId)));
    await db.delete(productAssets).where(eq(productAssets.id, assetId));
    await db.transaction(async (tx) => {
      for (const statement of [
        tx
          .update(products)
          .set({ thumbnailAssetId: null })
          .where(and(eq(products.id, params.output.id), eq(products.thumbnailAssetId, assetId))),
        tx
          .update(products)
          .set({ hoverAssetId: null })
          .where(and(eq(products.id, params.output.id), eq(products.hoverAssetId, assetId))),
      ]) {
        await statement;
      }
    });
    return (
      (await variantResponse(c, db, params.output.id, params.output.variantId)) ??
      jsonError(c, 404, "Variant not found")
    );
  })
  .post("/:id/variants/:variantId/customization-media/replace", async (c) => {
    const params = parseParams(c, variantParamsSchema);
    if (!params.success) return params.response;
    const parsedFiles = await parseFiles(c.req.raw);
    if ("error" in parsedFiles)
      return jsonError(c, 400, parsedFiles.error ?? "Invalid Customization Background");
    if (parsedFiles.files.length !== 1)
      return jsonError(c, 400, "Exactly one Customization Background file is required");
    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    const variant = product?.variants.find((item) => item.id === params.output.variantId);
    if (!product) return jsonError(c, 404, "Product not found");
    if (!variant) return jsonError(c, 404, "Variant not found");
    if (!product.customization?.enabled)
      return jsonError(c, 409, "Customization is disabled for this product");
    const file = parsedFiles.files[0];
    if (product.status === "published") {
      const sibling = product.variants.find(
        (item) => item.id !== variant.id && item.customizationMedia,
      )?.customizationMedia;
      const expectedWidth = product.customization.canvasWidthPx ?? sibling?.widthPx;
      const expectedHeight = product.customization.canvasHeightPx ?? sibling?.heightPx;
      if (
        expectedWidth &&
        expectedHeight &&
        (file.widthPx !== expectedWidth || file.heightPx !== expectedHeight)
      ) {
        return jsonError(
          c,
          409,
          `Customization Background must be ${expectedWidth} x ${expectedHeight} px`,
        );
      }
    }
    const oldAssetId = variant.customizationMedia?.id ?? null;
    const objectKey = buildCatalogVariantCustomizationBackgroundKey({
      productId: product.id,
      variantId: variant.id,
      assetId: file.id,
      extension: extensionForMimeType(file.mimeType),
    });
    let previewObjectKey: string | null = null;
    if (file.previewBuffer && file.previewMimeType) {
      previewObjectKey = `catalog/${product.id}/variants/${variant.id}/customization-background/${file.id}/preview.${extensionForMimeType(file.previewMimeType)}`;
    }
    try {
      await c.env.CUSTOMIZATION_ASSETS.put(objectKey, file.buffer, {
        httpMetadata: { contentType: file.mimeType },
      });
      if (previewObjectKey && file.previewBuffer && file.previewMimeType) {
        await c.env.CUSTOMIZATION_ASSETS.put(previewObjectKey, file.previewBuffer, {
          httpMetadata: { contentType: file.previewMimeType },
        });
      }
      await db.insert(productAssets).values({
        id: file.id,
        ownerKey: `catalog:${product.id}`,
        objectKey,
        previewObjectKey,
        fileName: file.fileName,
        mimeType: file.mimeType,
        widthPx: file.widthPx,
        heightPx: file.heightPx,
        byteSize: file.byteSize,
      });
      await db
        .delete(productVariantCustomizationMedia)
        .where(eq(productVariantCustomizationMedia.variantId, variant.id));
      await db
        .insert(productVariantCustomizationMedia)
        .values({ variantId: variant.id, assetId: file.id, updatedAt: new Date().toISOString() });
      if (oldAssetId) {
        const oldAsset = (
          await db.select().from(productAssets).where(eq(productAssets.id, oldAssetId)).limit(1)
        )[0];
        if (oldAsset) {
          await c.env.CUSTOMIZATION_ASSETS.delete(oldAsset.objectKey);
          if (oldAsset.previewObjectKey) {
            await c.env.CUSTOMIZATION_ASSETS.delete(oldAsset.previewObjectKey).catch(
              () => undefined,
            );
          }
          await db
            .delete(productMedia)
            .where(
              and(eq(productMedia.productId, product.id), eq(productMedia.assetId, oldAsset.id)),
            );
          await db.delete(productAssets).where(eq(productAssets.id, oldAsset.id));
        }
        await db.transaction(async (tx) => {
          for (const statement of [
            tx
              .update(products)
              .set({ thumbnailAssetId: null })
              .where(and(eq(products.id, product.id), eq(products.thumbnailAssetId, oldAssetId))),
            tx
              .update(products)
              .set({ hoverAssetId: null })
              .where(and(eq(products.id, product.id), eq(products.hoverAssetId, oldAssetId))),
          ]) {
            await statement;
          }
        });
      }
    } catch (error) {
      await c.env.CUSTOMIZATION_ASSETS.delete(objectKey).catch(() => undefined);
      if (previewObjectKey) {
        await c.env.CUSTOMIZATION_ASSETS.delete(previewObjectKey).catch(() => undefined);
      }
      throw error;
    }
    return (
      (await variantResponse(c, db, product.id, variant.id)) ??
      jsonError(c, 404, "Variant not found")
    );
  });
