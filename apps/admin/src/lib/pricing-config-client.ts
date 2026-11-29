import type { InferResponseType } from "hono/client";
import { backendClient } from "./backend-client";

export type PricingConfigKind = "pricing_table" | "ward_zoning";

const api = backendClient.api.admin["pricing-config"];

type UploadResponse = InferResponseType<(typeof api)[":kind"]["upload"]["$post"], 201>;
export type PricingConfigHistoryPage = InferResponseType<(typeof api)[":kind"]["versions"]["$get"], 200>;
export type PricingConfigVersion = PricingConfigHistoryPage["versions"][number];
export type PricingConfigHistoryFilter = "all" | "superseded" | "rejected";
export type PricingConfigDiff = UploadResponse["diff"];
export type PricingTableDiff = Extract<PricingConfigDiff, { kind: "pricing_table" }>;
export type WardZoningDiff = Extract<PricingConfigDiff, { kind: "ward_zoning" }>;
export type PricingConfigSummary = InferResponseType<(typeof api)["summary"]["$get"], 200>;

export type ConfigValidationError = {
  sheet: string | null;
  row: number | null;
  column: string | null;
  code: string;
  message: string;
};

/** Upload or approval rejected by validation: carries the per-cell error list. */
export class PricingConfigValidationError extends Error {
  readonly errors: ConfigValidationError[];
  constructor(errors: ConfigValidationError[]) {
    super(`File có ${errors.length} lỗi cần sửa.`);
    this.errors = errors;
  }
}

async function failure(response: Response, fallback: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as
    | { error?: string; errors?: ConfigValidationError[]; message?: string }
    | null;
  if (response.status === 422 && body?.errors) return new PricingConfigValidationError(body.errors);
  return new Error(body?.error ?? body?.message ?? fallback);
}

/** Lets the sidebar badge refresh after uploads / reviews. */
export const PRICING_CONFIG_CHANGED_EVENT = "pricing-config-changed";
const notifyChanged = () => window.dispatchEvent(new Event(PRICING_CONFIG_CHANGED_EVENT));

export async function fetchPricingConfigSummary(): Promise<PricingConfigSummary> {
  const response = await api.summary.$get();
  if (!response.ok) throw await failure(response, "Không tải được trạng thái bảng giá");
  return response.json();
}

/** Active + pending versions and one page of closed history (newest first); pass `before` = nextCursor for the next page. */
export async function fetchPricingConfigHistory(
  kind: PricingConfigKind,
  options: { status: PricingConfigHistoryFilter; before?: number },
): Promise<PricingConfigHistoryPage> {
  const response = await api[":kind"].versions.$get({
    param: { kind },
    query: { status: options.status, before: options.before },
  });
  if (!response.ok) throw await failure(response, "Không tải được lịch sử phiên bản");
  return response.json();
}

export async function uploadPricingConfig(kind: PricingConfigKind, file: File): Promise<UploadResponse> {
  const response = await api[":kind"].upload.$post({ param: { kind }, form: { file } });
  if (response.status !== 201) throw await failure(response, "Upload thất bại");
  notifyChanged();
  return (await response.json()) as UploadResponse;
}

export async function fetchPricingConfigDiff(versionId: number) {
  const response = await api.versions[":id"].diff.$get({ param: { id: String(versionId) } });
  if (!response.ok) throw await failure(response, "Không tải được so sánh");
  return response.json();
}

export async function approvePricingConfig(versionId: number) {
  const response = await api.versions[":id"].approve.$post({ param: { id: String(versionId) } });
  if (!response.ok) throw await failure(response, "Duyệt thất bại");
  notifyChanged();
  return response.json();
}

export async function rejectPricingConfig(versionId: number, note: string) {
  const response = await api.versions[":id"].reject.$post({ param: { id: String(versionId) } }, {
    init: { body: JSON.stringify({ note }), headers: { "Content-Type": "application/json" } },
  });
  if (!response.ok) throw await failure(response, "Từ chối thất bại");
  notifyChanged();
  return response.json();
}

export async function restorePricingConfig(versionId: number): Promise<UploadResponse> {
  const response = await api.versions[":id"].restore.$post({ param: { id: String(versionId) } });
  if (response.status !== 201) throw await failure(response, "Khôi phục thất bại");
  notifyChanged();
  return (await response.json()) as UploadResponse;
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileNameFrom(response: Response, fallback: string) {
  return response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? fallback;
}

export async function downloadPricingTemplate(kind: PricingConfigKind) {
  const response = await api[":kind"].template.$get({ param: { kind } });
  if (!response.ok) throw await failure(response, "Không tải được template");
  saveBlob(await response.blob(), fileNameFrom(response, `${kind}.xlsx`));
}

export async function downloadPricingVersionFile(version: PricingConfigVersion) {
  const response = await api.versions[":id"].file.$get({ param: { id: String(version.id) } });
  if (!response.ok) throw await failure(response, "Không tải được file gốc");
  saveBlob(await response.blob(), version.sourceFileName ?? fileNameFrom(response, `version-${version.id}.xlsx`));
}

export const formatPercentBps = (bps: number | null) =>
  bps === null ? "—" : `${(bps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
