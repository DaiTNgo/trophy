// Thuế GTGT options, mirroring the MISA CRM product form. null means "- Không chọn -".
export const VAT_RATES = ["0%", "5%", "8%", "10%", "KCT"] as const;

export type VatRate = (typeof VAT_RATES)[number];

export const NO_VAT_RATE_VALUE = "none";

export const toVatRateSelectValue = (rate: VatRate | null | undefined) => rate ?? NO_VAT_RATE_VALUE;

export const fromVatRateSelectValue = (value: string): VatRate | null =>
  (VAT_RATES as readonly string[]).includes(value) ? (value as VatRate) : null;

export const normalizeVatRate = (value: unknown): VatRate | null =>
  typeof value === "string" ? fromVatRateSelectValue(value) : null;
