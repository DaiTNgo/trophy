// Activates the seed pricing table and ward zoning (seed/pricing/*.xlsx) as a super-admin upload.
// Usage: DATABASE_URL=... pnpm --filter backend seed:pricing [-- --force]
// Without --force, a kind that already has an active version is left untouched.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { users } from "../src/db/schema";
import { clearActiveConfigCache, loadActivePricingConfig } from "../src/lib/pricing/active-config";
import { computeQuote } from "../src/lib/pricing/quote";
import { parseConfigWorkbook, submitVersion } from "../src/lib/pricing/service";
import { getPricingConfigStore } from "../src/lib/pricing/store";
import type { PricingConfigKind } from "../src/lib/pricing/types";
import { readWorkbook, XLSX_CONTENT_TYPE } from "../src/lib/pricing/xlsx";
import { getStorage } from "../src/lib/storage";

const seedDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../seed/pricing");
const FILES: Array<{ kind: PricingConfigKind; fileName: string }> = [
  // Pricing first: ward zoning is cross-checked against the active pricing regions.
  { kind: "pricing_table", fileName: "bang-gia.xlsx" },
  { kind: "ward_zoning", fileName: "phan-vung-xa.xlsx" },
];

async function main() {
  const force = process.argv.includes("--force");
  const db = getDb();
  const store = getPricingConfigStore();
  const storage = getStorage(process.env.STORAGE_DIR);
  const [superAdmin] = await db.select({ id: users.id }).from(users).where(eq(users.role, "super-admin")).limit(1);
  const actor = { id: superAdmin?.id ?? "seed", role: "super-admin" };

  for (const { kind, fileName } of FILES) {
    if (!force && (await store.findByStatus(kind, "active"))) {
      console.log(`${kind}: already active, skipped (use --force to replace).`);
      continue;
    }
    const bytes = new Uint8Array(await readFile(path.join(seedDir, fileName)));
    const parsed = parseConfigWorkbook(kind, await readWorkbook(bytes));
    if (!parsed.ok) throw new Error(`${fileName} is invalid: ${JSON.stringify(parsed.errors.slice(0, 5))}`);

    const key = `pricing-config/${kind}/seed-${crypto.randomUUID()}.xlsx`;
    await storage.put(key, bytes, { httpMetadata: { contentType: XLSX_CONTENT_TYPE } });
    const result = await submitVersion(store, {
      kind,
      payload: parsed.payload,
      actor,
      sourceFileKey: key,
      sourceFileName: fileName,
    });
    if (!result.ok) throw new Error(`${kind} activation failed: ${JSON.stringify("errors" in result ? result.errors : result.reason)}`);
    console.log(`${kind}: activated version ${result.version.id}.`);
  }

  // Seed check: Hà Nội inner ward, 5 items, 3–5 days → coefficient 200%.
  clearActiveConfigCache();
  const config = await loadActivePricingConfig(store);
  const ward = config.zoning?.payload.wards.find((candidate) => candidate.provinceCode === "01" && candidate.region === "NOI_THANH");
  const outcome =
    config.pricing && ward
      ? computeQuote({
          pricing: config.pricing.payload,
          ward,
          daysOptionKey: "3-5",
          lines: [{ variantId: 0, quantity: 5, referencePriceAmount: 200_000, vatRate: null }],
        })
      : null;
  const coefficient = outcome?.ok && outcome.quote.status === "ok" ? outcome.quote.selection?.coefficientBps : null;
  if (coefficient !== 20_000) throw new Error(`Seed check failed: expected 200% for ${ward?.name ?? "Hà Nội"}, got ${coefficient}`);
  console.log(`Seed check OK: ${ward!.name} × 5 items × 3–5 days → 200% (unit 400.000 ₫ from 200.000 ₫).`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
