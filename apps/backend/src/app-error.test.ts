import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("./db/client", () => ({
  getDb: () => {
    throw new Error('Failed query: select "id" from "product_categories"\nparams: 0912345678');
  },
}));

import { app } from "./app";

describe("an unexpected backend error", () => {
  it("answers with a generic message and the request id, not the database error", async () => {
    const res = await app.request("/api/storefront/categories", {
      headers: { "x-request-id": "trace-500" },
    });

    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBe("trace-500");
    expect(await res.json()).toEqual({ error: "Internal Server Error" });
  });
});
