import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({ getDb: vi.fn(() => ({})) }));
vi.mock("../../lib/admin-session", () => ({ getAdminSession: vi.fn() }));
vi.mock("../../lib/pricing/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/pricing/store")>()),
  getPricingConfigStore: vi.fn(),
}));

import { getAdminSession } from "../../lib/admin-session";
import { SEED_PRICING_TABLE } from "../../lib/pricing/seed-defaults";
import { createMemoryStore, getPricingConfigStore } from "../../lib/pricing/store";
import type { PricingTablePayload, WardZoningPayload } from "../../lib/pricing/types";
import { readWorkbook, writePricingTemplate, writeWardZoningTemplate } from "../../lib/pricing/xlsx";
import { adminRoute } from "./index";

function signInAs(role: "admin" | "super-admin" | null, id = role === "super-admin" ? "boss" : "staff") {
  vi.mocked(getAdminSession).mockResolvedValue(role ? ({ user: { id, role, banned: false } } as never) : null);
}

function createFakeStorage() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    async put(key: string, value: Uint8Array) {
      objects.set(key, new Uint8Array(value));
    },
    async get(key: string) {
      const bytes = objects.get(key);
      return bytes ? { arrayBuffer: async () => bytes.buffer.slice(0) } : null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

let store: ReturnType<typeof createMemoryStore>;
let storage: ReturnType<typeof createFakeStorage>;
const env = () => ({ CUSTOMIZATION_ASSETS: storage });

const ZONING: WardZoningPayload = {
  wards: [
    { code: "00004", name: "Phường Ba Đình", level: "Phường", provinceCode: "01", provinceName: "Thành phố Hà Nội", region: "NOI_THANH" },
    { code: "00169", name: "Xã Sóc Sơn", level: "Xã", provinceCode: "01", provinceName: "Thành phố Hà Nội", region: "NGOAI_THANH" },
    { code: "07192", name: "Đặc khu Cô Tô", level: "Đặc khu", provinceCode: "22", provinceName: "Tỉnh Quảng Ninh", region: "TINH_CON_LAI" },
  ],
};

function withSeason(percent: number): PricingTablePayload {
  return { ...structuredClone(SEED_PRICING_TABLE), seasonFactorBps: percent * 100 };
}

function withoutRegion(region: string): PricingTablePayload {
  const payload = structuredClone(SEED_PRICING_TABLE);
  payload.regions = payload.regions.filter((code) => code !== region);
  for (const row of payload.rows) delete row.coefficients[region];
  return payload;
}

async function upload(kind: "pricing_table" | "ward_zoning", bytes: Uint8Array, name = "bang-gia.xlsx") {
  const form = new FormData();
  form.append("file", new File([bytes as Uint8Array<ArrayBuffer>], name));
  return adminRoute.request(`/pricing-config/${kind}/upload`, { method: "POST", body: form }, env());
}

const uploadPricing = async (payload: PricingTablePayload) => upload("pricing_table", await writePricingTemplate(payload));
const uploadZoning = async (payload: WardZoningPayload) =>
  upload("ward_zoning", await writeWardZoningTemplate(payload, [...SEED_PRICING_TABLE.regions]), "phan-vung-xa.xlsx");

const post = (path: string, body?: unknown) =>
  adminRoute.request(
    `/pricing-config${path}`,
    body === undefined
      ? { method: "POST" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    env(),
  );

const statusOf = (id: number) => store.rows.find((row) => row.id === id)?.status;

describe("admin pricing config API", () => {
  beforeEach(() => {
    store = createMemoryStore();
    storage = createFakeStorage();
    vi.mocked(getPricingConfigStore).mockReturnValue(store);
  });

  it("returns 401 to an unauthenticated upload", async () => {
    signInAs(null);
    const res = await uploadPricing(SEED_PRICING_TABLE);
    expect(res.status).toBe(401);
    expect(store.rows).toHaveLength(0);
  });

  it("activates a super-admin upload immediately", async () => {
    signInAs("super-admin");
    const res = await uploadZoning(ZONING);
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.version).toMatchObject({ kind: "ward_zoning", status: "active", reviewedBy: { id: "boss" }, hasSourceFile: true });
    expect(body.diff).toMatchObject({ kind: "ward_zoning", addedCount: 3 });
  });

  it("keeps an admin upload pending with its diff while the active version stays in use", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    signInAs("admin");

    const res = await uploadPricing(withSeason(120));
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.version).toMatchObject({ status: "pending", uploadedBy: { id: "staff" }, reviewedBy: null });
    expect(body.diff.seasonFactor).toEqual({ fromBps: 10000, toBps: 12000 });
    expect(statusOf(1)).toBe("active");
  });

  it("replaces an earlier pending upload, marking it rejected with note 'replaced'", async () => {
    signInAs("admin");
    await uploadPricing(withSeason(110));
    await uploadPricing(withSeason(120));
    expect(store.rows.map(({ id, status, reviewNote }) => ({ id, status, reviewNote }))).toEqual([
      { id: 1, status: "rejected", reviewNote: "replaced" },
      { id: 2, status: "pending", reviewNote: null },
    ]);
  });

  it("returns every validation error with sheet, row and column and stores nothing", async () => {
    signInAs("super-admin");
    const sheets = await readWorkbook(await writeWardZoningTemplate(ZONING, [...SEED_PRICING_TABLE.regions]));
    expect(sheets[0]!.name).toBe("Phân vùng xã");
    const broken = { ...ZONING, wards: [{ ...ZONING.wards[0]!, region: "" }, ZONING.wards[0]!] };
    const res = await upload("ward_zoning", await writeWardZoningTemplate(broken as WardZoningPayload, ["NOI_THANH"]));
    expect(res.status).toBe(422);
    const body = (await res.json()) as any;
    expect(body.error).toBe("validation_failed");
    expect(body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheet: "Phân vùng xã", row: 2, column: "REGION", code: "region_missing" }),
        expect.objectContaining({ sheet: "Phân vùng xã", row: 3, column: "WARD_CODE", code: "ward_code_duplicate" }),
      ]),
    );
    expect(store.rows).toHaveLength(0);
    expect(storage.objects.size).toBe(0);
  });

  it("rejects a file that is not a workbook with file_invalid", async () => {
    signInAs("admin");
    const res = await upload("pricing_table", new TextEncoder().encode("hello"));
    expect(res.status).toBe(422);
    expect(((await res.json()) as any).errors[0].code).toBe("file_invalid");
  });

  it("rejects a zoning upload using a region absent from the active pricing table", async () => {
    signInAs("super-admin");
    await uploadPricing(withoutRegion("TINH_CON_LAI"));
    const res = await uploadZoning(ZONING);
    expect(res.status).toBe(422);
    expect(((await res.json()) as any).errors).toEqual([expect.objectContaining({ code: "region_unknown" })]);
    expect(storage.objects.size).toBe(1);
  });

  it("forbids an admin from approving or rejecting", async () => {
    signInAs("admin");
    await uploadPricing(SEED_PRICING_TABLE);
    expect((await post("/versions/1/approve")).status).toBe(403);
    expect((await post("/versions/1/reject", { note: "no" })).status).toBe(403);
    expect(statusOf(1)).toBe("pending");
  });

  it("lets a super-admin approve a pending version, superseding the previous active one", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    signInAs("admin");
    await uploadPricing(withSeason(120));
    signInAs("super-admin");

    const res = await post("/versions/2/approve");
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).version).toMatchObject({ id: 2, status: "active", reviewedBy: { id: "boss" } });
    expect(statusOf(1)).toBe("superseded");
  });

  it("keeps the version pending when approval fails the cross-file check", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    await uploadZoning({ wards: ZONING.wards.filter((ward) => ward.region !== "NGOAI_THANH") });
    signInAs("admin");
    expect((await uploadPricing(withoutRegion("NGOAI_THANH"))).status).toBe(201);
    signInAs("super-admin");
    await uploadZoning(ZONING); // now 1 ward uses NGOAI_THANH

    const res = await post("/versions/3/approve");
    expect(res.status).toBe(422);
    const body = (await res.json()) as any;
    expect(body.errors).toEqual([expect.objectContaining({ code: "region_in_use", column: "REGION_NGOAI_THANH" })]);
    expect(body.errors[0].message).toContain("1 xã");
    expect(statusOf(3)).toBe("pending");
    expect(statusOf(1)).toBe("active");
  });

  it("requires a note to reject and records it", async () => {
    signInAs("admin");
    await uploadPricing(SEED_PRICING_TABLE);
    signInAs("super-admin");
    expect((await post("/versions/1/reject", { note: "  " })).status).toBe(400);
    const res = await post("/versions/1/reject", { note: "Sai hệ số mùa vụ" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).version).toMatchObject({ status: "rejected", reviewNote: "Sai hệ số mùa vụ" });
  });

  it("returns 409 when approving a version that is not pending", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    expect((await post("/versions/1/approve")).status).toBe(409);
    expect((await post("/versions/99/approve")).status).toBe(404);
  });

  it("restores a superseded version as pending for an admin, referencing the source version", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    await uploadPricing(withSeason(120));
    signInAs("admin");

    const res = await post("/versions/1/restore");
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.version).toMatchObject({ id: 3, status: "pending", restoredFromVersionId: 1 });
    expect(body.diff.seasonFactor).toEqual({ fromBps: 12000, toBps: 10000 });
  });

  it("restores a superseded version as active for a super-admin", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    await uploadPricing(withSeason(120));
    const res = await post("/versions/1/restore");
    expect(((await res.json()) as any).version).toMatchObject({ status: "active", restoredFromVersionId: 1 });
    expect(statusOf(2)).toBe("superseded");
  });

  it("lists history newest first and serves the original uploaded file", async () => {
    signInAs("super-admin");
    await uploadPricing(SEED_PRICING_TABLE);
    signInAs("admin");
    await uploadPricing(withSeason(120));

    const list = await adminRoute.request("/pricing-config/pricing_table/versions", {}, env());
    const body = (await list.json()) as any;
    expect(body.active).toMatchObject({ id: 1, status: "active", sourceFileName: "bang-gia.xlsx" });
    expect(body.pending).toMatchObject({ id: 2, status: "pending", sourceFileName: "bang-gia.xlsx" });
    expect(body.versions).toEqual([]);
    expect(body.nextCursor).toBeNull();
    expect(body.pending).not.toHaveProperty("payloadJson");

    const file = await adminRoute.request("/pricing-config/versions/2/file", {}, env());
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toContain("spreadsheetml");
    const sheets = await readWorkbook(new Uint8Array(await file.arrayBuffer()));
    expect(sheets[0]!.rows[0]![1]).toBe(120);
  });

  describe("version history paging", () => {
    // v1..v5 superseded in turn by super-admin uploads (v6 active), then admin uploads v7 (replaced → rejected) and v8 (pending).
    async function seedHistory() {
      signInAs("super-admin");
      for (const percent of [100, 101, 102, 103, 104, 105]) await uploadPricing(withSeason(percent));
      signInAs("admin");
      await uploadPricing(withSeason(110));
      await uploadPricing(withSeason(120));
    }
    const history = async (query = "") => {
      const res = await adminRoute.request(`/pricing-config/pricing_table/versions${query}`, {}, env());
      return { status: res.status, body: (await res.json()) as any };
    };
    const ids = (versions: Array<{ id: number }>) => versions.map((version) => version.id);

    it("keeps active and pending out of the closed history, newest first", async () => {
      await seedHistory();
      const { status, body } = await history();
      expect(status).toBe(200);
      expect(body.active).toMatchObject({ id: 6, status: "active" });
      expect(body.pending).toMatchObject({ id: 8, status: "pending" });
      expect(body.versions.map((version: any) => [version.id, version.status])).toEqual([
        [7, "rejected"],
        [5, "superseded"],
        [4, "superseded"],
        [3, "superseded"],
        [2, "superseded"],
        [1, "superseded"],
      ]);
      expect(body.nextCursor).toBeNull();
    });

    it("pages with a cursor until the oldest version", async () => {
      await seedHistory();
      const first = await history("?limit=2");
      expect(ids(first.body.versions)).toEqual([7, 5]);
      expect(first.body.nextCursor).toBe(5);

      const second = await history("?limit=2&before=5");
      expect(ids(second.body.versions)).toEqual([4, 3]);
      expect(second.body.nextCursor).toBe(3);
      expect(second.body.active).toMatchObject({ id: 6 });

      const last = await history("?limit=2&before=3");
      expect(ids(last.body.versions)).toEqual([2, 1]);
      expect(last.body.nextCursor).toBeNull();
    });

    it("filters the history to superseded or rejected versions", async () => {
      await seedHistory();
      expect(ids((await history("?status=rejected")).body.versions)).toEqual([7]);
      const superseded = await history("?status=superseded&limit=3");
      expect(ids(superseded.body.versions)).toEqual([5, 4, 3]);
      expect(superseded.body.nextCursor).toBe(3);
    });

    it("defaults to pages of 10", async () => {
      signInAs("super-admin");
      for (let percent = 100; percent <= 112; percent++) await uploadPricing(withSeason(percent));
      const { body } = await history();
      expect(body.versions).toHaveLength(10);
      expect(body.versions[0].id).toBe(12);
      expect(body.nextCursor).toBe(3);
    });

    it("requires an admin session to read the history", async () => {
      signInAs(null);
      expect((await history()).status).toBe(401);
    });

    it("returns empty history with no active or pending version for a fresh kind", async () => {
      signInAs("admin");
      expect((await history()).body).toEqual({ active: null, pending: null, versions: [], nextCursor: null });
    });

    it.each(["?status=active", "?status=pending", "?limit=0", "?limit=51", "?limit=abc", "?before=0", "?before=-1"])(
      "rejects the invalid history query %s with 400",
      async (query) => {
        signInAs("admin");
        const { status, body } = await history(query);
        expect(status).toBe(400);
        expect(body).toEqual({ error: "Invalid history query" });
      },
    );
  });

  it("serves the diff of a pending version against the active one", async () => {
    signInAs("super-admin");
    await uploadZoning(ZONING);
    signInAs("admin");
    const moved = { wards: ZONING.wards.map((ward) => (ward.code === "07192" ? { ...ward, region: "TINH_PHUC_VU" } : ward)) };
    await uploadZoning(moved);

    const res = await adminRoute.request("/pricing-config/versions/2/diff", {}, env());
    const body = (await res.json()) as any;
    expect(body.diff).toMatchObject({ addedCount: 0, removedCount: 0, regionChangedCount: 1 });
    expect(body.diff.regionChanged[0]).toMatchObject({ code: "07192", fromRegion: "TINH_CON_LAI", toRegion: "TINH_PHUC_VU" });
  });

  it("downloads the seed pricing template when nothing is active", async () => {
    signInAs("admin");
    const res = await adminRoute.request("/pricing-config/pricing_table/template", {}, env());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="bang-gia-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const sheets = await readWorkbook(new Uint8Array(await res.arrayBuffer()));
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Bảng giá", "Hướng dẫn"]);
  });

  it("returns 404 for an unknown kind", async () => {
    signInAs("admin");
    expect((await adminRoute.request("/pricing-config/prices/versions", {}, env())).status).toBe(404);
  });

  it("reports pending versions in the summary for the settings badge", async () => {
    signInAs("admin");
    await uploadPricing(SEED_PRICING_TABLE);
    const res = await adminRoute.request("/pricing-config/summary", {}, env());
    expect(await res.json()).toMatchObject({
      pendingCount: 1,
      pending: { pricing_table: { id: 1, status: "pending" }, ward_zoning: null },
    });
  });
});
