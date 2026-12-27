import { drizzle } from "drizzle-orm/pg-proxy";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));

import { getDb } from "../db/client";
import { productQueryRoute } from "./admin/product-query-route";
import { storefrontArticlesRoute } from "./storefront/articles";
import { storefrontProductsRoute } from "./storefront/products";

// Postgres returns count(*) as a bigint, which the driver hands over as a string.
// A real Drizzle instance over a fake connection keeps that detail; a mocked query chain hides it.
describe("list totals", () => {
  beforeEach(() => {
    const db = drizzle(async (query) => ({ rows: query.includes("count(*)") ? [["3"]] : [] }));
    vi.mocked(getDb).mockReturnValue(db as never);
  });

  it.each([
    ["admin products", productQueryRoute],
    ["storefront articles", storefrontArticlesRoute],
    ["storefront products", storefrontProductsRoute],
  ])("returns the %s total as a number", async (_name, route) => {
    const res = await route.request("/", {}, {});

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ total: 3 });
  });
});
