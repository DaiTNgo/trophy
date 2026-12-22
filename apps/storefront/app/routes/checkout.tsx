import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { ShoppingBag } from "lucide-react";
import { getLocale } from "../i18n.server";
import type { Route } from "./+types/checkout";
import {
  createStorefrontOrder,
  fetchStorefrontPaymentInstructions,
  retryStorefrontPaymentInstructions,
  resolveStorefrontCartLines,
  type CheckoutDaysOption,
  type CheckoutQuote,
  type StorefrontPaymentInstructionsResponse,
  type StorefrontResolvedCartLine,
  StorefrontOrderError,
} from "../lib/api";
import { useCart } from "../hooks/use-cart";
import { useCheckoutQuote } from "../hooks/use-checkout-quote";
import type { CartLine } from "../lib/cart";
import { getLocalized } from "../lib/translation";
import {
  EMPTY_DELIVERY_ADDRESS,
  useDaysOptionLabel,
  type ContactRequiredReason,
  type DeliveryAddressValue,
} from "../components/checkout/CheckoutPricing";
import { Button } from "../components/ui/button";
import { Container } from "../components/container";
import { CheckoutForm } from "../components/checkout/CheckoutForm";
import { PaymentInstructions } from "../components/checkout/PaymentInstructions";
import type { CheckoutItem, CheckoutLocale } from "../components/checkout/OrderSummary";

