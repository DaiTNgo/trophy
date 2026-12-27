import { vatPercent } from "./pricing/quote";

export const DEFAULT_COST_PERCENT = 70;

/** Reads `MISA_PRODUCT_COST_PERCENT`. A bad value stops the order instead of sending a wrong code. */
export function readCostPercent(value: string | undefined) {
  const raw = value?.trim();
  if (!raw) return DEFAULT_COST_PERCENT;
  const percent = /^\d+$/.test(raw) ? Number(raw) : 0;
  if (percent < 1 || percent > 100) {
    throw new Error(`MISA_PRODUCT_COST_PERCENT phải là số nguyên từ 1 đến 100, đang là "${raw}".`);
  }
  return percent;
}

/**
 * MISA product code of an order line, derived from its price: `costPercent`% of the unit price
 * including VAT, in thousand đồng, rounded half up to a step of 10. 365.000 → `KYNC370_PT`, 364.000 → `KYNC360_PT`.
 */
export function misaProductCode(
  unitPriceAmount: number,
  vatRate: string | null,
  costPercent = DEFAULT_COST_PERCENT,
) {
  // đồng × percent × percent, so one step of 10.000 đ is 10^8. Integers only: no float error at .5.
  const cost = BigInt(unitPriceAmount) * BigInt(100 + vatPercent(vatRate)) * BigInt(costPercent);
  const step = 100_000_000n;
  return `KYNC${((cost * 2n + step) / (2n * step)) * 10n}_PT`;
}
