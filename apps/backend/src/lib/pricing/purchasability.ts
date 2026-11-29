// Purchasability follows the reference price (giá tham chiếu); the display price (giá hiển thị)
// is only shown, never charged. Storefront responses expose `purchasable`, never the reference price.
type VariantPrices = { priceAmount: number | null; referencePriceAmount: number | null };

export const isPurchasable = (variant: Pick<VariantPrices, "referencePriceAmount">) =>
  variant.referencePriceAmount !== null && variant.referencePriceAmount !== undefined;

/** Display price shown to shoppers: null for non-purchasable variants ("Liên hệ"). */
export const shopperDisplayPrice = (variant: VariantPrices) =>
  isPurchasable(variant) ? variant.priceAmount : null;
