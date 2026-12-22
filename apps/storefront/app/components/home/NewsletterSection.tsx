import { useTranslation } from "react-i18next";
import { Mail } from "lucide-react";

export function NewsletterSection() {
  const { t } = useTranslation("home");

  return (
    <section className="bg-surface-subtle py-12 md:py-16">
      <div className="mx-auto flex max-w-[980px] flex-col px-margin-mobile md:px-margin-desktop items-center text-center">
        <h2 className="max-w-[860px] font-heading text-headline-md font-bold uppercase leading-[1.15] text-brand-strong md:text-headline-lg">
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
          <div className="flex h-[58px] w-full items-center border border-border-strong bg-surface-base shadow-sm transition-colors focus-within:border-action-support focus-within:ring-2 focus-within:ring-action-support/20">
            <input
              id="newsletter-email"
              type="email"
              required
              autoComplete="email"
              placeholder="email@example.com"
              className="h-full min-w-0 flex-1 bg-transparent px-5 text-body-lg text-text-base outline-none placeholder:text-text-muted"
            />
            <button
              type="submit"
              aria-label={t("newsletter_title")}
              className="flex h-full w-[64px] shrink-0 items-center justify-center bg-action-support text-white transition-colors hover:bg-action-support-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action-support focus-visible:ring-offset-2"
            >
              <Mail className="h-6 w-6" strokeWidth={1.8} />
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
