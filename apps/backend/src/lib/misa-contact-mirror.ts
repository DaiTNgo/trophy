import { and, eq, isNull, or, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { misaContacts } from "../db/schema";
import type { AppBindings } from "./env";
import { mirrorPhoneKey } from "./misa-customer-mirror";

/** A MISA Contact as the mirror stores it. */
export type MirroredContact = {
  misaId: string;
  contactCode: string;
  contactName: string;
  /** `account_number` of the Customer this Contact belongs to, "" when MISA has none. */
  accountCode: string;
  accountName: string;
  phone: string;
  email: string;
  modifiedAt: Date | null;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/** Reads one `Contacts` record from MISA; null when it has no id or no code. */
export function normalizeMirroredContact(value: unknown): MirroredContact | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawId = record.id ?? record.ID;
  const misaId = typeof rawId === "number" || typeof rawId === "string" ? String(rawId).trim() : "";
  const contactCode = text(record.contact_code);
  if (!misaId || !contactCode) return null;
  const modifiedAt =
    typeof record.modified_date === "string" ? new Date(record.modified_date) : null;
  return {
    misaId,
    contactCode,
    contactName: text(record.contact_name) || contactCode,
    accountCode: text(record.account_code),
    accountName: text(record.account_name),
    phone: mirrorPhoneKey(text(record.mobile)),
    email: text(record.email).toLowerCase(),
    modifiedAt: modifiedAt && !Number.isNaN(modifiedAt.getTime()) ? modifiedAt : null,
  };
}

/** Inserts or updates mirrored Contacts by MISA id; a row seen again is no longer removed. */
export async function upsertMirroredContacts(bindings: AppBindings, rows: MirroredContact[]) {
  if (rows.length === 0) return;
  const syncedAt = new Date();
  await getDb(bindings)
    .insert(misaContacts)
    .values(
      rows.map(({ modifiedAt, ...row }) => ({
        ...row,
        misaModifiedAt: modifiedAt,
        removedAt: null,
        syncedAt,
      })),
    )
    .onConflictDoUpdate({
      target: misaContacts.misaId,
      set: {
        contactCode: sql`excluded.contact_code`,
        contactName: sql`excluded.contact_name`,
        accountCode: sql`excluded.account_code`,
        accountName: sql`excluded.account_name`,
        phone: sql`excluded.phone`,
        email: sql`excluded.email`,
        misaModifiedAt: sql`excluded.misa_modified_at`,
        removedAt: sql`NULL`,
        syncedAt: sql`excluded.synced_at`,
      },
    });
}

/** MISA no longer has this Contact: stop offering it for new orders. */
export async function markMirroredContactRemoved(bindings: AppBindings, contactCode: string) {
  await getDb(bindings)
    .update(misaContacts)
    .set({ removedAt: new Date() })
    .where(and(eq(misaContacts.contactCode, contactCode), isNull(misaContacts.removedAt)));
}

/**
 * Codes of one Customer's live Contacts with this phone, or with this email when none has the phone;
 * the one MISA changed last comes first. A person known under another Customer is not a match: that
 * Contact belongs to the other company.
 */
export async function findMirroredContacts(
  bindings: AppBindings,
  lookup: { accountCode: string; phone: string; email?: string | null },
): Promise<string[]> {
  const phone = mirrorPhoneKey(lookup.phone);
  const email = lookup.email?.trim().toLowerCase() ?? "";
  if (!lookup.accountCode || (!phone && !email)) return [];
  const rows = await getDb(bindings)
    .select({ contactCode: misaContacts.contactCode, phone: misaContacts.phone })
    .from(misaContacts)
    .where(
      and(
        eq(misaContacts.accountCode, lookup.accountCode),
        isNull(misaContacts.removedAt),
        or(
          phone ? eq(misaContacts.phone, phone) : undefined,
          email ? eq(misaContacts.email, email) : undefined,
        ),
      ),
    )
    .orderBy(sql`${misaContacts.misaModifiedAt} desc nulls last`, misaContacts.contactCode);
  const byPhone = phone ? rows.filter((row) => row.phone === phone) : [];
  return (byPhone.length > 0 ? byPhone : rows).map((row) => row.contactCode);
}
