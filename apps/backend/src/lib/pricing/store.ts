import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { getDb, type DbExecutor } from "../../db/client";
import { pricingConfigVersions, users } from "../../db/schema";
import type { AppBindings } from "../env";
import type { PricingConfigKind, PricingConfigStatus } from "./types";

export type PricingConfigVersionRow = typeof pricingConfigVersions.$inferSelect;
export type NewPricingConfigVersion = typeof pricingConfigVersions.$inferInsert;
export type PricingConfigVersionPatch = Partial<
  Pick<PricingConfigVersionRow, "status" | "reviewedBy" | "reviewedAt" | "reviewNote">
>;

export type PricingConfigListOptions = {
  statuses?: readonly PricingConfigStatus[];
  /** Only versions with an id lower than this (keyset cursor). */
  beforeId?: number;
  limit?: number;
};

/** Persistence seam for pricing config versions (Drizzle in production, in-memory in tests). */
export interface PricingConfigStore {
  findById(id: number): Promise<PricingConfigVersionRow | null>;
  findByStatus(kind: PricingConfigKind, status: PricingConfigStatus): Promise<PricingConfigVersionRow | null>;
  /** Lightweight lookup of active version ids (no payloads). */
  activeVersionIds(): Promise<Array<{ id: number; kind: string }>>;
  pendingVersions(): Promise<Array<Omit<PricingConfigVersionRow, "payloadJson">>>;
  /** Versions of a kind, newest (highest id) first, optionally filtered by status and paged by id. */
  list(kind: PricingConfigKind, options?: PricingConfigListOptions): Promise<Array<Omit<PricingConfigVersionRow, "payloadJson">>>;
  insert(values: NewPricingConfigVersion): Promise<PricingConfigVersionRow>;
  update(id: number, patch: PricingConfigVersionPatch): Promise<PricingConfigVersionRow>;
  /** Atomic compare-and-set: applies `patch` only while the row still has status `from`; null when it did not. */
  transition(
    id: number,
    from: PricingConfigStatus,
    patch: PricingConfigVersionPatch,
  ): Promise<PricingConfigVersionRow | null>;
  transaction<T>(run: (store: PricingConfigStore) => Promise<T>): Promise<T>;
  /** Display names (username, else name) for uploader / reviewer ids. */
  userNames(ids: string[]): Promise<Map<string, string>>;
}

const summaryColumns = {
  id: pricingConfigVersions.id,
  kind: pricingConfigVersions.kind,
  status: pricingConfigVersions.status,
  sourceFileKey: pricingConfigVersions.sourceFileKey,
  sourceFileName: pricingConfigVersions.sourceFileName,
  uploadedBy: pricingConfigVersions.uploadedBy,
  uploadedAt: pricingConfigVersions.uploadedAt,
  reviewedBy: pricingConfigVersions.reviewedBy,
  reviewedAt: pricingConfigVersions.reviewedAt,
  reviewNote: pricingConfigVersions.reviewNote,
  restoredFromVersionId: pricingConfigVersions.restoredFromVersionId,
};

export function createDrizzleStore(db: DbExecutor): PricingConfigStore {
  return {
    async findById(id) {
      const [row] = await db.select().from(pricingConfigVersions).where(eq(pricingConfigVersions.id, id)).limit(1);
      return row ?? null;
    },
    async findByStatus(kind, status) {
      const [row] = await db
        .select()
        .from(pricingConfigVersions)
        .where(and(eq(pricingConfigVersions.kind, kind), eq(pricingConfigVersions.status, status)))
        .limit(1);
      return row ?? null;
    },
    async activeVersionIds() {
      return db
        .select({ id: pricingConfigVersions.id, kind: pricingConfigVersions.kind })
        .from(pricingConfigVersions)
        .where(eq(pricingConfigVersions.status, "active"));
    },
    async pendingVersions() {
      return db.select(summaryColumns).from(pricingConfigVersions).where(eq(pricingConfigVersions.status, "pending"));
    },
    async list(kind, { statuses, beforeId, limit } = {}) {
      const query = db
        .select(summaryColumns)
        .from(pricingConfigVersions)
        .where(
          and(
            eq(pricingConfigVersions.kind, kind),
            statuses ? inArray(pricingConfigVersions.status, [...statuses]) : undefined,
            beforeId === undefined ? undefined : lt(pricingConfigVersions.id, beforeId),
          ),
        )
        .orderBy(desc(pricingConfigVersions.id));
      return limit === undefined ? query : query.limit(limit);
    },
    async insert(values) {
      const [row] = await db.insert(pricingConfigVersions).values(values).returning();
      return row!;
    },
    async update(id, patch) {
      const [row] = await db
        .update(pricingConfigVersions)
        .set(patch)
        .where(eq(pricingConfigVersions.id, id))
        .returning();
      return row!;
    },
    async transition(id, from, patch) {
      const [row] = await db
        .update(pricingConfigVersions)
        .set(patch)
        .where(and(eq(pricingConfigVersions.id, id), eq(pricingConfigVersions.status, from)))
        .returning();
      return row ?? null;
    },
    async transaction(run) {
      if ("transaction" in db && typeof db.transaction === "function") {
        return (db as ReturnType<typeof getDb>).transaction((tx) => run(createDrizzleStore(tx)));
      }
      return run(this);
    },
    async userNames(ids) {
      if (ids.length === 0) return new Map();
      const rows = await db
        .select({ id: users.id, username: users.username, name: users.name })
        .from(users)
        .where(inArray(users.id, ids));
      return new Map(rows.map((row) => [row.id, row.username || row.name]));
    },
  };
}

