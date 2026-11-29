import { Select } from "@medusajs/ui";
import {
  NO_VAT_RATE_VALUE,
  VAT_RATES,
  fromVatRateSelectValue,
  toVatRateSelectValue,
  type VatRate,
} from "../lib/vat-rate";

type VatRateSelectProps = {
  value: VatRate | null | undefined;
  onChange: (value: VatRate | null) => void;
  size?: "small" | "base";
  className?: string;
};

export function VatRateSelect({ value, onChange, size = "base", className }: VatRateSelectProps) {
  return (
    <Select
      size={size}
      value={toVatRateSelectValue(value)}
      onValueChange={(next) => onChange(fromVatRateSelectValue(next))}
    >
      <Select.Trigger className={className}>
        <Select.Value placeholder="- Không chọn -" />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value={NO_VAT_RATE_VALUE}>- Không chọn -</Select.Item>
        {VAT_RATES.map((rate) => (
          <Select.Item key={rate} value={rate}>
            {rate}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
}
