import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../lib/misa", () => ({
  fetchMisaProducts: vi.fn(async () => ({
    items: [{ id: "1", product_code: "SKU-1", product_name: "Cup", inactive: false }],
    page: 0,
    pageSize: 100,
    totalRecords: 1,
  })),
  isMisaConfigured: vi.fn(() => true),
}));

import { adminMisaRoute } from "./misa";

describe("admin MISA product proxy", () => {
  it("returns normalized products without exposing a bearer token", async () => {
    const response = await adminMisaRoute.request("/products?q=SKU-1", undefined, {
      MISA_CLIENT_ID: "client",
      MISA_CLIENT_SECRET: "secret",
    } as never);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ items: [{ product_code: "SKU-1" }] });
    expect(JSON.stringify(body)).not.toContain("Bearer");
  });

  it.each(["POST", "PUT", "DELETE"])(
    "has no %s route, so the site cannot change MISA products",
    async (method) => {
      const response = await adminMisaRoute.request("/products", { method }, {
        MISA_CLIENT_ID: "client",
        MISA_CLIENT_SECRET: "secret",
      } as never);
      expect(response.status).toBe(404);
    },
  );
});