export async function loader({ context }: Route.LoaderArgs) {
  return { locale: getLocale(context) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const isEn = loaderData?.locale === "en";
  return [
    {
      title: isEn
        ? "Checkout | Phùng Thị - Crafting Glory"
        : "Thanh Toán | Phùng Thị - Chế Tác Vinh Quang",
    },
    {
      name: "description",
      content: isEn
        ? "Check out your order at Phùng Thị"
        : "Thanh toán đơn hàng của bạn tại Phùng Thị",
    },
  ];
}

function getFormString(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

function getVatDetails(formData: FormData) {
  const vat = {
    name: getFormString(formData, "vat.name"),
    taxId: getFormString(formData, "vat.taxId"),
    email: getFormString(formData, "vat.email"),
    address: getFormString(formData, "vat.address"),
  };

  return Object.values(vat).some(Boolean) ? vat : undefined;
}

function buildCheckoutItems(
  lines: CartLine[],
  resolved: StorefrontResolvedCartLine[],
  quote: CheckoutQuote | null,
  locale: CheckoutLocale,
): CheckoutItem[] {
  return lines.map((line, index) => {
    const resolvedLine = resolved[index];
    return {
      line,
      valid: resolvedLine?.valid ?? true,
      // Quote lines follow the order of the submitted cart lines.
      unitPriceAmount: quote?.selection?.lines[index]?.unitPriceAmount ?? null,
      title:
        getLocalized(resolvedLine?.product?.title, locale) ||
        getLocalized(line.display.productTitle, locale),
      variantTitle:
        getLocalized(resolvedLine?.product?.variantTitle, locale) || line.display.variantTitle,
      thumbnail: resolvedLine?.product?.thumbnail ?? line.display.thumbnail,
      customization: resolvedLine?.product?.customization ?? null,
    };
  });
}

function CheckoutHeader({ showCartLink = true }: { showCartLink?: boolean }) {
  const { t } = useTranslation("checkout");
  return (
    <header className="sticky top-0 z-20 w-full border-b border-[#DEDEDE] bg-white">
      <Container className="flex h-20 items-center justify-between">
        <div className="flex-1" />
        <div className="flex flex-1 justify-center">
          <Link to="/">
            <img alt={t("header.logo_alt")} className="h-20 object-contain" src="/logo.png" />
          </Link>
        </div>
        <div className="flex flex-1 justify-end">
          {showCartLink ? (
            <Link
              to="/cart"
              aria-label={t("header.cart")}
              title={t("header.cart")}
              className="flex items-center text-primary transition-opacity hover:opacity-70"
            >
              <ShoppingBag className="h-7 w-7" strokeWidth={1.75} />
            </Link>
          ) : null}
        </div>
      </Container>
    </header>
  );
}

function EmptyCheckoutState() {
  const { t } = useTranslation("checkout");
  return (
    <div className="flex min-h-screen flex-col bg-white text-on-background">
      <CheckoutHeader showCartLink={false} />
      <main className="flex-grow py-12">
        <Container>
          <div className="rounded-2xl border border-[#DEDEDE] bg-white px-8 py-16 text-center">
            <h1 className="font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong">
              {t("empty.title")}
            </h1>
            <p className="mt-3 text-on-surface-variant">{t("empty.description")}</p>
            <Button
              asChild
              className="mt-6 rounded-full bg-action-support px-6 py-6 font-semibold uppercase tracking-[0.12em] hover:bg-action-support-hover"
            >
              <Link to="/products">{t("empty.browse")}</Link>
            </Button>
          </div>
        </Container>
      </main>
    </div>
  );
}

export default function Checkout() {
  const { lines, isReady, clearCart } = useCart();
  const [searchParams] = useSearchParams();
  const { t, i18n } = useTranslation("checkout");
  // Follow the site language (i18n cookie) so product titles and UI text agree.
  const locale: CheckoutLocale = i18n.language === "en" ? "en" : "vi";
  const paymentOrderNumber = searchParams.get("order");
  const paymentAccessToken = searchParams.get("access");
  const navigate = useNavigate();
  const [resolved, setResolved] = useState<StorefrontResolvedCartLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // One key per checkout attempt: retrying after a timeout replays the same order instead of creating a duplicate.
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());
  const [error, setError] = useState("");
  const [vatChecked, setVatChecked] = useState(false);
  const [vatErrors, setVatErrors] = useState<
    Partial<Record<"name" | "taxId" | "email" | "address", string>>
  >({});
  const [showMobileSummary, setShowMobileSummary] = useState(false);
  const [paymentInstructions, setPaymentInstructions] =
    useState<StorefrontPaymentInstructionsResponse | null>(null);
  const [paymentInstructionsLoading, setPaymentInstructionsLoading] = useState(false);
  const [paymentInstructionsRetrying, setPaymentInstructionsRetrying] = useState(false);
  const [paymentInstructionsError, setPaymentInstructionsError] = useState("");
  const [agreementChecked, setAgreementChecked] = useState(false);
  const daysLabel = useDaysOptionLabel();
  const [address, setAddress] = useState<DeliveryAddressValue>(EMPTY_DELIVERY_ADDRESS);
  const [daysOptionKey, setDaysOptionKey] = useState("");
  const [daysOptionNotice, setDaysOptionNotice] = useState("");

  const quoteItems = useMemo(
    () => lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
    [lines],
  );
  const handleOptionReset = useCallback(
    (option: CheckoutDaysOption | null, quote: CheckoutQuote) => {
      setDaysOptionKey(option?.key ?? "");
      const band = quote.quantityBand;
      setDaysOptionNotice(
        option && band
          ? t("production_time.reset", {
              band: band.max === null ? `${band.min}+` : `${band.min}–${band.max}`,
              label: daysLabel(option),
            })
          : "",
      );
    },
    [daysLabel, t],
  );
  const quoteState = useCheckoutQuote({
    items: isReady ? quoteItems : [],
    wardCode: address.wardCode,
    daysOptionKey,
    onOptionReset: handleOptionReset,
  });
  // While re-quoting, the hook keeps the previous quote; only trust it for the ward still selected.
  const quote =
    quoteState.quote && quoteState.quote.ward.code === address.wardCode ? quoteState.quote : null;

  // A ward removed by a new zoning version: ask the shopper to choose the address again.
  useEffect(() => {
    if (quoteState.error?.code === "ward_unknown") {
      setAddress((current) => ({ ...current, wardCode: "", wardName: "" }));
      setError(t("errors.ward_unknown"));
    }
  }, [quoteState.error?.code, t]);

  useEffect(() => {
    if (!paymentOrderNumber || !paymentAccessToken) return;
    let cancelled = false;
    setPaymentInstructionsLoading(true);
    fetchStorefrontPaymentInstructions({
      orderNumber: paymentOrderNumber,
      accessToken: paymentAccessToken,
    })
      .then((response) => {
        if (!cancelled) {
          setPaymentInstructions(response);
          setPaymentInstructionsError("");
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          setPaymentInstructionsError(
            reason instanceof Error ? reason.message : t("errors.payment_instructions"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPaymentInstructionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [paymentAccessToken, paymentOrderNumber]);

  async function retryPaymentInstructions() {
    if (!paymentOrderNumber || !paymentAccessToken) return;
    setPaymentInstructionsRetrying(true);
    try {
      setPaymentInstructions(
        await retryStorefrontPaymentInstructions({
          orderNumber: paymentOrderNumber,
          accessToken: paymentAccessToken,
        }),
      );
      setPaymentInstructionsError("");
    } catch (reason) {
      setPaymentInstructionsError(
        reason instanceof Error ? reason.message : t("errors.payment_instructions"),
      );
    } finally {
      setPaymentInstructionsRetrying(false);
    }
  }

  useEffect(() => {
    if (!isReady || lines.length === 0) {
      setResolved([]);
      return;
    }
    let cancelled = false;
    resolveStorefrontCartLines({
      locale,
      items: lines.map(({ productId, variantId }) => ({
        productId,
        variantId,
      })),
    })
      .then((response) => {
        if (!cancelled) {
          setResolved(response.items);
          setError("");
        }
      })
      .catch((reason) => {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : t("errors.cart_reload"));
      });
    return () => {
      cancelled = true;
    };
  }, [isReady, lines, locale]);

  const checkoutItems = useMemo(
    () => buildCheckoutItems(lines, resolved, quote, locale),
    [lines, resolved, quote, locale],
  );
  const selection = quote?.status === "ok" ? quote.selection : null;
  const totals = selection
    ? {
        subtotalAmount: selection.subtotalAmount,
        vatAmount: selection.vatAmount,
        totalAmount: selection.totalAmount,
      }
    : null;
  const hasInvalidLines = checkoutItems.some((item) => !item.valid);
  // A cart line that lost its reference price needs a quote request regardless of the address.
  const contactRequired: ContactRequiredReason | null = resolved.some(
    (line) => line.reason === "contact_price",
  )
    ? "variant_unpurchasable"
    : quote?.status === "contact_required" && quote.reason
      ? quote.reason
      : quoteState.error?.code === "variant_unpurchasable" ||
          quoteState.error?.code === "pricing_unavailable"
        ? quoteState.error.code
        : null;
  const quoteErrorMessage =
    quoteState.error && !contactRequired && quoteState.error.code !== "ward_unknown"
      ? quoteState.error.code === "product_unavailable"
        ? t("errors.product_unavailable")
        : quoteState.error.message || t("errors.quote_failed")
      : "";
  const pricingRevealed =
    !contactRequired && quote?.status === "ok" && quoteState.status !== "error";
  const pricingStatus: "idle" | "loading" | "error" =
    quoteState.status === "error" && quoteState.error?.code !== "ward_unknown"
      ? "error"
      : address.wardCode && !quote
        ? "loading"
        : "idle";
  const contactHref = useMemo(() => {
    const message = [
      t("contact.message_intro"),
      ...checkoutItems.map((item) => {
        const variant =
          item.variantTitle && item.variantTitle !== "Default Title"
            ? ` (${item.variantTitle})`
            : "";
        const sku = item.line.display.sku ? ` [${item.line.display.sku}]` : "";
        return `- ${item.title}${variant}${sku} × ${item.line.quantity}`;
      }),
      address.wardName
        ? t("contact.message_delivery", { address: `${address.wardName}, ${address.provinceName}` })
        : address.provinceName
          ? t("contact.message_delivery", { address: address.provinceName })
          : "",
    ]
      .filter(Boolean)
      .join("\n");
    return `/contact?message=${encodeURIComponent(message)}`;
  }, [address.provinceName, address.wardName, checkoutItems, t]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hasInvalidLines || lines.length === 0 || submitting || contactRequired) return;
    if (!selection) {
      setError(t("production_time.required"));
      return;
    }
    if (!agreementChecked) {
      setError(t("errors.agreement_required"));
      return;
    }
    const formData = new FormData(event.currentTarget);
    const vat = getVatDetails(formData);
    const line1 = getFormString(formData, "shipping.primaryAddress.line1");

    setVatErrors({});
    setSubmitting(true);
    setError("");
    try {
      const response = await createStorefrontOrder(
        {
          locale,
          customer: {
            name: getFormString(formData, "customer.name"),
            phone: getFormString(formData, "customer.phone"),
            email: getFormString(formData, "customer.email") || undefined,
          },
          shipping: {
            primaryAddress: {
              line1,
              wardCode: address.wardCode,
            },
            shipToDifferentAddress: false,
          },
          daysOptionKey: selection.daysOptionKey,
          expectedTotalAmount: selection.totalAmount,
          payment: {
            method: "bank_transfer",
          },
          notes: getFormString(formData, "notes") || undefined,
          vatRequested: vatChecked,
          vat,
          items: lines.map((line) => ({
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            customization: line.customizationValues
              ? { values: line.customizationValues }
              : undefined,
          })),
        },
        idempotencyKeyRef.current,
      );
      clearCart();
      const paymentSearch = new URLSearchParams({
        order: response.order.orderNumber,
        access: response.order.checkoutAccessToken,
      });
      navigate(`/checkout?${paymentSearch}`, { replace: true });
    } catch (reason) {
      if (
        reason instanceof StorefrontOrderError &&
        reason.code === "quote_changed" &&
        reason.quote
      ) {
        // Pricing config changed between quote and submit: show the new total and let the shopper confirm.
        quoteState.setQuote(reason.quote);
        setError(t("errors.quote_changed"));
        return;
      }
      if (reason instanceof StorefrontOrderError && reason.code === "ward_unknown") {
        setAddress((current) => ({ ...current, wardCode: "", wardName: "" }));
        setError(t("errors.ward_unknown"));
        return;
      }
      if (
        reason instanceof StorefrontOrderError &&
        (reason.code === "days_option_unavailable" ||
          reason.code === "region_not_served" ||
          reason.code === "quantity_exceeds_limit")
      ) {
        quoteState.reload();
        setError(reason.message);
        return;
      }
      if (reason instanceof StorefrontOrderError && reason.field?.startsWith("vat.")) {
        const field = reason.field.slice(4) as "name" | "taxId" | "email" | "address";
        setVatErrors({ [field]: reason.message });
        const input = event.currentTarget.elements.namedItem(reason.field);
        if (input instanceof HTMLInputElement) input.focus();
        return;
      }
      setError(reason instanceof Error ? reason.message : t("errors.create_order"));
    } finally {
      setSubmitting(false);
    }
  }

  if (paymentOrderNumber && paymentAccessToken) {
    if (paymentInstructions) {
      return (
        <div className="flex min-h-screen flex-col bg-white text-on-background">
          <CheckoutHeader showCartLink={false} />
          <PaymentInstructions
            instructions={paymentInstructions}
            accessToken={paymentAccessToken}
            onRetry={() => void retryPaymentInstructions()}
            retrying={paymentInstructionsRetrying}
            retryError={paymentInstructionsError}
          />
        </div>
      );
    }
    return (
      <div className="flex min-h-screen flex-col bg-white text-on-background">
        <CheckoutHeader showCartLink={false} />
        <main className="flex-grow py-12">
          <Container>{paymentInstructionsError || t("payment.loading")}</Container>
        </main>
      </div>
    );
  }

  if (isReady && lines.length === 0) return <EmptyCheckoutState />;
  return (
    <div className="flex min-h-screen flex-col bg-white text-on-background">
      <CheckoutHeader />
      <div className="relative flex w-full flex-grow flex-col">
        <CheckoutForm
          error={error}
          onSubmit={handleSubmit}
          checkoutItems={checkoutItems}
          totals={totals}
          quote={quote}
          quoteLoading={quoteState.status === "loading"}
          address={address}
          onAddressChange={(next) => {
            setAddress(next);
            setDaysOptionNotice("");
            setError("");
          }}
          daysOptionKey={daysOptionKey}
          onDaysOptionChange={(key) => {
            setDaysOptionKey(key);
            setDaysOptionNotice("");
          }}
          daysOptionNotice={daysOptionNotice}
          contactRequired={contactRequired}
          contactHref={contactHref}
          pricingRevealed={pricingRevealed}
          pricingStatus={pricingStatus}
          quoteError={quoteErrorMessage}
          onRetryQuote={quoteState.reload}
          locale={locale}
          showMobileSummary={showMobileSummary}
          onToggleMobileSummary={() => setShowMobileSummary((current) => !current)}
          paymentMethod="bank_transfer"
          onPaymentMethodChange={() => {}}
          vatChecked={vatChecked}
          onVatCheckedChange={(checked) => {
            setVatChecked(checked);
            if (!checked) setVatErrors({});
          }}
          vatErrors={vatErrors}
          onVatFieldChange={(field) => setVatErrors((current) => ({ ...current, [field]: "" }))}
          agreementChecked={agreementChecked}
          onAgreementCheckedChange={setAgreementChecked}
          submitting={submitting}
          hasInvalidLines={hasInvalidLines}
        />
      </div>
    </div>
  );
}
