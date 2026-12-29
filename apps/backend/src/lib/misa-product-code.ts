import type { AppBindings } from "./env";
import { vatPercent } from "./pricing/quote";

/** How an order line's price becomes a KYNC number. */
export type ProductCodeRule = {
  /** Percent of the unit price including VAT. */
  costPercent: number;
  /** Lowest and highest KYNC number MISA has; costs outside use the nearest of the two. */
  min: number;
  max: number;
};

export const DEFAULT_PRODUCT_CODE_RULE: ProductCodeRule = { costPercent: 70, min: 100, max: 5000 };

/** Reads the `MISA_PRODUCT_*` settings. A bad value stops the order instead of sending a wrong code. */
export function readProductCodeRule(
  env: Pick<
    AppBindings,
    "MISA_PRODUCT_COST_PERCENT" | "MISA_PRODUCT_CODE_MIN" | "MISA_PRODUCT_CODE_MAX"
  >,
): ProductCodeRule {
  const read = (
    name: keyof typeof env,
    fallback: number,
    valid: (n: number) => boolean,
    rule: string,
  ) => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const value = /^\d{1,9}$/.test(raw) ? Number(raw) : Number.NaN;
    if (!valid(value)) throw new Error(`${name} phải là ${rule}, đang là "${raw}".`);
    return value;
  };
  const isCode = (n: number) => n > 0 && n % 10 === 0;
  const defaults = DEFAULT_PRODUCT_CODE_RULE;
  const rule = {
    costPercent: read(
      "MISA_PRODUCT_COST_PERCENT",
      defaults.costPercent,
      (n) => n >= 1 && n <= 100,
      "số nguyên từ 1 đến 100",
    ),
    min: read("MISA_PRODUCT_CODE_MIN", defaults.min, isCode, "số nguyên dương chia hết cho 10"),
    max: read("MISA_PRODUCT_CODE_MAX", defaults.max, isCode, "số nguyên dương chia hết cho 10"),
  };
  if (rule.min > rule.max) {
    throw new Error(
      `MISA_PRODUCT_CODE_MIN (${rule.min}) không được lớn hơn MISA_PRODUCT_CODE_MAX (${rule.max}).`,
    );
  }
  return rule;
}

/**
 * MISA product code of an order line, derived from its price: `costPercent`% of the unit price
 * including VAT, in thousand đồng, rounded half up to a step of 10 and kept within `min`-`max`.
 * 365.000 → `KYNC370_PT`, 364.000 → `KYNC360_PT`, 50.000 → `KYNC100_PT`.
 */
export function misaProductCode(
  unitPriceAmount: number,
  vatRate: string | null,
  { costPercent, min, max }: ProductCodeRule = DEFAULT_PRODUCT_CODE_RULE,
) {
  // đồng × percent × percent, so one step of 10.000 đ is 10^8. Integers only: no float error at .5.
  const cost = BigInt(unitPriceAmount) * BigInt(100 + vatPercent(vatRate)) * BigInt(costPercent);
  const step = 100_000_000n;
  const rounded = Number((cost * 2n + step) / (2n * step)) * 10;
  return `KYNC${Math.min(max, Math.max(min, rounded))}_PT`;
}
