import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Container } from "../container";
import {
  DesktopOrderSummary,
  MobileOrderSummary,
  type CheckoutItem,
  type CheckoutLocale,
  type CheckoutTotals,
} from "./OrderSummary";
import {
  ContactRequiredNotice,
  DeliveryAddressFields,
  ProductionTimeSection,
  type ContactRequiredReason,
  type DeliveryAddressValue,
} from "./CheckoutPricing";
import type { CheckoutQuote } from "../../lib/api";

function ErrorAlert({ error, className = "" }: { error: string; className?: string }) {
  return error ? (
    <Container className={className}>
      <div className="rounded-lg border border-error/20 bg-error-container px-4 py-3 text-body-sm text-error">
        {error}
      </div>
    </Container>
  ) : null;
}

function CustomerInformationSection({
  address,
  onAddressChange,
}: {
  address: DeliveryAddressValue;
  onAddressChange: (value: DeliveryAddressValue) => void;
}) {
  const { t } = useTranslation("checkout");
  return (
    <section>
      <h2 className="mb-6 font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong lg:mb-8">
        {t("customer.title")}
      </h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-6">
        <div className="md:col-span-2">
          <Label className="mb-2 text-label-md text-on-surface-variant">
            {t("customer.name_label")}
          </Label>
          <Input
            name="customer.name"
            required
            placeholder={t("customer.name_placeholder")}
            type="text"
            className="border-text-base disabled:border-border-subtle bg-white py-6 text-body-md focus-visible:border-primary focus-visible:ring-primary"
          />
        </div>
        <div>
          <Label className="mb-2 text-label-md text-on-surface-variant">
            {t("customer.phone_label")}
          </Label>
          <Input
            name="customer.phone"
            required
            placeholder={t("customer.phone_placeholder")}
            type="tel"
            className="border-text-base disabled:border-border-subtle bg-white py-6 text-body-md focus-visible:border-primary focus-visible:ring-primary"
          />
        </div>
        <div>
          <Label className="mb-2 text-label-md text-on-surface-variant">
            {t("customer.email_label")}
          </Label>
          <Input
            name="customer.email"
            placeholder={t("customer.email_placeholder")}
            type="email"
            className="border-text-base disabled:border-border-subtle bg-white py-6 text-body-md focus-visible:border-primary focus-visible:ring-primary"
          />
        </div>

        {/* 2 cấp hành chính: Tỉnh/Thành phố & Xã/Phường từ danh mục Phân vùng xã */}
        <DeliveryAddressFields value={address} onChange={onAddressChange} />

        <div className="md:col-span-2">
          <Label className="mb-2 text-label-md text-on-surface-variant">
            {t("customer.address_label")}
          </Label>
          <Input
            name="shipping.primaryAddress.line1"
            required
            placeholder={t("customer.address_placeholder")}
            type="text"
            className="border-text-base disabled:border-border-subtle bg-white py-6 text-body-md focus-visible:border-primary focus-visible:ring-primary"
          />
        </div>
      </div>
    </section>
  );
}

function PaymentMethodSection() {
  const { t } = useTranslation("checkout");
  return (
    <section>
      <h2 className="mb-6 font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong lg:mb-8">
        {t("payment_method.title")}
      </h2>
      <input type="hidden" name="paymentMethod" value="bank_transfer" />
      <div className="relative flex flex-col rounded-lg border-2 border-action-positive bg-white p-5 shadow-sm lg:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-action-positive bg-action-positive">
            <span className="h-2 w-2 rounded-full bg-white" />
          </span>
          <p className="text-body-lg font-bold text-on-surface">
            {t("payment_method.bank_transfer")}
          </p>
        </div>
        <div className="mt-3 pl-8 text-body-sm leading-relaxed text-on-surface-variant">
          <p className="italic">{t("payment_method.bank_transfer_desc")}</p>
          <p className="mt-1 text-label-md text-on-surface-variant/80">
            {t("payment_method.note")}
          </p>
        </div>
      </div>
    </section>
  );
}

