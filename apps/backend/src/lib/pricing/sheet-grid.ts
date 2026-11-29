import type { ConfigValidationError } from "./types";

// Library-agnostic view of a worksheet: rows[0] is Excel row 1, cells[0] is column A.
export type CellValue = string | number | boolean | Date | null;
export type SheetGrid = { name: string; rows: CellValue[][] };

/** Column code convention: any label followed by `[CODE]` at the end of the header cell. */
export const COLUMN_CODE_PATTERN = /\[([A-Z][A-Z0-9_]{1,40})\]\s*$/;

export function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value).replace(/\s+/g, " ").trim();
}

export function isBlankCell(value: CellValue | undefined) {
  return cellText(value) === "";
}

export function readColumnCode(value: CellValue | undefined): string | null {
  if (typeof value !== "string") return null;
  return cellText(value).match(COLUMN_CODE_PATTERN)?.[1] ?? null;
}

export function columnLetter(index: number) {
  let letter = "";
  let n = index + 1;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export type HeaderRow = {
  /** 0-based index into SheetGrid.rows. */
  rowIndex: number;
  /** Column code → 0-based column index. */
  columns: Map<string, number>;
};

/**
 * The header row is the first row (top-down) containing at least one column code
 * that is not in `ignoreCodes` (e.g. the SEASON_FACTOR label sits above the table).
 */
export function findHeaderRow(sheet: SheetGrid, ignoreCodes: string[] = []) {
  for (let rowIndex = 0; rowIndex < sheet.rows.length; rowIndex += 1) {
    const row = sheet.rows[rowIndex] ?? [];
    const codes = row.map(readColumnCode);
    if (codes.some((code) => code && !ignoreCodes.includes(code))) {
      return { rowIndex, codes };
    }
  }
  return null;
}

export type HeaderSpec = {
  required: string[];
  /** Extra codes accepted besides the required ones (e.g. REGION_<CODE>). */
  isAllowed?: (code: string) => boolean;
  ignoreCodes?: string[];
};

export function readHeader(
  sheet: SheetGrid,
  spec: HeaderSpec,
): { ok: true; header: HeaderRow } | { ok: false; errors: ConfigValidationError[] } {
  const found = findHeaderRow(sheet, spec.ignoreCodes);
  if (!found) {
    return {
      ok: false,
      errors: [
        {
          sheet: sheet.name,
          row: null,
          column: null,
          code: "header_missing",
          message: "Không tìm thấy dòng tiêu đề có mã cột dạng [MA_COT].",
        },
      ],
    };
  }

  const errors: ConfigValidationError[] = [];
  const columns = new Map<string, number>();
  const excelRow = found.rowIndex + 1;

  found.codes.forEach((code, colIndex) => {
    if (!code || spec.ignoreCodes?.includes(code)) return;
    if (columns.has(code)) {
      errors.push({
        sheet: sheet.name,
        row: excelRow,
        column: code,
        code: "column_duplicate",
        message: `Mã cột [${code}] xuất hiện nhiều lần (cột ${columnLetter(columns.get(code)!)} và ${columnLetter(colIndex)}).`,
      });
      return;
    }
    if (!spec.required.includes(code) && !spec.isAllowed?.(code)) {
      errors.push({
        sheet: sheet.name,
        row: excelRow,
        column: code,
        code: "column_unknown",
        message: `Mã cột [${code}] không được hỗ trợ.`,
      });
      return;
    }
    columns.set(code, colIndex);
  });

  for (const code of spec.required) {
    if (!columns.has(code) && !errors.some((error) => error.column === code)) {
      errors.push({
        sheet: sheet.name,
        row: excelRow,
        column: code,
        code: "column_missing",
        message: `Thiếu cột bắt buộc [${code}].`,
      });
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, header: { rowIndex: found.rowIndex, columns } };
}

/** Finds the single cell labelled `[code]` above `beforeRowIndex`; returns the value to its right. */
export function findLabelledValue(sheet: SheetGrid, code: string, beforeRowIndex: number) {
  for (let rowIndex = 0; rowIndex < Math.min(beforeRowIndex, sheet.rows.length); rowIndex += 1) {
    const row = sheet.rows[rowIndex] ?? [];
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      if (readColumnCode(row[colIndex]) === code) {
        return { found: true as const, row: rowIndex + 1, value: row[colIndex + 1] ?? null };
      }
    }
  }
  return { found: false as const };
}

/** Data rows after the header, skipping rows that are blank in every listed column. */
export function dataRows(sheet: SheetGrid, header: HeaderRow) {
  const columnIndexes = [...header.columns.values()];
  const rows: Array<{ excelRow: number; get: (code: string) => CellValue }> = [];
  for (let rowIndex = header.rowIndex + 1; rowIndex < sheet.rows.length; rowIndex += 1) {
    const row = sheet.rows[rowIndex] ?? [];
    if (columnIndexes.every((colIndex) => isBlankCell(row[colIndex]))) continue;
    rows.push({
      excelRow: rowIndex + 1,
      get: (code) => {
        const colIndex = header.columns.get(code);
        return colIndex === undefined ? null : (row[colIndex] ?? null);
      },
    });
  }
  return rows;
}

/** Picks the first sheet that has a column-code header, ignoring the instructions sheet. */
export function pickDataSheet(sheets: SheetGrid[], ignoreCodes: string[] = []) {
  return (
    sheets.find(
      (sheet) => sheet.name !== INSTRUCTIONS_SHEET_NAME && findHeaderRow(sheet, ignoreCodes) !== null,
    ) ?? null
  );
}

export const INSTRUCTIONS_SHEET_NAME = "Hướng dẫn";
