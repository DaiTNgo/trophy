// Normalized pricing configuration payloads (stored as pricing_config_versions.payload_json).

export const PRICING_CONFIG_KINDS = ["pricing_table", "ward_zoning"] as const;
export type PricingConfigKind = (typeof PRICING_CONFIG_KINDS)[number];

export const PRICING_CONFIG_STATUSES = ["pending", "active", "superseded", "rejected"] as const;
export type PricingConfigStatus = (typeof PRICING_CONFIG_STATUSES)[number];

/** One row of the pricing table: a (quantity band × day range) with a coefficient per region. */
export type PricingTableRow = {
  qtyMin: number;
  /** Inclusive upper bound; null = unbounded. */
  qtyMax: number | null;
  daysMin: number;
  /** Inclusive upper bound; null = open-ended ("from daysMin days"). */
  daysMax: number | null;
  /** Region code → coefficient in basis points (21000 = 210%, 0 = not served). */
  coefficients: Record<string, number>;
};

export type PricingTablePayload = {
  /** Season factor in basis points (10000 = 100%). */
  seasonFactorBps: number;
  /** Region codes in file column order (from `REGION_<CODE>` headers). */
  regions: string[];
  rows: PricingTableRow[];
};

export type Ward = {
  /** GSO ward code, 5 digits. */
  code: string;
  name: string;
  level: string;
  /** GSO province code, 2 digits. */
  provinceCode: string;
  provinceName: string;
  region: string;
};

export type WardZoningPayload = {
  wards: Ward[];
};

export type PricingConfigPayload = PricingTablePayload | WardZoningPayload;

/** A single validation problem in an uploaded workbook. Rows are 1-based Excel row numbers. */
export type ConfigValidationError = {
  sheet: string | null;
  row: number | null;
  column: string | null;
  code: string;
  message: string;
};

export type ParseResult<T> =
  | { ok: true; payload: T }
  | { ok: false; errors: ConfigValidationError[] };
