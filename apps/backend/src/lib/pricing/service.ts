import { checkPricingAgainstZoning, checkZoningAgainstPricing } from "./cross-check";
import { diffPricingTable, diffWardZoning, type PricingConfigDiff } from "./diff";
import { parsePricingTable } from "./pricing-table";
import { SEED_PRICING_TABLE } from "./seed-defaults";
import type { SheetGrid } from "./sheet-grid";
import type { PricingConfigStore, PricingConfigVersionRow } from "./store";
import type {
  ConfigValidationError,
  ParseResult,
  PricingConfigKind,
  PricingConfigPayload,
  PricingTablePayload,
  WardZoningPayload,
} from "./types";
import { isUniqueViolation } from "../db-errors";
import { parseWardZoning } from "./ward-zoning";

export type ConfigActor = { id: string; role: string | null };

export const isSuperAdmin = (actor: ConfigActor) => actor.role === "super-admin";

export function parseConfigWorkbook(kind: PricingConfigKind, sheets: SheetGrid[]): ParseResult<PricingConfigPayload> {
  return kind === "pricing_table" ? parsePricingTable(sheets) : parseWardZoning(sheets);
}

const otherKind = (kind: PricingConfigKind): PricingConfigKind =>
  kind === "pricing_table" ? "ward_zoning" : "pricing_table";

const readPayload = <T>(row: PricingConfigVersionRow | null) => (row ? (JSON.parse(row.payloadJson) as T) : null);

/** Cross-file region consistency against the other kind's active version. */
export async function crossCheck(
  store: PricingConfigStore,
  kind: PricingConfigKind,
  payload: PricingConfigPayload,
): Promise<ConfigValidationError[]> {
  const other = await store.findByStatus(otherKind(kind), "active");
  if (!other) return [];
  return kind === "pricing_table"
    ? checkPricingAgainstZoning(payload as PricingTablePayload, readPayload<WardZoningPayload>(other)!)
    : checkZoningAgainstPricing(payload as WardZoningPayload, readPayload<PricingTablePayload>(other)!);
}

export function diffAgainst(kind: PricingConfigKind, active: PricingConfigPayload | null, next: PricingConfigPayload) {
  return kind === "pricing_table"
    ? diffPricingTable(active as PricingTablePayload | null, next as PricingTablePayload)
    : diffWardZoning(active as WardZoningPayload | null, next as WardZoningPayload);
}

export async function diffWithActive(store: PricingConfigStore, kind: PricingConfigKind, payload: PricingConfigPayload) {
  const active = await store.findByStatus(kind, "active");
  return diffAgainst(kind, readPayload<PricingConfigPayload>(active), payload);
}

export type SubmitResult =
  | { ok: true; version: PricingConfigVersionRow; diff: PricingConfigDiff }
  | { ok: false; errors: ConfigValidationError[] }
  /** Lost a race with a concurrent submit/approve (one active / one pending per kind). */
  | { ok: false; reason: "conflict" };

/**
 * Admin submissions become `pending` (replacing an older pending as `rejected` / "replaced");
 * super-admin submissions become `active` immediately (older active → `superseded`).
 */
export async function submitVersion(
  store: PricingConfigStore,
  input: {
    kind: PricingConfigKind;
    payload: PricingConfigPayload;
    actor: ConfigActor;
    sourceFileKey: string | null;
    sourceFileName: string | null;
    restoredFromVersionId?: number | null;
    now?: Date;
  },
): Promise<SubmitResult> {
  const now = input.now ?? new Date();
  return store.transaction<SubmitResult>(async (tx) => {
    const errors = await crossCheck(tx, input.kind, input.payload);
    if (errors.length > 0) return { ok: false, errors };

    const diff = await diffWithActive(tx, input.kind, input.payload);
    const base = {
      kind: input.kind,
      payloadJson: JSON.stringify(input.payload),
      sourceFileKey: input.sourceFileKey,
      sourceFileName: input.sourceFileName,
      uploadedBy: input.actor.id,
      uploadedAt: now,
      restoredFromVersionId: input.restoredFromVersionId ?? null,
    };

    if (isSuperAdmin(input.actor)) {
      const active = await tx.findByStatus(input.kind, "active");
      if (active) await tx.update(active.id, { status: "superseded" });
      const version = await tx.insert({
        ...base,
        status: "active",
        reviewedBy: input.actor.id,
        reviewedAt: now,
      });
      return { ok: true, version, diff };
    }

    const pending = await tx.findByStatus(input.kind, "pending");
    if (pending) {
      // Compare-and-set: if a concurrent review already moved it out of `pending`
      // (e.g. approved to active), leave it alone instead of flipping it to rejected.
      await tx.transition(pending.id, "pending", {
        status: "rejected",
        reviewNote: "replaced",
        reviewedBy: input.actor.id,
        reviewedAt: now,
      });
    }
    const version = await tx.insert({ ...base, status: "pending" });
    return { ok: true, version, diff };
  }).catch((error): SubmitResult => {
    if (isUniqueViolation(error)) return { ok: false, reason: "conflict" };
    throw error;
  });
}

