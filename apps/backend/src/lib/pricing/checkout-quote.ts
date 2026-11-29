import type { Database } from "../../db/client";
import { loadActivePricingConfig } from "./active-config";
import { computeQuote, type QuoteError, type QuoteResult } from "./quote";
import type { PricingConfigStore } from "./store";
import type { Ward } from "./types";
import { loadVariantPricing } from "./variant-pricing";

export type CheckoutQuoteItem = { productId: number; variantId: number; quantity: number };

export type CheckoutQuoteOutcome =
  | {
      ok: true;
      quote: QuoteResult;
      pricingVersionId: number;
      zoningVersionId: number;
      /** Active wards by code, for resolving other addresses of the same order. */
      wards: Map<string, Ward>;
    }
  | { ok: false; status: 503; code: "pricing_unavailable"; message: string }
  | { ok: false; status: 422; code: "product_unavailable"; message: string; variantIds: number[] }
  | ({ ok: false; status: 422 } & QuoteError);

/** Server-side checkout quote from cart lines, delivery ward and (optional) day option. */
export async function quoteCheckout(
  db: Database,
  store: PricingConfigStore,
  input: { items: CheckoutQuoteItem[]; wardCode: string; daysOptionKey?: string | null },
): Promise<CheckoutQuoteOutcome> {
  const config = await loadActivePricingConfig(store);
  if (!config.pricing || !config.zoning) {
    return {
      ok: false,
      status: 503,
      code: "pricing_unavailable",
      message: "Bảng giá chưa được cấu hình. Vui lòng liên hệ để được báo giá.",
    };
  }

  const variants = await loadVariantPricing(db, [...new Set(input.items.map((item) => item.variantId))]);
  const byId = new Map(variants.map((variant) => [variant.variantId, variant]));
  const missing = input.items
    .filter((item) => byId.get(item.variantId)?.productId !== item.productId)
    .map((item) => item.variantId);
  if (missing.length > 0) {
    return {
      ok: false,
      status: 422,
      code: "product_unavailable",
      message: "Một số sản phẩm không còn được bán.",
      variantIds: missing,
    };
  }

  const outcome = computeQuote({
    pricing: config.pricing.payload,
    ward: config.zoning.index.byCode.get(input.wardCode) ?? null,
    daysOptionKey: input.daysOptionKey,
    lines: input.items.map((item) => {
      const variant = byId.get(item.variantId)!;
      return {
        variantId: item.variantId,
        quantity: item.quantity,
        referencePriceAmount: variant.referencePriceAmount,
        vatRate: variant.vatRate,
      };
    }),
  });
  if (!outcome.ok) return { ok: false, status: 422, ...outcome.error };

  return {
    ok: true,
    quote: outcome.quote,
    pricingVersionId: config.pricing.versionId,
    zoningVersionId: config.zoning.versionId,
    wards: config.zoning.index.byCode,
  };
}

/** Shopper-safe quote: no coefficients, region codes or version ids. */
export function toShopperQuote(quote: QuoteResult) {
  const ward = { code: quote.ward.code, name: quote.ward.name, provinceName: quote.ward.provinceName };
  // Shoppers only see production times they can choose (coefficient > 0 for their region).
  const daysOptions = quote.daysOptions
    .filter((option) => option.available && option.totalAmount !== null)
    .map((option) => ({
      key: option.key,
      daysMin: option.daysMin,
      daysMax: option.daysMax,
      totalAmount: option.totalAmount as number,
    }));
  if (quote.status === "contact_required") {
    return {
      status: "contact_required" as const,
      reason: quote.reason,
      ward,
      totalQuantity: quote.totalQuantity,
      quantityBand: quote.quantityBand,
      daysOptions,
      selection: null,
    };
  }
  return {
    status: "ok" as const,
    reason: null,
    ward,
    totalQuantity: quote.totalQuantity,
    quantityBand: quote.quantityBand,
    daysOptions,
    selection: quote.selection
      ? {
          daysOptionKey: quote.selection.daysOptionKey,
          daysMin: quote.selection.daysMin,
          daysMax: quote.selection.daysMax,
          lines: quote.selection.lines.map((line) => ({
            variantId: line.variantId,
            quantity: line.quantity,
            unitPriceAmount: line.unitPriceAmount,
            lineSubtotalAmount: line.lineSubtotalAmount,
            vatRate: line.vatRate,
            vatAmount: line.vatAmount,
          })),
          subtotalAmount: quote.selection.subtotalAmount,
          vatAmount: quote.selection.vatAmount,
          totalAmount: quote.selection.totalAmount,
        }
      : null,
  };
}

export type ShopperQuote = ReturnType<typeof toShopperQuote>;

/** Immutable pricing record stored on the order (orders.quote_snapshot_json). */
export function buildQuoteSnapshot(
  outcome: Extract<CheckoutQuoteOutcome, { ok: true }>,
  selection: NonNullable<Extract<QuoteResult, { status: "ok" }>["selection"]>,
) {
  const quote = outcome.quote as Extract<QuoteResult, { status: "ok" }>;
  return {
    pricingVersionId: outcome.pricingVersionId,
    zoningVersionId: outcome.zoningVersionId,
    ward: {
      code: quote.ward.code,
      name: quote.ward.name,
      provinceCode: quote.ward.provinceCode,
      provinceName: quote.ward.provinceName,
    },
    region: quote.region,
    totalQuantity: quote.totalQuantity,
    quantityBand: quote.quantityBand,
    daysRange: { key: selection.daysOptionKey, daysMin: selection.daysMin, daysMax: selection.daysMax },
    coefficientBps: selection.coefficientBps,
    seasonFactorBps: quote.seasonFactorBps,
    lines: selection.lines.map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
      referencePriceAmount: line.referencePriceAmount,
      unitPriceAmount: line.unitPriceAmount,
      lineSubtotalAmount: line.lineSubtotalAmount,
      vatRate: line.vatRate,
      vatAmount: line.vatAmount,
    })),
    subtotalAmount: selection.subtotalAmount,
    vatAmount: selection.vatAmount,
    totalAmount: selection.totalAmount,
  };
}
