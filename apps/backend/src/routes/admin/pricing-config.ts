import { Hono, type Context } from "hono";
import { validator } from "hono/validator";
import * as v from "valibot";
import { getAdminSession } from "../../lib/admin-session";
import type { AppEnv } from "../../lib/env";
import type { PricingConfigDiff } from "../../lib/pricing/diff";
import {
  approveVersion,
  diffAgainst,
  isSuperAdmin,
  parseConfigWorkbook,
  rejectVersion,
  restoreVersion,
  submitVersion,
  templateData,
  type ConfigActor,
} from "../../lib/pricing/service";
import {
  getPricingConfigStore,
  type PricingConfigStore,
  type PricingConfigVersionRow,
} from "../../lib/pricing/store";
import {
  PRICING_CONFIG_KINDS,
  type ConfigValidationError,
  type PricingConfigKind,
  type PricingConfigStatus,
  type WardZoningPayload,
  type PricingTablePayload,
} from "../../lib/pricing/types";
import {
  readWorkbook,
  WorkbookReadError,
  writePricingTemplate,
  writeWardZoningTemplate,
  XLSX_CONTENT_TYPE,
} from "../../lib/pricing/xlsx";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const FILE_BASENAMES: Record<PricingConfigKind, string> = {
  pricing_table: "bang-gia",
  ward_zoning: "phan-vung-xa",
};

const kindSchema = v.picklist(PRICING_CONFIG_KINDS);
const versionIdSchema = v.pipe(v.string(), v.regex(/^\d+$/), v.transform(Number), v.integer(), v.minValue(1));
// History lists closed versions (superseded / rejected); active and pending are returned on their own.
const HISTORY_FILTERS = {
  all: ["superseded", "rejected"],
  superseded: ["superseded"],
  rejected: ["rejected"],
} as const satisfies Record<string, readonly PricingConfigStatus[]>;
const HISTORY_PAGE_DEFAULT = 10;
const HISTORY_PAGE_MAX = 50;
const historyQuerySchema = v.object({
  status: v.optional(v.picklist(["all", "superseded", "rejected"]), "all"),
  before: v.optional(versionIdSchema),
  limit: v.optional(v.pipe(versionIdSchema, v.maxValue(HISTORY_PAGE_MAX))),
});
const rejectSchema = v.object({
  note: v.pipe(v.string(), v.trim(), v.minLength(1, "Rejection note is required"), v.maxLength(1000)),
});

type VersionSummary = Omit<PricingConfigVersionRow, "payloadJson">;

export type PricingConfigVersionDto = {
  id: number;
  kind: PricingConfigKind;
  status: PricingConfigStatus;
  sourceFileName: string | null;
  hasSourceFile: boolean;
  uploadedBy: { id: string; name: string };
  uploadedAt: string;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  restoredFromVersionId: number | null;
};

async function serializeVersions(store: PricingConfigStore, rows: VersionSummary[]): Promise<PricingConfigVersionDto[]> {
  const ids = [...new Set(rows.flatMap((row) => [row.uploadedBy, row.reviewedBy].filter((id): id is string => Boolean(id))))];
  const names = await store.userNames(ids);
  const person = (id: string) => ({ id, name: names.get(id) ?? id });
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as PricingConfigKind,
    status: row.status as PricingConfigStatus,
    sourceFileName: row.sourceFileName,
    hasSourceFile: Boolean(row.sourceFileKey),
    uploadedBy: person(row.uploadedBy),
    uploadedAt: row.uploadedAt.toISOString(),
    reviewedBy: row.reviewedBy ? person(row.reviewedBy) : null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    restoredFromVersionId: row.restoredFromVersionId,
  }));
}

const serializeVersion = async (store: PricingConfigStore, row: VersionSummary) =>
  (await serializeVersions(store, [row]))[0]!;

async function getActor(c: Context<AppEnv>): Promise<ConfigActor | null> {
  const session = await getAdminSession(c.env, c.req.raw.headers);
  const user = session?.user as { id?: string; role?: string | null } | undefined;
  return user?.id ? { id: user.id, role: user.role ?? null } : null;
}

const validationFailed = (c: Context<AppEnv>, errors: ConfigValidationError[]) =>
  c.json({ error: "validation_failed" as const, errors }, 422);

