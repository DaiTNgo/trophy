import {
  validateProductCustomizationDraft,
  type ProductCustomization,
} from "@trophy/customization";
import { and, eq, inArray } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { getDb, type DbExecutor } from "../../db/client";
import {
  catalogTranslations,
  productAssets,
  productCategories,
  productCategoryLinks,
  productCustomizations,
  productMedia,
  productVariantCustomizationMedia,
  storageCleanupJobs,
  products,
} from "../../db/schema";
import type { AppEnv } from "../../lib/env";
import { extensionForMimeType } from "../../lib/asset-utils";
import {
  customizationTranslationStatements,
  prepareCustomizationTranslations,
} from "../../lib/customization-translation";
import { storageCleanupJobValues } from "../../lib/storage-cleanup-outbox";
import { buildCatalogVariantCustomizationBackgroundKey } from "../../lib/storage-keys";
import { jsonError, parseParams, UserFacingError } from "../../lib/validation";
import {
  CUSTOMIZATION_CATEGORY_HANDLE,
  ensureCustomizationCategory,
} from "../../lib/customization-category";
import {
  collectCustomizationTranslationKeys,
  deriveCustomizationLifecycle,
  validateBackgroundSizeContract,
} from "./product-customization-service";
import {
  parseCustomizationActivationMultipart,
  parseCustomizationRepairMultipart,
  type ValidatedCustomizationBackground,
} from "./product-customization-multipart";
import { readProduct } from "./product-reader";
import { idParamsSchema } from "./product-schemas";
import {
  claimCustomizationOperation,
  claimProductRevision,
  refreshCustomizationOperation,
  releaseCustomizationOperation,
  requireProductRevision,
} from "./product-revision";

const nowIso = () => new Date().toISOString();

/**
 * Uploads customization backgrounds (and their previews) for a catalog product and returns
 * the asset rows to insert. Every written key is appended to `writtenObjectKeys` for rollback.
 */
async function storeCustomizationBackgrounds(
  c: Context<AppEnv>,
  productId: number,
  backgrounds: ValidatedCustomizationBackground[],
  writtenObjectKeys: string[],
) {
  const assetRows: Array<typeof productAssets.$inferInsert> = [];
  for (const background of backgrounds) {
    const assetId = background.id;
    const objectKey = buildCatalogVariantCustomizationBackgroundKey({
      productId,
      variantId: background.variantId,
      assetId,
      extension: extensionForMimeType(background.mimeType),
    });
    await c.env.CUSTOMIZATION_ASSETS.put(objectKey, background.buffer, {
      httpMetadata: { contentType: background.mimeType },
    });
    writtenObjectKeys.push(objectKey);
    let previewObjectKey: string | null = null;
    if (background.previewBuffer && background.previewMimeType) {
      previewObjectKey = `catalog/${productId}/variants/${background.variantId}/customization-background/${assetId}/preview.${extensionForMimeType(background.previewMimeType)}`;
      await c.env.CUSTOMIZATION_ASSETS.put(previewObjectKey, background.previewBuffer, {
        httpMetadata: { contentType: background.previewMimeType },
      });
      writtenObjectKeys.push(previewObjectKey);
    }
    assetRows.push({
      id: assetId,
      ownerKey: `catalog:${productId}`,
      objectKey,
      previewObjectKey,
      fileName: background.fileName,
      mimeType: background.mimeType,
      widthPx: background.widthPx,
      heightPx: background.heightPx,
      byteSize: background.byteSize,
    });
  }
  return assetRows;
}

