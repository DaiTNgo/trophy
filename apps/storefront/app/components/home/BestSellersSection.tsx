import { useState, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ProductCard } from "../shared/ProductCard";
import type { StorefrontProductItem } from "../../lib/api";
import { backendAssetUrl } from "../../lib/api";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getLocalized } from "../../lib/translation";
import Container from "../container";
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "../ui/carousel";

interface BestSellersSectionProps {
  products: StorefrontProductItem[];
  locale?: string;
  title?: string;
  subtitle?: string;
}

export function BestSellersSection({
  products,
  locale = "vi",
  title,
  subtitle,
}: BestSellersSectionProps) {
  const { t } = useTranslation("home");
  const [api, setApi] = useState<CarouselApi>();
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(true);

  useEffect(() => {
    if (!api) {
      return;
    }

    setCanScrollPrev(api.canScrollPrev());
    setCanScrollNext(api.canScrollNext());

    api.on("select", () => {
      setCanScrollPrev(api.canScrollPrev());
      setCanScrollNext(api.canScrollNext());
    });
  }, [api]);

  const scrollPrev = useCallback(() => {
    if (api) api.scrollPrev();
  }, [api]);

  const scrollNext = useCallback(() => {
    if (api) api.scrollNext();
  }, [api]);

  if (products.length === 0) return null;

  const displayProducts = products.slice(0, 8);
  // Up to one desktop row is shown as a centered grid; more than that scrolls.
  const isStatic = displayProducts.length <= 4;
  const mockReviews = [266, 290, 393, 89, 120, 85, 420, 150];
  const cards = displayProducts.map((product, index) => (
    <ProductCard
      {...product}
      thumbnail={product.thumbnail ? backendAssetUrl(product.thumbnail) : undefined}
      title={getLocalized(product.title, locale)}
      subtitle={getLocalized(product.subtitle, locale) || null}
      categorySummary={getLocalized(product.categorySummary, locale) || null}
      imageAlt={getLocalized(product.title, locale)}
      rating={5}
      reviewsCount={mockReviews[index % mockReviews.length]}
      priceFrom={true}
      variant="featured"
      from="home"
    />
  ));

  return (
    <section className="overflow-hidden bg-surface-base py-12 md:py-16">
      <Container>
        <div className="relative mb-8 flex items-end justify-center md:mb-10 reveal active">
          <div className="max-w-3xl text-center">
            <h2 className="font-heading font-semibold uppercase text-brand-strong text-headline-md md:text-headline-lg">
              {title ?? t("best_sellers_default_title")}
            </h2>
            {subtitle ? (
              <p className="mx-auto mt-4 max-w-2xl text-body-md text-text-muted">{subtitle}</p>
            ) : null}
          </div>
          {isStatic ? null : (
            <div className="hidden md:flex absolute right-0 items-center gap-3 text-text-muted">
              <button
                aria-label={t("carousel_previous")}
                className={`flex h-10 w-10 items-center justify-center transition-colors ${canScrollPrev ? "hover:text-brand-strong text-text-muted" : "text-border-subtle cursor-not-allowed"}`}
                onClick={scrollPrev}
                disabled={!canScrollPrev}
              >
                <ChevronLeft className="w-7 h-7 stroke-[1.5]" />
              </button>
              <button
                aria-label={t("carousel_next")}
                className={`flex h-10 w-10 items-center justify-center transition-colors ${canScrollNext ? "hover:text-brand-strong text-text-muted" : "text-border-subtle cursor-not-allowed"}`}
                onClick={scrollNext}
                disabled={!canScrollNext}
              >
                <ChevronRight className="w-7 h-7 stroke-[1.5]" />
              </button>
            </div>
          )}
        </div>

        {isStatic ? (
          <div className="flex flex-wrap justify-center gap-y-6 pt-4 pb-3">
            {cards.map((card, index) => (
              <div key={displayProducts[index].id} className="basis-1/2 px-2 md:basis-1/4">
                {card}
              </div>
            ))}
          </div>
        ) : (
          <div className="relative">
            <Carousel setApi={setApi} opts={{ align: "start", dragFree: true }} className="w-full">
              <CarouselContent className="ml-0 pt-4 pb-3">
                {cards.map((card, index) => (
                  <CarouselItem
                    key={displayProducts[index].id}
                    className="basis-1/2 px-2 md:basis-1/4"
                  >
                    {card}
                  </CarouselItem>
                ))}
              </CarouselContent>
            </Carousel>

            <div className="md:hidden absolute inset-y-0 left-0 flex items-center">
              <button
                aria-label={t("carousel_previous")}
                className={`w-8 h-8 flex items-center justify-center rounded-full bg-surface-base shadow-sm border border-border-subtle -ml-3 z-10 transition-opacity ${canScrollPrev ? "opacity-100" : "opacity-0 pointer-events-none"}`}
                onClick={scrollPrev}
              >
                <ChevronLeft className="w-4 h-4 text-brand-strong" />
              </button>
            </div>
            <div className="md:hidden absolute inset-y-0 right-0 flex items-center">
              <button
                aria-label={t("carousel_next")}
                className={`w-8 h-8 flex items-center justify-center rounded-full bg-surface-base shadow-sm border border-border-subtle -mr-3 z-10 transition-opacity ${canScrollNext ? "opacity-100" : "opacity-0 pointer-events-none"}`}
                onClick={scrollNext}
              >
                <ChevronRight className="w-4 h-4 text-brand-strong" />
              </button>
            </div>
          </div>
        )}
      </Container>
    </section>
  );
}
