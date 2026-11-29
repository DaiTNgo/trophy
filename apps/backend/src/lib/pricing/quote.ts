import { daysOptionKey } from "./pricing-table";
import type { PricingTablePayload, PricingTableRow, Ward } from "./types";

export type QuoteLineInput = {
  variantId: number;
  quantity: number;
  /** Giá tham chiếu; null = not purchasable. */
  referencePriceAmount: number | null;
  vatRate: string | null;
};

export type QuantityBand = { min: number; max: number | null };

export type DaysOption = {
  key: string;
  daysMin: number;
  daysMax: number | null;
  available: boolean;
  /** Order total incl. VAT for this option; null when unavailable. */
  totalAmount: number | null;
};

export type QuotedLine = {
  variantId: number;
  quantity: number;
  referencePriceAmount: number;
  unitPriceAmount: number;
  lineSubtotalAmount: number;
  vatRate: string | null;
  vatAmount: number;
};

export type QuoteTotals = {
  lines: QuotedLine[];
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
};

export type QuoteSelection = QuoteTotals & {
  daysOptionKey: string;
  daysMin: number;
  daysMax: number | null;
  coefficientBps: number;
};

export type QuoteResult =
  | {
      status: "ok";
      ward: Ward;
      region: string;
      totalQuantity: number;
      quantityBand: QuantityBand;
      seasonFactorBps: number;
      daysOptions: DaysOption[];
      /** Null when no day option was requested. */
      selection: QuoteSelection | null;
    }
  | {
      status: "contact_required";
      reason: "quantity_exceeds_limit" | "region_not_served";
      ward: Ward;
      region: string;
      totalQuantity: number;
      quantityBand: QuantityBand | null;
      daysOptions: DaysOption[];
    };

export type QuoteError =
  | { code: "ward_unknown"; message: string }
  | { code: "variant_unpurchasable"; message: string; variantIds: number[] }
  | { code: "days_option_unavailable"; message: string };

export type QuoteOutcome = { ok: true; quote: QuoteResult } | { ok: false; error: QuoteError };

const BPS = 10_000n;

/** round(value / divisor) half up, for non-negative bigint values. */
function roundDiv(value: bigint, divisor: bigint) {
  return (value * 2n + divisor) / (2n * divisor);
}

/** `round_to_1000(ref × coefficient × season)` (half up), integer arithmetic on basis points. */
export function computeUnitPrice(referencePriceAmount: number, coefficientBps: number, seasonFactorBps: number) {
  const raw = BigInt(referencePriceAmount) * BigInt(coefficientBps) * BigInt(seasonFactorBps);
  // raw is in đồng × 10^8; divide by 10^8 and round to the nearest 1.000 ₫ in one step.
  return Number(roundDiv(raw, BPS * BPS * 1000n) * 1000n);
}

/** VAT percent from the variant vatRate; '0%', 'KCT' and null → 0. */
export function vatPercent(vatRate: string | null) {
  const match = vatRate?.match(/^(\d+)%$/);
  return match ? Number(match[1]) : 0;
}

export function computeVat(lineSubtotalAmount: number, vatRate: string | null) {
  return Number(roundDiv(BigInt(lineSubtotalAmount) * BigInt(vatPercent(vatRate)), 100n));
}

export function findQuantityBand(pricing: PricingTablePayload, totalQuantity: number) {
  const row = pricing.rows.find(
    (candidate) => candidate.qtyMin <= totalQuantity && (candidate.qtyMax === null || totalQuantity <= candidate.qtyMax),
  );
  return row ? ({ min: row.qtyMin, max: row.qtyMax } satisfies QuantityBand) : null;
}

function bandRows(pricing: PricingTablePayload, band: QuantityBand) {
  return pricing.rows
    .filter((row) => row.qtyMin === band.min && row.qtyMax === band.max)
    .sort((a, b) => a.daysMin - b.daysMin);
}

