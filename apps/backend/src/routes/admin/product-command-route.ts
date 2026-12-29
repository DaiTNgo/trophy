import {
  validateProductCustomizationDraft,
  type ProductCustomization,
} from "@trophy/customization";
import { eq, inArray } from "drizzle-orm";
import { upsertTranslations } from "../../lib/catalog-translation";
import { Hono } from "hono";
import { getDb } from "../../db/client";
import {
  productCategories,
  productCategoryLinks,
  productAttributes,
  productCollections,
  productCollectionLinks,
  productCustomizations,
  productOptionValues,
  productOptions,
  productVariantAttributes,
  productVariantCustomizationMedia,
  productVariantMedia,
  productVariantOptionValues,
  productVariants,
  products,
  productAssets,
} from "../../db/schema";
import {
  buildCatalogVariantCustomizationBackgroundKey,
  buildCatalogVariantMediaKey,
} from "../../lib/storage-keys";
import type { AppEnv } from "../../lib/env";
import { jsonError, parseJson, parseParams, UserFacingError } from "../../lib/validation";
import { persistCustomizationTranslations } from "../../lib/customization-translation";
import {
  ensureCustomizationCategory,
  ensureOtherProductsCategory,
} from "../../lib/customization-category";
import {
  insertVariantCustomizationMedia,
  insertVariantMedia,
  selectInitialProductThumbnailAssetId,
} from "./product-media";
import { readProduct } from "./product-reader";
import { validatePublishable } from "./product-publishability";
import {
  buildProductCustomizationInsert,
  validateCustomizationPublishReadiness,
} from "./product-customization-service";
import { normalizeFullCreateDefaultOptionGraph } from "./product-default-graph";
import {
  extensionForMimeType,
  fullCreateAssetInput,
  parseFullCreateMultipart,
} from "./product-full-create-multipart";
import {
  insertFullCreateAttributes,
  insertFullCreateOptions,
  insertFullCreateVariants,
  persistFullCreateTranslations,
  queueFullCreateTranslations,
} from "./product-full-create-persistence";
import {
  createProductSchema,
  idParamsSchema,
  nullableLocalizedPatch,
  organizeSchema,
  updateProductSchema,
} from "./product-schemas";

const DEFAULT_PRODUCT_OPTION_TITLE = "Default option";
const DEFAULT_PRODUCT_OPTION_VALUE = "Default option value";

const slugify = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

const ensureUniqueHandle = async (
  db: ReturnType<typeof getDb>,
  desiredHandle: string,
  excludedProductId?: number,
) => {
  const base = slugify(desiredHandle) || "product";
  let suffix = 0;

  while (true) {
    const candidate = suffix === 0 ? base : `${base}-${suffix}`;
    const existing = (
      await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.handle, candidate))
        .limit(1)
    )[0];

    if (!existing || existing.id === excludedProductId) {
      return candidate;
    }

    suffix += 1;
  }
};

const getRelatedCount = async (
  db: ReturnType<typeof getDb>,
  table: typeof productCollections | typeof productCategories,
  ids: number[],
) => {
  if (ids.length === 0) {
    return 0;
  }

  return (await db.select({ id: table.id }).from(table).where(inArray(table.id, ids))).length;
};

const nowIso = () => new Date().toISOString();

const validateOrganizeReferences = async (
  db: ReturnType<typeof getDb>,
  input: {
    collectionIds?: number[];
    categoryIds?: number[];
  },
) => {
  if (input.collectionIds && input.collectionIds.length > 0) {
    const count = await getRelatedCount(db, productCollections, input.collectionIds);
    if (count !== input.collectionIds.length) {
      return "One or more collections were not found";
    }
  }

  if (input.categoryIds && input.categoryIds.length > 0) {
    const count = await getRelatedCount(db, productCategories, input.categoryIds);
    if (count !== input.categoryIds.length) {
      return "One or more categories were not found";
    }
  }

  return null;
};

const buildOptionSelectionKey = (optionTitle: string, value: string) =>
  `${optionTitle.trim().toLowerCase()}::${value.trim().toLowerCase()}`;

const defaultLocalizedText = (value: string) => ({ vi: value, en: value });