export const productCustomizationLifecycleRoute = new Hono<AppEnv>()
  .post("/:id/customization/activate", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");
    const revisionError = requireProductRevision(c, product.updatedAt);
    if (revisionError) return revisionError;
    if (product.customization) {
      return jsonError(c, 409, "Customization is already saved for this product");
    }

    if (product.variants.length === 0) {
      return jsonError(
        c,
        409,
        "Product requires at least one Variant before customization can be activated",
      );
    }

    const variantIds = product.variants.map((variant) => variant.id);
    const multipart = await parseCustomizationActivationMultipart(c.req.raw, variantIds);
    if (!multipart.success) return jsonError(c, 400, multipart.error);
    const { template, backgrounds } = multipart.input;

    const draftValidation = validateProductCustomizationDraft({
      layers: template.layers as ProductCustomization["layers"],
      formFields: template.formFields as ProductCustomization["formFields"],
    });
    if (!draftValidation.valid) {
      return jsonError(
        c,
        409,
        draftValidation.issues[0]?.message ?? "Customization template is invalid",
      );
    }

    const sizeError = validateBackgroundSizeContract(backgrounds);
    if (sizeError) return jsonError(c, 409, sizeError);

    const first = backgrounds[0];
    const canvasWidthPx = first?.widthPx ?? null;
    const canvasHeightPx = first?.heightPx ?? null;

    const operationToken = await claimCustomizationOperation(db, product.id, product.updatedAt);
    if (!operationToken) {
      return jsonError(
        c,
        409,
        "Product changed while this form was open. Reload and review the latest state.",
      );
    }

    const category = await ensureCustomizationCategory(db);
    const linkedCategory = (
      await db
        .select()
        .from(productCategoryLinks)
        .where(
          and(
            eq(productCategoryLinks.productId, product.id),
            eq(productCategoryLinks.categoryId, category.id),
          ),
        )
        .limit(1)
    )[0];
    const writtenObjectKeys: string[] = [];
    const assetRows: Array<typeof productAssets.$inferInsert> = [];
    const translationWrites = prepareCustomizationTranslations(template);
    try {
      assetRows.push(
        ...(await storeCustomizationBackgrounds(c, product.id, backgrounds, writtenObjectKeys)),
      );
      if (!(await refreshCustomizationOperation(db, product.id, operationToken))) {
        throw new UserFacingError(
          "Customization operation lease expired before activation could be saved",
        );
      }
      await db.transaction(async (tx) => {
        for (const statement of [
          ...customizationTranslationStatements(tx, translationWrites),
          tx.insert(productAssets).values(assetRows),
          tx.insert(productVariantCustomizationMedia).values(
            backgrounds.map((background) => ({
              variantId: background.variantId,
              assetId: background.id,
              updatedAt: nowIso(),
            })),
          ),
          ...(!linkedCategory
            ? [
                tx
                  .insert(productCategoryLinks)
                  .values({ productId: product.id, categoryId: category.id }),
              ]
            : []),
          tx.insert(productCustomizations).values({
            productId: product.id,
            enabled: true,
            canvasWidthPx,
            canvasHeightPx,
            layersJson: JSON.stringify(template.layers),
            formFieldsJson: JSON.stringify(template.formFields),
            createdAt: nowIso(),
            updatedAt: nowIso(),
          }),
          tx
            .update(products)
            .set({
              updatedAt: nowIso(),
              ...releaseCustomizationOperation(),
            })
            .where(
              and(
                eq(products.id, product.id),
                eq(products.customizationOperationToken, operationToken),
              ),
            ),
        ]) {
          await statement;
        }
      });
    } catch (error) {
      try {
        await db
          .update(products)
          .set(releaseCustomizationOperation())
          .where(
            and(
              eq(products.id, product.id),
              eq(products.customizationOperationToken, operationToken),
            ),
          );
      } catch {}
      const cleanup = await Promise.allSettled(
        writtenObjectKeys.map((objectKey) => c.env.CUSTOMIZATION_ASSETS.delete(objectKey)),
      );
      const failedObjectKeys = writtenObjectKeys.filter(
        (_, index) => cleanup[index]?.status === "rejected",
      );
      if (failedObjectKeys.length > 0) {
        await db
          .insert(storageCleanupJobs)
          .values(storageCleanupJobValues(failedObjectKeys))
          .catch((cleanupError) => {
            console.error("failed to queue activation compensation", {
              failedObjectKeys,
              cleanupError,
            });
          });
      }
      if (error instanceof UserFacingError) return jsonError(c, 422, error.message);
      throw error;
    }

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  })
  .post("/:id/customization/deactivate", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");
    const revisionError = requireProductRevision(c, product.updatedAt);
    if (revisionError) return revisionError;
    if (!product.customization)
      return jsonError(c, 409, "Customization is not saved for this product");
    if (!product.customization.enabled)
      return jsonError(c, 409, "Customization is already deactivated");

    if (!(await claimProductRevision(db, product.id, product.updatedAt))) {
      return jsonError(
        c,
        409,
        "Product changed while this form was open. Reload and review the latest state.",
      );
    }

    const category = (
      await db
        .select({ id: productCategories.id })
        .from(productCategories)
        .where(eq(productCategories.handle, CUSTOMIZATION_CATEGORY_HANDLE))
        .limit(1)
    )[0];
    if (category) {
      await db.transaction(async (tx) => {
        for (const statement of [
          tx
            .update(productCustomizations)
            .set({ enabled: false, updatedAt: nowIso() })
            .where(eq(productCustomizations.productId, product.id)),
          tx.update(products).set({ updatedAt: nowIso() }).where(eq(products.id, product.id)),
          tx
            .delete(productCategoryLinks)
            .where(
              and(
                eq(productCategoryLinks.productId, product.id),
                eq(productCategoryLinks.categoryId, category.id),
              ),
            ),
        ]) {
          await statement;
        }
      });
    } else {
      await db.transaction(async (tx) => {
        for (const statement of [
          tx
            .update(productCustomizations)
            .set({ enabled: false, updatedAt: nowIso() })
            .where(eq(productCustomizations.productId, product.id)),
          tx.update(products).set({ updatedAt: nowIso() }).where(eq(products.id, product.id)),
        ]) {
          await statement;
        }
      });
    }

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  })
  .post("/:id/customization/reactivate", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");
    const revisionError = requireProductRevision(c, product.updatedAt);
    if (revisionError) return revisionError;
    if (!product.customization)
      return jsonError(c, 409, "Customization is not saved for this product");
    if (product.customization.enabled) return jsonError(c, 409, "Customization is already active");

    const lifecycle = deriveCustomizationLifecycle(product);
    if (lifecycle.missingBackgroundVariantIds.length > 0) {
      return c.json(
        {
          error: "Customization requires backgrounds for variants added while inactive",
          missingBackgroundVariantIds: lifecycle.missingBackgroundVariantIds,
        },
        409 as 400 | 404 | 409 | 422,
      );
    }

    const operationToken = await claimCustomizationOperation(db, product.id, product.updatedAt);
    if (!operationToken) {
      return jsonError(
        c,
        409,
        "Product changed while this form was open. Reload and review the latest state.",
      );
    }

    const category = await ensureCustomizationCategory(db);
    const linkedCategory = (
      await db
        .select({ categoryId: productCategoryLinks.categoryId })
        .from(productCategoryLinks)
        .where(
          and(
            eq(productCategoryLinks.productId, product.id),
            eq(productCategoryLinks.categoryId, category.id),
          ),
        )
        .limit(1)
    )[0];
    await db.transaction(async (tx) => {
      for (const statement of [
        tx
          .update(productCustomizations)
          .set({ enabled: true, updatedAt: nowIso() })
          .where(eq(productCustomizations.productId, product.id)),
        tx
          .update(products)
          .set({
            updatedAt: nowIso(),
            ...releaseCustomizationOperation(),
          })
          .where(
            and(
              eq(products.id, product.id),
              eq(products.customizationOperationToken, operationToken),
            ),
          ),
        ...(!linkedCategory
          ? [
              tx
                .insert(productCategoryLinks)
                .values({ productId: product.id, categoryId: category.id }),
            ]
          : []),
      ]) {
        await statement;
      }
    });

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  })
  .post("/:id/customization/repair", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");
    const revisionError = requireProductRevision(c, product.updatedAt);
    if (revisionError) return revisionError;
    if (!product.customization)
      return jsonError(c, 409, "Customization is not saved for this product");
    if (product.customization.enabled) return jsonError(c, 409, "Customization is already active");

    const lifecycle = deriveCustomizationLifecycle(product);
    const missingVariantIds = lifecycle.missingBackgroundVariantIds;
    if (missingVariantIds.length === 0) {
      return jsonError(c, 409, "Customization has no missing Customization Backgrounds");
    }

    const multipart = await parseCustomizationRepairMultipart(c.req.raw, missingVariantIds);
    if (!multipart.success) return jsonError(c, 400, multipart.error);
    const draftValidation = validateProductCustomizationDraft({
      layers: multipart.input.template.layers as ProductCustomization["layers"],
      formFields: multipart.input.template.formFields as ProductCustomization["formFields"],
    });
    if (!draftValidation.valid) {
      return jsonError(
        c,
        409,
        draftValidation.issues[0]?.message ?? "Customization template is invalid",
      );
    }

    const canvasWidthPx = lifecycle.canvasWidthPx;
    const canvasHeightPx = lifecycle.canvasHeightPx;
    for (const background of multipart.input.backgrounds) {
      if (
        !canvasWidthPx ||
        !canvasHeightPx ||
        background.widthPx !== canvasWidthPx ||
        background.heightPx !== canvasHeightPx
      ) {
        return jsonError(c, 409, "Customization Backgrounds must match the saved canvas size");
      }
    }

    const operationToken = await claimCustomizationOperation(db, product.id, product.updatedAt);
    if (!operationToken) {
      return jsonError(
        c,
        409,
        "Product changed while this form was open. Reload and review the latest state.",
      );
    }

    const previousAssociations = await Promise.all(
      multipart.input.backgrounds.map(async (background) => ({
        variantId: background.variantId,
        association: (
          await db
            .select()
            .from(productVariantCustomizationMedia)
            .where(eq(productVariantCustomizationMedia.variantId, background.variantId))
            .limit(1)
        )[0],
      })),
    );
    const previousAssetIds = previousAssociations.flatMap(({ association }) =>
      association ? [association.assetId] : [],
    );
    const previousAssets =
      previousAssetIds.length > 0
        ? await db.select().from(productAssets).where(inArray(productAssets.id, previousAssetIds))
        : [];
    const category = await ensureCustomizationCategory(db);
    const linkedCategory = (
      await db
        .select({ categoryId: productCategoryLinks.categoryId })
        .from(productCategoryLinks)
        .where(
          and(
            eq(productCategoryLinks.productId, product.id),
            eq(productCategoryLinks.categoryId, category.id),
          ),
        )
        .limit(1)
    )[0];
    const writtenObjectKeys: string[] = [];
    const assetRows: Array<typeof productAssets.$inferInsert> = [];
    const previousTranslationKeys = collectCustomizationTranslationKeys({
      layersJson: product.customization.layersJson,
      formFieldsJson: product.customization.formFieldsJson,
    });
    const translationWrites = prepareCustomizationTranslations(multipart.input.template);
    const submittedTranslationKeys = collectCustomizationTranslationKeys({
      layersJson: JSON.stringify(multipart.input.template.layers),
      formFieldsJson: JSON.stringify(multipart.input.template.formFields),
    });
    const obsoleteTranslationKeys = previousTranslationKeys.filter(
      (key) => !submittedTranslationKeys.includes(key),
    );
    try {
      assetRows.push(
        ...(await storeCustomizationBackgrounds(
          c,
          product.id,
          multipart.input.backgrounds,
          writtenObjectKeys,
        )),
      );
      if (!(await refreshCustomizationOperation(db, product.id, operationToken))) {
        throw new UserFacingError(
          "Customization operation lease expired before repair could be saved",
        );
      }
      await db.transaction(async (tx) => {
        for (const statement of [
          ...customizationTranslationStatements(tx, translationWrites),
          tx.insert(productAssets).values(assetRows),
          ...multipart.input.backgrounds.map((background) =>
            tx
              .delete(productVariantCustomizationMedia)
              .where(eq(productVariantCustomizationMedia.variantId, background.variantId)),
          ),
          tx.insert(productVariantCustomizationMedia).values(
            multipart.input.backgrounds.map((background) => ({
              variantId: background.variantId,
              assetId: background.id,
              updatedAt: nowIso(),
            })),
          ),
          ...(previousAssetIds.length > 0
            ? [
                tx
                  .delete(productMedia)
                  .where(
                    and(
                      eq(productMedia.productId, product.id),
                      inArray(productMedia.assetId, previousAssetIds),
                    ),
                  ),
                tx.delete(productAssets).where(inArray(productAssets.id, previousAssetIds)),
                tx
                  .update(products)
                  .set({ thumbnailAssetId: null })
                  .where(
                    and(
                      eq(products.id, product.id),
                      inArray(products.thumbnailAssetId, previousAssetIds),
                    ),
                  ),
                tx
                  .update(products)
                  .set({ hoverAssetId: null })
                  .where(
                    and(
                      eq(products.id, product.id),
                      inArray(products.hoverAssetId, previousAssetIds),
                    ),
                  ),
                tx
                  .update(products)
                  .set({
                    updatedAt: nowIso(),
                    ...releaseCustomizationOperation(),
                  })
                  .where(
                    and(
                      eq(products.id, product.id),
                      eq(products.customizationOperationToken, operationToken),
                    ),
                  ),
              ]
            : [
                tx
                  .update(products)
                  .set({
                    updatedAt: nowIso(),
                    ...releaseCustomizationOperation(),
                  })
                  .where(
                    and(
                      eq(products.id, product.id),
                      eq(products.customizationOperationToken, operationToken),
                    ),
                  ),
              ]),
          tx
            .update(productCustomizations)
            .set({
              enabled: true,
              layersJson: JSON.stringify(multipart.input.template.layers),
              formFieldsJson: JSON.stringify(multipart.input.template.formFields),
              updatedAt: nowIso(),
            })
            .where(eq(productCustomizations.productId, product.id)),
          ...(obsoleteTranslationKeys.length > 0
            ? [
                tx
                  .delete(catalogTranslations)
                  .where(
                    and(
                      inArray(catalogTranslations.ownerType, [
                        "customization_form_field",
                        "customization_layer",
                      ]),
                      inArray(catalogTranslations.ownerKey, obsoleteTranslationKeys),
                    ),
                  ),
              ]
            : []),
          ...(!linkedCategory
            ? [
                tx
                  .insert(productCategoryLinks)
                  .values({ productId: product.id, categoryId: category.id }),
              ]
            : []),
          ...(previousAssets.length > 0
            ? [
                tx
                  .insert(storageCleanupJobs)
                  .values(storageCleanupJobValues(previousAssets.map((asset) => asset.objectKey))),
              ]
            : []),
        ]) {
          await statement;
        }
      });
    } catch (error) {
      try {
        await db
          .update(products)
          .set(releaseCustomizationOperation())
          .where(
            and(
              eq(products.id, product.id),
              eq(products.customizationOperationToken, operationToken),
            ),
          );
      } catch {}
      const cleanup = await Promise.allSettled(
        writtenObjectKeys.map((objectKey) => c.env.CUSTOMIZATION_ASSETS.delete(objectKey)),
      );
      const failedObjectKeys = writtenObjectKeys.filter(
        (_, index) => cleanup[index]?.status === "rejected",
      );
      if (failedObjectKeys.length > 0) {
        await db
          .insert(storageCleanupJobs)
          .values(storageCleanupJobValues(failedObjectKeys))
          .catch((cleanupError) => {
            console.error("failed to queue activation repair compensation", {
              failedObjectKeys,
              cleanupError,
            });
          });
      }
      if (error instanceof UserFacingError) return jsonError(c, 422, error.message);
      throw error;
    }

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  })
  .delete("/:id/customization/permanent", async (c) => {
    const params = parseParams(c, idParamsSchema);
    if (!params.success) return params.response;

    const db = getDb(c.env);
    const product = await readProduct(c, db, params.output.id);
    if (!product) return jsonError(c, 404, "Product not found");
    const revisionError = requireProductRevision(c, product.updatedAt);
    if (revisionError) return revisionError;
    if (!product.customization) return jsonError(c, 404, "Customization not found");
    if (product.customization.enabled)
      return jsonError(c, 409, "Deactivate customization before permanent deletion");

    const savedRow = (
      await db
        .select()
        .from(productCustomizations)
        .where(eq(productCustomizations.productId, product.id))
        .limit(1)
    )[0];
    if (!savedRow) return jsonError(c, 404, "Customization not found");

    const backgroundRows = await db
      .select()
      .from(productVariantCustomizationMedia)
      .where(
        inArray(
          productVariantCustomizationMedia.variantId,
          product.variants.map((variant) => variant.id),
        ),
      );
    const backgroundAssetIds = backgroundRows.map((row) => row.assetId);
    const storedAssets =
      backgroundAssetIds.length > 0
        ? await db.select().from(productAssets).where(inArray(productAssets.id, backgroundAssetIds))
        : [];
    const backgroundObjectKeys = storedAssets.map((asset) => asset.objectKey);

    if (!(await claimProductRevision(db, product.id, product.updatedAt))) {
      return jsonError(
        c,
        409,
        "Product changed while this form was open. Reload and review the latest state.",
      );
    }

    const translationKeys = collectCustomizationTranslationKeys({
      layersJson: savedRow.layersJson,
      formFieldsJson: savedRow.formFieldsJson,
    });
    const category = (
      await db
        .select({ id: productCategories.id })
        .from(productCategories)
        .where(eq(productCategories.handle, CUSTOMIZATION_CATEGORY_HANDLE))
        .limit(1)
    )[0];
    const variantIds = product.variants.map((variant) => variant.id);
    const statements = (tx: DbExecutor) => [
      ...(variantIds.length > 0
        ? [
            tx
              .delete(productVariantCustomizationMedia)
              .where(inArray(productVariantCustomizationMedia.variantId, variantIds)),
          ]
        : []),
      ...(backgroundAssetIds.length > 0
        ? [
            tx
              .delete(productMedia)
              .where(
                and(
                  eq(productMedia.productId, product.id),
                  inArray(productMedia.assetId, backgroundAssetIds),
                ),
              ),
            tx.delete(productAssets).where(inArray(productAssets.id, backgroundAssetIds)),
            tx
              .update(products)
              .set({ thumbnailAssetId: null, updatedAt: nowIso() })
              .where(
                and(
                  eq(products.id, product.id),
                  inArray(products.thumbnailAssetId, backgroundAssetIds),
                ),
              ),
            tx
              .update(products)
              .set({ hoverAssetId: null, updatedAt: nowIso() })
              .where(
                and(
                  eq(products.id, product.id),
                  inArray(products.hoverAssetId, backgroundAssetIds),
                ),
              ),
          ]
        : [tx.update(products).set({ updatedAt: nowIso() }).where(eq(products.id, product.id))]),
      ...(translationKeys.length > 0
        ? [
            tx
              .delete(catalogTranslations)
              .where(
                and(
                  inArray(catalogTranslations.ownerType, [
                    "customization_form_field",
                    "customization_layer",
                  ]),
                  inArray(catalogTranslations.ownerKey, translationKeys),
                ),
              ),
          ]
        : []),
      ...(category
        ? [
            tx
              .delete(productCategoryLinks)
              .where(
                and(
                  eq(productCategoryLinks.productId, product.id),
                  eq(productCategoryLinks.categoryId, category.id),
                ),
              ),
          ]
        : []),
      tx.delete(productCustomizations).where(eq(productCustomizations.productId, product.id)),
      ...(backgroundObjectKeys.length > 0
        ? [db.insert(storageCleanupJobs).values(storageCleanupJobValues(backgroundObjectKeys))]
        : []),
    ];
    await db.transaction(async (tx) => {
      for (const statement of statements(tx)) {
        await statement;
      }
    });

    return c.json({ item: await readProduct(c, db, product.id) }, 200);
  });
