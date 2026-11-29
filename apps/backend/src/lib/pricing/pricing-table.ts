import { parseBoundCell, parsePercentCell } from "./coefficient";
import {
  dataRows,
  findLabelledValue,
  pickDataSheet,
  readHeader,
  type SheetGrid,
} from "./sheet-grid";
import type {
  ConfigValidationError,
  ParseResult,
  PricingTablePayload,
  PricingTableRow,
} from "./types";

export const PRICING_COLUMNS = {
  qtyMin: "QTY_MIN",
  qtyMax: "QTY_MAX",
  daysMin: "DAYS_MIN",
  daysMax: "DAYS_MAX",
  seasonFactor: "SEASON_FACTOR",
  regionPrefix: "REGION_",
} as const;

const REQUIRED_COLUMNS = [
  PRICING_COLUMNS.qtyMin,
  PRICING_COLUMNS.qtyMax,
  PRICING_COLUMNS.daysMin,
  PRICING_COLUMNS.daysMax,
];

const isRegionColumn = (code: string) =>
  code.startsWith(PRICING_COLUMNS.regionPrefix) && code.length > PRICING_COLUMNS.regionPrefix.length;

export const regionColumnCode = (region: string) => `${PRICING_COLUMNS.regionPrefix}${region}`;

type SourcedRow = PricingTableRow & { excelRow: number };

export function parsePricingTable(sheets: SheetGrid[]): ParseResult<PricingTablePayload> {
  const sheet = pickDataSheet(sheets, [PRICING_COLUMNS.seasonFactor]);
  if (!sheet) {
    return {
      ok: false,
      errors: [
        {
          sheet: null,
          row: null,
          column: null,
          code: "header_missing",
          message: "Không tìm thấy sheet Bảng giá có dòng tiêu đề mã cột.",
        },
      ],
    };
  }

  const headerResult = readHeader(sheet, {
    required: REQUIRED_COLUMNS,
    isAllowed: isRegionColumn,
    ignoreCodes: [PRICING_COLUMNS.seasonFactor],
  });
  if (!headerResult.ok) return headerResult;
  const { header } = headerResult;

  const errors: ConfigValidationError[] = [];
  const push = (row: number | null, column: string | null, code: string, message: string) =>
    errors.push({ sheet: sheet.name, row, column, code, message });

  const regions = [...header.columns.keys()]
    .filter(isRegionColumn)
    .sort((a, b) => header.columns.get(a)! - header.columns.get(b)!)
    .map((code) => code.slice(PRICING_COLUMNS.regionPrefix.length));
  if (regions.length === 0) {
    push(header.rowIndex + 1, null, "region_columns_missing", "Cần ít nhất một cột vùng [REGION_<MA_VUNG>].");
  }

  let seasonFactorBps = 0;
  const season = findLabelledValue(sheet, PRICING_COLUMNS.seasonFactor, header.rowIndex);
  if (!season.found || season.value === null || String(season.value).trim() === "") {
    push(
      season.found ? season.row : null,
      PRICING_COLUMNS.seasonFactor,
      "season_factor_missing",
      "Thiếu ô hệ số mùa vụ: cần một ô có nhãn [SEASON_FACTOR] phía trên bảng và giá trị ở ô bên phải.",
    );
  } else {
    const parsed = parsePercentCell(season.value);
    if (!parsed.ok) {
      push(season.row, PRICING_COLUMNS.seasonFactor, parsed.code, `Hệ số mùa vụ: ${parsed.message}`);
    } else if (parsed.bps === 0) {
      push(season.row, PRICING_COLUMNS.seasonFactor, "season_factor_zero", "Hệ số mùa vụ phải lớn hơn 0.");
    } else {
      seasonFactorBps = parsed.bps;
    }
  }

  const rows: SourcedRow[] = [];
  for (const dataRow of dataRows(sheet, header)) {
    const rowErrorsBefore = errors.length;
    const bound = (code: string, allowBlank: boolean) => {
      const parsed = parseBoundCell(dataRow.get(code), allowBlank);
      if (!parsed.ok) {
        push(dataRow.excelRow, code, parsed.code, `[${code}] ${parsed.message}`);
        return null;
      }
      return parsed.value;
    };
    const qtyMin = bound(PRICING_COLUMNS.qtyMin, false);
    const qtyMax = bound(PRICING_COLUMNS.qtyMax, true);
    const daysMin = bound(PRICING_COLUMNS.daysMin, false);
    const daysMax = bound(PRICING_COLUMNS.daysMax, true);

    if (qtyMin !== null && qtyMax !== null && qtyMax < qtyMin) {
      push(dataRow.excelRow, PRICING_COLUMNS.qtyMax, "qty_range_invalid", `Số lượng tối đa ${qtyMax} nhỏ hơn tối thiểu ${qtyMin}.`);
    }
    if (daysMin !== null && daysMax !== null && daysMax < daysMin) {
      push(dataRow.excelRow, PRICING_COLUMNS.daysMax, "days_range_invalid", `Số ngày tối đa ${daysMax} nhỏ hơn tối thiểu ${daysMin}.`);
    }

    const coefficients: Record<string, number> = {};
    for (const region of regions) {
      const column = regionColumnCode(region);
      const parsed = parsePercentCell(dataRow.get(column));
      if (!parsed.ok) {
        push(dataRow.excelRow, column, parsed.code, parsed.message);
      } else {
        coefficients[region] = parsed.bps;
      }
    }

    if (errors.length === rowErrorsBefore && qtyMin !== null && daysMin !== null) {
      rows.push({ excelRow: dataRow.excelRow, qtyMin, qtyMax, daysMin, daysMax, coefficients });
    }
  }

  if (rows.length === 0 && errors.length === 0) {
    push(header.rowIndex + 1, null, "rows_missing", "Bảng giá chưa có dòng dữ liệu nào.");
  }

  if (errors.length === 0) {
    validateRanges(rows, (row, column, code, message) => push(row, column, code, message));
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    payload: {
      seasonFactorBps,
      regions,
      rows: rows.map(({ excelRow: _excelRow, ...row }) => row),
    },
  };
}

