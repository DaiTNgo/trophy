import { regionColumnCode } from "./pricing-table";
import type { ConfigValidationError, PricingTablePayload, Ward, WardZoningPayload } from "./types";
import { WARD_COLUMNS } from "./ward-zoning";

function wardsByRegion(zoning: WardZoningPayload) {
  const groups = new Map<string, Ward[]>();
  for (const ward of zoning.wards) {
    groups.set(ward.region, [...(groups.get(ward.region) ?? []), ward]);
  }
  return groups;
}

const SAMPLE_SIZE = 10;

/** Ward zoning may only use region codes defined by the (active) pricing table. */
export function checkZoningAgainstPricing(
  zoning: WardZoningPayload,
  pricing: PricingTablePayload,
): ConfigValidationError[] {
  const known = new Set(pricing.regions);
  const errors: ConfigValidationError[] = [];
  for (const [region, wards] of wardsByRegion(zoning)) {
    if (known.has(region)) continue;
    const sample = wards
      .slice(0, SAMPLE_SIZE)
      .map((ward) => `${ward.code} ${ward.name}`)
      .join("; ");
    errors.push({
      sheet: null,
      row: null,
      column: WARD_COLUMNS.region,
      code: "region_unknown",
      message: `Vùng ${region} (${wards.length} xã: ${sample}${wards.length > SAMPLE_SIZE ? "; …" : ""}) không có cột [${regionColumnCode(region)}] trong Bảng giá đang áp dụng.`,
    });
  }
  return errors;
}

/** A pricing table must keep every region code used by the (active) ward zoning. */
export function checkPricingAgainstZoning(
  pricing: PricingTablePayload,
  zoning: WardZoningPayload,
): ConfigValidationError[] {
  const kept = new Set(pricing.regions);
  const errors: ConfigValidationError[] = [];
  for (const [region, wards] of wardsByRegion(zoning)) {
    if (kept.has(region)) continue;
    errors.push({
      sheet: null,
      row: null,
      column: regionColumnCode(region),
      code: "region_in_use",
      message: `Không thể bỏ vùng ${region}: ${wards.length} xã trong Phân vùng xã đang áp dụng dùng vùng này.`,
    });
  }
  return errors;
}