function AdditionalRequirementsSection({
  vatChecked,
  onVatCheckedChange,
  vatErrors,
  onVatFieldChange,
}: {
  vatChecked: boolean;
  onVatCheckedChange: (checked: boolean) => void;
  vatErrors: Partial<Record<"name" | "taxId" | "email" | "address", string>>;
  onVatFieldChange: (field: "name" | "taxId" | "email" | "address") => void;
}) {
  const { t } = useTranslation("checkout");
  return (
    <section className="mt-12">
      <h2 className="mb-6 font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong lg:mb-8">
        {t("additional.title")}
      </h2>
      <div className="space-y-6">
        <div>
          <Label className="mb-2 text-label-md text-on-surface-variant">
            {t("additional.notes_label")}
          </Label>
          <Textarea
            name="notes"
            className="min-h-[100px] w-full border-text-base disabled:border-border-subtle bg-white px-4 py-3 text-body-md focus-visible:border-primary focus-visible:ring-primary"
            placeholder={t("additional.notes_placeholder")}
          />
        </div>
        <div className="space-y-1">
          <Label className="group flex cursor-pointer items-center gap-3 font-medium text-on-surface">
            <Checkbox
              checked={vatChecked}
              onCheckedChange={(checked) => onVatCheckedChange(Boolean(checked))}
              className="h-5 w-5 rounded-none border-2 border-text-base disabled:border-border-subtle text-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
            />
            <span>{t("additional.vat_toggle")}</span>
          </Label>
          <p className="pl-8 text-label-md italic text-on-surface-variant">
            {t("additional.vat_hint")}
          </p>
        </div>
        {vatChecked ? (
          <div className="grid grid-cols-1 gap-4 rounded-md border border-outline-variant bg-surface-container-low p-4 md:grid-cols-2 lg:p-6">
            <div>
              <Label className="mb-1 text-label-md font-bold uppercase tracking-wider text-on-surface-variant">
                {t("additional.vat_name")}
              </Label>
              <Input
                name="vat.name"
                aria-describedby={vatErrors.name ? "vat-name-error" : undefined}
                aria-invalid={Boolean(vatErrors.name)}
                className="border-text-base disabled:border-border-subtle bg-white aria-invalid:border-error aria-invalid:ring-error"
                onChange={() => onVatFieldChange("name")}
                required
                type="text"
              />
              {vatErrors.name ? (
                <p id="vat-name-error" className="mt-1 text-body-sm text-error">
                  {vatErrors.name}
                </p>
              ) : null}
            </div>
            <div>
              <Label className="mb-1 text-label-md font-bold uppercase tracking-wider text-on-surface-variant">
                {t("additional.vat_tax_id")}
              </Label>
              <Input
                name="vat.taxId"
                aria-describedby={vatErrors.taxId ? "vat-tax-id-error" : undefined}
                aria-invalid={Boolean(vatErrors.taxId)}
                className="border-text-base disabled:border-border-subtle bg-white aria-invalid:border-error aria-invalid:ring-error"
                onChange={() => onVatFieldChange("taxId")}
                required
                type="text"
              />
              {vatErrors.taxId ? (
                <p id="vat-tax-id-error" className="mt-1 text-body-sm text-error">
                  {vatErrors.taxId}
                </p>
              ) : null}
            </div>
            <div>
              <Label className="mb-1 text-label-md font-bold uppercase tracking-wider text-on-surface-variant">
                {t("additional.vat_email")}
              </Label>
              <Input
                name="vat.email"
                aria-describedby={vatErrors.email ? "vat-email-error" : undefined}
                aria-invalid={Boolean(vatErrors.email)}
                className="border-text-base disabled:border-border-subtle bg-white aria-invalid:border-error aria-invalid:ring-error"
                onChange={() => onVatFieldChange("email")}
                required
                type="email"
              />
              {vatErrors.email ? (
                <p id="vat-email-error" className="mt-1 text-body-sm text-error">
                  {vatErrors.email}
                </p>
              ) : null}
            </div>
            <div className="md:col-span-2">
              <Label className="mb-1 text-label-md font-bold uppercase tracking-wider text-on-surface-variant">
                {t("additional.vat_address")}
              </Label>
              <Input
                name="vat.address"
                aria-describedby={vatErrors.address ? "vat-address-error" : undefined}
                aria-invalid={Boolean(vatErrors.address)}
                className="border-text-base disabled:border-border-subtle bg-white aria-invalid:border-error aria-invalid:ring-error"
                onChange={() => onVatFieldChange("address")}
                required
                type="text"
              />
              {vatErrors.address ? (
                <p id="vat-address-error" className="mt-1 text-body-sm text-error">
                  {vatErrors.address}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function PurchaseNoticeModal({
  open,
  onOpenChange,
  onAccept,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccept: () => void;
}) {
  const { t } = useTranslation("checkout");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto bg-white p-6 sm:p-8">
        <DialogHeader>
          <DialogTitle className="font-heading text-title-lg uppercase tracking-wide text-brand-strong">
            {t("notice.title")}
          </DialogTitle>
          <DialogDescription className="text-body-sm text-on-surface-variant">
            {t("notice.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-4 text-body-sm leading-relaxed text-on-surface">
          {(["payment", "proof", "lead_time", "returns"] as const).map((section) => (
            <div key={section} className="rounded-lg bg-surface-container-low p-4">
              <h4 className="font-semibold text-brand-strong">{t(`notice.${section}_title`)}</h4>
              <p className="mt-1 text-label-md text-on-surface-variant sm:text-body-sm">
                {t(`notice.${section}_body`)}
              </p>
            </div>
          ))}
        </div>
        <DialogFooter className="mt-6">
          <Button
            type="button"
            className="w-full bg-action-positive py-6 font-semibold uppercase tracking-wider text-white hover:bg-action-positive-hover"
            onClick={() => {
              onAccept();
              onOpenChange(false);
            }}
          >
            {t("notice.accept")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CheckoutForm({
  error,
  onSubmit,
  checkoutItems,
  totals,
  quote,
  quoteLoading,
  address,
  onAddressChange,
  daysOptionKey,
  onDaysOptionChange,
  daysOptionNotice,
  contactRequired,
  contactHref,
  pricingRevealed,
  pricingStatus,
  quoteError,
  onRetryQuote,
  locale,
  showMobileSummary,
  onToggleMobileSummary,
  vatChecked,
  onVatCheckedChange,
  vatErrors,
  onVatFieldChange,
  agreementChecked,
  onAgreementCheckedChange,
  submitting,
  hasInvalidLines,
}: {
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  checkoutItems: CheckoutItem[];
  totals: CheckoutTotals | null;
  quote: CheckoutQuote | null;
  quoteLoading: boolean;
  address: DeliveryAddressValue;
  onAddressChange: (value: DeliveryAddressValue) => void;
  daysOptionKey: string;
  onDaysOptionChange: (key: string) => void;
  daysOptionNotice: string;
  contactRequired: ContactRequiredReason | null;
  contactHref: string;
  /** Production time, payment, notes/VAT, agreement and submit show only once a price exists. */
  pricingRevealed: boolean;
  /** Quote state for the current ward while the lower sections are hidden. */
  pricingStatus: "idle" | "loading" | "error";
  quoteError: string;
  onRetryQuote: () => void;
  locale: CheckoutLocale;
  showMobileSummary: boolean;
  onToggleMobileSummary: () => void;
  paymentMethod?: string;
  onPaymentMethodChange?: (value: string) => void;
  vatChecked: boolean;
  onVatCheckedChange: (checked: boolean) => void;
  vatErrors: Partial<Record<"name" | "taxId" | "email" | "address", string>>;
  onVatFieldChange: (field: "name" | "taxId" | "email" | "address") => void;
  agreementChecked: boolean;
  onAgreementCheckedChange: (checked: boolean) => void;
  submitting: boolean;
  hasInvalidLines: boolean;
}) {
  const { t } = useTranslation("checkout");
  const [showTermsModal, setShowTermsModal] = useState(false);

  return (
    <main className="relative z-10 flex-grow">
      <ErrorAlert error={error} className="mb-6 lg:hidden" />
      <form
        onSubmit={onSubmit}
        className="flex flex-col lg:grid lg:min-h-[calc(100vh-5rem)] lg:grid-cols-2"
      >
        {error ? (
          <div className="hidden lg:col-span-2 lg:block">
            <ErrorAlert error={error} className="mt-8" />
          </div>
        ) : null}
        <MobileOrderSummary
          isOpen={showMobileSummary}
          onToggle={onToggleMobileSummary}
          items={checkoutItems}
          totals={totals}
          loading={quoteLoading}
          locale={locale}
        />
        <div className="mx-auto w-full max-w-[640px] space-y-12 px-4 pb-12 pt-8 sm:px-6 lg:mr-0 lg:max-w-[720px] lg:px-12 lg:py-16 xl:px-16">
          <CustomerInformationSection address={address} onAddressChange={onAddressChange} />

          {/* Pricing status for the chosen ward while the rest of the checkout is hidden. */}
          {!pricingRevealed && !contactRequired && pricingStatus === "loading" ? (
            <p role="status" className="text-body-sm text-on-surface-variant">
              {t("summary.quote_loading")}
            </p>
          ) : null}
          {!pricingRevealed && !contactRequired && pricingStatus === "error" ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-error/20 bg-error-container px-4 py-3 text-body-sm text-error"
            >
              <span className="flex-1">{quoteError}</span>
              <Button type="button" variant="outline" size="sm" onClick={onRetryQuote}>
                {t("errors.retry")}
              </Button>
            </div>
          ) : null}

          {contactRequired ? (
            <ContactRequiredNotice
              reason={contactRequired}
              maxQuantity={quote?.quantityBand?.max ?? null}
              contactHref={contactHref}
            />
          ) : null}

          {/* Hidden (not unmounted) so entered values survive an address change. */}
          <div className={pricingRevealed ? "space-y-12" : "hidden"} aria-hidden={!pricingRevealed}>
            <ProductionTimeSection
              quote={quote}
              loading={quoteLoading}
              value={daysOptionKey}
              onChange={onDaysOptionChange}
              notice={daysOptionNotice}
            />
            <PaymentMethodSection />
            <AdditionalRequirementsSection
              vatChecked={vatChecked}
              onVatCheckedChange={onVatCheckedChange}
              vatErrors={vatErrors}
              onVatFieldChange={onVatFieldChange}
            />
          </div>

          {/* Agreement and submit stay visible (submit disabled until priced) so the page never looks
              broken on arrival; they hide only when the order must go through the hotline. */}
          <div className={contactRequired ? "hidden" : "space-y-12"}>
            {/* Cam kết lưu ý mua hàng trước khi thanh toán */}
            <div className="mt-8 space-y-4">
              <Label className="group flex cursor-pointer items-start gap-3 text-body-sm text-on-surface">
                <Checkbox
                  checked={agreementChecked}
                  onCheckedChange={(checked) => onAgreementCheckedChange(Boolean(checked))}
                  className="mt-0.5 h-5 w-5 rounded-none border-2 border-text-base disabled:border-border-subtle text-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
                />
                <span className="leading-tight">
                  {t("agreement_prefix")}{" "}
                  <button
                    type="button"
                    onClick={() => setShowTermsModal(true)}
                    className="font-semibold text-primary underline underline-offset-4 hover:text-brand-strong focus:outline-none"
                  >
                    {t("agreement_link")}
                  </button>
                </span>
              </Label>
              <PurchaseNoticeModal
                open={showTermsModal}
                onOpenChange={setShowTermsModal}
                onAccept={() => onAgreementCheckedChange(true)}
              />
            </div>

            <div className="mt-10 lg:mt-12">
              <Button
                type="submit"
                disabled={
                  submitting ||
                  hasInvalidLines ||
                  !agreementChecked ||
                  contactRequired !== null ||
                  !totals
                }
                className="h-auto min-h-16 w-full whitespace-normal rounded-md bg-action-positive px-4 py-4 text-center text-label-md uppercase leading-snug tracking-wide text-white sm:tracking-widest shadow-xl transition-all hover:bg-action-positive-hover hover:shadow-2xl active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? t("submitting") : t("submit")}
              </Button>
              {!totals && !submitting ? (
                <p className="mt-3 text-center text-body-sm text-on-surface-variant">
                  {pricingRevealed ? t("production_time.required") : t("summary.price_pending")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
        <DesktopOrderSummary
          items={checkoutItems}
          totals={totals}
          loading={quoteLoading}
          locale={locale}
        />
      </form>
    </main>
  );
}
