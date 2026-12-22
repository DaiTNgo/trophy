import { useEffect, useState } from "react";
import { Link } from "react-router";
import { CheckCircle2, Copy, Loader2, RefreshCw } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import type { StorefrontPaymentInstructionsResponse } from "../../lib/api";
import { usePaymentStatus } from "../../hooks/use-payment-status";
import { formatCurrency } from "../../lib/utils";
import { Button } from "../ui/button";
import { Container } from "../container";

type CopyKind = "account" | "description";

function CopyButton({
  value,
  kind,
  copied,
  onCopy,
}: {
  value: string;
  kind: CopyKind;
  copied: CopyKind | null;
  onCopy: (value: string, kind: CopyKind) => void;
}) {
  const { t } = useTranslation("checkout");
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => onCopy(value, kind)}>
      <Copy className="size-4" aria-hidden="true" />
      {copied === kind ? t("payment.copied") : t("payment.copy")}
    </Button>
  );
}

function PaidState({ orderNumber, totalAmount }: { orderNumber: string; totalAmount: number }) {
  const { t } = useTranslation("checkout");
  return (
    <div className="mt-8 border-y border-[#DEDEDE] py-7" role="status">
      <h2 className="font-heading text-title-lg uppercase text-brand-strong">
        {t("payment.paid_title")}
      </h2>
      <p className="mt-3 text-on-surface">
        <Trans
          t={t}
          i18nKey="payment.paid_body"
          values={{ amount: formatCurrency(totalAmount), orderNumber }}
          components={{ strong: <strong /> }}
        />
      </p>
    </div>
  );
}

/** Seconds until `retryAvailableAt`, re-rendering every second while the cooldown runs. */
function useRetryCountdown(retryAvailableAt: string | null) {
  const [now, setNow] = useState(() => Date.now());
  const target = retryAvailableAt ? Date.parse(retryAvailableAt) : 0;
  const remaining = Math.max(Math.ceil((target - now) / 1000), 0);
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining, now]);
  useEffect(() => setNow(Date.now()), [retryAvailableAt]);
  return remaining;
}

function UnavailableState({
  onRetry,
  retrying,
  retryAvailableAt,
  retryError,
}: {
  onRetry: () => void;
  retrying: boolean;
  retryAvailableAt: string | null;
  retryError: string;
}) {
  const { t } = useTranslation("checkout");
  const waitSeconds = useRetryCountdown(retryAvailableAt);
  return (
    <div className="mt-8 border-y border-[#DEDEDE] py-7">
      <h2 className="font-heading text-title-lg uppercase text-brand-strong">
        {t("payment.transfer_title")}
      </h2>
      <p className="mt-3 text-on-surface-variant">{t("payment.unavailable")}</p>
      <Button
        type="button"
        variant="outline"
        className="mt-5"
        onClick={onRetry}
        disabled={retrying || waitSeconds > 0}
      >
        {retrying ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="size-4" aria-hidden="true" />
        )}
        {t("payment.retry")}
      </Button>
      {waitSeconds > 0 ? (
        <p className="mt-3 text-body-sm text-on-surface-variant" role="status">
          {t("payment.retry_wait", { seconds: waitSeconds })}
        </p>
      ) : null}
      {retryError ? (
        <p className="mt-3 text-body-sm text-error" role="alert">
          {retryError}
        </p>
      ) : null}
    </div>
  );
}

