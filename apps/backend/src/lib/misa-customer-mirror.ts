import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { misaCustomerSyncState, misaCustomers } from "../db/schema";
import type { AppBindings } from "./env";
import { sanitizeLogText } from "./log-sanitize";
import { normalizePhoneForLookup, normalizeVietnamTaxId } from "./order-utils";

/** A MISA Customer as the mirror stores it. */
export type MirroredCustomer = {
  misaId: string;
  accountNumber: string;
  accountName: string;
  taxCode: string;
  phone: string;
  email: string;
  isPersonal: boolean;
  modifiedAt: Date | null;
};

/** Rows of `misa_customer_sync_state`. */
export const CUSTOMER_SYNC = 1;
export const CONTACT_SYNC = 2;

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * One spelling per Vietnamese phone number, so "+84 901…", "84901…" and "901…" all match "0901…".
 * Anything else keeps its digits as they are.
 */
export function mirrorPhoneKey(value: string) {
  const digits = normalizePhoneForLookup(value);
  const national =
    /^84(0?)(\d{9})$/.exec(digits)?.[2] ?? (/^[35789]\d{8}$/.test(digits) ? digits : null);
  return national ? `0${national}` : digits;
}

/** Reads one `Customers` record from MISA; null when it has no id or no code. */
export function normalizeMirroredCustomer(value: unknown): MirroredCustomer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawId = record.id ?? record.ID;
  const misaId = typeof rawId === "number" || typeof rawId === "string" ? String(rawId).trim() : "";
  const accountNumber = text(record.account_number);
  if (!misaId || !accountNumber) return null;
  const taxCode = normalizeVietnamTaxId(text(record.tax_code));
  const modified = record.modified_date ?? record.modified_on;
  const modifiedAt = typeof modified === "string" ? new Date(modified) : null;
  return {
    misaId,
    accountNumber,
    accountName: text(record.account_name) || accountNumber,
    taxCode,
    phone: mirrorPhoneKey(text(record.office_tel)),
    email: text(record.office_email).toLowerCase(),
    isPersonal: typeof record.is_personal === "boolean" ? record.is_personal : !taxCode,
    modifiedAt: modifiedAt && !Number.isNaN(modifiedAt.getTime()) ? modifiedAt : null,
  };
}

/** Inserts or updates mirrored Customers by MISA id; a row seen again is no longer removed. */
export async function upsertMirroredCustomers(
  bindings: AppBindings,
  rows: MirroredCustomer[],
  seenAt = new Date(),
) {
  if (rows.length === 0) return;
  const db = getDb(bindings);
  await db
    .insert(misaCustomers)
    .values(
      rows.map((row) => ({
        misaId: row.misaId,
        accountNumber: row.accountNumber,
        accountName: row.accountName,
        taxCode: row.taxCode,
        phone: row.phone,
        email: row.email,
        isPersonal: row.isPersonal,
        misaModifiedAt: row.modifiedAt,
        removedAt: null,
        syncedAt: seenAt,
      })),
    )
    .onConflictDoUpdate({
      target: misaCustomers.misaId,
      set: {
        accountNumber: sql`excluded.account_number`,
        accountName: sql`excluded.account_name`,
        taxCode: sql`excluded.tax_code`,
        phone: sql`excluded.phone`,
        email: sql`excluded.email`,
        isPersonal: sql`excluded.is_personal`,
        misaModifiedAt: sql`excluded.misa_modified_at`,
        removedAt: sql`NULL`,
        syncedAt: sql`excluded.synced_at`,
      },
    });
}

export type MirrorSyncState = {
  watermark: Date | null;
  backfilledAt: Date | null;
  backfillNextPage: number;
  lastSyncedAt: Date | null;
};

export async function readMirrorSyncState(
  bindings: AppBindings,
  id = CUSTOMER_SYNC,
): Promise<MirrorSyncState> {
  const db = getDb(bindings);
  await db.insert(misaCustomerSyncState).values({ id }).onConflictDoNothing();
  const [row] = await db
    .select()
    .from(misaCustomerSyncState)
    .where(eq(misaCustomerSyncState.id, id))
    .limit(1);
  return {
    watermark: row?.watermark ?? null,
    backfilledAt: row?.backfilledAt ?? null,
    backfillNextPage: row?.backfillNextPage ?? 0,
    lastSyncedAt: row?.lastSyncedAt ?? null,
  };
}