export function getPricingConfigStore(bindings?: Partial<AppBindings> | null): PricingConfigStore {
  return createDrizzleStore(getDb(bindings));
}

const omitPayload = ({ payloadJson: _payloadJson, ...row }: PricingConfigVersionRow) => row;

/** In-memory store with the same one-active/one-pending invariants as the database indexes. */
export function createMemoryStore(seed: PricingConfigVersionRow[] = []): PricingConfigStore & {
  rows: PricingConfigVersionRow[];
} {
  const rows = seed.map((row) => ({ ...row }));
  let nextId = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  const assertUnique = () => {
    for (const status of ["active", "pending"]) {
      const kinds = rows.filter((row) => row.status === status).map((row) => row.kind);
      if (new Set(kinds).size !== kinds.length) {
        throw new Error(`duplicate key value violates unique constraint (one ${status} per kind)`);
      }
    }
  };
  const store: PricingConfigStore & { rows: PricingConfigVersionRow[] } = {
    rows,
    async findById(id) {
      return rows.find((row) => row.id === id) ?? null;
    },
    async findByStatus(kind, status) {
      return rows.find((row) => row.kind === kind && row.status === status) ?? null;
    },
    async activeVersionIds() {
      return rows.filter((row) => row.status === "active").map(({ id, kind }) => ({ id, kind }));
    },
    async pendingVersions() {
      return rows.filter((row) => row.status === "pending").map(omitPayload);
    },
    async list(kind, { statuses, beforeId, limit } = {}) {
      return rows
        .filter(
          (row) =>
            row.kind === kind &&
            (!statuses || statuses.includes(row.status as PricingConfigStatus)) &&
            (beforeId === undefined || row.id < beforeId),
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map(omitPayload);
    },
    async insert(values) {
      const row: PricingConfigVersionRow = {
        id: nextId++,
        kind: values.kind,
        status: values.status,
        payloadJson: values.payloadJson,
        sourceFileKey: values.sourceFileKey ?? null,
        sourceFileName: values.sourceFileName ?? null,
        uploadedBy: values.uploadedBy,
        uploadedAt: values.uploadedAt ?? new Date(),
        reviewedBy: values.reviewedBy ?? null,
        reviewedAt: values.reviewedAt ?? null,
        reviewNote: values.reviewNote ?? null,
        restoredFromVersionId: values.restoredFromVersionId ?? null,
      };
      rows.push(row);
      assertUnique();
      return row;
    },
    async update(id, patch) {
      const row = rows.find((candidate) => candidate.id === id);
      if (!row) throw new Error(`version ${id} not found`);
      Object.assign(row, patch);
      assertUnique();
      return row;
    },
    async transition(id, from, patch) {
      const row = rows.find((candidate) => candidate.id === id);
      if (!row || row.status !== from) return null;
      Object.assign(row, patch);
      assertUnique();
      return row;
    },
    async transaction(run) {
      const snapshot = rows.map((row) => ({ ...row }));
      try {
        return await run(store);
      } catch (error) {
        rows.splice(0, rows.length, ...snapshot);
        throw error;
      }
    },
    async userNames(ids) {
      return new Map(ids.map((id) => [id, id]));
    },
  };
  return store;
}
