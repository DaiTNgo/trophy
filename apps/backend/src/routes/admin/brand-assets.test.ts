import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({
  getDb: vi.fn(),
}));

import { getDb } from "../../db/client";
import { adminRoute } from "./index";
import { adminBrandAssetsRoute } from "./brand-assets";

type MutationRecord = {
  kind: "insert" | "update" | "delete";
  values?: unknown;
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
  const chain: any = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    set: vi.fn((value: unknown) => {
      if (kind) mutations.push({ kind, values: value });
      return chain;
    }),
    returning: vi.fn(async () => returningQueue.shift() ?? []),
    limit: vi.fn(() => {
      const row = getQueue.shift();
      return Promise.resolve(row === undefined || row === null ? [] : [row]);
    }),
    values: vi.fn((value: unknown) => {
      if (kind) mutations.push({ kind, values: value });
      return chain;
    }),
    then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(selectQueue.shift() ?? []).then(resolve, reject),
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
    insert: vi.fn(() =>
      createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "insert" }),
    ),
    update: vi.fn(() =>
      createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "update" }),
    ),
    delete: vi.fn(() =>
      createQueryChain({ getQueue, selectQueue, returningQueue, mutations, kind: "delete" }),
    ),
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
    get: vi.fn(async () => ({
      body: new ReadableStream(),
      httpEtag: "etag-admin-font",
      writeHttpMetadata: (headers: Headers) => headers.set("content-type", "font/ttf"),
    })),
  },
};

