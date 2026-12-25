import { useTranslation } from "react-i18next";

export function NewsletterSection() {
  const { t } = useTranslation("home");

  return (
    <section className="bg-surface-subtle py-12 md:py-16">
      <div className="mx-auto flex max-w-[980px] flex-col px-margin-mobile md:px-margin-desktop items-center text-center">
        <h2 className="max-w-[860px] font-heading text-headline-md font-semibold uppercase leading-[1.15] text-brand-strong md:text-headline-lg">
          {t("newsletter_title")}
        </h2>
        <p className="mt-4 max-w-[680px] text-body-md leading-7 text-text-base md:text-body-lg">
          {t("newsletter_subtitle")}
        </p>

        <form
          onSubmit={(e) => e.preventDefault()}
          className="mt-8 w-full max-w-[600px]"
          aria-label={t("newsletter_aria_form")}
        >
          <label htmlFor="newsletter-email" className="sr-only">
            {t("newsletter_email_label")}
          </label>
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <input
              id="newsletter-email"
              type="email"
              required
              autoComplete="email"
              placeholder="email@example.com"
              className="h-12 min-w-0 rounded-lg border border-border-strong bg-surface-base px-5 text-body-md text-text-base outline-none transition-colors placeholder:text-text-muted focus:border-action-support focus:ring-2 focus:ring-action-support/20 sm:flex-1"
            />
            <button
              type="submit"
              className="flex h-12 shrink-0 items-center justify-center rounded-lg bg-action-support px-8 text-label-lg font-semibold uppercase tracking-wider text-white transition-colors hover:bg-action-support-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action-support focus-visible:ring-offset-2"
            >
              {t("newsletter_submit")}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
