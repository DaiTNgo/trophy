import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({
  getDb: vi.fn(),
}));

import { getDb } from "../../db/client";
import { adminRoute } from "./index";
import { adminClipartRoute } from "./clipart";

type MutationRecord = {
  kind: "insert" | "update" | "delete";
  values?: unknown;
  set?: unknown;
};

function createQueryChain({
  getQueue,
  selectQueue,
  returningQueue,
  mutations,
  kind,
}: {
  getQueue: unknown[];
  selectQueue: unknown[];
  returningQueue: unknown[];
  mutations: MutationRecord[];
  kind?: MutationRecord["kind"];
}) {
  let singleRow = false;
  const chain: any = {
    from: vi.fn(() => chain),
    where: vi.fn(() => {
      if (kind === "delete") mutations.push({ kind });
      return chain;
    }),
    innerJoin: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn((n?: number) => {
      if (n === 1) singleRow = true;
      return chain;
    }),
    offset: vi.fn(() => chain),
    returning: vi.fn(async () => returningQueue.shift() ?? []),
    onConflictDoUpdate: vi.fn(() => chain),
    values: vi.fn((value: unknown) => {
      if (kind) mutations.push({ kind, values: value });
      return chain;
    }),
    set: vi.fn((value: unknown) => {
      if (kind) mutations.push({ kind, set: value });
      return chain;
    }),
    then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) => {
      let result: unknown;
      if (singleRow) {
        const row = getQueue.shift();
        result = row === null || row === undefined ? [] : [row];
      } else {
        result = selectQueue.shift() ?? [];
      }
      return Promise.resolve(result).then(resolve, reject);
    },
    catch: (reject: (error: unknown) => unknown) => Promise.resolve([]).catch(reject),
  };

  return chain;
}

function createMockDb() {
  const getQueue: unknown[] = [];
  const selectQueue: unknown[] = [];
  const returningQueue: unknown[] = [];
  const mutations: MutationRecord[] = [];

  const db: any = {
    getQueue,
    selectQueue,
    returningQueue,
    mutations,
    select: vi.fn(() => createQueryChain({ getQueue, selectQueue, returningQueue, mutations })),
    insert: vi.fn(() => createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "insert" })),
    update: vi.fn(() => createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "update" })),
    delete: vi.fn(() => createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "delete" })),
  };

  return db;
}

function queueAdminSession(db: ReturnType<typeof createMockDb>) {
  db.getQueue.push({
    session: {
      id: "session-1",
      token: "token-1",
      userId: "user-1",
      expiresAt: new Date(Date.now() + 60_000),
    },
    user: {
      id: "user-1",
      name: "admin",
      username: "admin",
      email: "admin@admin.trophy.local",
      role: "super-admin",
      banned: false,
    },
  });
}

const env = {
  CUSTOMIZATION_ASSETS: {
    put: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  },
};