function xlsxResponse(c: Context<AppEnv>, bytes: Uint8Array, fileName: string) {
  return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
    "Content-Type": XLSX_CONTENT_TYPE,
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Cache-Control": "no-store",
  });
}

const sourceFileKey = (kind: PricingConfigKind) => `pricing-config/${kind}/${crypto.randomUUID()}.xlsx`;

export const adminPricingConfigRoute = new Hono<AppEnv>()
  .get("/summary", async (c) => {
    const store = getPricingConfigStore(c.env);
    const pending = await store.pendingVersions();
    const versions = await serializeVersions(store, pending);
    return c.json(
      {
        pendingCount: versions.length,
        pending: {
          pricing_table: versions.find((version) => version.kind === "pricing_table") ?? null,
          ward_zoning: versions.find((version) => version.kind === "ward_zoning") ?? null,
        },
      },
      200,
    );
  })
  .get("/:kind/template", async (c) => {
    const kind = v.safeParse(kindSchema, c.req.param("kind"));
    if (!kind.success) return c.json({ error: "Unknown config kind" }, 404);
    const store = getPricingConfigStore(c.env);
    const data = await templateData(store, kind.output);
    const bytes =
      kind.output === "pricing_table"
        ? await writePricingTemplate(data.payload as PricingTablePayload)
        : await writeWardZoningTemplate(data.payload as WardZoningPayload, data.regionCodes ?? []);
    const date = new Date().toISOString().slice(0, 10);
    return xlsxResponse(c, bytes, `${FILE_BASENAMES[kind.output]}-${date}.xlsx`);
  })
  .get(
    "/:kind/versions",
    validator("query", (value, c) => {
      const query = v.safeParse(historyQuerySchema, value);
      if (!query.success) return c.json({ error: "Invalid history query" }, 400);
      return query.output;
    }),
    async (c) => {
    const kind = v.safeParse(kindSchema, c.req.param("kind"));
    if (!kind.success) return c.json({ error: "Unknown config kind" }, 404);
    const { status, before, limit = HISTORY_PAGE_DEFAULT } = c.req.valid("query");
    const store = getPricingConfigStore(c.env);
    const [current, page] = await Promise.all([
      store.list(kind.output, { statuses: ["active", "pending"] }),
      store.list(kind.output, { statuses: HISTORY_FILTERS[status], beforeId: before, limit: limit + 1 }),
    ]);
    const hasMore = page.length > limit;
    const rows = page.slice(0, limit);
    const serialized = await serializeVersions(store, [...current, ...rows]);
    const currentDtos = serialized.slice(0, current.length);
    return c.json(
      {
        active: currentDtos.find((dto) => dto.status === "active") ?? null,
        pending: currentDtos.find((dto) => dto.status === "pending") ?? null,
        versions: serialized.slice(current.length),
        nextCursor: hasMore ? rows[rows.length - 1]!.id : null,
      },
      200,
    );
    },
  )
  .post(
    "/:kind/upload",
    validator("form", (value, c) => {
      const file = value.file;
      if (!(file instanceof File)) return c.json({ error: "Missing xlsx file in field 'file'" }, 400);
      if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: "File is larger than 5 MB" }, 400);
      return { file };
    }),
    async (c) => {
    const kind = v.safeParse(kindSchema, c.req.param("kind"));
    if (!kind.success) return c.json({ error: "Unknown config kind" }, 404);
    const actor = await getActor(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const { file } = c.req.valid("form");

    const bytes = new Uint8Array(await file.arrayBuffer());
    let sheets;
    try {
      sheets = await readWorkbook(bytes);
    } catch (error) {
      if (!(error instanceof WorkbookReadError)) throw error;
      return validationFailed(c, [
        { sheet: null, row: null, column: null, code: "file_invalid", message: error.message },
      ]);
    }
    const parsed = parseConfigWorkbook(kind.output, sheets);
    if (!parsed.ok) return validationFailed(c, parsed.errors);

    const key = sourceFileKey(kind.output);
    await c.env.CUSTOMIZATION_ASSETS.put(key, bytes, { httpMetadata: { contentType: XLSX_CONTENT_TYPE } });

    const store = getPricingConfigStore(c.env);
    const result = await submitVersion(store, {
      kind: kind.output,
      payload: parsed.payload,
      actor,
      sourceFileKey: key,
      sourceFileName: file.name || `${FILE_BASENAMES[kind.output]}.xlsx`,
    });
    if (!result.ok) {
      await c.env.CUSTOMIZATION_ASSETS.delete(key);
      if ("errors" in result) return validationFailed(c, result.errors);
      return c.json({ error: "Another pricing config change is in progress. Please retry." }, 409);
    }
    return c.json(
      { version: await serializeVersion(store, result.version), diff: result.diff as PricingConfigDiff },
      201,
    );
    },
  )
  .get("/versions/:id/diff", async (c) => {
    const id = v.safeParse(versionIdSchema, c.req.param("id"));
    if (!id.success) return c.json({ error: "Version not found" }, 404);
    const store = getPricingConfigStore(c.env);
    const version = await store.findById(id.output);
    if (!version) return c.json({ error: "Version not found" }, 404);
    const kind = version.kind as PricingConfigKind;
    const active = await store.findByStatus(kind, "active");
    const diff = diffAgainst(
      kind,
      active && active.id !== version.id ? JSON.parse(active.payloadJson) : version.status === "active" ? JSON.parse(version.payloadJson) : null,
      JSON.parse(version.payloadJson),
    );
    return c.json({ version: await serializeVersion(store, version), diff: diff as PricingConfigDiff }, 200);
  })
  .get("/versions/:id/file", async (c) => {
    const id = v.safeParse(versionIdSchema, c.req.param("id"));
    if (!id.success) return c.json({ error: "Version not found" }, 404);
    const store = getPricingConfigStore(c.env);
    const version = await store.findById(id.output);
    if (!version?.sourceFileKey) return c.json({ error: "Original file not found" }, 404);
    const object = await c.env.CUSTOMIZATION_ASSETS.get(version.sourceFileKey);
    if (!object) return c.json({ error: "Original file not found" }, 404);
    const fallbackName = `${FILE_BASENAMES[version.kind as PricingConfigKind]}-v${version.id}.xlsx`;
    const asciiName = (version.sourceFileName ?? fallbackName).replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return xlsxResponse(c, new Uint8Array(await object.arrayBuffer()), asciiName || fallbackName);
  })
  .post("/versions/:id/approve", async (c) => {
    const actor = await getActor(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    if (!isSuperAdmin(actor)) return c.json({ error: "Forbidden" }, 403);
    const id = v.safeParse(versionIdSchema, c.req.param("id"));
    if (!id.success) return c.json({ error: "Version not found" }, 404);
    const store = getPricingConfigStore(c.env);
    const result = await approveVersion(store, id.output, actor);
    if (!result.ok) {
      if ("errors" in result) return validationFailed(c, result.errors);
      if (result.reason === "not_found") return c.json({ error: "Version not found" }, 404);
      return c.json({ error: "Version is not pending" }, 409);
    }
    return c.json({ version: await serializeVersion(store, result.version) }, 200);
  })
  .post("/versions/:id/reject", async (c) => {
    const actor = await getActor(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    if (!isSuperAdmin(actor)) return c.json({ error: "Forbidden" }, 403);
    const id = v.safeParse(versionIdSchema, c.req.param("id"));
    if (!id.success) return c.json({ error: "Version not found" }, 404);
    const body = v.safeParse(rejectSchema, await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "Rejection note is required" }, 400);
    const store = getPricingConfigStore(c.env);
    const result = await rejectVersion(store, id.output, actor, body.output.note);
    if (!result.ok) {
      if (result.reason === "not_found") return c.json({ error: "Version not found" }, 404);
      return c.json({ error: "Version is not pending" }, 409);
    }
    return c.json({ version: await serializeVersion(store, result.version) }, 200);
  })
  .post("/versions/:id/restore", async (c) => {
    const actor = await getActor(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const id = v.safeParse(versionIdSchema, c.req.param("id"));
    if (!id.success) return c.json({ error: "Version not found" }, 404);
    const store = getPricingConfigStore(c.env);
    const result = await restoreVersion(store, id.output, actor);
    if (!result.ok) {
      if ("errors" in result) return validationFailed(c, result.errors);
      if (result.reason === "conflict") {
        return c.json({ error: "Another pricing config change is in progress. Please retry." }, 409);
      }
      return c.json({ error: "Version not found" }, 404);
    }
    return c.json(
      { version: await serializeVersion(store, result.version), diff: result.diff as PricingConfigDiff },
      201,
    );
  });

export type AdminPricingConfigRoute = typeof adminPricingConfigRoute;
