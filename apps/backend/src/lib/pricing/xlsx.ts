import ExcelJS from "exceljs";
import { INSTRUCTIONS_SHEET_NAME, type CellValue, type SheetGrid } from "./sheet-grid";
import { PRICING_COLUMNS, regionColumnCode } from "./pricing-table";
import type { PricingTablePayload, WardZoningPayload } from "./types";
import { WARD_COLUMNS } from "./ward-zoning";

export const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function toCellValue(value: ExcelJS.CellValue): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value;
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return toCellValue(value.result as ExcelJS.CellValue);
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("error" in value) return String(value.error);
  }
  return String(value);
}

export class WorkbookReadError extends Error {}

/** Reads an uploaded .xlsx into library-agnostic sheet grids. */
export async function readWorkbook(buffer: ArrayBuffer | Uint8Array): Promise<SheetGrid[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as ArrayBuffer);
  } catch {
    throw new WorkbookReadError("File không phải định dạng .xlsx hợp lệ.");
  }
  return workbook.worksheets.map((worksheet) => {
    const rows: CellValue[][] = [];
    worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: CellValue[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cells[colNumber - 1] = toCellValue(cell.value);
      });
      rows[rowNumber - 1] = Array.from(cells, (cell) => cell ?? null);
    });
    return { name: worksheet.name, rows: Array.from(rows, (row) => row ?? []) };
  });
}

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };

function addInstructions(workbook: ExcelJS.Workbook, lines: string[]) {
  const sheet = workbook.addWorksheet(INSTRUCTIONS_SHEET_NAME);
  sheet.getColumn(1).width = 120;
  lines.forEach((line, index) => {
    const cell = sheet.getCell(index + 1, 1);
    cell.value = line;
    cell.alignment = { wrapText: true, vertical: "top" };
    if (index === 0) cell.font = { bold: true, size: 14 };
  });
}

const REGION_LABELS: Record<string, string> = {
  NOI_THANH: "Hệ số nội thành HN và HCM (%)",
  NGOAI_THANH: "Hệ số ngoại thành HN và HCM (%)",
  TINH_PHUC_VU: "Hệ số đi tỉnh có phục vụ (%)",
  TINH_CON_LAI: "Hệ số đi tỉnh còn lại (%)",
};

export const PRICING_SHEET_NAME = "Bảng giá";
export const WARD_SHEET_NAME = "Phân vùng xã";

