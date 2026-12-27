import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "../../db/client";
import {
  productAttributes,
  productAssets,
  catalogTranslations,
  productCategoryLinks,
  productCustomizations,
  productMedia,
  productOptionValues,
  productOptions,
  productVariantAttributes,
  productVariantCustomizationMedia,
  productVariantMedia,
  productVariantOptionValues,
  productVariants,
  storageCleanupJobs,
  products,
} from "../../db/schema";
import type { AppEnv } from "../../lib/env";
import { jsonError, parseParams } from "../../lib/validation";
import { storageCleanupJobValues } from "../../lib/storage-cleanup-outbox";
import { validatePublishable } from "./product-publishability";
import { readProduct } from "./product-reader";
import { idParamsSchema } from "./product-schemas";

const nowIso = () => new Date().toISOString();

export const productLifecycleRoute = new Hono<AppEnv>()
  .post("/:id/publish", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");

    const publishError = validatePublishable(product);
    if (publishError) return jsonError(c, 409, publishError);

    const now = nowIso();
    await db
      .update(products)
      .set({ status: "published", updatedAt: now })
      .where(eq(products.id, product.id));

    if (product.customization?.enabled) {
      const firstMedia = product.variants.find(
        (variant) => variant.customizationMedia,
      )?.customizationMedia;
      if (firstMedia?.widthPx && firstMedia.heightPx) {
        await db
          .update(productCustomizations)
          .set({
            canvasWidthPx: firstMedia.widthPx,
            canvasHeightPx: firstMedia.heightPx,
            updatedAt: now,
          })
          .where(eq(productCustomizations.productId, product.id));
      }
    }

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  })
  .post("/:id/archive", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const current = (
      await db.select().from(products).where(eq(products.id, params.output.id)).limit(1)
    )[0];
    if (!current) return jsonError(c, 404, "Product not found");

    await db
      .update(products)
      .set({ status: "archived", updatedAt: nowIso() })
      .where(eq(products.id, current.id));

    return c.json({ item: await readProduct(c, db, current.id) }, 200);
  })
  .delete("/:id", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const current = (
      await db
        .select()
        .from(products)
        .where(and(eq(products.id, params.output.id), isNull(products.deletedAt)))
        .limit(1)
    )[0];
    if (!current) return jsonError(c, 404, "Product not found");

    const deletedAt = nowIso();
    await db
      .update(products)
      .set({ deletedAt, updatedAt: deletedAt })
      .where(eq(products.id, current.id));

    return c.json({ item: await readProduct(c, db, current.id, { includeTrashed: true }) }, 200);
  })
  .post("/:id/restore", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const current = (
      await db
        .select()
        .from(products)
        .where(and(eq(products.id, params.output.id), isNotNull(products.deletedAt)))
        .limit(1)
    )[0];
    if (!current) return jsonError(c, 404, "Product not found");

    await db
      .update(products)
      .set({ deletedAt: null, status: "draft", updatedAt: nowIso() })
      .where(eq(products.id, current.id));

    return c.json({ item: await readProduct(c, db, current.id) }, 200);
  })
  .delete("/:id/permanent", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const current = (
      await db
        .select()
        .from(products)
        .where(and(eq(products.id, params.output.id), isNotNull(products.deletedAt)))
        .limit(1)
    )[0];
    if (!current) return jsonError(c, 404, "Product not found");

    const product = await readProduct(c, db, current.id, { includeTrashed: true });
    if (!product) return jsonError(c, 404, "Product not found");
    const assetIds = [
      ...new Set(
        [
          ...product.media.map((media) => media.assetId),
          ...product.variants.flatMap((variant) => [
            ...variant.media.map((media) => media.id),
            ...(variant.customizationMedia ? [variant.customizationMedia.id] : []),
          ]),
          ...(current.thumbnailAssetId ? [current.thumbnailAssetId] : []),
          ...(current.hoverAssetId ? [current.hoverAssetId] : []),
        ].filter((assetId): assetId is string => typeof assetId === "string"),
      ),
    ];
    const assets =
      assetIds.length > 0
        ? await db.select().from(productAssets).where(inArray(productAssets.id, assetIds))
        : [];
    const optionRows = await db
      .select({ id: productOptions.id })
      .from(productOptions)
      .where(eq(productOptions.productId, current.id));
    const optionIds = optionRows.map((row) => row.id);
    const valueRows =
      optionIds.length > 0
        ? await db
            .select({ id: productOptionValues.id })
            .from(productOptionValues)
            .where(inArray(productOptionValues.optionId, optionIds))
        : [];
    const valueIds = valueRows.map((row) => row.id);
    const variantIds = product.variants.map((variant) => variant.id);
    const translationDeletes = [
      ["product", [String(current.id)]],
      ["product_attribute", product.attributes.map((attribute) => String(attribute.id))],
      ["product_option", product.options.map((option) => String(option.id))],
      [
        "product_option_value",
        product.options.flatMap((option) => option.values.map((value) => String(value.id))),
      ],
      ["product_variant", variantIds.map(String)],
      [
        "product_variant_attribute",
        product.variants.flatMap((variant) =>
          variant.attributes.map((attribute) => String(attribute.id)),
        ),
      ],
    ] as const;
    await db.transaction(async (tx) => {
      for (const statement of [
        ...(variantIds.length > 0
          ? [
              tx
                .delete(productVariantOptionValues)
                .where(inArray(productVariantOptionValues.variantId, variantIds)),
              tx
                .delete(productVariantAttributes)
                .where(inArray(productVariantAttributes.variantId, variantIds)),
              tx
                .delete(productVariantMedia)
                .where(inArray(productVariantMedia.variantId, variantIds)),
              tx
                .delete(productVariantCustomizationMedia)
                .where(inArray(productVariantCustomizationMedia.variantId, variantIds)),
            ]
          : []),
        ...(valueIds.length > 0
          ? [
              tx
                .delete(productVariantOptionValues)
                .where(inArray(productVariantOptionValues.optionValueId, valueIds)),
            ]
          : []),
        ...(optionIds.length > 0
          ? [tx.delete(productOptionValues).where(inArray(productOptionValues.optionId, optionIds))]
          : []),
        tx.delete(productVariants).where(eq(productVariants.productId, current.id)),
        tx.delete(productOptions).where(eq(productOptions.productId, current.id)),
        tx.delete(productAttributes).where(eq(productAttributes.productId, current.id)),
        tx.delete(productMedia).where(eq(productMedia.productId, current.id)),
        ...(assetIds.length > 0
          ? [tx.delete(productAssets).where(inArray(productAssets.id, assetIds))]
          : []),
        tx.delete(productCustomizations).where(eq(productCustomizations.productId, current.id)),
        tx.delete(productCategoryLinks).where(eq(productCategoryLinks.productId, current.id)),
        ...(assets.length > 0
          ? [
              tx
                .insert(storageCleanupJobs)
                .values(storageCleanupJobValues(assets.map((asset) => asset.objectKey))),
            ]
          : []),
        ...translationDeletes.flatMap(([ownerType, ownerKeys]) =>
          ownerKeys.length > 0
            ? [
                tx
                  .delete(catalogTranslations)
                  .where(
                    and(
                      eq(catalogTranslations.ownerType, ownerType),
                      inArray(catalogTranslations.ownerKey, ownerKeys),
                    ),
                  ),
              ]
            : [],
        ),
        tx.delete(products).where(eq(products.id, current.id)),
      ]) {
        await statement;
      }
    });
    return c.json({ deleted: true, id: current.id }, 200);
  });
