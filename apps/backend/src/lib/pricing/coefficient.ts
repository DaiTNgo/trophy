import type { CellValue } from "./sheet-grid";
import { cellText } from "./sheet-grid";

export type CoefficientParse =
  | { ok: true; bps: number }
  | { ok: false; code: string; message: string };

/**
 * Coefficient cells are plain numbers in percent (`210` = 210%, `0` = not served),
 * non-negative, at most 2 decimals. Values in (0, 10) are rejected as likely ratios
 * (`2.1` instead of `210`). Text cells are rejected. Stored as basis points (`210` → 21000).
 */
export function parsePercentCell(value: CellValue | undefined): CoefficientParse {
  if (value === null || value === undefined || cellText(value) === "") {
    return { ok: false, code: "coefficient_missing", message: "Ô hệ số đang trống." };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      ok: false,
      code: "coefficient_not_number",
      message: `Giá trị "${cellText(value)}" không phải số. Nhập số phần trăm, ví dụ 210 cho 210%.`,
    };
  }
  if (value < 0) {
    return { ok: false, code: "coefficient_negative", message: `Hệ số ${value} không được âm.` };
  }
  const scaled = value * 100;
  const bps = Math.round(scaled);
  if (Math.abs(scaled - bps) > 1e-6) {
    return {
      ok: false,
      code: "coefficient_precision",
      message: `Hệ số ${value} có quá 2 chữ số thập phân.`,
    };
  }
  if (value > 0 && value < 10) {
    return {
      ok: false,
      code: "coefficient_suspicious_ratio",
      message: `Hệ số ${value} quá nhỏ; nhập theo phần trăm, có thể bạn muốn nhập ${formatPercentNumber(value * 100)}.`,
    };
  }
  return { ok: true, bps };
}

function formatPercentNumber(value: number) {
  return String(Math.round(value * 100) / 100);
}

/** Positive integer bound cell (QTY_*, DAYS_*). Blank → null when `allowBlank`. */
export function parseBoundCell(
  value: CellValue | undefined,
  allowBlank: boolean,
): { ok: true; value: number | null } | { ok: false; code: string; message: string } {
  const text = cellText(value);
  if (text === "") {
    return allowBlank
      ? { ok: true, value: null }
      : { ok: false, code: "bound_missing", message: "Ô giới hạn đang trống." };
  }
  const numeric = typeof value === "number" ? value : /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(numeric) || numeric < 1) {
    return {
      ok: false,
      code: "bound_invalid",
      message: `Giá trị "${text}" phải là số nguyên dương.`,
    };
  }
  return { ok: true, value: numeric };
}
