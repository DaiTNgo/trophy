import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Shopper-facing display price: the localized contact label when the variant/product is not
 * purchasable (no reference price), empty when purchasable without a display price.
 */
export function formatDisplayPrice(
  amount: number | null | undefined,
  purchasable: boolean | undefined,
  contactLabel: string,
) {
  if (purchasable === false) return contactLabel;
  if (amount === null || amount === undefined) return "";
  return formatCurrency(amount);
}

export function formatCurrency(amount: number | null | undefined) {
  if (amount === null || amount === undefined) {
    return "Liên hệ";
  }

  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(amount);
}
