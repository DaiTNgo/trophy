import { logger } from "./logger";
import type { AppBindings } from "./env";
import {
  MISA_CUSTOMER_PAGE_SIZE,
  fetchMisaContactPage,
  fetchMisaCustomerPage,
  isMisaConfigured,
} from "./misa";
import { upsertMirroredContacts, type MirroredContact } from "./misa-contact-mirror";
import {
  CONTACT_SYNC,
  CUSTOMER_SYNC,
  describeMirrorError,
  readMirrorSyncState,
  upsertMirroredCustomers,
  writeMirrorSyncState,
  type MirroredCustomer,
} from "./misa-customer-mirror";

/** Pages one run may read (the next backfill run resumes where this one stopped). */
const MAX_PAGES_PER_RUN = 20;
/** Far above any real day of changes; only stops a runaway read. */
const MAX_SYNC_PAGES = 200;
const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** One MISA list copied into the database. */
type Mirror<Row extends { modifiedAt: Date | null }> = {
  name: string;
  stateId: number;
  /** One page, newest-modified first; `received` also counts records the mirror cannot use. */
  fetchPage: (bindings: AppBindings, page: number) => Promise<{ rows: Row[]; received: number }>;
  upsert: (bindings: AppBindings, rows: Row[]) => Promise<void>;
};

const customerMirror: Mirror<MirroredCustomer> = {
  name: "customers",
  stateId: CUSTOMER_SYNC,
  fetchPage: async (bindings, page) => {
    const { customers, received } = await fetchMisaCustomerPage(bindings, page);
    return { rows: customers, received };
  },
  upsert: (bindings, rows) => upsertMirroredCustomers(bindings, rows),
};

const contactMirror: Mirror<MirroredContact> = {
  name: "contacts",
  stateId: CONTACT_SYNC,
  fetchPage: async (bindings, page) => {
    const { contacts, received } = await fetchMisaContactPage(bindings, page);
    return { rows: contacts, received };
  },
  upsert: (bindings, rows) => upsertMirroredContacts(bindings, rows),
};

function newest(rows: Array<{ modifiedAt: Date | null }>, current: Date | null) {
  let result = current;
  for (const { modifiedAt } of rows) {
    if (modifiedAt && (!result || modifiedAt > result)) result = modifiedAt;
  }
  return result;
}

/** Loads the whole MISA list, resuming from the stored page; finishes by marking the mirror ready. */
async function backfill<Row extends { modifiedAt: Date | null }>(
  bindings: AppBindings,
  mirror: Mirror<Row>,
) {
  const state = await readMirrorSyncState(bindings, mirror.stateId);
  if (state.backfilledAt) return { done: true, upserted: 0 };

  let page = state.backfillNextPage;
  let watermark = state.watermark;
  let upserted = 0;
  for (let read = 0; read < MAX_PAGES_PER_RUN; read += 1, page += 1) {
    const { rows, received } = await mirror.fetchPage(bindings, page);
    await mirror.upsert(bindings, rows);
    upserted += rows.length;
    // Page 0 (MISA counts from 0) holds the newest change. Anything edited while the backfill runs
    // is newer than this and gets picked up by the incremental sync afterwards.
    if (page === 0) watermark = newest(rows, watermark);
    if (received < MISA_CUSTOMER_PAGE_SIZE) {
      await writeMirrorSyncState(
        bindings,
        { watermark, backfilledAt: new Date(), backfillNextPage: page, lastSyncedAt: new Date() },
        mirror.stateId,
      );
      return { done: true, upserted };
    }
    await writeMirrorSyncState(bindings, { watermark, backfillNextPage: page + 1 }, mirror.stateId);
  }
  return { done: false, upserted };
}

/**
 * Reads newest-first and stops at the first record not newer than the stored watermark, so a run
 * with nothing new costs one request.
 */
async function syncChanged<Row extends { modifiedAt: Date | null }>(
  bindings: AppBindings,
  mirror: Mirror<Row>,
) {
  const state = await readMirrorSyncState(bindings, mirror.stateId);
  if (!state.backfilledAt) return { upserted: 0 };

  let watermark = state.watermark;
  let upserted = 0;
  for (let page = 0; page < MAX_SYNC_PAGES; page += 1) {
    const { rows, received } = await mirror.fetchPage(bindings, page);
    const known = rows.findIndex(
      ({ modifiedAt }) => state.watermark && modifiedAt && modifiedAt <= state.watermark,
    );
    const changed = known === -1 ? rows : rows.slice(0, known);
    await mirror.upsert(bindings, changed);
    upserted += changed.length;
    watermark = newest(changed, watermark);
    if (known !== -1 || received < MISA_CUSTOMER_PAGE_SIZE) break;
  }
  await writeMirrorSyncState(bindings, { watermark, lastSyncedAt: new Date() }, mirror.stateId);
  return { upserted };
}

export const backfillMisaCustomers = (bindings: AppBindings) => backfill(bindings, customerMirror);
export const backfillMisaContacts = (bindings: AppBindings) => backfill(bindings, contactMirror);
export const syncChangedMisaCustomers = (bindings: AppBindings) =>
  syncChanged(bindings, customerMirror);
export const syncChangedMisaContacts = (bindings: AppBindings) =>
  syncChanged(bindings, contactMirror);

/** Catch up on recent changes right now (a duplicate MST showed the mirror is behind). */
export async function refreshMisaCustomerMirror(bindings: AppBindings) {
  await syncChangedMisaCustomers(bindings);
}

async function runDaily<Row extends { modifiedAt: Date | null }>(
  env: AppBindings,
  mirror: Mirror<Row>,
  now: Date,
) {
  try {
    const state = await readMirrorSyncState(env, mirror.stateId);
    if (!state.backfilledAt) {
      logger.info(await backfill(env, mirror), `[misa-${mirror.name}] backfill run`);
      return;
    }
    if (state.lastSyncedAt && now.getTime() - state.lastSyncedAt.getTime() < SYNC_INTERVAL_MS)
      return;
    logger.info(await syncChanged(env, mirror), `[misa-${mirror.name}] daily sync`);
  } catch (err) {
    logger.error(describeMirrorError(err), `[misa-${mirror.name}] sync failed`);
  }
}

/**
 * Scheduled task, called every few minutes: asks MISA for changes once a day. The last run is kept in
 * the database, so restarts neither repeat nor skip it, and a failed run is tried again next time.
 * An empty mirror is backfilled first. Customers and Contacts succeed or fail on their own.
 */
export async function processMisaCustomerSync(env: AppBindings, now = new Date()) {
  if (!isMisaConfigured(env)) return;
  await runDaily(env, customerMirror, now);
  await runDaily(env, contactMirror, now);
}
