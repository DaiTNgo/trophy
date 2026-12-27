import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({ getDb: vi.fn() }));
vi.mock("./product-reader", () => ({ readProduct: vi.fn() }));

import { getDb } from "../../db/client";
import { readProduct } from "./product-reader";
import { productVariantDeleteRoute } from "./product-variant-delete-route";

type Mutation = { kind: "insert" | "update" | "delete"; values?: unknown; set?: unknown };

function createDb() {
  const mutations: Mutation[] = [];
  const selectQueue: unknown[] = [];
  const statement = (kind?: Mutation["kind"]): any => {
    const chain: any = {
      from: vi.fn(() => chain),
      where: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      values: vi.fn((values: unknown) => {
        if (kind) mutations.push({ kind, values });
        return chain;
      }),
      set: vi.fn((set: unknown) => {
        if (kind) mutations.push({ kind, set });
        return chain;
      }),
      returning: vi.fn(() => chain),
      limit: vi.fn(async () => {
        const row = selectQueue.shift();
        return row === undefined || row === null ? [] : [row];
      }),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(selectQueue.shift() ?? []).then(resolve),
    };
    return chain;
  };
  const db: any = {
    mutations,
    selectQueue,
    select: vi.fn(() => statement()),
    insert: vi.fn(() => statement("insert")),
    update: vi.fn(() => statement("update")),
    delete: vi.fn(() => statement("delete")),
    transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(db)),
  };
  return db;
}

const revision = "2026-08-09T00:00:00.000Z";

describe("variant deletion", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes a variant linked to MISA locally and leaves its MISA product alone", async () => {
    const db = createDb();
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(readProduct)
      .mockResolvedValueOnce({
        id: 7,
        updatedAt: revision,
        variants: [
          {
            id: 1,
            isDefault: true,
            misaSyncStatus: "pending",
            misaProductId: null,
            customizationMedia: null,
          },
          {
            id: 2,
            isDefault: false,
            misaSyncStatus: "synced",
            misaProductId: 101,
            customizationMedia: null,
          },
        ],
      } as never)
      .mockResolvedValueOnce({ id: 7, updatedAt: revision, variants: [] } as never);
    db.selectQueue.push(null);

    const response = await productVariantDeleteRoute.request(
      "/7/variants/2",
      {
        method: "DELETE",
        headers: { "If-Match": revision },
      },
      {} as never,
    );

    expect(response.status).toBe(200);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.mutations.filter((mutation: Mutation) => mutation.kind === "insert")).toEqual([]);
  });
});
