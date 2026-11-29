import { ChevronDown, ChevronUp, ShoppingCart } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CartLine } from "../../lib/cart";
import { getLocalized } from "../../lib/translation";
import { formatCurrency } from "../../lib/utils";
export type CheckoutLocale = "vi" | "en";

export type CheckoutItem = {
  line: CartLine;
  valid: boolean;
  /** Unit price from the server-side quote; null until a quote with a production time exists. */
  unitPriceAmount: number | null;
  title: string;
  variantTitle: string;
  thumbnail: string | null;
  customization?: {
    enabled: boolean;
    formFields: Array<{
      id: string;
      label: string;
    }>;
  } | null;
};

function OrderSummaryItem({
  item,
  locale,
}: {
  item: CheckoutItem;
  locale: CheckoutLocale;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="relative h-16 w-16 flex-shrink-0 rounded-lg border border-outline-variant bg-white">
        {item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt={getLocalized(item.title, locale)}
            className="h-full w-full rounded-lg object-contain p-1"
          />
        ) : null}
        <span className="absolute -right-2 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-text-base text-[11px] font-medium text-white">
          {item.line.quantity}
        </span>
      </div>
      <div className="min-w-0 flex-grow pt-0.5">
        <div className="flex items-start justify-between gap-4">
          <h4 className="text-[14px] font-semibold uppercase leading-tight tracking-[0.06em] text-brand-strong">
            {getLocalized(item.title, locale)}
          </h4>
          {item.unitPriceAmount !== null ? (
            <p className="whitespace-nowrap font-heading text-[20px] uppercase leading-none text-text-base">
              {formatCurrency(item.unitPriceAmount * item.line.quantity)}
            </p>
          ) : null}
        </div>
        <div className="mt-1 flex flex-col gap-0.5 text-[13px] text-text-muted">
          {item.variantTitle && item.variantTitle !== "Default Title" ? (
            <p>{item.variantTitle}</p>
          ) : null}
          {item.line.customizationSummary?.map((entry, index) => {
            const liveField = item.customization?.formFields?.find(
              (f) => f.id === entry.fieldId,
            );
            const label = liveField?.label || getLocalized(entry.label, locale);
            return (
              <p key={index}>
                {label ? `${label}: ` : ""}
                {entry.valueSummary}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export type CheckoutTotals = {
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
};

function OrderTotals({
  itemCount,
  totals,
  loading,
}: {
  itemCount: number;
  totals: CheckoutTotals | null;
  loading: boolean;
}) {
  const { t } = useTranslation("checkout");
  if (!totals) {
    return (
      <p className="text-[14px] text-text-muted">
        {loading ? t("summary.quote_loading") : t("summary.price_pending")}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[14px]">
        <span className="text-text-base">{t("summary.subtotal", { count: itemCount })}</span>
        <span className="font-medium text-text-base">
          {formatCurrency(totals.subtotalAmount)}
        </span>
      </div>
      <div className="flex items-center justify-between text-[14px]">
        <span className="text-text-base">{t("summary.vat")}</span>
        <span className="font-medium text-text-base">{formatCurrency(totals.vatAmount)}</span>
      </div>
      <div className="flex items-center justify-between pt-2">
        <span className="font-heading text-[28px] uppercase leading-none tracking-[0.03em] text-brand-strong">
          {t("summary.total")}
        </span>
        <span className="font-heading text-[28px] uppercase leading-none tracking-[0.03em] text-text-base">
          <span className="mr-2 text-sm font-normal text-text-muted">VND</span>
          {formatCurrency(totals.totalAmount)}
        </span>
      </div>
    </div>
  );
}

const totalQuantity = (items: CheckoutItem[]) => items.reduce((sum, item) => sum + item.line.quantity, 0);

function SummaryItems({
  items,
  locale,
}: {
  items: CheckoutItem[];
  locale: CheckoutLocale;
}) {
  return (
    <div className="space-y-6">
      {items.map((item) => (
        <OrderSummaryItem key={item.line.id} item={item} locale={locale} />
      ))}
    </div>
  );
}

export function MobileOrderSummary({
  isOpen,
  onToggle,
  items,
  totals,
  loading,
  locale,
}: {
  isOpen: boolean;
  onToggle: () => void;
  items: CheckoutItem[];
  totals: CheckoutTotals | null;
  loading: boolean;
  locale: CheckoutLocale;
}) {
  const { t } = useTranslation("checkout");
  return (
    <div className="border-y-2 border-primary/20 bg-[#F5F5F5] px-4 py-4 sm:px-6 lg:hidden">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between text-primary"
      >
        <span className="flex items-center gap-2 font-medium">
          <ShoppingCart className="text-xl" />
          {isOpen ? t("summary.hide") : t("summary.show")}
          {isOpen ? (
            <ChevronUp className="text-xl" />
          ) : (
            <ChevronDown className="text-xl" />
          )}
        </span>
        {totals ? (
          <span className="font-heading text-[24px] uppercase leading-none tracking-[0.02em] text-text-base">
            {formatCurrency(totals.totalAmount)}
          </span>
        ) : null}
      </button>
      <div className={`mt-6 space-y-6 ${isOpen ? "block" : "hidden"}`}>
        <SummaryItems items={items} locale={locale} />
        <div className="border-t border-[#DEDEDE] pt-4">
          <OrderTotals itemCount={totalQuantity(items)} totals={totals} loading={loading} />
        </div>
      </div>
    </div>
  );
}

export function DesktopOrderSummary({
  items,
  totals,
  loading,
  locale,
}: {
  items: CheckoutItem[];
  totals: CheckoutTotals | null;
  loading: boolean;
  locale: CheckoutLocale;
}) {
  return (
    <div className="hidden bg-[#F5F5F5] lg:block lg:border-l lg:border-[#DEDEDE]">
      <div className="sticky top-20 flex max-h-[calc(100vh-5rem)] w-full max-w-[520px] flex-col px-12 py-16 xl:px-16">
        <div className="-ml-4 -mr-4 -mt-4 flex-1 overflow-y-auto pb-4 pl-4 pr-4 pt-4">
          <SummaryItems items={items} locale={locale} />
        </div>
        <div className="mt-6 flex-none border-t border-[#DEDEDE] pt-6">
          <OrderTotals itemCount={totalQuantity(items)} totals={totals} loading={loading} />
        </div>
      </div>
    </div>
  );
}
