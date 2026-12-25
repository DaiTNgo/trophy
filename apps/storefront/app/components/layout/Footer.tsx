import { Mail, MapPin, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import Container from "../container";

export function Footer() {
  const { t } = useTranslation("layout");

  return (
    <footer className="bg-brand-hero py-20">
      <Container>
        <div className="mx-auto max-w-container-max">
          <div className="mb-16 grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-[0.8fr_0.9fr_1.1fr_1.4fr] lg:gap-8">
            <div>
              <h4 className="mb-8 font-heading text-title-lg uppercase leading-none tracking-[0.03em] text-white">
                {t("footer_quick_links")}
              </h4>
              <ul className="space-y-4 text-body-md text-white/72">
                <li>
                  <Link className="transition-colors hover:text-brand-accent" to="/about">
                    {t("footer_about")}
                  </Link>
                </li>
                <li>
                  <Link className="transition-colors hover:text-brand-accent" to="/products">
                    {t("footer_all_products")}
                  </Link>
                </li>
                <li>
                  <Link className="transition-colors hover:text-brand-accent" to="/news">
                    {t("footer_news")}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="mb-8 font-heading text-title-lg uppercase leading-none tracking-[0.03em] text-white">
                {t("footer_customer_support")}
              </h4>
              <ul className="space-y-4 text-body-md text-white/72">
                <li>
                  <Link className="transition-colors hover:text-brand-accent" to="/contact">
                    {t("footer_support_contact")}
                  </Link>
                </li>
                <li>
                  <Link
                    className="transition-colors hover:text-brand-accent"
                    to="/huong-dan-dat-hang"
                  >
                    {t("footer_order_guide")}
                  </Link>
                </li>
                <li>
                  <Link
                    className="transition-colors hover:text-brand-accent"
                    to="/chinh-sach-doi-tra-hang"
                  >
                    {t("footer_return_policy")}
                  </Link>
                </li>
                {/*<li>
                  <Link className="transition-colors hover:text-brand-accent" to="/order-lookup">
                    {t("footer_order_lookup")}
                  </Link>
                </li>*/}
              </ul>
            </div>

            <div>
              <h4 className="mb-8 flex items-center gap-2 font-heading text-title-lg uppercase leading-none tracking-[0.03em] text-white">
                {t("footer_workshops")}
              </h4>
              <div className="space-y-6 text-body-md text-white/72">
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-white">
                    <MapPin className="size-4" />
                    {t("footer_region_north")}
                  </p>
                  <p className="ml-6">{t("footer_address_north")}</p>
                </div>
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-white">
                    <MapPin className="size-4" />
                    {t("footer_region_south")}
                  </p>
                  <p className="ml-6">{t("footer_address_south")}</p>
                </div>
              </div>
            </div>

            <div>
              <h4 className="mb-8 flex items-center gap-2 font-heading text-title-lg uppercase leading-none tracking-[0.03em] text-white">
                {t("footer_contact_info")}
              </h4>
              <div className="space-y-3 text-body-md text-white/72">
                <p className="flex items-center gap-1.5 text-white">{t("footer_company_name")}</p>
                <p className="flex items-center gap-1.5 italic">{t("footer_tax_code")}</p>
                <p className="flex items-center gap-1.5">
                  <Phone className="size-4 shrink-0" />
                  <span className="sr-only">{t("footer_hotline")}</span>
                  <a href="tel:0816999296" className="transition-colors hover:text-brand-accent">
                    0816 999 296
                  </a>
                </p>
                <p className="flex items-center gap-1.5">
                  <Phone className="size-4 shrink-0" />
                  <span className="sr-only">{t("footer_hotline2")}</span>
                  <a href="tel:0966100050" className="transition-colors hover:text-brand-accent">
                    0966 100 050
                  </a>
                </p>
                <p className="flex items-center gap-1.5">
                  <Mail className="size-4 shrink-0" />
                  <span className="sr-only">{t("footer_email")}</span>
                  <a
                    href="mailto:Lienhe.phungthi@gmail.com"
                    className="min-w-0 [overflow-wrap:anywhere] transition-colors hover:text-brand-accent"
                  >
                    Lienhe.phungthi@gmail.com
                  </a>
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center justify-between gap-4 border-t border-white/12 pt-8 md:flex-row">
            <p className="text-body-md text-white/60">{t("footer_copyright")}</p>
            <div className="flex gap-8 text-label-md uppercase tracking-widest text-white/60">
              <Link className="transition-colors hover:text-brand-accent" to="/chinh-sach-bao-mat">
                {t("footer_privacy")}
              </Link>
            </div>
          </div>
        </div>
      </Container>
    </footer>
  );
}
