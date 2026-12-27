#!/usr/bin/env node
/**
 * Standalone MISA AMIS CRM list fetch (Customers by default, Contacts with --resource Contacts).
 * Saves each raw response page to its own file.
 *
 * - No dependencies, no imports from this repo, no database. Node 20+ only.
 * - Follows https://developer.misa.vn/products-openapi/AMISCRM :
 *     POST {base}/Account              -> token in `data`
 *     GET  {base}/Customers|Contacts?page=&pageSize=<=100&orderBy=&isDescending=
 *   Every call sends `api-key`; business calls also send `Authorization: Bearer <token>`.
 * - The response body is written exactly as received (page-0001.json, page-0002.json, ...).
 *   Nothing is converted or merged; that step comes later.
 * - Re-running skips pages already on disk, so an interrupted run resumes.
 *
 * Usage (from this folder):
 *   node --env-file=.env export.mjs                 # fetch every page
 *   node --env-file=.env export.mjs --max-pages 1   # probe: fetch one page only
 *   node --env-file=.env export.mjs --fresh         # ignore saved pages, fetch again
 *   node --env-file=.env export-contacts.mjs        # same, for Contacts
 *
 * Env: MISA_CLIENT_ID, MISA_CLIENT_SECRET, MISA_API_KEY, optional MISA_BASE_URL
 * (default https://developer.misa.vn/apis/amiscrm/v1).
 *
 * Output holds customer personal data: keep it out of git and shared folders.
 * The script logs counts only, never customer values or credentials.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const DEFAULT_BASE_URL = "https://developer.misa.vn/apis/amiscrm/v1";
const MAX_PAGE_SIZE = 100; // documented maximum
// Documented limits: customers and contacts 200 calls each / 60 s, account 10 calls / 60 s.
const MIN_CALL_INTERVAL_MS = 500; // ~170 calls per minute, under 200

const { values: opts } = parseArgs({
  options: {
    resource: { type: "string", default: "Customers" },
    out: { type: "string" },
    "page-size": { type: "string", default: String(MAX_PAGE_SIZE) },
    "order-by": { type: "string", default: "modified_date" },
    desc: { type: "boolean", default: false },
    "max-pages": { type: "string" },
    fresh: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (opts.help) {
  console.log(
    "Options: --resource <Customers|Contacts> --out <dir> --page-size <1-100> --order-by <field> --desc --max-pages <n> --fresh",
  );
  process.exit(0);
}

const RESOURCES = { customers: "Customers", contacts: "Contacts" };
const resource = RESOURCES[opts.resource.toLowerCase()];
if (!resource) {
  console.error(`Unknown --resource "${opts.resource}". Use Customers or Contacts.`);
  process.exit(1);
}
const outDir = path.resolve(opts.out ?? `misa-${resource.toLowerCase()}-out`);
const pageSize = Math.min(
  Math.max(Number.parseInt(opts["page-size"], 10) || MAX_PAGE_SIZE, 1),
  MAX_PAGE_SIZE,
);
const maxPages = opts["max-pages"] ? Number.parseInt(opts["max-pages"], 10) : Infinity;
const baseUrl = (process.env.MISA_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
const pageFileName = (page) => `page-${String(page).padStart(4, "0")}.json`;

let token = null;
let lastCallAt = 0;

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Missing ${name}. Put it in .env and run: node --env-file=.env export.mjs`);
    process.exit(1);
  }
  return value;
}

function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function describeFailure(status, json) {
  const detail =
    json?.msg ?? json?.DescriptionErrorCode ?? json?.ErrorCode ?? json?.code ?? json?.message;
  return `HTTP ${status}${detail ? ` - ${String(detail).slice(0, 200)}` : ""}`;
}

async function writeAtomic(file, content) {
  const temp = `${file}.tmp`;
  await writeFile(temp, content);
  await rename(temp, file);
}

async function authenticate() {
  const clientId = requireEnv("MISA_CLIENT_ID");
  const clientSecret = requireEnv("MISA_CLIENT_SECRET");
  const apiKey = requireEnv("MISA_API_KEY");
  const response = await fetch(`${baseUrl}/Account`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
  });
  const json = tryParse(await response.text());
  if (!response.ok || json?.success === false || typeof json?.data !== "string" || !json.data) {
    throw new Error(`Could not get a token: ${describeFailure(response.status, json)}`);
  }
  token = json.data;
  log("Authenticated.");
}

/**
 * GET one page, once. Returns the response body text untouched.
 * Any failure stops the run.
 */
async function getPageText(page) {
  const apiKey = requireEnv("MISA_API_KEY");
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    orderBy: opts["order-by"],
    isDescending: String(opts.desc),
  });
  const url = `${baseUrl}/${resource}?${query}`;

  if (!token) await authenticate();

  const wait = lastCallAt + MIN_CALL_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, "api-key": apiKey },
  });
  const text = await response.text();
  const json = tryParse(text);

  if (!response.ok || json?.success === false) {
    // Keep the raw failing response next to the pages so it can be inspected.
    await writeAtomic(path.join(outDir, `page-${String(page).padStart(4, "0")}.error.txt`), text);
    throw new Error(
      `Page ${page} failed: ${describeFailure(response.status, json)} (raw body saved as .error.txt)`,
    );
  }
  return text;
}

/** Only used to decide whether another page exists. Returns null when "data" is not a list. */
function countRecords(text) {
  const data = tryParse(text)?.data;
  if (data === undefined || data === null) return 0;
  return Array.isArray(data) ? data.length : null;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  let fetched = 0;
  let total = 0;

  for (let page = 0; fetched < maxPages; page++) {
    const file = path.join(outDir, pageFileName(page));
    let text = null;
    let saved = false;

    if (!opts.fresh) {
      try {
        text = await readFile(file, "utf8");
        saved = true;
      } catch {
        text = null;
      }
    }
    if (text === null) {
      text = await getPageText(page);
      await writeAtomic(file, text);
      fetched++;
    }

    const count = countRecords(text);
    if (count === null) {
      log(
        `Page ${page}: saved as ${pageFileName(page)}, but "data" is not a list, stopping here. Check the file.`,
      );
      break;
    }
    total += count;
    log(
      `Page ${page}: ${count} records${saved ? " (already saved, skipped)" : ` -> ${pageFileName(page)}`}.`,
    );
    if (count < pageSize) break; // short or empty page is the last one
  }
  log(`Done: ${total} records in the page files under ${outDir}.`);
}

try {
  await main();
} catch (error) {
  console.error(`\nStopped: ${error.message}`);
  console.error("Pages already saved are kept. Run the same command again to resume.");
  process.exit(1);
}
