import { pricingRowKey } from "./pricing-table";
import type { PricingTablePayload, PricingTableRow, Ward, WardZoningPayload } from "./types";

export type PricingRowChange = {
  key: string;
  qtyMin: number;
  qtyMax: number | null;
  daysMin: number;
  daysMax: number | null;
  changes: Array<{ region: string; fromBps: number | null; toBps: number | null }>;
};

export type PricingTableDiff = {
  kind: "pricing_table";
  isEmpty: boolean;
  seasonFactor: { fromBps: number | null; toBps: number } | null;
  regionsAdded: string[];
  regionsRemoved: string[];
  rowsAdded: PricingTableRow[];
  rowsRemoved: PricingTableRow[];
  rowsChanged: PricingRowChange[];
};

export function diffPricingTable(
  active: PricingTablePayload | null,
  next: PricingTablePayload,
): PricingTableDiff {
  const fromRegions = new Set(active?.regions ?? []);
  const toRegions = new Set(next.regions);
  const fromRows = new Map((active?.rows ?? []).map((row) => [pricingRowKey(row), row]));
  const toRows = new Map(next.rows.map((row) => [pricingRowKey(row), row]));

  const rowsChanged: PricingRowChange[] = [];
  for (const [key, row] of toRows) {
    const previous = fromRows.get(key);
    if (!previous) continue;
    const regions = new Set([...Object.keys(previous.coefficients), ...Object.keys(row.coefficients)]);
    const changes = [...regions]
      .map((region) => ({
        region,
        fromBps: previous.coefficients[region] ?? null,
        toBps: row.coefficients[region] ?? null,
      }))
      .filter((change) => change.fromBps !== change.toBps);
    if (changes.length > 0) {
      rowsChanged.push({
        key,
        qtyMin: row.qtyMin,
        qtyMax: row.qtyMax,
        daysMin: row.daysMin,
        daysMax: row.daysMax,
        changes,
      });
    }
  }

  const seasonFactor =
    active?.seasonFactorBps === next.seasonFactorBps
      ? null
      : { fromBps: active?.seasonFactorBps ?? null, toBps: next.seasonFactorBps };
  const regionsAdded = next.regions.filter((region) => !fromRegions.has(region));
  const regionsRemoved = (active?.regions ?? []).filter((region) => !toRegions.has(region));
  const rowsAdded = next.rows.filter((row) => !fromRows.has(pricingRowKey(row)));
  const rowsRemoved = (active?.rows ?? []).filter((row) => !toRows.has(pricingRowKey(row)));

  return {
    kind: "pricing_table",
    isEmpty:
      seasonFactor === null &&
      regionsAdded.length === 0 &&
      regionsRemoved.length === 0 &&
      rowsAdded.length === 0 &&
      rowsRemoved.length === 0 &&
      rowsChanged.length === 0,
    seasonFactor,
    regionsAdded,
    regionsRemoved,
    rowsAdded,
    rowsRemoved,
    rowsChanged,
  };
}

export type WardChange = {
  code: string;
  name: string;
  provinceName: string;
  fromRegion: string;
  toRegion: string;
};

export type WardZoningDiff = {
  kind: "ward_zoning";
  isEmpty: boolean;
  addedCount: number;
  removedCount: number;
  regionChangedCount: number;
  renamedCount: number;
  added: Ward[];
  removed: Ward[];
  regionChanged: WardChange[];
  renamed: Array<{ code: string; from: Ward; to: Ward }>;
};

const sameWardIdentity = (a: Ward, b: Ward) =>
  a.name === b.name &&
  a.level === b.level &&
  a.provinceCode === b.provinceCode &&
  a.provinceName === b.provinceName;

export function diffWardZoning(active: WardZoningPayload | null, next: WardZoningPayload): WardZoningDiff {
  const fromWards = new Map((active?.wards ?? []).map((ward) => [ward.code, ward]));
  const toCodes = new Set(next.wards.map((ward) => ward.code));

  const added: Ward[] = [];
  const regionChanged: WardChange[] = [];
  const renamed: WardZoningDiff["renamed"] = [];
  for (const ward of next.wards) {
    const previous = fromWards.get(ward.code);
    if (!previous) {
      added.push(ward);
      continue;
    }
    if (previous.region !== ward.region) {
      regionChanged.push({
        code: ward.code,
        name: ward.name,
        provinceName: ward.provinceName,
        fromRegion: previous.region,
        toRegion: ward.region,
      });
    }
    if (!sameWardIdentity(previous, ward)) {
      renamed.push({ code: ward.code, from: previous, to: ward });
    }
  }
  const removed = (active?.wards ?? []).filter((ward) => !toCodes.has(ward.code));

  return {
    kind: "ward_zoning",
    isEmpty: added.length === 0 && removed.length === 0 && regionChanged.length === 0 && renamed.length === 0,
    addedCount: added.length,
    removedCount: removed.length,
    regionChangedCount: regionChanged.length,
    renamedCount: renamed.length,
    added,
    removed,
    regionChanged,
    renamed,
  };
}

export type PricingConfigDiff = PricingTableDiff | WardZoningDiff;