export type ReviewResult =
  | { ok: true; version: PricingConfigVersionRow }
  | { ok: false; reason: "not_found" | "not_pending" }
  | { ok: false; reason: "validation_failed"; errors: ConfigValidationError[] };

/** Re-runs full validation (incl. cross-file check against the other active kind) before activating. */
export async function approveVersion(
  store: PricingConfigStore,
  versionId: number,
  actor: ConfigActor,
  now = new Date(),
): Promise<ReviewResult> {
  return store.transaction<ReviewResult>(async (tx) => {
    const version = await tx.findById(versionId);
    if (!version) return { ok: false, reason: "not_found" };
    if (version.status !== "pending") return { ok: false, reason: "not_pending" };

    const errors = await crossCheck(tx, version.kind as PricingConfigKind, JSON.parse(version.payloadJson));
    if (errors.length > 0) return { ok: false, reason: "validation_failed", errors };

    const active = await tx.findByStatus(version.kind as PricingConfigKind, "active");
    if (active) await tx.update(active.id, { status: "superseded" });
    const approved = await tx.transition(version.id, "pending", {
      status: "active",
      reviewedBy: actor.id,
      reviewedAt: now,
    });
    // Lost a race with a concurrent review: abort so the superseded update above rolls back.
    if (!approved) throw new ReviewConflictError();
    return { ok: true, version: approved };
  }).catch((error) => {
    if (error instanceof ReviewConflictError || isUniqueViolation(error)) {
      return { ok: false, reason: "not_pending" } satisfies ReviewResult;
    }
    throw error;
  });
}

class ReviewConflictError extends Error {}

export async function rejectVersion(
  store: PricingConfigStore,
  versionId: number,
  actor: ConfigActor,
  note: string,
  now = new Date(),
): Promise<ReviewResult> {
  const version = await store.findById(versionId);
  if (!version) return { ok: false, reason: "not_found" };
  if (version.status !== "pending") return { ok: false, reason: "not_pending" };
  const rejected = await store.transition(version.id, "pending", {
    status: "rejected",
    reviewNote: note,
    reviewedBy: actor.id,
    reviewedAt: now,
  });
  if (!rejected) return { ok: false, reason: "not_pending" };
  return { ok: true, version: rejected };
}

/** Restoring copies an older payload into a new version that follows the upload approval rules. */
export async function restoreVersion(
  store: PricingConfigStore,
  versionId: number,
  actor: ConfigActor,
  now = new Date(),
): Promise<SubmitResult | { ok: false; reason: "not_found" }> {
  const source = await store.findById(versionId);
  if (!source) return { ok: false, reason: "not_found" };
  return submitVersion(store, {
    kind: source.kind as PricingConfigKind,
    payload: JSON.parse(source.payloadJson),
    actor,
    sourceFileKey: source.sourceFileKey,
    sourceFileName: source.sourceFileName,
    restoredFromVersionId: source.id,
    now,
  });
}

/** Data for a template download: the active payload, or seed defaults when nothing is active. */
export async function templateData(store: PricingConfigStore, kind: PricingConfigKind) {
  const active = await store.findByStatus(kind, "active");
  if (kind === "pricing_table") {
    return { payload: readPayload<PricingTablePayload>(active) ?? SEED_PRICING_TABLE };
  }
  const pricing = readPayload<PricingTablePayload>(await store.findByStatus("pricing_table", "active"));
  return {
    payload: readPayload<WardZoningPayload>(active) ?? { wards: [] },
    regionCodes: (pricing ?? SEED_PRICING_TABLE).regions,
  };
}
