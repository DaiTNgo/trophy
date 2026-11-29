import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { clearActiveConfigCache, loadActivePricingConfig } from "./active-config";
import { computeQuote } from "./quote";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import { parseConfigWorkbook, submitVersion } from "./service";
import { createMemoryStore } from "./store";
import type { WardZoningPayload } from "./types";
import { readWorkbook } from "./xlsx";

const seedDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../seed/pricing");
const readSeed = async (fileName: string) => new Uint8Array(await readFile(path.join(seedDir, fileName)));

describe("committed seed workbooks", () => {
  it("activate on a fresh database and quote 200% for a Hà Nội inner ward, 5 items, 3–5 days", async () => {
    const store = createMemoryStore();
    const actor = { id: "seed", role: "super-admin" };
    for (const [kind, fileName] of [
      ["pricing_table", "bang-gia.xlsx"],
      ["ward_zoning", "phan-vung-xa.xlsx"],
    ] as const) {
      const parsed = parseConfigWorkbook(kind, await readWorkbook(await readSeed(fileName)));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const result = await submitVersion(store, { kind, payload: parsed.payload, actor, sourceFileKey: null, sourceFileName: fileName });
      expect(result.ok && result.version.status).toBe("active");
    }

    clearActiveConfigCache();
    const config = await loadActivePricingConfig(store);
    expect(config.pricing?.payload).toEqual(SEED_PRICING_TABLE);
    const zoning = config.zoning!.payload as WardZoningPayload;
    expect(zoning.wards).toHaveLength(3321);
    expect(config.zoning!.index.provinces).toHaveLength(34);
    expect(zoning.wards.filter((ward) => ward.region === "NGOAI_THANH")).toHaveLength(184);
    expect(config.zoning!.index.byCode.get("07192")).toMatchObject({ name: "Đặc khu Cô Tô", region: "TINH_CON_LAI" });
    expect(config.zoning!.index.byCode.get("00070")?.name).toBe("Phường Hoàn Kiếm");

    const outcome = computeQuote({
      pricing: config.pricing!.payload,
      ward: config.zoning!.index.byCode.get("00004")!,
      daysOptionKey: "3-5",
      lines: [{ variantId: 1, quantity: 5, referencePriceAmount: 200_000, vatRate: null }],
    });
    expect(outcome.ok && outcome.quote.status === "ok" && outcome.quote.selection).toMatchObject({
      coefficientBps: 20_000,
      lines: [{ unitPriceAmount: 400_000 }],
    });
  });
});