describe("admin brand assets routes", () => {
  let db: ReturnType<typeof createMockDb>;

  beforeEach(() => {
    db = createMockDb();
    vi.mocked(getDb).mockReturnValue(db as never);
  });

  it("lists brand colors", async () => {
    db.selectQueue.push([{ id: "gold", name: "Gold", hexCode: "#FFD700" }]);

    const res = await adminBrandAssetsRoute.request("/colors", {}, env);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      colors: [{ id: "gold", name: "Gold", hexCode: "#FFD700" }],
    });
  });

  const send = (path: string, method: string, body: string) =>
    adminBrandAssetsRoute.request(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body,
    });

  it.each(["#FFD700", "#fd0"])("creates a brand color with hex code %s", async (hexCode) => {
    const color = { id: "gold", name: "Gold", hexCode };
    db.returningQueue.push([color]);

    const res = await send(
      "/colors",
      "POST",
      JSON.stringify({ ...color, name: " Gold ", createdAt: "x" }),
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ color });
    expect(db.mutations).toEqual([{ kind: "insert", values: color }]);
  });

  it.each([
    [
      "a missing name",
      { id: "gold", hexCode: "#FFD700" },
      "name",
      'Invalid key: Expected "name" but received undefined',
    ],
    [
      "a blank name",
      { id: "gold", name: "  ", hexCode: "#FFD700" },
      "name",
      "Color name is required",
    ],
    ["a non-string id", { id: 1, name: "Gold", hexCode: "#FFD700" }, "id", "Color id is required"],
    [
      "a malformed hex code",
      { id: "gold", name: "Gold", hexCode: "gold" },
      "hexCode",
      "Hex code must look like #RGB or #RRGGBB",
    ],
  ])("rejects a brand color with %s", async (_case, body, path, message) => {
    const res = await send("/colors", "POST", JSON.stringify(body));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: "Validation failed",
      issues: [{ message, path }],
    });
    expect(db.mutations).toEqual([]);
  });

  it.each([
    ["/colors", "POST"],
    ["/fonts", "POST"],
    ["/fonts/champion-serif", "PATCH"],
  ])("rejects malformed and non-object JSON on %s %s", async (path, method) => {
    const malformed = await send(path, method, "{bad");
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toEqual({ error: "Invalid JSON body" });

    expect((await send(path, method, "null")).status).toBe(400);
    expect(db.mutations).toEqual([]);
  });

  it.each([
    [
      "a missing name",
      { id: "champion-serif" },
      "name",
      'Invalid key: Expected "name" but received undefined',
    ],
    [
      "a non-string asset id",
      { id: "champion-serif", name: "Champion Serif", boldAssetId: 5 },
      "boldAssetId",
      "Font asset id must be a string or null",
    ],
  ])("rejects a font family with %s", async (_case, body, path, message) => {
    const res = await send("/fonts", "POST", JSON.stringify(body));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: "Validation failed",
      issues: [{ message, path }],
    });
    expect(db.mutations).toEqual([]);
  });

  it("updates only the font variants that were sent", async () => {
    db.returningQueue.push([{ id: "champion-serif" }]);

    const res = await send(
      "/fonts/champion-serif",
      "PATCH",
      JSON.stringify({ boldAssetId: "font_bold", italicAssetId: null, name: "Ignored" }),
    );

    expect(res.status).toBe(200);
    expect(db.mutations).toEqual([
      { kind: "update", values: { boldAssetId: "font_bold", italicAssetId: null } },
    ]);
  });

  it("rejects a font update with a non-string asset id or no known field", async () => {
    expect(
      (await send("/fonts/champion-serif", "PATCH", JSON.stringify({ boldAssetId: 5 }))).status,
    ).toBe(400);

    const empty = await send("/fonts/champion-serif", "PATCH", JSON.stringify({ name: "Ignored" }));
    expect(empty.status).toBe(400);
    await expect(empty.json()).resolves.toEqual({ error: "No patchable fields provided" });
    expect(db.mutations).toEqual([]);
  });

  it("returns 404 when updating an unknown font family", async () => {
    const res = await send("/fonts/missing", "PATCH", JSON.stringify({ boldAssetId: "font_bold" }));

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "Font family not found" });
  });

  it("creates a font family", async () => {
    db.returningQueue.push([
      {
        id: "champion-serif",
        name: "Champion Serif",
        regularAssetId: "font_regular",
        boldAssetId: null,
        italicAssetId: null,
        boldItalicAssetId: null,
      },
    ]);

    const res = await adminBrandAssetsRoute.request("/fonts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "champion-serif",
        name: "Champion Serif",
        regularAssetId: "font_regular",
      }),
    });

    expect(res.status).toBe(200);
    expect(
      db.mutations.some(
        (entry: MutationRecord) =>
          entry.kind === "insert" &&
          (entry.values as { id?: string; name?: string } | undefined)?.id === "champion-serif",
      ),
    ).toBe(true);
  });

  it.each(["sans", "serif", "script", "Sans", " SCRIPT "])(
    "rejects a font family whose id %j collides with a default font family",
    async (id) => {
      const res = await adminBrandAssetsRoute.request("/fonts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name: "Impostor", regularAssetId: "font_regular" }),
      });

      expect(res.status).toBe(422);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("built-in font family id");
      expect(db.mutations).toEqual([]);
    },
  );

  it("rejects a font family whose id already exists", async () => {
    db.selectQueue.push([{ id: "champion-serif" }]);

    const res = await adminBrandAssetsRoute.request("/fonts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "champion-serif", name: "Champion Serif" }),
    });

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      error: 'A font family with id "champion-serif" already exists.',
    });
    expect(db.mutations).toEqual([]);
  });

  it("serves an uploaded font asset by asset ID", async () => {
    const res = await adminBrandAssetsRoute.request("/fonts/file/font_regular", {}, env as never);

    expect(res.status).toBe(200);
    expect(env.CUSTOMIZATION_ASSETS.get).toHaveBeenCalledWith("fonts/font_regular.ttf");
  });

  it("does not expose the removed legacy icon route directly", async () => {
    const res = await adminBrandAssetsRoute.request("/icons", {}, env);
    expect(res.status).toBe(404);
  });

  it("does not expose the removed legacy icon route through admin routing", async () => {
    queueAdminSession(db);

    const res = await adminRoute.request(
      "/brand-assets/icons",
      {
        headers: {
          Authorization: "Bearer token-1",
        },
      },
      env,
    );

    expect(res.status).toBe(404);
  });
});