const localizedInputValue = (value: string | { vi: string }) =>
  typeof value === "string" ? value : value.vi;

const compensateCreatedProduct = async (db: ReturnType<typeof getDb>, productId: number) => {
  const variantIds = (
    await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.productId, productId))
  ).map((row) => row.id);
  const optionIds = (
    await db
      .select({ id: productOptions.id })
      .from(productOptions)
      .where(eq(productOptions.productId, productId))
  ).map((row) => row.id);
  const optionValueIds =
    optionIds.length > 0
      ? (
          await db
            .select({ id: productOptionValues.id })
            .from(productOptionValues)
            .where(inArray(productOptionValues.optionId, optionIds))
        ).map((row) => row.id)
      : [];
  if (variantIds.length > 0) {
    await db
      .delete(productVariantOptionValues)
      .where(inArray(productVariantOptionValues.variantId, variantIds));
    await db
      .delete(productVariantAttributes)
      .where(inArray(productVariantAttributes.variantId, variantIds));
    await db.delete(productVariantMedia).where(inArray(productVariantMedia.variantId, variantIds));
    await db
      .delete(productVariantCustomizationMedia)
      .where(inArray(productVariantCustomizationMedia.variantId, variantIds));
  }
  if (optionValueIds.length > 0)
    await db
      .delete(productVariantOptionValues)
      .where(inArray(productVariantOptionValues.optionValueId, optionValueIds));
  if (optionIds.length > 0)
    await db.delete(productOptionValues).where(inArray(productOptionValues.optionId, optionIds));
  await db.delete(productAssets).where(eq(productAssets.ownerKey, `catalog:${productId}`));
  await db.delete(productVariants).where(eq(productVariants.productId, productId));
  await db.delete(productOptions).where(eq(productOptions.productId, productId));
  await db.delete(productAttributes).where(eq(productAttributes.productId, productId));
  await db.delete(productCustomizations).where(eq(productCustomizations.productId, productId));
  await db.delete(productCategoryLinks).where(eq(productCategoryLinks.productId, productId));
  await db.delete(products).where(eq(products.id, productId));
};

