import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "../../db/client";
import { products, productVariants } from "../../db/schema";

export type VariantPricing = {
  variantId: number;
  productId: number;
  referencePriceAmount: number | null;
  vatRate: string | null;
};

/** Reference price and VAT rate of variants that belong to published products. */
export async function loadVariantPricing(db: Database, variantIds: number[]): Promise<VariantPricing[]> {
  if (variantIds.length === 0) return [];
  return db
    .select({
      variantId: productVariants.id,
      productId: productVariants.productId,
      referencePriceAmount: productVariants.referencePriceAmount,
      vatRate: productVariants.vatRate,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        inArray(productVariants.id, variantIds),
        eq(products.status, "published"),
        isNull(products.deletedAt),
      ),
    );
}
