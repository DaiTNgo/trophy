import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import Autoplay from "embla-carousel-autoplay";
import { Pause, Play } from "lucide-react";
import { useState, useEffect } from "react";
import Container from "../container";

const HERO_IMAGES = [
  "/images/banner/banner_3.jpg",
  "/images/banner/banner_3_1.jpg",
  "/images/banner/banner_5.jpg",
];

export function HeroSection() {
  const { t } = useTranslation("home");
  const slides = t("hero_slides", { returnObjects: true }) as {
    headlines: string[];
    body: string;
    cta: string;
    cta2: string;
  }[];
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!api) return;
    setCurrent(api.selectedScrollSnap());
    api.on("select", () => setCurrent(api.selectedScrollSnap()));
  }, [api]);

  // Start paused for people who prefer reduced motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setUserPaused(true);
    }
  }, []);

  // Autoplay runs only when the user has not paused it and nothing is hovered or focused.
  useEffect(() => {
    const autoplay = api?.plugins().autoplay;
    if (!autoplay) return;
    if (userPaused || hovered) autoplay.stop();
    else autoplay.play();
  }, [api, userPaused, hovered]);

  return (
    <section
      className="relative"
      aria-label="Hero slideshow"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <Carousel
        opts={{ loop: true, duration: 40 }}
        plugins={[Autoplay({ delay: 6000, stopOnInteraction: false })]}
        setApi={setApi}
        className="w-full"
      >
        <CarouselContent className="ml-0">
          {slides.map((slide, i) => (
            <CarouselItem key={i} className="pl-0">
              <div className="relative flex h-[75vh] w-full items-center overflow-hidden bg-surface-dark">
                <div className="absolute inset-0 z-0">
                  <img
                    className="h-full w-full object-cover object-center"
                    src={HERO_IMAGES[i]}
                    alt=""
                    fetchPriority={i === 0 ? "high" : "low"}
                  />
                </div>
                <div className="absolute inset-0 z-10 bg-gradient-to-r from-[color:color-mix(in_srgb,var(--brand-hero)_94%,transparent)] via-[color:color-mix(in_srgb,var(--brand-hero)_60%,transparent)] to-transparent" />
                <div className="absolute inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-[color:color-mix(in_srgb,var(--brand-hero)_70%,transparent)] to-transparent" />
                <Container>
                  <div className="relative z-20">
                    <div className="max-w-2xl">
                      <h1 className="mb-6 font-heading font-semibold uppercase tracking-wide text-white">
                        {slide.headlines.map((line, j) => (
                          <span
                            key={line}
                            className={`block text-headline-lg leading-tight sm:text-display-sm md:text-display-md lg:text-display-md ${j === slide.headlines.length - 1 ? "text-brand-accent-light" : ""}`}
                          >
                            {line}
                          </span>
                        ))}
                      </h1>
                      <p className="mb-8 max-w-md text-body-lg leading-relaxed text-white/80">
                        {slide.body}
                      </p>
                      <div className="mb-10 flex flex-col items-start gap-3 sm:flex-row sm:gap-4">
                        <Link
                          to="/products"
                          className="inline-flex min-h-12 items-center justify-center rounded-lg border-2 border-transparent bg-action-support px-6 text-center text-label-lg font-semibold uppercase tracking-wider text-white transition-all duration-300 hover:bg-action-support-hover active:translate-y-px md:px-8"
                        >
                          {slide.cta}
                        </Link>
                        <Link
                          to="/contact"
                          className="inline-flex min-h-12 items-center justify-center rounded-lg border-2 border-white/60 px-6 text-center text-label-lg font-semibold uppercase tracking-wider text-white transition-all duration-300 hover:border-brand-accent hover:bg-white/10 active:translate-y-px md:px-8"
                        >
                          {slide.cta2}
                        </Link>
                      </div>
                    </div>
                  </div>
                </Container>
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>

        <div className="absolute bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => api?.scrollTo(i)}
              className={`h-2 rounded-full transition-all duration-300 ${
                i === current ? "w-8 bg-brand-accent-light" : "w-2 bg-white/50 hover:bg-white/80"
              }`}
              aria-label={t("hero_slide_aria_label", { slide: i + 1 })}
            />
          ))}
          <button
            type="button"
            onClick={() => setUserPaused((v) => !v)}
            className="absolute left-full top-1/2 ml-4 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 text-white transition-colors hover:bg-white/20"
            aria-label={userPaused ? t("hero_play") : t("hero_pause")}
            aria-pressed={userPaused}
          >
            {userPaused ? (
              <Play className="ml-px h-3 w-3 fill-current" />
            ) : (
              <Pause className="h-3 w-3 fill-current" />
            )}
          </button>
        </div>

        <CarouselPrevious
          variant="ghost"
          aria-label={t("carousel_previous")}
          className="absolute left-4 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 rounded-full bg-white/15 text-white backdrop-blur-sm transition-all hover:bg-white/30 md:inline-flex"
          classNameIfDisabled="hidden"
        />
        <CarouselNext
          variant="ghost"
          aria-label={t("carousel_next")}
          className="absolute right-4 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 rounded-full bg-white/15 text-white backdrop-blur-sm transition-all hover:bg-white/30 md:inline-flex"
          classNameIfDisabled="hidden"
        />
      </Carousel>
    </section>
  );
}