export const productCommandRoute = new Hono<AppEnv>()
  .post("/", async (c) => {
    const parsed = await parseJson(c, createProductSchema);

    if (!parsed.success) {
      return parsed.response;
    }

    const db = getDb(c.env);
    const handle = await ensureUniqueHandle(db, parsed.output.handle ?? parsed.output.title.vi);
    const defaultVariantTitle =
      parsed.output.defaultVariantTitle ?? `${parsed.output.title.vi} Default`;
    const insertedProduct = (
      await db
        .insert(products)
        .values({
          title: parsed.output.title.vi,
          subtitle: parsed.output.subtitle?.vi ?? null,
          handle,
          description: parsed.output.description?.vi ?? null,
          whyThisProductHtml: parsed.output.whyThisProductHtml?.vi ?? null,
          specificationsHtml: parsed.output.specificationsHtml?.vi ?? null,
          shippingHtml: parsed.output.shippingHtml?.vi ?? null,
          status: "draft",
        })
        .returning()
    )[0];

    await upsertTranslations(
      db,
      "product",
      String(insertedProduct.id),
      "title",
      parsed.output.title,
    );
    if (parsed.output.subtitle) {
      await upsertTranslations(
        db,
        "product",
        String(insertedProduct.id),
        "subtitle",
        parsed.output.subtitle,
      );
    }
    if (parsed.output.description) {
      await upsertTranslations(
        db,
        "product",
        String(insertedProduct.id),
        "description",
        parsed.output.description,
      );
    }
    if (parsed.output.whyThisProductHtml) {
      await upsertTranslations(
        db,
        "product",
        String(insertedProduct.id),
        "whyThisProductHtml",
        parsed.output.whyThisProductHtml,
      );
    }
    if (parsed.output.specificationsHtml) {
      await upsertTranslations(
        db,
        "product",
        String(insertedProduct.id),
        "specificationsHtml",
        parsed.output.specificationsHtml,
      );
    }
    if (parsed.output.shippingHtml) {
      await upsertTranslations(
        db,
        "product",
        String(insertedProduct.id),
        "shippingHtml",
        parsed.output.shippingHtml,
      );
    }

    const insertedDefaultOption = (
      await db
        .insert(productOptions)
        .values({
          productId: insertedProduct.id,
          title: DEFAULT_PRODUCT_OPTION_TITLE,
          position: 0,
        })
        .returning()
    )[0];
    await upsertTranslations(
      db,
      "product_option",
      String(insertedDefaultOption.id),
      "title",
      defaultLocalizedText(DEFAULT_PRODUCT_OPTION_TITLE),
    );

    const insertedDefaultValue = (
      await db
        .insert(productOptionValues)
        .values({
          optionId: insertedDefaultOption.id,
          value: DEFAULT_PRODUCT_OPTION_VALUE,
          position: 0,
        })
        .returning()
    )[0];
    await upsertTranslations(
      db,
      "product_option_value",
      String(insertedDefaultValue.id),
      "value",
      defaultLocalizedText(DEFAULT_PRODUCT_OPTION_VALUE),
    );

    const insertedDefaultVariant = (
      await db
        .insert(productVariants)
        .values({
          productId: insertedProduct.id,
          title: defaultVariantTitle,
          sku: null,
          priceAmount: parsed.output.priceAmount ?? null,
          isDefault: true,
          position: 0,
          updatedAt: nowIso(),
        })
        .returning()
    )[0];

    await db.insert(productVariantOptionValues).values({
      variantId: insertedDefaultVariant.id,
      optionValueId: insertedDefaultValue.id,
    });

    const product = await readProduct(c, db, insertedProduct.id);
    return c.json({ item: product }, 201);
  })
  .post("/full-create", async (c) => {
    const multipart = await parseFullCreateMultipart(c.req.raw);
    if (!multipart.success) return jsonError(c, 400, multipart.error);

    const input = multipart.input;
    const parsed = { output: input };
    const normalizedInput = normalizeFullCreateDefaultOptionGraph(input);
    const mediaByAssetId = new Map([...multipart.media.values()].map((media) => [media.id, media]));
    const normalizedAssetVariants = normalizedInput.variants.map((variant) => ({
      ...variant,
      media: variant.media.map((media) => ({ assetId: multipart.media.get(media.mediaId)!.id })),
      customizationMedia: variant.customizationMedia
        ? { assetId: multipart.media.get(variant.customizationMedia.mediaId)!.id }
        : null,
    }));

    if (
      new Set(
        normalizedInput.options.map((item) =>
          (typeof item.title === "string" ? item.title : item.title.vi).toLowerCase(),
        ),
      ).size !== normalizedInput.options.length
    ) {
      return jsonError(c, 409, "Option titles must be unique");
    }

    const db = getDb(c.env);
    const assetsById = new Map(
      [...multipart.media.values()].map((media) => [
        media.id,
        {
          id: media.id,
          ownerKey: "catalog",
          objectKey: "",
          fileName: media.fileName,
          mimeType: media.mimeType,
          widthPx: media.widthPx,
          heightPx: media.heightPx,
          byteSize: media.byteSize,
          createdAt: nowIso(),
        },
      ]),
    );

    if (parsed.output.customization?.enabled) {
      const draftValidation = validateProductCustomizationDraft({
        layers: parsed.output.customization.layers as ProductCustomization["layers"],
        formFields: parsed.output.customization.formFields as ProductCustomization["formFields"],
      });

      if (!draftValidation.valid) {
        return jsonError(c, 409, draftValidation.issues[0]?.message ?? "Customization is invalid");
      }

      if (parsed.output.mode === "publish") {
        const publishCustomizationError = validateCustomizationPublishReadiness({
          customization: parsed.output.customization,
          submittedVariants: normalizedAssetVariants,
          assetsById,
        });

        if (publishCustomizationError) {
          return jsonError(c, 409, publishCustomizationError);
        }
      }
    }

    let insertedProductId: number | null = null;
    const writtenObjectKeys: string[] = [];
    try {
      const handle = await ensureUniqueHandle(
        db,
        parsed.output.details.handle ??
          (typeof parsed.output.details.title === "string"
            ? parsed.output.details.title
            : parsed.output.details.title.vi),
      );

      const insertedProduct = (
        await db
          .insert(products)
          .values({
            title:
              typeof parsed.output.details.title === "string"
                ? parsed.output.details.title
                : parsed.output.details.title.vi,
            subtitle:
              (typeof parsed.output.details.subtitle === "string"
                ? parsed.output.details.subtitle
                : parsed.output.details.subtitle?.vi) ?? null,
            handle,
            description:
              (typeof parsed.output.details.description === "string"
                ? parsed.output.details.description
                : parsed.output.details.description?.vi) ?? null,
            whyThisProductHtml:
              (typeof parsed.output.details.whyThisProductHtml === "string"
                ? parsed.output.details.whyThisProductHtml
                : parsed.output.details.whyThisProductHtml?.vi) ?? null,
            specificationsHtml:
              (typeof parsed.output.details.specificationsHtml === "string"
                ? parsed.output.details.specificationsHtml
                : parsed.output.details.specificationsHtml?.vi) ?? null,
            shippingHtml:
              (typeof parsed.output.details.shippingHtml === "string"
                ? parsed.output.details.shippingHtml
                : parsed.output.details.shippingHtml?.vi) ?? null,
            status: "draft",
          })
          .returning()
      )[0];
      insertedProductId = insertedProduct.id;

      const translations = [] as Parameters<typeof queueFullCreateTranslations>[0];
      queueFullCreateTranslations(
        translations,
        "product",
        String(insertedProduct.id),
        "title",
        parsed.output.details.title,
      );
      if (parsed.output.details.subtitle) {
        queueFullCreateTranslations(
          translations,
          "product",
          String(insertedProduct.id),
          "subtitle",
          parsed.output.details.subtitle,
        );
      }
      if (parsed.output.details.description) {
        queueFullCreateTranslations(
          translations,
          "product",
          String(insertedProduct.id),
          "description",
          parsed.output.details.description,
        );
      }
      if (parsed.output.details.whyThisProductHtml) {
        queueFullCreateTranslations(
          translations,
          "product",
          String(insertedProduct.id),
          "whyThisProductHtml",
          parsed.output.details.whyThisProductHtml,
        );
      }
      if (parsed.output.details.specificationsHtml) {
        queueFullCreateTranslations(
          translations,
          "product",
          String(insertedProduct.id),
          "specificationsHtml",
          parsed.output.details.specificationsHtml,
        );
      }
      if (parsed.output.details.shippingHtml) {
        queueFullCreateTranslations(
          translations,
          "product",
          String(insertedProduct.id),
          "shippingHtml",
          parsed.output.details.shippingHtml,
        );
      }

      const collectionIds = [...new Set(parsed.output.organization.collectionIds ?? [])];
      if (collectionIds.length > 0) {
        await db.insert(productCollectionLinks).values(
          collectionIds.map((collectionId) => ({
            productId: insertedProduct.id,
            collectionId,
          })),
        );
      }

      let categoryIds = [...new Set(parsed.output.organization.categoryIds ?? [])];
      if (parsed.output.customization?.enabled) {
        const customizationCategory = await ensureCustomizationCategory(db);
        categoryIds = [...new Set([...categoryIds, customizationCategory.id])];
      }
      if (categoryIds.length === 0) {
        const otherProductsCategory = await ensureOtherProductsCategory(db);
        categoryIds = [otherProductsCategory.id];
      }

      if (categoryIds.length > 0) {
        await db.insert(productCategoryLinks).values(
          categoryIds.map((categoryId) => ({
            productId: insertedProduct.id,
            categoryId,
          })),
        );
      }

      await insertFullCreateAttributes(
        db,
        insertedProduct.id,
        parsed.output.attributes,
        translations,
      );
      const optionValueLookup = await insertFullCreateOptions(
        db,
        insertedProduct.id,
        normalizedInput.options,
        translations,
      );
      const variantInput = [] as Array<{
        title: string | { vi: string; en?: string | null };
        sku?: string | null;
        priceAmount?: number | null;
        referencePriceAmount?: number | null;
        vatRate?: string | null;
        isDefault?: boolean;
        optionValueIds?: number[];
        attributes?: Array<{
          name: { vi: string; en?: string | null };
          value: { vi: string; en?: string | null };
          unit?: string | null;
        }>;
      }>;

      const seenOptionCombinations = new Set<string>();
      for (const variant of normalizedInput.variants) {
        const optionValueIds = [] as number[];

        for (const selection of variant.optionValues ?? []) {
          const optionValueId = optionValueLookup.get(
            buildOptionSelectionKey(selection.optionTitle, selection.value),
          );

          if (!optionValueId) {
            throw new UserFacingError(
              `Variant ${localizedInputValue(variant.title)} references an unknown option value: ${selection.optionTitle} / ${selection.value}`,
            );
          }

          optionValueIds.push(optionValueId);
        }

        if (optionValueIds.length !== normalizedInput.options.length) {
          throw new UserFacingError(
            `Variant ${localizedInputValue(variant.title)} must include exactly one value for every option`,
          );
        }
        const combinationKey = [...optionValueIds].sort((left, right) => left - right).join(":");
        if (seenOptionCombinations.has(combinationKey)) {
          throw new UserFacingError("Variant option combinations must be unique");
        }
        seenOptionCombinations.add(combinationKey);

        variantInput.push({
          title: variant.title,
          sku: variant.sku ?? null,
          priceAmount: variant.priceAmount ?? null,
          referencePriceAmount: variant.referencePriceAmount ?? null,
          vatRate: variant.vatRate ?? null,
          isDefault: variant.isDefault,
          optionValueIds,
          attributes: variant.attributes ?? [],
        });
      }

      const persistedVariants = await insertFullCreateVariants(
        db,
        insertedProduct.id,
        variantInput,
        translations,
      );
      await persistFullCreateTranslations(db, translations);

      const assetRows = [] as Array<typeof productAssets.$inferInsert>;
      for (const [variantIndex, variant] of persistedVariants.entries()) {
        const submittedVariant = normalizedAssetVariants[variantIndex];
        for (const media of submittedVariant.media) {
          const source = mediaByAssetId.get(media.assetId)!;
          const newAssetId = crypto.randomUUID();
          media.assetId = newAssetId;
          const objectKey = buildCatalogVariantMediaKey({
            productId: insertedProduct.id,
            variantId: variant.id,
            assetId: newAssetId,
            extension: extensionForMimeType(source.mimeType),
          });
          await c.env.CUSTOMIZATION_ASSETS.put(objectKey, source.buffer, {
            httpMetadata: { contentType: source.mimeType },
          });
          writtenObjectKeys.push(objectKey);
          assetRows.push(
            fullCreateAssetInput({ ...source, id: newAssetId }, objectKey, insertedProduct.id),
          );
        }
        if (submittedVariant.customizationMedia) {
          const source = mediaByAssetId.get(submittedVariant.customizationMedia.assetId)!;
          const newAssetId = crypto.randomUUID();
          submittedVariant.customizationMedia.assetId = newAssetId;
          const objectKey = buildCatalogVariantCustomizationBackgroundKey({
            productId: insertedProduct.id,
            variantId: variant.id,
            assetId: newAssetId,
            extension: extensionForMimeType(source.mimeType),
          });
          await c.env.CUSTOMIZATION_ASSETS.put(objectKey, source.buffer, {
            httpMetadata: { contentType: source.mimeType },
          });
          writtenObjectKeys.push(objectKey);
          let previewObjectKey: string | null = null;
          if (source.previewBuffer && source.previewMimeType) {
            previewObjectKey = `catalog/${insertedProduct.id}/variants/${variant.id}/customization-background/${newAssetId}/preview.${extensionForMimeType(source.previewMimeType)}`;
            await c.env.CUSTOMIZATION_ASSETS.put(previewObjectKey, source.previewBuffer, {
              httpMetadata: { contentType: source.previewMimeType },
            });
            writtenObjectKeys.push(previewObjectKey);
          }
          assetRows.push(
            fullCreateAssetInput(
              { ...source, id: newAssetId },
              objectKey,
              insertedProduct.id,
              previewObjectKey,
            ),
          );
        }
      }
      if (assetRows.length > 0) await db.insert(productAssets).values(assetRows);
      await insertVariantMedia(db, persistedVariants, normalizedAssetVariants);
      await insertVariantCustomizationMedia(db, persistedVariants, normalizedAssetVariants);

      const initialThumbnailAssetId = selectInitialProductThumbnailAssetId(normalizedAssetVariants);
      if (initialThumbnailAssetId) {
        try {
          await db
            .update(products)
            .set({ thumbnailAssetId: initialThumbnailAssetId, updatedAt: nowIso() })
            .where(eq(products.id, insertedProduct.id));
        } catch (error) {
          console.error("initial product thumbnail assignment failed", {
            productId: insertedProduct.id,
            assetId: initialThumbnailAssetId,
            error,
          });
        }
      }

      if (parsed.output.customization?.enabled) {
        const customizationRow = buildProductCustomizationInsert({
          productId: insertedProduct.id,
          customization: parsed.output.customization,
          submittedVariants: normalizedAssetVariants,
          assetsById,
        });

        if (customizationRow) {
          await persistCustomizationTranslations(db, parsed.output.customization);
          // ensure layersJson/formFieldsJson reflect canonical fields after extraction
          customizationRow.layersJson = JSON.stringify(parsed.output.customization.layers);
          customizationRow.formFieldsJson = JSON.stringify(parsed.output.customization.formFields);
          await db.insert(productCustomizations).values(customizationRow);
        }
      }

      if (parsed.output.mode === "publish") {
        const publishCandidate = await readProduct(c, db, insertedProduct.id);
        if (!publishCandidate) {
          throw new Error("Created product could not be loaded for publish");
        }

        const publishError = validatePublishable(publishCandidate);
        if (publishError) {
          throw new UserFacingError(publishError);
        }

        await db
          .update(products)
          .set({
            status: "published",
            updatedAt: nowIso(),
          })
          .where(eq(products.id, insertedProduct.id));
      }

      const product = await readProduct(c, db, insertedProduct.id);
      return c.json({ item: product }, 201);
    } catch (error) {
      if (insertedProductId !== null) {
        await Promise.allSettled([
          compensateCreatedProduct(db, insertedProductId),
          ...writtenObjectKeys.map((objectKey) => c.env.CUSTOMIZATION_ASSETS.delete(objectKey)),
        ]).then((results) => {
          const failures = results.filter((result) => result.status === "rejected");
          if (failures.length > 0)
            console.error("full-create cleanup failed", {
              productId: insertedProductId,
              objectKeys: writtenObjectKeys,
              failures: failures.map((failure) => String(failure.reason)),
            });
        });
      }
      if (error instanceof UserFacingError) return jsonError(c, 422, error.message);
      throw error;
    }
  })
  .patch("/:id", async (c) => {
    const params = parseParams(c, idParamsSchema);

    if (!params.success) {
      return params.response;
    }

    const parsed = await parseJson(c, updateProductSchema);

    if (!parsed.success) {
      return parsed.response;
    }

    const db = getDb(c.env);
    const current = (
      await db.select().from(products).where(eq(products.id, params.output.id)).limit(1)
    )[0];

    if (!current) {
      return jsonError(c, 404, "Product not found");
    }

    const nextTitle = parsed.output.title?.vi ?? current.title;
    let nextHandle = current.handle;

    if (parsed.output.handle !== undefined) {
      nextHandle = await ensureUniqueHandle(db, parsed.output.handle ?? nextTitle, current.id);
    } else if (!current.handle) {
      nextHandle = await ensureUniqueHandle(db, nextTitle, current.id);
    }

    await db
      .update(products)
      .set({
        title: nextTitle,
        subtitle:
          parsed.output.subtitle !== undefined
            ? (parsed.output.subtitle?.vi ?? null)
            : current.subtitle,
        handle: nextHandle,
        description:
          parsed.output.description !== undefined
            ? (parsed.output.description?.vi ?? null)
            : current.description,
        whyThisProductHtml:
          parsed.output.whyThisProductHtml !== undefined
            ? (parsed.output.whyThisProductHtml?.vi ?? null)
            : current.whyThisProductHtml,
        specificationsHtml:
          parsed.output.specificationsHtml !== undefined
            ? (parsed.output.specificationsHtml?.vi ?? null)
            : current.specificationsHtml,
        shippingHtml:
          parsed.output.shippingHtml !== undefined
            ? (parsed.output.shippingHtml?.vi ?? null)
            : current.shippingHtml,
        updatedAt: nowIso(),
      })
      .where(eq(products.id, current.id));

    if (parsed.output.title !== undefined) {
      await upsertTranslations(db, "product", String(current.id), "title", parsed.output.title);
    }
    if (parsed.output.subtitle !== undefined) {
      await upsertTranslations(
        db,
        "product",
        String(current.id),
        "subtitle",
        nullableLocalizedPatch(parsed.output.subtitle),
      );
    }
    if (parsed.output.description !== undefined) {
      await upsertTranslations(
        db,
        "product",
        String(current.id),
        "description",
        nullableLocalizedPatch(parsed.output.description),
      );
    }
    if (parsed.output.whyThisProductHtml !== undefined) {
      await upsertTranslations(
        db,
        "product",
        String(current.id),
        "whyThisProductHtml",
        nullableLocalizedPatch(parsed.output.whyThisProductHtml),
      );
    }
    if (parsed.output.specificationsHtml !== undefined) {
      await upsertTranslations(
        db,
        "product",
        String(current.id),
        "specificationsHtml",
        nullableLocalizedPatch(parsed.output.specificationsHtml),
      );
    }
    if (parsed.output.shippingHtml !== undefined) {
      await upsertTranslations(
        db,
        "product",
        String(current.id),
        "shippingHtml",
        nullableLocalizedPatch(parsed.output.shippingHtml),
      );
    }

    const product = await readProduct(c, db, current.id);
    return c.json({ item: product }, 200);
  })
  .patch("/:id/organize", async (c) => {
    const params = parseParams(c, idParamsSchema);

    if (!params.success) {
      return params.response;
    }

    const parsed = await parseJson(c, organizeSchema);

    if (!parsed.success) {
      return parsed.response;
    }

    const db = getDb(c.env);
    const current = (
      await db.select().from(products).where(eq(products.id, params.output.id)).limit(1)
    )[0];

    if (!current) {
      return jsonError(c, 404, "Product not found");
    }

    const referenceError = await validateOrganizeReferences(db, parsed.output);
    if (referenceError) {
      return jsonError(c, 404, referenceError);
    }

    await db
      .update(products)
      .set({
        updatedAt: nowIso(),
      })
      .where(eq(products.id, current.id));

    if (parsed.output.collectionIds !== undefined) {
      const collectionIds = [...new Set(parsed.output.collectionIds)];
      await db
        .delete(productCollectionLinks)
        .where(eq(productCollectionLinks.productId, current.id));
      if (collectionIds.length > 0) {
        await db.insert(productCollectionLinks).values(
          collectionIds.map((collectionId) => ({
            productId: current.id,
            collectionId,
          })),
        );
      }
    }

    if (parsed.output.categoryIds !== undefined) {
      const currentCustomization = (
        await db
          .select({ enabled: productCustomizations.enabled })
          .from(productCustomizations)
          .where(eq(productCustomizations.productId, current.id))
          .limit(1)
      )[0];
      let categoryIds = [...new Set(parsed.output.categoryIds)];
      if (currentCustomization?.enabled) {
        const customizationCategory = await ensureCustomizationCategory(db);
        categoryIds = [...new Set([...categoryIds, customizationCategory.id])];
      }
      if (categoryIds.length === 0) {
        const otherProductsCategory = await ensureOtherProductsCategory(db);
        categoryIds = [otherProductsCategory.id];
      }

      await db.delete(productCategoryLinks).where(eq(productCategoryLinks.productId, current.id));

      if (categoryIds.length > 0) {
        await db.insert(productCategoryLinks).values(
          categoryIds.map((categoryId) => ({
            productId: current.id,
            categoryId,
          })),
        );
      }
    }

    const product = await readProduct(c, db, current.id);
    return c.json({ item: product }, 200);
  });