export async function writeMirrorSyncState(
  bindings: AppBindings,
  patch: Partial<MirrorSyncState>,
  id = CUSTOMER_SYNC,
) {
  await getDb(bindings)
    .update(misaCustomerSyncState)
    .set(patch)
    .where(eq(misaCustomerSyncState.id, id));
}

/** The mirror is only trusted for lookups once a full backfill has finished. */
export async function isMirrorReady(bindings: AppBindings, id = CUSTOMER_SYNC) {
  const [row] = await getDb(bindings)
    .select({ backfilledAt: misaCustomerSyncState.backfilledAt })
    .from(misaCustomerSyncState)
    .where(eq(misaCustomerSyncState.id, id))
    .limit(1);
  return Boolean(row?.backfilledAt);
}

/** MISA said this Customer is deleted: stop offering it for new orders. */
export async function markMirroredCustomerRemoved(bindings: AppBindings, accountNumber: string) {
  await getDb(bindings)
    .update(misaCustomers)
    .set({ removedAt: new Date() })
    .where(and(eq(misaCustomers.accountNumber, accountNumber), isNull(misaCustomers.removedAt)));
}

export type MirrorLookup = { taxCode: string } | { phone: string } | { email: string };

/**
 * Finds the live mirrored Customer for a lookup key. When several match, the one MISA changed last is
 * used (MISA may refuse yet another Customer with the same details) and the others are reported.
 *
 * A phone matches individuals first. Only when no individual has it does it match a company, flagged
 * with `isCompany` so staff can check that the shopper really orders for that company.
 */
export async function findMirroredCustomer(
  bindings: AppBindings,
  lookup: MirrorLookup,
): Promise<{ accountNumber: string; others: string[]; isCompany: boolean } | null> {
  const db = getDb(bindings);
  let where;
  if ("taxCode" in lookup) {
    const taxCode = normalizeVietnamTaxId(lookup.taxCode);
    if (!taxCode) return null;
    where = eq(misaCustomers.taxCode, taxCode);
  } else if ("phone" in lookup) {
    const phone = mirrorPhoneKey(lookup.phone);
    if (!phone) return null;
    where = eq(misaCustomers.phone, phone);
  } else {
    const email = lookup.email.trim().toLowerCase();
    if (!email) return null;
    where = eq(misaCustomers.email, email);
  }
  const rows = await db
    .select({ accountNumber: misaCustomers.accountNumber, isPersonal: misaCustomers.isPersonal })
    .from(misaCustomers)
    .where(and(where, isNull(misaCustomers.removedAt)))
    .orderBy(sql`${misaCustomers.misaModifiedAt} desc nulls last`, misaCustomers.accountNumber);
  const individuals = "phone" in lookup ? rows.filter((row) => row.isPersonal) : [];
  const [latest, ...others] = individuals.length > 0 ? individuals : rows;
  if (!latest) return null;
  return {
    accountNumber: latest.accountNumber,
    others: others.map((row) => row.accountNumber),
    isCompany: !latest.isPersonal,
  };
}

/** What is safe to log about a mirror failure: the reason, without customer data. */
export function describeMirrorError(error: unknown) {
  if (!(error instanceof Error)) return { errorName: "UnknownError" };
  const cause = error.cause instanceof Error ? error.cause : null;
  const status = (error as { status?: unknown }).status;
  const code = ((cause ?? error) as { code?: unknown }).code;
  // Drizzle's own message is the SQL and its parameters; the database's reason is in `cause`.
  const reasons = error.message.startsWith("Failed query")
    ? [cause?.message]
    : [error.message, cause?.message];
  return {
    errorName: error.name,
    ...(typeof status === "number" ? { status } : {}),
    ...(typeof code === "string" ? { code } : {}),
    message: sanitizeLogText(reasons.filter(Boolean).join(": ")),
  };
}
