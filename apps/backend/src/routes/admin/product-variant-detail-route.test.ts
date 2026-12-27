import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({ getDb: vi.fn() }));
vi.mock("../../lib/catalog-translation", () => ({ upsertTranslations: vi.fn() }));
vi.mock("./product-guards", () => ({
  ensureProductExists: vi.fn(async () => ({ id: 7, status: "published" })),
  ensureVariantBelongsToProduct: vi.fn(async () => ({
    id: 2,
    title: "Gold",
    sku: "OLD-SKU",
    vatRate: null,
  })),
  updateProductTimestamp: vi.fn(),
}));
vi.mock("./product-reader", () => ({ readProduct: vi.fn(async () => ({ id: 7 })) }));
vi.mock("./product-variant-selection", () => ({
  validateVariantSelectionForProduct: vi.fn(async () => null),
}));

import { getDb } from "../../db/client";
import { productVariantDetailRoute } from "./product-variant-detail-route";

describe("variant detail update", () => {
  const set = vi.fn((_values: Record<string, unknown>) => ({
    where: vi.fn(async () => undefined),
  }));

  beforeEach(() => {
    set.mockClear();
    vi.mocked(getDb).mockReturnValue({
      select: () => ({ from: () => ({ where: async () => [] }) }),
      update: () => ({ set }),
    } as never);
  });

  const patch = (body: unknown) =>
    productVariantDetailRoute.request(
      "/7/variants/2",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      {} as never,
    );

  it("keeps the stored SKU when the form does not send one", async () => {
    const response = await patch({ title: { vi: "Silver", en: "Silver" } });

    expect(response.status).toBe(200);
    expect(set.mock.calls[0]?.[0]).toMatchObject({ title: "Silver" });
    expect(set.mock.calls[0]?.[0]).not.toHaveProperty("sku");
  });

  it("clears the SKU when null is sent", async () => {
    await patch({ title: { vi: "Gold", en: "Gold" }, sku: null });

    expect(set.mock.calls[0]?.[0]).toMatchObject({ sku: null });
  });
});
