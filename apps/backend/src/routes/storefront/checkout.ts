import { Hono } from "hono";
import * as v from "valibot";
import { getDb } from "../../db/client";
import type { AppEnv } from "../../lib/env";
import { loadActivePricingConfig } from "../../lib/pricing/active-config";
import { quoteCheckout, toShopperQuote } from "../../lib/pricing/checkout-quote";
import { getPricingConfigStore } from "../../lib/pricing/store";
import { parseJson } from "../../lib/validation";

const positiveInt = (message: string) => v.pipe(v.number(), v.integer(), v.minValue(1, message));

export const wardCodeSchema = v.pipe(v.string(), v.trim(), v.regex(/^\d{5}$/, "wardCode must be a 5-digit GSO code"));
export const daysOptionKeySchema = v.pipe(v.string(), v.regex(/^\d+-(\d+|inf)$/, "Invalid production time option"));

const quoteSchema = v.object({
  items: v.pipe(
    v.array(
      v.object({
        productId: positiveInt("productId must be a positive integer"),
        variantId: positiveInt("variantId must be a positive integer"),
        quantity: positiveInt("quantity must be at least 1"),
      }),
    ),
    v.minLength(1, "At least one item is required"),
    v.maxLength(200),
  ),
  wardCode: wardCodeSchema,
  daysOptionKey: v.optional(v.nullable(daysOptionKeySchema)),
});

const pricingUnavailable = { error: "Bảng giá chưa được cấu hình.", code: "pricing_unavailable" as const };

export const storefrontCheckoutRoute = new Hono<AppEnv>()
  .get("/provinces", async (c) => {
    const { zoning } = await loadActivePricingConfig(getPricingConfigStore(c.env));
    if (!zoning) return c.json(pricingUnavailable, 503);
    return c.json({ provinces: zoning.index.provinces }, 200);
  })
  .get("/provinces/:provinceCode/wards", async (c) => {
    const { zoning } = await loadActivePricingConfig(getPricingConfigStore(c.env));
    if (!zoning) return c.json(pricingUnavailable, 503);
    const wards = zoning.index.wardsByProvince.get(c.req.param("provinceCode"));
    if (!wards) return c.json({ error: "Province not found", code: "province_unknown" as const }, 404);
    return c.json({ wards }, 200);
  })
  .post("/quote", async (c) => {
    const parsed = await parseJson(c, quoteSchema);
    if (!parsed.success) return parsed.response;

    const outcome = await quoteCheckout(getDb(c.env), getPricingConfigStore(c.env), parsed.output);
    if (!outcome.ok) {
      if (outcome.status === 503) return c.json({ error: outcome.message, code: outcome.code }, 503);
      return c.json(
        {
          error: outcome.message,
          code: outcome.code,
          variantIds: "variantIds" in outcome ? outcome.variantIds : undefined,
        },
        422,
      );
    }
    return c.json({ quote: toShopperQuote(outcome.quote) }, 200);
  });
