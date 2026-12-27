import { Hono } from "hono";
import type { AppEnv } from "../../lib/env";
import { fetchMisaProducts, isMisaConfigured } from "../../lib/misa";
import { jsonError } from "../../lib/validation";

export const adminMisaRoute = new Hono<AppEnv>().get("/products", async (c) => {
  if (!isMisaConfigured(c.env)) return jsonError(c, 503, "MISA integration is not configured");
  try {
    const result = await fetchMisaProducts(c.env, {
      query: c.req.query("q"),
      page: Number(c.req.query("page") ?? 0),
      pageSize: Number(c.req.query("pageSize") ?? 100),
    });
    return c.json(result, 200);
  } catch (error) {
    return jsonError(
      c,
      502,
      error instanceof Error ? error.message : "Unable to fetch MISA products",
    );
  }
});
