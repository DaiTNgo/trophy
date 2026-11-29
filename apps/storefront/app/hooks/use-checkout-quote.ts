import { useEffect, useRef, useState } from "react";
import { nearestAvailableOption } from "../lib/checkout-quote";
import {
  CheckoutQuoteError,
  fetchCheckoutQuote,
  type CheckoutDaysOption,
  type CheckoutQuote,
  type CheckoutQuoteErrorCode,
} from "../lib/api";

export { nearestAvailableOption };

export type CheckoutQuoteItem = { productId: number; variantId: number; quantity: number };

export type CheckoutQuoteState =
  | { status: "idle"; quote: null; error: null }
  | { status: "loading"; quote: CheckoutQuote | null; error: null }
  | { status: "ready"; quote: CheckoutQuote; error: null }
  | { status: "error"; quote: null; error: { code: CheckoutQuoteErrorCode; message: string } };

/**
 * Server-side checkout quote for the cart, delivery ward and production time option.
 * When the cart moves to another quantity band the chosen option may not exist any more:
 * the hook re-quotes without it and reports the nearest available option via `onOptionReset`.
 */
export function useCheckoutQuote({
  items,
  wardCode,
  daysOptionKey,
  onOptionReset,
}: {
  items: CheckoutQuoteItem[];
  wardCode: string;
  daysOptionKey: string;
  onOptionReset: (option: CheckoutDaysOption | null, quote: CheckoutQuote) => void;
}) {
  const [state, setState] = useState<CheckoutQuoteState>({ status: "idle", quote: null, error: null });
  const [reloadToken, setReloadToken] = useState(0);
  const lastQuote = useRef<CheckoutQuote | null>(null);
  const resetRef = useRef(onOptionReset);
  resetRef.current = onOptionReset;
  const itemsKey = JSON.stringify(items);

  useEffect(() => {
    if (!wardCode || items.length === 0) {
      lastQuote.current = null;
      setState({ status: "idle", quote: null, error: null });
      return;
    }
    let cancelled = false;
    setState({ status: "loading", quote: lastQuote.current, error: null });

    const accept = (quote: CheckoutQuote) => {
      if (cancelled) return;
      lastQuote.current = quote;
      setState({ status: "ready", quote, error: null });
    };

    fetchCheckoutQuote({ items, wardCode, daysOptionKey: daysOptionKey || null })
      .then(accept)
      .catch(async (error) => {
        if (cancelled) return;
        if (error instanceof CheckoutQuoteError && error.code === "days_option_unavailable" && daysOptionKey) {
          try {
            const quote = await fetchCheckoutQuote({ items, wardCode, daysOptionKey: null });
            if (cancelled) return;
            const previous = lastQuote.current?.selection?.daysMin ?? null;
            accept(quote);
            resetRef.current(nearestAvailableOption(quote.daysOptions, previous), quote);
          } catch (retryError) {
            if (!cancelled) setState(toErrorState(retryError));
          }
          return;
        }
        lastQuote.current = null;
        setState(toErrorState(error));
      });

    return () => {
      cancelled = true;
    };
    // itemsKey captures item changes without depending on array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, wardCode, daysOptionKey, reloadToken]);

  return {
    ...state,
    /** Replace the current quote (e.g. the fresh quote returned with 409 quote_changed). */
    setQuote: (quote: CheckoutQuote) => {
      lastQuote.current = quote;
      setState({ status: "ready", quote, error: null });
    },
    reload: () => setReloadToken((value) => value + 1),
  };
}

function toErrorState(error: unknown): CheckoutQuoteState {
  return {
    status: "error",
    quote: null,
    error:
      error instanceof CheckoutQuoteError
        ? { code: error.code, message: error.message }
        : { code: "unknown", message: error instanceof Error ? error.message : "" },
  };
}
