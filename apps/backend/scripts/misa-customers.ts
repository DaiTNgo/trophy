// MISA Customer and Contact mirror helper.
// Usage (from the repo root; reads .env.development, DATABASE_URL defaults to the local database):
//   pnpm --filter backend misa:customers probe     read-only: fetch the first page and report which fields MISA returns
//   pnpm --filter backend misa:customers backfill  load every Customer and Contact
//   pnpm --filter backend misa:customers sync      one incremental sync (changes since the watermark)
// In the production image: docker compose exec backend node dist/backend/misa-customers.js sync
// The backend backfills an empty database and then syncs once a day by itself; use these to do it now.
// `probe` writes nothing and prints field names and counts only, never names, phones or emails.
import { getAppBindings } from "../src/lib/env";
import { fetchMisaCustomerPageRaw, isMisaConfigured } from "../src/lib/misa";
import { normalizeMirroredCustomer } from "../src/lib/misa-customer-mirror";
import {
  backfillMisaContacts,
  backfillMisaCustomers,
  syncChangedMisaContacts,
  syncChangedMisaCustomers,
} from "../src/lib/misa-customer-sync";

async function probe(env: ReturnType<typeof getAppBindings>) {
  const records = await fetchMisaCustomerPageRaw(env, 0);
  console.log(`first page returned ${records.length} record(s)`);
  if (records.length === 0) return;

  const keys = new Map<string, number>();
  for (const record of records) {
    for (const [key, value] of Object.entries((record ?? {}) as Record<string, unknown>)) {
      if (value !== null && value !== "" && value !== undefined)
        keys.set(key, (keys.get(key) ?? 0) + 1);
    }
  }
  console.log("\nfields with a value (field: records out of " + records.length + "):");
  for (const [key, count] of [...keys].sort()) console.log(`  ${key}: ${count}`);

  const usable = records.map(normalizeMirroredCustomer).filter((row) => row !== null);
  const has = (pick: (row: NonNullable<(typeof usable)[number]>) => unknown) =>
    usable.filter((row) => pick(row)).length;
  console.log(
    `\nusable by the mirror (has id and account_number): ${usable.length}/${records.length}`,
  );
  console.log(
    `  tax_code: ${has((r) => r.taxCode)}  office_tel: ${has((r) => r.phone)}  office_email: ${has((r) => r.email)}  modified_date: ${has((r) => r.modifiedAt)}`,
  );
  const first = records[0] as Record<string, unknown>;
  console.log(
    `\nfirst record: id field = ${["id", "ID"].find((k) => first[k] !== undefined) ?? "(none)"}, modified_date type = ${typeof first.modified_date}`,
  );
}

async function main() {
  const command = process.argv[2] ?? "probe";
  const env = getAppBindings();
  if (!isMisaConfigured(env)) throw new Error("Set MISA_CLIENT_ID and MISA_CLIENT_SECRET first");

  if (command === "probe") return probe(env);
  if (command === "backfill") {
    // Each call reads up to 20 pages and resumes from the stored page.
    for (const [name, backfill] of [
      ["Customers", backfillMisaCustomers],
      ["Contacts", backfillMisaContacts],
    ] as const) {
      for (;;) {
        const result = await backfill(env);
        console.log(`backfill: +${result.upserted} ${name}, done=${result.done}`);
        if (result.done) break;
      }
    }
    return;
  }
  if (command === "sync") {
    console.log(`sync: ${(await syncChangedMisaCustomers(env)).upserted} Customer(s) updated`);
    console.log(`sync: ${(await syncChangedMisaContacts(env)).upserted} Contact(s) updated`);
    return;
  }
  throw new Error(`Unknown command "${command}" (probe | backfill | sync)`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