type Push = (row: number | null, column: string | null, code: string, message: string) => void;

const fmtMax = (value: number | null) => (value === null ? "∞" : String(value));

function validateRanges(rows: SourcedRow[], push: Push) {
  const bands = new Map<string, SourcedRow[]>();
  for (const row of rows) {
    const key = `${row.qtyMin}-${row.qtyMax ?? "inf"}`;
    bands.set(key, [...(bands.get(key) ?? []), row]);
  }
  const orderedBands = [...bands.values()].sort(
    (a, b) => a[0]!.qtyMin - b[0]!.qtyMin || (a[0]!.qtyMax ?? Infinity) - (b[0]!.qtyMax ?? Infinity),
  );

  orderedBands.forEach((bandRows, index) => {
    const band = bandRows[0]!;
    if (index === 0 && band.qtyMin !== 1) {
      push(band.excelRow, PRICING_COLUMNS.qtyMin, "qty_band_not_starting_at_1", `Nhóm số lượng đầu tiên phải bắt đầu từ 1 (đang là ${band.qtyMin}).`);
    }
    const previous = orderedBands[index - 1]?.[0];
    if (previous) {
      const label = `${previous.qtyMin}–${fmtMax(previous.qtyMax)} (dòng ${previous.excelRow}) và ${band.qtyMin}–${fmtMax(band.qtyMax)} (dòng ${band.excelRow})`;
      if (previous.qtyMax === null || band.qtyMin <= previous.qtyMax) {
        push(band.excelRow, PRICING_COLUMNS.qtyMin, "qty_band_overlap", `Nhóm số lượng chồng lấn: ${label}.`);
      } else if (band.qtyMin > previous.qtyMax + 1) {
        push(band.excelRow, PRICING_COLUMNS.qtyMin, "qty_band_gap", `Nhóm số lượng bị hở: ${label}.`);
      }
    }

    const days = [...bandRows].sort((a, b) => a.daysMin - b.daysMin);
    days.forEach((row, dayIndex) => {
      if (dayIndex === 0 && row.daysMin !== 1) {
        push(row.excelRow, PRICING_COLUMNS.daysMin, "days_range_not_starting_at_1", `Khoảng ngày đầu tiên của nhóm ${band.qtyMin}–${fmtMax(band.qtyMax)} phải bắt đầu từ 1.`);
      }
      const prev = days[dayIndex - 1];
      if (prev) {
        const label = `${prev.daysMin}–${fmtMax(prev.daysMax)} (dòng ${prev.excelRow}) và ${row.daysMin}–${fmtMax(row.daysMax)} (dòng ${row.excelRow})`;
        if (prev.daysMax === null || row.daysMin <= prev.daysMax) {
          push(row.excelRow, PRICING_COLUMNS.daysMin, "days_range_overlap", `Khoảng ngày chồng lấn: ${label}.`);
        } else if (row.daysMin > prev.daysMax + 1) {
          push(row.excelRow, PRICING_COLUMNS.daysMin, "days_range_gap", `Khoảng ngày bị hở: ${label}.`);
        }
      }
      if (dayIndex === days.length - 1 && row.daysMax !== null) {
        push(row.excelRow, PRICING_COLUMNS.daysMax, "days_range_not_open_ended", `Khoảng ngày cuối của nhóm ${band.qtyMin}–${fmtMax(band.qtyMax)} phải để trống [DAYS_MAX] (không giới hạn).`);
      }
    });
  });
}

/** Stable key for a day range option: `"<daysMin>-<daysMax|inf>"`. */
export const daysOptionKey = (row: { daysMin: number; daysMax: number | null }) =>
  `${row.daysMin}-${row.daysMax ?? "inf"}`;

export const pricingRowKey = (row: PricingTableRow) =>
  `${row.qtyMin}-${row.qtyMax ?? "inf"}|${daysOptionKey(row)}`;