export function PaymentInstructions({
  instructions,
  accessToken,
  onRetry,
  retrying,
  retryError,
}: {
  instructions: StorefrontPaymentInstructionsResponse;
  accessToken: string;
  onRetry: () => void;
  retrying: boolean;
  retryError: string;
}) {
  const { t } = useTranslation("checkout");
  const { order, bank } = instructions;
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const isReady = order.bankhubStatus === "initialized" && bank && order.paymentDescription;
  const payment = usePaymentStatus({
    orderNumber: order.orderNumber,
    accessToken,
    initialStatus: {
      paymentStatus: order.paymentStatus,
      paidAmount: order.paidAmount,
      totalAmount: order.totalAmount,
      paidAt: null,
    },
    enabled: Boolean(isReady),
  });
  const outstanding = Math.max(payment.status.totalAmount - payment.status.paidAmount, 0);

  async function copy(value: string, kind: CopyKind) {
    await navigator.clipboard.writeText(value);
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1500);
  }

  return (
    <main className="flex-grow py-8 sm:py-12">
      <Container className="max-w-3xl">
        <section className="border border-[#DEDEDE] bg-white px-5 py-8 sm:px-10 sm:py-12">
          <CheckCircle2 className="size-10 text-action-positive" aria-hidden="true" />
          <p className="mt-5 text-body-sm font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
            {t("payment.recorded")}
          </p>
          <h1 className="mt-2 font-heading text-headline-md uppercase leading-none tracking-[0.03em] text-brand-strong">
            {order.orderNumber}
          </h1>
          <p className="mt-5 text-body-lg text-on-surface">
            <Trans
              t={t}
              i18nKey="payment.total"
              values={{ amount: formatCurrency(order.totalAmount) }}
              components={{ strong: <strong /> }}
            />
          </p>

          {payment.isPaid ? (
            <PaidState orderNumber={order.orderNumber} totalAmount={payment.status.paidAmount} />
          ) : !isReady ? (
            <UnavailableState
              onRetry={onRetry}
              retrying={retrying}
              retryAvailableAt={order.retryAvailableAt}
              retryError={retryError}
            />
          ) : (
            <div className="mt-8 border-y border-[#DEDEDE] py-7">
              <h2 className="font-heading text-title-lg uppercase text-brand-strong">
                {t("payment.transfer_title")}
              </h2>
              <div className="mt-6 grid gap-8 sm:grid-cols-[220px_1fr]">
                {order.vietQrUrl ? (
                  <figure className="mx-auto w-full max-w-[260px] sm:mx-0">
                    <img
                      src={order.vietQrUrl}
                      alt={t("payment.qr_alt", { orderNumber: order.orderNumber })}
                      className="aspect-square w-full border border-[#DEDEDE] bg-white object-contain p-2"
                    />
                    <figcaption className="mt-2 text-center text-body-sm text-on-surface-variant">
                      {t("payment.qr_caption")}
                    </figcaption>
                  </figure>
                ) : null}
                <dl className="space-y-4 text-on-surface">
                  <div>
                    <dt className="text-body-sm text-on-surface-variant">{t("payment.bank")}</dt>
                    <dd className="mt-1 flex items-center gap-2 font-semibold">
                      {bank.bankLogoUrl ? (
                        <img
                          src={bank.bankLogoUrl}
                          alt=""
                          className="h-6 w-auto"
                          aria-hidden="true"
                        />
                      ) : null}
                      {bank.bankName || bank.bankCode}
                      {bank.branchName ? (
                        <span className="font-normal text-on-surface-variant">
                          — {bank.branchName}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-body-sm text-on-surface-variant">
                      {t("payment.account_name")}
                    </dt>
                    <dd className="mt-1 font-semibold">{bank.bankAccountName}</dd>
                  </div>
                  <div>
                    <dt className="text-body-sm text-on-surface-variant">
                      {t("payment.account_number")}
                    </dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-3 font-semibold">
                      {bank.bankAccountNumber}
                      <CopyButton
                        value={bank.bankAccountNumber}
                        kind="account"
                        copied={copied}
                        onCopy={copy}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-body-sm text-on-surface-variant">{t("payment.amount")}</dt>
                    <dd className="mt-1 font-semibold">{formatCurrency(outstanding)}</dd>
                  </div>
                  <div>
                    <dt className="text-body-sm text-on-surface-variant">
                      {t("payment.description")}
                    </dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-3 font-semibold">
                      {order.paymentDescription}
                      <CopyButton
                        value={order.paymentDescription!}
                        kind="description"
                        copied={copied}
                        onCopy={copy}
                      />
                    </dd>
                  </div>
                </dl>
              </div>

              {payment.status.paidAmount > 0 ? (
                <p className="mt-6 text-body-sm text-on-surface">
                  <Trans
                    t={t}
                    i18nKey="payment.partial"
                    values={{
                      paid: formatCurrency(payment.status.paidAmount),
                      outstanding: formatCurrency(outstanding),
                    }}
                    components={{ strong: <strong /> }}
                  />
                </p>
              ) : null}
              <p className="mt-6 text-body-sm text-on-surface-variant">
                {t("payment.keep_description")}
              </p>
              <div
                className="mt-4 flex flex-wrap items-center gap-3 text-body-sm"
                aria-live="polite"
              >
                {payment.expired ? (
                  <>
                    <span className="text-on-surface-variant">{t("payment.not_received")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void payment.checkNow()}
                      disabled={payment.checking}
                    >
                      <RefreshCw className="size-4" aria-hidden="true" />
                      {t("payment.check_again")}
                    </Button>
                  </>
                ) : (
                  <span className="flex items-center gap-2 text-on-surface-variant">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    {t("payment.waiting")}
                  </span>
                )}
              </div>
            </div>
          )}

          <Link
            className="mt-8 inline-flex text-body-sm font-semibold text-primary underline underline-offset-4"
            to="/products"
          >
            {t("payment.continue_shopping")}
          </Link>
        </section>
      </Container>
    </main>
  );
}
