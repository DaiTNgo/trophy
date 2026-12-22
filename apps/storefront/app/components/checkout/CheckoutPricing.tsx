import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Headset } from "lucide-react";
import {
  fetchCheckoutProvinces,
  fetchCheckoutWards,
  type CheckoutDaysOption,
  type CheckoutProvince,
  type CheckoutQuote,
  type CheckoutWard,
} from "../../lib/api";
import { cn, formatCurrency } from "../../lib/utils";
import { Label } from "../ui/label";
import { Combobox } from "../ui/combobox";

export type DeliveryAddressValue = {
  provinceCode: string;
  provinceName: string;
  wardCode: string;
  wardName: string;
};

export const EMPTY_DELIVERY_ADDRESS: DeliveryAddressValue = {
  provinceCode: "",
  provinceName: "",
  wardCode: "",
  wardName: "",
};

/** Province → ward selects sourced from the active ward zoning. */
export function DeliveryAddressFields({
  value,
  onChange,
}: {
  value: DeliveryAddressValue;
  onChange: (value: DeliveryAddressValue) => void;
}) {
  const { t } = useTranslation("checkout");
  const [provinces, setProvinces] = useState<CheckoutProvince[]>([]);
  const [wards, setWards] = useState<CheckoutWard[]>([]);
  const [loadingWards, setLoadingWards] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchCheckoutProvinces()
      .then((data) => !cancelled && setProvinces(data))
      .catch((error) => !cancelled && setLoadError(error instanceof Error ? error.message : ""));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!value.provinceCode) {
      setWards([]);
      return;
    }
    let cancelled = false;
    setLoadingWards(true);
    fetchCheckoutWards(value.provinceCode)
      .then((data) => !cancelled && setWards(data))
      .catch((error) => !cancelled && setLoadError(error instanceof Error ? error.message : ""))
      .finally(() => !cancelled && setLoadingWards(false));
    return () => {
      cancelled = true;
    };
  }, [value.provinceCode]);

  const provinceOptions = useMemo(
    () => provinces.map((province) => ({ value: province.code, label: province.name })),
    [provinces],
  );
  const wardOptions = useMemo(
    () => wards.map((ward) => ({ value: ward.code, label: ward.name })),
    [wards],
  );

  return (
    <>
      <div>
        <Label htmlFor="checkout-province" className="mb-2 text-label-md text-on-surface-variant">
          {t("address.province_label")}
        </Label>
        <Combobox
          id="checkout-province"
          value={value.provinceCode}
          options={provinceOptions}
          onChange={(code) => {
            const province = provinces.find((item) => item.code === code);
            // Changing province always clears the ward.
            onChange({
              provinceCode: province?.code ?? "",
              provinceName: province?.name ?? "",
              wardCode: "",
              wardName: "",
            });
          }}
          placeholder={t("address.province_placeholder")}
          searchPlaceholder={t("address.province_search")}
          emptyText={t("address.no_results")}
        />
      </div>

      <div>
        <Label htmlFor="checkout-ward" className="mb-2 text-label-md text-on-surface-variant">
          {t("address.ward_label")}
        </Label>
        <Combobox
          id="checkout-ward"
          value={value.wardCode}
          options={wardOptions}
          onChange={(code) => {
            const ward = wards.find((item) => item.code === code);
            onChange({ ...value, wardCode: ward?.code ?? "", wardName: ward?.name ?? "" });
          }}
          disabled={!value.provinceCode || loadingWards}
          placeholder={
            loadingWards
              ? t("address.ward_loading")
              : value.provinceCode
                ? t("address.ward_placeholder")
                : t("address.ward_select_province_first")
          }
          searchPlaceholder={t("address.ward_search")}
          emptyText={t("address.no_results")}
        />
      </div>
      {loadError ? <p className="text-body-sm text-error md:col-span-2">{loadError}</p> : null}
    </>
  );
}

export function useDaysOptionLabel() {
  const { t } = useTranslation("checkout");
  return (option: Pick<CheckoutDaysOption, "daysMin" | "daysMax">) =>
    option.daysMax === null
      ? t("production_time.days_from", { min: option.daysMin })
      : t("production_time.days_range", { min: option.daysMin, max: option.daysMax });
}

/** Required production time choice; options with coefficient 0 are disabled. */
export function ProductionTimeSection({
  quote,
  loading,
  value,
  onChange,
  notice,
}: {
  quote: CheckoutQuote | null;
  loading: boolean;
  value: string;
  onChange: (key: string) => void;
  notice: string;
}) {
  const { t } = useTranslation("checkout");
  const labelOf = useDaysOptionLabel();
  const options = quote?.status === "ok" ? quote.daysOptions : [];

  return (
    <section>
      <h2 className="mb-2 font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong">
        {t("production_time.title")}
      </h2>
      <p className="mb-6 text-body-sm text-on-surface-variant">{t("production_time.hint")}</p>
      {notice ? (
        <p
          role="status"
          className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-body-sm text-amber-900"
        >
          {notice}
        </p>
      ) : null}
      {options.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">
          {loading ? t("summary.quote_loading") : t("production_time.select_address_first")}
        </p>
      ) : (
        <div
          role="radiogroup"
          aria-label={t("production_time.title")}
          className="grid gap-3 sm:grid-cols-3"
        >
          {options.map((option) => {
            const selected = option.key === value;
            return (
              <label
                key={option.key}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border-2 bg-white p-4 transition-colors",
                  selected
                    ? "border-action-positive"
                    : "border-outline-variant hover:border-primary",
                )}
              >
                <input
                  type="radio"
                  name="daysOptionKey"
                  value={option.key}
                  checked={selected}
                  required
                  onChange={() => onChange(option.key)}
                  className="sr-only"
                />
                <span className="font-semibold text-on-surface">{labelOf(option)}</span>
                <span className="text-body-sm text-on-surface-variant">
                  {formatCurrency(option.totalAmount)}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}

export type ContactRequiredReason =
  | "quantity_exceeds_limit"
  | "region_not_served"
  | "variant_unpurchasable"
  | "pricing_unavailable";

/** Blocks ordering and points the shopper to the hotline / prefilled contact form. */
export function ContactRequiredNotice({
  reason,
  maxQuantity,
  contactHref,
}: {
  reason: ContactRequiredReason;
  maxQuantity: number | null;
  contactHref: string;
}) {
  const { t } = useTranslation("checkout");
  return (
    <div
      role="alert"
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 px-5 py-4 text-body-sm text-amber-950"
    >
      <p className="font-medium">{t(`contact.${reason}`, { max: maxQuantity ?? 100 })}</p>
      <p className="flex items-center gap-2">
        <Headset className="h-4 w-4" />
        {t("contact.hotline")}
      </p>
      <Link
        to={contactHref}
        className="inline-flex items-center rounded-md bg-brand-strong px-4 py-2 font-semibold uppercase tracking-wider text-white hover:bg-brand-strong/90"
      >
        {t("contact.cta")}
      </Link>
    </div>
  );
}