describe("admin clipart routes", () => {
  let db: ReturnType<typeof createMockDb>;

  beforeEach(() => {
    db = createMockDb();
    vi.mocked(getDb).mockReturnValue(db as never);
    env.CUSTOMIZATION_ASSETS.put.mockReset();
    env.CUSTOMIZATION_ASSETS.put.mockImplementation(async () => undefined);
    env.CUSTOMIZATION_ASSETS.delete.mockReset();
    env.CUSTOMIZATION_ASSETS.delete.mockImplementation(async () => undefined);
  });

  it("lists clipart categories", async () => {
    db.selectQueue.push([
      {
        id: "sports",
        name: "Sports",
        active: true,
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 2,
      },
    ]);
    db.selectQueue.push([
      {
        categoryId: "sports",
        active: true,
      },
      {
        categoryId: "sports",
        active: false,
      },
    ]);

    const res = await adminClipartRoute.request("/categories", {}, env);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      categories: [
        {
          id: "sports",
          name: "Sports",
          nameTranslations: { vi: "Sports", en: "" },
          active: true,
          sortOrder: 0,
          createdAt: 1,
          updatedAt: 2,
          activeAssetCount: 1,
        },
      ],
    });
  });

  it("creates a clipart category", async () => {
    db.returningQueue.push([
      {
        id: "sports",
        name: "Sports",
        active: true,
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const res = await adminClipartRoute.request("/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Sports" }),
    });

    expect(res.status).toBe(201);
    expect(
      db.mutations.some(
        (entry: MutationRecord) =>
          entry.kind === "insert" && (entry.values as { name?: string } | undefined)?.name === "Sports",
      ),
    ).toBe(true);
  });

  it("persists category name translations and hydrates them in the create response", async () => {
    db.returningQueue.push([
      {
        id: "sports",
        name: "Sports",
        active: true,
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    db.selectQueue.push([]);
    db.selectQueue.push([]);
    db.selectQueue.push([
      {
        ownerType: "clipart_category",
        ownerKey: "sports",
        fieldName: "name",
        locale: "vi",
        value: "Thể thao",
      },
      {
        ownerType: "clipart_category",
        ownerKey: "sports",
        fieldName: "name",
        locale: "en",
        value: "Sports EN",
      },
    ]);

    const res = await adminClipartRoute.request("/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Sports", nameTranslations: { vi: "Thể thao", en: "Sports EN" } }),
    });

    expect(res.status).toBe(201);
    const data = await res.json() as any;
    expect(data.category.nameTranslations).toEqual({ vi: "Thể thao", en: "Sports EN" });

    const translationInserts = db.mutations.filter(
      (entry: MutationRecord) =>
        entry.kind === "insert" &&
        (entry.values as { ownerType?: string; locale?: string; value?: string } | undefined)?.ownerType ===
          "clipart_category",
    );
    expect(translationInserts).toHaveLength(2);
    expect(translationInserts.map((entry: MutationRecord) => (entry.values as any).locale)).toEqual(["vi", "en"]);
    expect(translationInserts.map((entry: MutationRecord) => (entry.values as any).value)).toEqual([
      "Thể thao",
      "Sports EN",
    ]);
  });

  it("lists clipart categories with hydrated name translations", async () => {
    db.selectQueue.push([
      {
        id: "sports",
        name: "Thể thao",
        active: true,
        sortOrder: 0,
        createdAt: 1,
        updatedAt: 2,
      },
    ]);
    db.selectQueue.push([
      {
        categoryId: "sports",
        active: true,
      },
    ]);
    db.selectQueue.push([
      {
        ownerType: "clipart_category",
        ownerKey: "sports",
        fieldName: "name",
        locale: "en",
        value: "Sports",
      },
    ]);

    const res = await adminClipartRoute.request("/categories", {}, env);

    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.categories[0].nameTranslations).toEqual({ vi: "Thể thao", en: "Sports" });
  });

  it("uploads a validated clipart batch for a category", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: true,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    db.returningQueue.push([
      {
        id: "clipart_star",
        categoryId: "sports",
        sourceAssetId: "asset_star",
        name: "Star",
        fileName: "star.svg",
        previewUrl: "/api/assets/customizations/asset_star/content",
        mimeType: "image/svg+xml",
        sourceWidthPx: 128,
        sourceHeightPx: 128,
        active: true,
        createdAt: 10,
        updatedAt: 10,
      },
    ]);

    const formData = new FormData();
    formData.set("namesJson", JSON.stringify([{ name: "Star" }]));
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "star.svg",
        { type: "image/svg+xml" },
      ),
    );

    const res = await adminClipartRoute.request(
      "/categories/sports/assets/batch",
      {
        method: "POST",
        body: formData,
      },
      env,
    );

    expect(res.status).toBe(201);
    const data = await res.json() as any;
    expect(data.assets[0].previewUrl).toBe("http://localhost/api/assets/customizations/asset_star/content");

    expect(env.CUSTOMIZATION_ASSETS.put).toHaveBeenCalledTimes(1);
    expect(
      db.mutations.some(
        (entry: MutationRecord) =>
          entry.kind === "insert" &&
          (entry.values as { name?: string; categoryId?: string } | undefined)?.name === "Star",
      ),
    ).toBe(true);
  });

  it("persists per-asset name translations during batch uploads", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: true,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    db.returningQueue.push([
      {
        id: "clipart_star",
        categoryId: "sports",
        sourceAssetId: "asset_star",
        name: "Star",
        fileName: "star.svg",
        previewUrl: "/api/assets/customizations/asset_star/content",
        mimeType: "image/svg+xml",
        sourceWidthPx: 128,
        sourceHeightPx: 128,
        active: true,
        createdAt: 10,
        updatedAt: 10,
      },
    ]);
    db.selectQueue.push([]);
    db.selectQueue.push([]);
    db.selectQueue.push([]);
    db.selectQueue.push([
      {
        ownerType: "clipart_asset",
        ownerKey: "clipart_star",
        fieldName: "name",
        locale: "vi",
        value: "Star",
      },
      {
        ownerType: "clipart_asset",
        ownerKey: "clipart_star",
        fieldName: "name",
        locale: "en",
        value: "Star EN",
      },
    ]);

    const formData = new FormData();
    formData.set("namesJson", JSON.stringify([{ name: "Star", nameTranslations: { en: "Star EN" } }]));
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "star.svg",
        { type: "image/svg+xml" },
      ),
    );

    const res = await adminClipartRoute.request(
      "/categories/sports/assets/batch",
      {
        method: "POST",
        body: formData,
      },
      env,
    );

    expect(res.status).toBe(201);
    const data = await res.json() as any;
    expect(data.assets[0].nameTranslations).toEqual({ vi: "Star", en: "Star EN" });

    const translationInserts = db.mutations.filter(
      (entry: MutationRecord) =>
        entry.kind === "insert" &&
        (entry.values as { ownerType?: string; locale?: string; value?: string } | undefined)?.ownerType ===
          "clipart_asset",
    );
    expect(translationInserts).toHaveLength(2);
    expect(translationInserts.map((entry: MutationRecord) => (entry.values as any).locale)).toEqual(["vi", "en"]);
    expect(translationInserts.map((entry: MutationRecord) => (entry.values as any).value)).toEqual([
      "Star",
      "Star EN",
    ]);
  });

  it("rejects duplicate files inside a clipart batch", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: true,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    const formData = new FormData();
    formData.set("namesJson", JSON.stringify([{ name: "Star" }, { name: "Star 2" }]));
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "duplicate.svg",
        { type: "image/svg+xml" },
      ),
    );
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "duplicate.svg",
        { type: "image/svg+xml" },
      ),
    );

    const res = await adminClipartRoute.request(
      "/categories/sports/assets/batch",
      {
        method: "POST",
        body: formData,
      },
      env,
    );

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      error: "Duplicate files in the same clipart batch are not allowed",
      rowErrors: [{ row: 2, message: "Duplicate files in the same clipart batch are not allowed" }],
    });
    expect(env.CUSTOMIZATION_ASSETS.put).not.toHaveBeenCalled();
  });

  it("returns absolute preview URLs when listing clipart assets", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: true,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    db.selectQueue.push([
      {
        id: "clipart_star",
        categoryId: "sports",
        sourceAssetId: "asset_star",
        name: "Star",
        fileName: "star.svg",
        previewUrl: "/api/assets/customizations/asset_star/content", // relative in DB
        mimeType: "image/svg+xml",
        sourceWidthPx: 128,
        sourceHeightPx: 128,
        active: true,
        createdAt: 10,
        updatedAt: 10,
      },
    ]);

    const res = await adminClipartRoute.request("http://localhost:8787/categories/sports/assets", {}, env);

    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(data.assets).toHaveLength(1);
    expect(data.assets[0].previewUrl).toBe("http://localhost:8787/api/assets/customizations/asset_star/content");
  });

  it("rejects clipart asset listing for a missing category", async () => {
    db.getQueue.push(null);

    const res = await adminClipartRoute.request("/categories/missing/assets", {}, env);

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      error: "Clipart category not found",
    });
  });

  it("deletes the clipart asset and its stored source object", async () => {
    db.getQueue.push(
      {
        id: "clipart_star",
        categoryId: "sports",
        sourceAssetId: "asset_star",
        name: "Star",
        fileName: "star.svg",
        previewUrl: "/api/assets/customizations/asset_star/content",
        mimeType: "image/svg+xml",
        sourceWidthPx: 128,
        sourceHeightPx: 128,
        active: true,
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: "asset_star",
        objectKey: "clipart/sports/clipart_star/source.svg",
        previewObjectKey: null,
      },
    );

    const res = await adminClipartRoute.request(
      "/assets/clipart_star",
      { method: "DELETE" },
      env,
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ success: true });
    expect(env.CUSTOMIZATION_ASSETS.delete).toHaveBeenCalledWith(
      "clipart/sports/clipart_star/source.svg",
    );
    expect(db.mutations).toEqual([
      { kind: "delete" },
      { kind: "delete" },
    ]);
  });

  it("rejects clipart batch uploads for an inactive category", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: false,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });

    const formData = new FormData();
    formData.set("namesJson", JSON.stringify([{ name: "Star" }]));
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "star.svg",
        { type: "image/svg+xml" },
      ),
    );

    const res = await adminClipartRoute.request(
      "/categories/sports/assets/batch",
      {
        method: "POST",
        body: formData,
      },
      env,
    );

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      error: "Clipart category is inactive",
    });
  });

  it("cleans up persisted clipart batch work when a later file fails", async () => {
    db.getQueue.push({
      id: "sports",
      name: "Sports",
      active: true,
      sortOrder: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    db.returningQueue.push([
      {
        id: "clipart_star",
        categoryId: "sports",
        sourceAssetId: "asset_star",
        name: "Star",
        fileName: "star.svg",
        previewUrl: "/api/assets/customizations/asset_star/content",
        mimeType: "image/svg+xml",
        sourceWidthPx: 128,
        sourceHeightPx: 128,
        active: true,
        createdAt: 10,
        updatedAt: 10,
      },
    ]);
    env.CUSTOMIZATION_ASSETS.put
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => {
        throw new Error("storage failure");
      });

    const formData = new FormData();
    formData.set("namesJson", JSON.stringify([{ name: "Star" }, { name: "Shield" }]));
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#000"/></svg>'],
        "star.svg",
        { type: "image/svg+xml" },
      ),
    );
    formData.append(
      "files",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="48" fill="#000"/></svg>'],
        "shield.svg",
        { type: "image/svg+xml" },
      ),
    );

    const res = await adminClipartRoute.request(
      "/categories/sports/assets/batch",
      {
        method: "POST",
        body: formData,
      },
      env,
    );

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: "Failed to upload clipart batch",
    });
    expect(env.CUSTOMIZATION_ASSETS.delete).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledTimes(2);
  });

  it("rejects unauthenticated access to the protected clipart route", async () => {
    const res = await adminRoute.request("/customization/clipart/categories", {}, env);

    expect(res.status).toBe(401);
  });

  it("allows authenticated admins to access clipart categories through the protected route", async () => {
    queueAdminSession(db);
    db.selectQueue.push([]);
    db.selectQueue.push([]);

    const res = await adminRoute.request(
      "/customization/clipart/categories",
      {
        headers: {
          Authorization: "Bearer token-1",
        },
      },
      env,
    );

    expect(res.status).toBe(200);
  });
});
