import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/order-confirmation";
import { CheckCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getLocale } from "../i18n.server";
import Container from "../components/container";
import { formatCurrency } from "../lib/utils";
import { getLocalized } from "../lib/translation";

const ORDER_SUMMARY_STORAGE_KEY = "trophy-order-confirmation";

type StoredConfirmation = {
  orderNumber: string;
  status: string;
  totalAmount: number;
  currencyCode: string;
  itemCount: number;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  addressLine1: string;
  addressCity: string;
  addressProvince: string;
  items: Array<{
    title: string;
    variantTitle: string;
    quantity: number;
    lineSubtotalAmount: number;
    thumbnail: string | null;
    customizationSummary: Array<{ fieldId: string; label: string; valueSummary: string }>;
  }>;
};

export async function loader({ context }: Route.LoaderArgs) {
  return { locale: getLocale(context) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const isEn = loaderData?.locale === "en";
  return [
    { title: isEn ? "Thank you - PHÙNG THỊ" : "Cảm ơn bạn - PHÙNG THỊ" },
    {
      name: "description",
      content: isEn
        ? "Order confirmation at Phùng Thị"
        : "Xác nhận đơn hàng thành công tại Phùng Thị",
    },
  ];
}

export default function OrderConfirmation() {
  const [searchParams] = useSearchParams();
  const { t, i18n } = useTranslation("checkout");
  const locale = i18n.language === "en" ? "en" : "vi";
  const orderNumber = searchParams.get("orderNumber") ?? "";
  const [summary, setSummary] = useState<StoredConfirmation | null>(null);

  useEffect(() => {
    const raw = window.sessionStorage.getItem(ORDER_SUMMARY_STORAGE_KEY);
    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as StoredConfirmation;
      if (parsed.orderNumber === orderNumber) {
        setSummary(parsed);
      }
    } catch {
      setSummary(null);
    }
  }, [orderNumber]);

  const createdAt = useMemo(() => {
    if (!summary) {
      return null;
    }

    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(summary.createdAt));
  }, [locale, summary]);

  return (
    <div className="min-h-screen bg-background text-on-background">
      <main>
        <Container className="max-w-container-max py-12 md:px-margin-desktop">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
            <section className="rounded-[28px] border border-outline bg-white px-8 py-12">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-container/15">
                <CheckCircle className="text-headline-lg text-primary" fill="currentColor" />
              </div>
              <h1 className="mt-8 text-headline-lg uppercase text-primary">
                {t("confirmation.title")}
              </h1>
              <p className="mt-4 max-w-2xl text-body-lg text-on-surface-variant">
                {t("confirmation.body")}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/products"
                  className="rounded-full bg-primary px-6 py-3 text-body-sm font-semibold uppercase tracking-wide text-white"
                >
                  {t("confirmation.continue_shopping")}
                </Link>
                <Link
                  to={`/order-lookup${orderNumber ? `?orderNumber=${encodeURIComponent(orderNumber)}` : ""}`}
                  className="rounded-full border border-primary px-6 py-3 text-body-sm font-semibold uppercase tracking-wide text-primary"
                >
                  {t("confirmation.lookup")}
                </Link>
              </div>
            </section>

            <aside className="rounded-[28px] border border-outline bg-white p-8 shadow-sm">
              <h2 className="border-b border-outline pb-4 text-title-lg text-on-surface">
                {t("confirmation.details")}
              </h2>
              {summary ? (
                <div className="mt-6 space-y-6">
                  <div className="grid grid-cols-2 gap-4 text-body-sm">
                    <div>
                      <p className="uppercase tracking-wide text-on-surface-variant">
                        {t("confirmation.order_number")}
                      </p>
                      <p className="mt-1 font-semibold text-on-surface">{summary.orderNumber}</p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wide text-on-surface-variant">
                        {t("confirmation.created_at")}
                      </p>
                      <p className="mt-1 font-semibold text-on-surface">{createdAt}</p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wide text-on-surface-variant">
                        {t("confirmation.status")}
                      </p>
                      <p className="mt-1 font-semibold capitalize text-on-surface">
                        {summary.status}
                      </p>
                    </div>
                    <div>
                      <p className="uppercase tracking-wide text-on-surface-variant">
                        {t("confirmation.total")}
                      </p>
                      <p className="mt-1 font-semibold text-primary">
                        {formatCurrency(summary.totalAmount)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 border-t border-outline pt-6">
                    {summary.items.map((item, index) => (
                      <div
                        key={`${getLocalized(item.title, locale)}-${index}`}
                        className="flex gap-4"
                      >
                        <div className="h-16 w-16 overflow-hidden rounded-xl bg-surface-container-low">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt={getLocalized(item.title, locale)}
                              className="h-full w-full object-contain"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-on-surface">
                            {getLocalized(item.title, locale)}
                          </p>
                          <p className="text-body-sm text-on-surface-variant">
                            {item.variantTitle}
                          </p>
                          <p className="text-body-sm text-on-surface-variant">
                            {t("confirmation.quantity", { count: item.quantity })}
                          </p>
                        </div>
                        <div className="text-right font-semibold text-on-surface">
                          {formatCurrency(item.lineSubtotalAmount)}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-outline pt-6 text-body-sm text-on-surface-variant">
                    <p className="font-semibold text-on-surface">{summary.customerName}</p>
                    <p>{summary.customerPhone}</p>
                    {summary.customerEmail ? <p>{summary.customerEmail}</p> : null}
                    <p className="mt-3">{summary.addressLine1}</p>
                    <p>
                      {summary.addressCity}
                      {summary.addressProvince ? `, ${summary.addressProvince}` : ""}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-6 space-y-4 text-body-sm text-on-surface-variant">
                  <p>
                    {t("confirmation.order_number_line")}{" "}
                    <span className="font-semibold text-on-surface">
                      {orderNumber || t("confirmation.none")}
                    </span>
                  </p>
                  <p>{t("confirmation.waiting")}</p>
                  <Link
                    to={`/order-lookup${orderNumber ? `?orderNumber=${encodeURIComponent(orderNumber)}` : ""}`}
                    className="inline-flex rounded-full border border-primary px-5 py-3 text-label-md font-semibold uppercase tracking-wide text-primary"
                  >
                    {t("confirmation.lookup_again")}
                  </Link>
                </div>
              )}
            </aside>
          </div>
        </Container>
      </main>
    </div>
  );
}
