import { cellText, dataRows, pickDataSheet, readHeader, type CellValue, type SheetGrid } from "./sheet-grid";
import type { ConfigValidationError, ParseResult, Ward, WardZoningPayload } from "./types";

export const WARD_COLUMNS = {
  wardCode: "WARD_CODE",
  wardName: "WARD_NAME",
  wardLevel: "WARD_LEVEL",
  provinceCode: "PROVINCE_CODE",
  provinceName: "PROVINCE_NAME",
  region: "REGION",
} as const;

const REQUIRED_COLUMNS = Object.values(WARD_COLUMNS);
const REGION_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/** Left-pads numeric codes that Excel turned into numbers (`4` → `00004`). */
export function normalizeNumericCode(value: CellValue | undefined, length: number) {
  const text = typeof value === "number" && Number.isInteger(value) ? String(value) : cellText(value);
  if (!/^\d+$/.test(text) || text.length > length) return null;
  return text.padStart(length, "0");
}

/** Trims and collapses internal whitespace/line breaks (`Phường \nHoàn Kiếm` → `Phường Hoàn Kiếm`). */
export const normalizeName = (value: CellValue | undefined) => cellText(value);

export function parseWardZoning(sheets: SheetGrid[]): ParseResult<WardZoningPayload> {
  const sheet = pickDataSheet(sheets);
  if (!sheet) {
    return {
      ok: false,
      errors: [
        {
          sheet: null,
          row: null,
          column: null,
          code: "header_missing",
          message: "Không tìm thấy sheet Phân vùng xã có dòng tiêu đề mã cột.",
        },
      ],
    };
  }

  const headerResult = readHeader(sheet, { required: REQUIRED_COLUMNS });
  if (!headerResult.ok) return headerResult;
  const { header } = headerResult;

  const errors: ConfigValidationError[] = [];
  const push = (row: number, column: string | null, code: string, message: string) =>
    errors.push({ sheet: sheet.name, row, column, code, message });

  const wards: Array<Ward & { excelRow: number }> = [];
  const byCode = new Map<string, number[]>();
  for (const dataRow of dataRows(sheet, header)) {
    const before = errors.length;
    const code = normalizeNumericCode(dataRow.get(WARD_COLUMNS.wardCode), 5);
    if (code) byCode.set(code, [...(byCode.get(code) ?? []), dataRow.excelRow]);
    if (!code) {
      push(dataRow.excelRow, WARD_COLUMNS.wardCode, "ward_code_invalid", `Mã xã "${cellText(dataRow.get(WARD_COLUMNS.wardCode))}" phải gồm tối đa 5 chữ số.`);
    }
    const provinceCode = normalizeNumericCode(dataRow.get(WARD_COLUMNS.provinceCode), 2);
    if (!provinceCode) {
      push(dataRow.excelRow, WARD_COLUMNS.provinceCode, "province_code_invalid", `Mã tỉnh "${cellText(dataRow.get(WARD_COLUMNS.provinceCode))}" phải gồm tối đa 2 chữ số.`);
    }
    const required = (column: string, label: string) => {
      const value = normalizeName(dataRow.get(column));
      if (!value) push(dataRow.excelRow, column, `${column.toLowerCase()}_missing`, `Thiếu ${label}.`);
      return value;
    };
    const name = required(WARD_COLUMNS.wardName, "tên xã");
    const level = required(WARD_COLUMNS.wardLevel, "cấp xã");
    const provinceName = required(WARD_COLUMNS.provinceName, "tên tỉnh");
    const region = cellText(dataRow.get(WARD_COLUMNS.region)).toUpperCase();
    if (!region) {
      push(dataRow.excelRow, WARD_COLUMNS.region, "region_missing", "Xã chưa được gán vùng [REGION].");
    } else if (!REGION_CODE_PATTERN.test(region)) {
      push(dataRow.excelRow, WARD_COLUMNS.region, "region_invalid", `Mã vùng "${region}" không hợp lệ (chỉ gồm A–Z, 0–9, _).`);
    }

    if (errors.length === before && code && provinceCode) {
      wards.push({ excelRow: dataRow.excelRow, code, name, level, provinceCode, provinceName, region });
    }
  }

  const provinceNames = new Map<string, { name: string; row: number }>();
  for (const ward of wards) {
    const knownProvince = provinceNames.get(ward.provinceCode);
    if (!knownProvince) {
      provinceNames.set(ward.provinceCode, { name: ward.provinceName, row: ward.excelRow });
    } else if (knownProvince.name !== ward.provinceName) {
      push(
        ward.excelRow,
        WARD_COLUMNS.provinceName,
        "province_name_mismatch",
        `Mã tỉnh ${ward.provinceCode} có tên "${ward.provinceName}" khác với "${knownProvince.name}" ở dòng ${knownProvince.row}.`,
      );
    }
  }
  for (const [code, rows] of byCode) {
    if (rows.length > 1) {
      for (const row of rows) {
        push(row, WARD_COLUMNS.wardCode, "ward_code_duplicate", `Mã xã ${code} bị trùng ở các dòng ${rows.join(", ")}.`);
      }
    }
  }

  if (wards.length === 0 && errors.length === 0) {
    push(header.rowIndex + 1, null, "rows_missing", "File chưa có dòng xã nào.");
  }

  if (errors.length > 0) {
    errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
    return { ok: false, errors };
  }

  return {
    ok: true,
    payload: { wards: wards.map(({ excelRow: _excelRow, ...ward }) => ward) },
  };
}
