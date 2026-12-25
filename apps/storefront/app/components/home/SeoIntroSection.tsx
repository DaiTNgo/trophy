import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export function SeoIntroSection() {
  const { t } = useTranslation("home");

  return (
    <section className="relative py-20 md:py-24 overflow-hidden bg-surface-base">
      <div className="absolute inset-0">
        <img
          src="/images/home/seo-bg.jpg"
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/60 to-black/50" />
      </div>

      <div className="relative z-10 mx-auto max-w-container-max px-margin-mobile md:px-margin-desktop">
        <div className="max-w-[680px] mx-auto text-center">
          <h2 className="font-heading text-headline-md md:text-headline-lg uppercase leading-tight text-white mb-6">
            {t("seo_heading")}
          </h2>
          <div className="space-y-4 text-body-md text-white/85 leading-relaxed">
            <p>{t("seo_para_1")}</p>
            <p>{t("seo_para_2")}</p>
            <p>{t("seo_para_3")}</p>
          </div>
          <Link
            to="/contact"
            className="mt-8 inline-flex min-h-12 items-center justify-center rounded-lg bg-action-support px-8 text-label-lg font-semibold uppercase tracking-wider text-white transition-colors hover:bg-action-support-hover"
          >
            {t("seo_cta")}
          </Link>
        </div>
      </div>
    </section>
  );
}
