import { useTranslation } from "react-i18next";

export function QuoteTicker() {
  const { t } = useTranslation("home");
  const quotes = [t("quote_1"), t("quote_2"), t("quote_3")];

  // The list is rendered twice for a seamless loop; the copy is hidden from screen readers.
  const renderItems = (isCopy: boolean) =>
    quotes.flatMap((quote, i) => [
      <span
        key={`q-${i}-${isCopy}`}
        className={isCopy ? "marquee-copy" : undefined}
        aria-hidden={isCopy || undefined}
      >
        {quote}
      </span>,
      <span
        key={`s-${i}-${isCopy}`}
        className={`text-brand-accent ${isCopy ? "marquee-copy" : ""}`}
        aria-hidden="true"
      >
        ✦
      </span>,
    ]);

  return (
    <section
      className="w-full overflow-hidden bg-surface py-3"
      aria-label={t("quote_ticker_label")}
    >
      {/* Focusable so keyboard and touch users can pause the movement. */}
      <div className="marquee-wrapper" tabIndex={0}>
        <div className="marquee-track flex items-center gap-16 whitespace-nowrap pr-16 text-body-lg font-bold uppercase tracking-[0.15em] text-text-strong">
          {renderItems(false)}
          {renderItems(true)}
        </div>
      </div>
      <style>{`
        .marquee-wrapper {
          mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent);
          -webkit-mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent);
        }
        @keyframes marquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .marquee-track {
          width: fit-content;
          animation: marquee 30s linear infinite;
        }
        .marquee-wrapper:hover .marquee-track,
        .marquee-wrapper:focus .marquee-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .marquee-wrapper {
            mask-image: none;
            -webkit-mask-image: none;
          }
          .marquee-track {
            animation: none;
            width: 100%;
            flex-wrap: wrap;
            justify-content: center;
            row-gap: 0.5rem;
            padding-inline: 1rem;
            white-space: normal;
            text-align: center;
          }
          .marquee-copy {
            display: none;
          }
        }
      `}</style>
    </section>
  );
}
