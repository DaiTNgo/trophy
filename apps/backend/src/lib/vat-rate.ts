// Thuế GTGT options, mirroring the MISA CRM product form. null means "- Không chọn -".
export const VAT_RATES = ['0%', '5%', '8%', '10%', 'KCT'] as const

export type VatRate = (typeof VAT_RATES)[number]