export function priceLines(
  lines: Array<QuoteLineInput & { referencePriceAmount: number }>,
  coefficientBps: number,
  seasonFactorBps: number,
): QuoteTotals {
  const quoted = lines.map((line) => {
    const unitPriceAmount = computeUnitPrice(line.referencePriceAmount, coefficientBps, seasonFactorBps);
    const lineSubtotalAmount = unitPriceAmount * line.quantity;
    return {
      variantId: line.variantId,
      quantity: line.quantity,
      referencePriceAmount: line.referencePriceAmount,
      unitPriceAmount,
      lineSubtotalAmount,
      vatRate: line.vatRate,
      vatAmount: computeVat(lineSubtotalAmount, line.vatRate),
    };
  });
  const subtotalAmount = quoted.reduce((sum, line) => sum + line.lineSubtotalAmount, 0);
  const vatAmount = quoted.reduce((sum, line) => sum + line.vatAmount, 0);
  return { lines: quoted, subtotalAmount, vatAmount, totalAmount: subtotalAmount + vatAmount };
}

/**
 * Checkout quote: the quantity band comes from the order's total quantity (all lines),
 * the region from the delivery ward, the coefficient from (band × day range × region).
 */
export function computeQuote(input: {
  pricing: PricingTablePayload;
  ward: Ward | null;
  lines: QuoteLineInput[];
  daysOptionKey?: string | null;
}): QuoteOutcome {
  const { pricing, ward } = input;
  if (!ward) {
    return {
      ok: false,
      error: { code: "ward_unknown", message: "Xã/phường giao hàng không còn trong danh mục. Vui lòng chọn lại địa chỉ." },
    };
  }

  const unpurchasable = input.lines.filter((line) => line.referencePriceAmount === null).map((line) => line.variantId);
  if (unpurchasable.length > 0) {
    return {
      ok: false,
      error: {
        code: "variant_unpurchasable",
        message: "Một số sản phẩm cần liên hệ để báo giá và không thể đặt trực tuyến.",
        variantIds: unpurchasable,
      },
    };
  }
  const lines = input.lines as Array<QuoteLineInput & { referencePriceAmount: number }>;

  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const region = ward.region;
  const band = findQuantityBand(pricing, totalQuantity);
  if (!band) {
    return {
      ok: true,
      quote: {
        status: "contact_required",
        reason: "quantity_exceeds_limit",
        ward,
        region,
        totalQuantity,
        quantityBand: null,
        daysOptions: [],
      },
    };
  }

  const rows = bandRows(pricing, band);
  const coefficientOf = (row: PricingTableRow) => row.coefficients[region] ?? 0;
  const daysOptions: DaysOption[] = rows.map((row) => {
    const coefficient = coefficientOf(row);
    return {
      key: daysOptionKey(row),
      daysMin: row.daysMin,
      daysMax: row.daysMax,
      available: coefficient > 0,
      totalAmount: coefficient > 0 ? priceLines(lines, coefficient, pricing.seasonFactorBps).totalAmount : null,
    };
  });

  if (!daysOptions.some((option) => option.available)) {
    return {
      ok: true,
      quote: {
        status: "contact_required",
        reason: "region_not_served",
        ward,
        region,
        totalQuantity,
        quantityBand: band,
        daysOptions,
      },
    };
  }

  let selection: QuoteSelection | null = null;
  if (input.daysOptionKey) {
    const row = rows.find((candidate) => daysOptionKey(candidate) === input.daysOptionKey);
    if (!row || coefficientOf(row) === 0) {
      return {
        ok: false,
        error: {
          code: "days_option_unavailable",
          message: "Thời gian sản xuất đã chọn không khả dụng cho đơn hàng này. Vui lòng chọn lại.",
        },
      };
    }
    const coefficientBps = coefficientOf(row);
    selection = {
      daysOptionKey: daysOptionKey(row),
      daysMin: row.daysMin,
      daysMax: row.daysMax,
      coefficientBps,
      ...priceLines(lines, coefficientBps, pricing.seasonFactorBps),
    };
  }

  return {
    ok: true,
    quote: {
      status: "ok",
      ward,
      region,
      totalQuantity,
      quantityBand: band,
      seasonFactorBps: pricing.seasonFactorBps,
      daysOptions,
      selection,
    },
  };
}
