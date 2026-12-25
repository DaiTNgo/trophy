import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pause, Play } from "lucide-react";

const PARTNER_LOGOS: { src: string; alt: string }[] = [
  { src: "/images/home/partners/abbot.jpg", alt: "Abbott" },
  { src: "/images/home/partners/astra.jpg", alt: "AstraZeneca" },
  { src: "/images/home/partners/bosch.jpg", alt: "Bosch" },
  { src: "/images/home/partners/cj.jpg", alt: "CJ" },
  { src: "/images/home/partners/coca.jpg", alt: "Coca-Cola" },
  { src: "/images/home/partners/daichi.jpg", alt: "Dai-ichi Life" },
  { src: "/images/home/partners/fpt.jpg", alt: "FPT" },
  { src: "/images/home/partners/ftu.jpg", alt: "Foreign Trade University" },
  { src: "/images/home/partners/ghtk.jpg", alt: "GHTK" },
  { src: "/images/home/partners/lavie.jpg", alt: "Lavie" },
  { src: "/images/home/partners/manulife.jpg", alt: "Manulife" },
  { src: "/images/home/partners/mb.jpg", alt: "MB Bank" },
  { src: "/images/home/partners/napas.jpg", alt: "Napas" },
  { src: "/images/home/partners/sony.jpg", alt: "Sony" },
  { src: "/images/home/partners/tddd.jpg", alt: "Thế Giới Di Động" },
  { src: "/images/home/partners/toyota.jpg", alt: "Toyota" },
  { src: "/images/home/partners/vib.jpg", alt: "VIB" },
  { src: "/images/home/partners/vietcombank.jpg", alt: "Vietcombank" },
  { src: "/images/home/partners/viettel.jpg", alt: "Viettel" },
  { src: "/images/home/partners/vin.jpg", alt: "Vingroup" },
  { src: "/images/home/partners/vng.jpg", alt: "VNG" },
  { src: "/images/home/partners/vps.jpg", alt: "VPS" },
  { src: "/images/home/partners/vsip.jpg", alt: "VSIP" },
];

export function PartnerLogosSection() {
  const { t } = useTranslation("home");
  const [paused, setPaused] = useState(false);
  const slides = [...PARTNER_LOGOS, ...PARTNER_LOGOS, ...PARTNER_LOGOS];

  return (
    <section className="py-12 md:py-16 bg-surface overflow-hidden">
      <div className="mx-auto max-w-container-max px-margin-mobile md:px-margin-desktop">
        <div className="mb-10 text-center reveal active">
          <p className="mb-3 text-label-md uppercase tracking-[0.35em] text-brand-accent">
            {t("partners_eyebrow")}
          </p>
          <h2 className="font-heading text-headline-md md:text-headline-lg uppercase leading-none text-brand-strong">
            {t("partners_title")}
          </h2>
          <p className="mt-3 text-body-md text-on-surface-variant max-w-xl mx-auto">
            {t("partners_subtitle")}
          </p>
        </div>
      </div>

      <div className="marquee-fade-wrapper group" data-paused={paused}>
        <div className="marquee-scroll flex items-center gap-5">
          {slides.map((logo, i) => {
            // Copies only exist to make the loop seamless.
            const isCopy = i >= PARTNER_LOGOS.length;
            return (
              <div
                key={`${logo.alt}-${i}`}
                aria-hidden={isCopy || undefined}
                className={`flex h-24 w-[180px] shrink-0 items-center justify-center rounded-xl bg-white border border-black/[0.06] px-3 ${isCopy ? "partner-copy" : ""}`}
              >
                <img src={logo.src} alt={logo.alt} className="max-h-20 max-w-full object-contain" />
              </div>
            );
          })}
        </div>
      </div>

      <div className="partner-toggle mt-6 flex justify-center">
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-brand-strong text-brand-strong transition-colors hover:bg-brand-strong hover:text-white"
          aria-label={paused ? t("partners_play") : t("partners_pause")}
          aria-pressed={paused}
        >
          {paused ? (
            <Play className="ml-px h-3 w-3 fill-current" />
          ) : (
            <Pause className="h-3 w-3 fill-current" />
          )}
        </button>
      </div>
      <style>{`
        .marquee-fade-wrapper {
          mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent);
          -webkit-mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent);
        }
        .marquee-fade-wrapper:hover .marquee-scroll,
        .marquee-fade-wrapper[data-paused="true"] .marquee-scroll {
          animation-play-state: paused;
        }
        @keyframes marquee-scroll {
          0% { transform: translateX(0); }
          100% { transform: translateX(-33.333%); }
        }
        .marquee-scroll {
          width: fit-content;
          animation: marquee-scroll 40s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .marquee-fade-wrapper {
            mask-image: none;
            -webkit-mask-image: none;
          }
          .marquee-scroll {
            animation: none;
            width: 100%;
            flex-wrap: wrap;
            justify-content: center;
          }
          .partner-copy,
          .partner-toggle {
            display: none;
          }
        }
      `}</style>
    </section>
  );
}