export async function writePricingTemplate(payload: PricingTablePayload): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(PRICING_SHEET_NAME);

  sheet.getCell("A1").value = `Hệ số mùa vụ (%) [${PRICING_COLUMNS.seasonFactor}]`;
  sheet.getCell("A1").font = { bold: true };
  sheet.getCell("B1").value = payload.seasonFactorBps / 100;

  const headers = [
    `Số lượng từ [${PRICING_COLUMNS.qtyMin}]`,
    `Số lượng đến (trống = không giới hạn) [${PRICING_COLUMNS.qtyMax}]`,
    `Sản xuất từ (ngày) [${PRICING_COLUMNS.daysMin}]`,
    `Sản xuất đến (ngày, trống = trở lên) [${PRICING_COLUMNS.daysMax}]`,
    ...payload.regions.map(
      (region) => `${REGION_LABELS[region] ?? `Hệ số vùng ${region} (%)`} [${regionColumnCode(region)}]`,
    ),
  ];
  const headerRow = sheet.getRow(3);
  headers.forEach((header, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = header;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { wrapText: true, vertical: "middle" };
    sheet.getColumn(index + 1).width = index < 4 ? 18 : 24;
  });
  headerRow.height = 48;

  payload.rows.forEach((row, index) => {
    sheet.getRow(4 + index).values = [
      row.qtyMin,
      row.qtyMax ?? null,
      row.daysMin,
      row.daysMax ?? null,
      ...payload.regions.map((region) => (row.coefficients[region] ?? 0) / 100),
    ];
  });
  sheet.views = [{ state: "frozen", ySplit: 3 }];

  addInstructions(workbook, [
    "Hướng dẫn cập nhật Bảng giá",
    "1. Chỉ sửa sheet \"Bảng giá\". Sheet hướng dẫn này được bỏ qua khi upload.",
    "2. Mỗi tiêu đề cột kết thúc bằng mã máy trong ngoặc vuông. Có thể đổi phần nhãn phía trước hoặc đổi thứ tự cột, nhưng giữ nguyên mã trong ngoặc vuông ở cuối ô.",
    "3. Hệ số nhập dạng số phần trăm: 210 nghĩa là 210%. 0 nghĩa là không phục vụ. Tối đa 2 chữ số thập phân. Không nhập 2.1 hay \"210%\" dạng chữ.",
    "4. Ô hệ số mùa vụ nằm bên phải ô có mã SEASON_FACTOR, áp dụng cho toàn bảng.",
    "5. Nhóm số lượng (từ – đến) phải bắt đầu từ 1, liên tục, không chồng lấn. Để trống cột \"đến\" của nhóm cuối nếu không giới hạn; nếu có giới hạn, đơn vượt quá sẽ được yêu cầu liên hệ.",
    "6. Trong mỗi nhóm số lượng, khoảng ngày sản xuất bắt đầu từ 1, liên tục, và dòng cuối để trống cột \"đến\".",
    "7. Thêm vùng mới bằng cách thêm cột có mã REGION_ + mã vùng (ví dụ REGION_DA_NANG). Mã vùng chỉ gồm chữ in hoa, số và dấu gạch dưới.",
    "8. Giá bán = làm tròn đến 1.000 ₫ (giá tham chiếu × hệ số vùng × hệ số mùa vụ), chưa gồm VAT.",
  ]);

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function writeWardZoningTemplate(
  payload: WardZoningPayload,
  regionCodes: string[],
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(WARD_SHEET_NAME);

  const columns: Array<{ header: string; width: number; text?: boolean }> = [
    { header: `Mã xã [${WARD_COLUMNS.wardCode}]`, width: 12, text: true },
    { header: `Tên xã [${WARD_COLUMNS.wardName}]`, width: 32 },
    { header: `Cấp [${WARD_COLUMNS.wardLevel}]`, width: 12 },
    { header: `Mã tỉnh [${WARD_COLUMNS.provinceCode}]`, width: 12, text: true },
    { header: `Tỉnh / Thành phố [${WARD_COLUMNS.provinceName}]`, width: 28 },
    { header: `Vùng [${WARD_COLUMNS.region}]`, width: 18 },
  ];
  const headerRow = sheet.getRow(1);
  columns.forEach((column, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = column.header;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    sheet.getColumn(index + 1).width = column.width;
    if (column.text) sheet.getColumn(index + 1).numFmt = "@";
  });

  payload.wards.forEach((ward, index) => {
    sheet.getRow(2 + index).values = [
      ward.code,
      ward.name,
      ward.level,
      ward.provinceCode,
      ward.provinceName,
      ward.region,
    ];
  });

  const lastRow = Math.max(payload.wards.length + 1, 2) + 2000;
  if (regionCodes.length > 0) {
    const formula = `"${regionCodes.join(",")}"`;
    for (let rowNumber = 2; rowNumber <= lastRow; rowNumber += 1) {
      sheet.getCell(rowNumber, 6).dataValidation = {
        type: "list",
        allowBlank: false,
        formulae: [formula],
        showErrorMessage: true,
        errorTitle: "Mã vùng không hợp lệ",
        error: `Chọn một trong: ${regionCodes.join(", ")}`,
      };
    }
  }
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: "A1", to: "F1" };

  addInstructions(workbook, [
    "Hướng dẫn cập nhật Phân vùng xã",
    "1. Chỉ sửa sheet \"Phân vùng xã\". Sheet hướng dẫn này được bỏ qua khi upload.",
    "2. Mỗi tiêu đề cột kết thúc bằng mã máy trong ngoặc vuông. Có thể đổi nhãn hoặc thứ tự cột, nhưng giữ nguyên mã trong ngoặc vuông ở cuối ô.",
    "3. Mã xã (5 chữ số) và mã tỉnh (2 chữ số) là mã GSO theo danh mục sau sáp nhập. Nếu Excel làm mất số 0 đầu, hệ thống tự bổ sung.",
    "4. Mỗi xã chọn đúng một vùng ở cột Vùng. Danh sách vùng lấy từ Bảng giá đang áp dụng: " +
      (regionCodes.length > 0 ? regionCodes.join(", ") : "(chưa có)") +
      ".",
    "5. Mã xã không được trùng. Một mã tỉnh chỉ có một tên tỉnh.",
    "6. Xóa dòng để ngừng phục vụ một xã; khách đang chọn xã đó sẽ phải chọn lại địa chỉ.",
  ]);

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
