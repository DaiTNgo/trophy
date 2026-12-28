import { buildAdminOrderUrl } from "./admin-order-url";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { orderItems, orders } from "../db/schema";
import type { AppBindings } from "./env";
import {
  findMirroredContacts,
  markMirroredContactRemoved,
  normalizeMirroredContact,
  upsertMirroredContacts,
  type MirroredContact,
} from "./misa-contact-mirror";
import {
  CONTACT_SYNC,
  findMirroredCustomer,
  describeMirrorError,
  isMirrorReady,
  markMirroredCustomerRemoved,
  normalizeMirroredCustomer,
  upsertMirroredCustomers,
  type MirroredCustomer,
} from "./misa-customer-mirror";
import { toOrderReference } from "./payment-reference";
import { fetchWithRetry } from "./http-retry";
import { rateLimitedFetch, misaRateGroup } from "./misa-rate-limit";
import {
  normalizePhoneForLookup,
  normalizeVietnamTaxId,
  parseDifferentShippingAddress,
  parseOrderAddress,
  parseProductSnapshot,
  parseVariantSnapshot,
  parseVatDetails,
} from "./order-utils";
import { misaProductCode, readCostPercent } from "./misa-product-code";

const DEFAULT_MISA_API_BASE_URL = "https://developer.misa.vn/apis/amiscrm/v1";

export type MisaProduct = {
  id: string | null;
  product_code: string;
  product_name: string;
  product_category: string | null;
  usage_unit: string | null;
  unit_price: string | null;
  inactive: boolean;
};

export type MisaContactPayload = {
  form_layout: "Mẫu tiêu chuẩn";
  contact_code: string;
  contact_name: string;
  account_name: string;
  mobile: string;
  email?: string;
};

export type MisaContact = {
  contact_code: string;
  contact_name: string;
  account_name: string | null;
  /** Code of the Customer; `account_name` in a response is its name. */
  account_code: string | null;
  email: string | null;
  mobile: string | null;
};

export type MisaSaleOrder = {
  id: string | null;
  sale_order_no: string;
};

export type MisaSaleOrderPayload = {
  sale_order_no: string;
  sale_order_name: string;
  sale_order_date: string;
  account_name?: string;
  contact_name?: string;
  shipping_contact_name: string;
  billing_account?: string;
  phone: string;
  /** Thành tiền (before VAT). */
  to_currency_summary: string;
  /** Tiền thuế. */
  tax_summary: string;
  /** Tổng tiền (after VAT). */
  total_summary: string;
  /** Giá trị đơn hàng (after VAT). */
  sale_order_amount: number;
  description?: string;
  form_layout: "Mẫu tiêu chuẩn";
  billing_address?: string;
  billing_country?: string;
  billing_province?: string;
  billing_street?: string;
  billing_code?: string;
  shipping_address?: string;
  shipping_country?: string;
  shipping_province?: string;
  shipping_street?: string;
  shipping_code?: string;
  sale_order_product_mappings: Array<{
    product_code: string;
    amount: number;
    shipping_amount: number;
    price: string;
    /** Thành tiền (before VAT). */
    to_currency: number;
    /** Thuế suất as MISA labels it, e.g. "8%" or "KCT". */
    tax_percent?: string;
    /** Tiền thuế. */
    tax?: number;
    /** Tổng tiền = to_currency + tax. */
    total?: number;
    description?: string;
  }>;
};

export type MisaCustomerPayload = {
  form_layout: "Mẫu tiêu chuẩn";
  account_number: string;
  account_name: string;
  is_personal: boolean;
  tax_code?: string;
  office_tel?: string;
  office_email?: string;
  billing_address?: string;
  billing_country?: string;
  billing_province?: string;
  billing_street?: string;
  billing_code?: string;
  shipping_address?: string;
  shipping_country?: string;
  shipping_province?: string;
  shipping_street?: string;
  shipping_code?: string;
};

export type MisaCustomer = {
  account_number: string;
  account_name: string;
};

type MisaResponse = {
  success?: boolean;
  code?: number | string;
  data?: unknown;
  results?: unknown;
  total_records?: number;
  error_message?: string | null;
  ErrorMessage?: string | null;
};

export class MisaRequestError extends Error {
  readonly status: number;
  readonly method: string;
  readonly resource: string;

  constructor(
    message: string,
    status: number,
    { method = "GET", resource = "" }: { method?: string; resource?: string } = {},
  ) {
    super(message);
    this.name = "MisaRequestError";
    this.status = status;
    this.method = method;
    this.resource = resource;
  }
}

type MisaCustomerSource = {
  order: Pick<
    typeof orders.$inferSelect,
    | "customerName"
    | "customerPhone"
    | "customerEmail"
    | "primaryAddressJson"
    | "shippingAddressJson"
    | "vatDetailsJson"
  >;
};

type MisaOrderSource = MisaCustomerSource & {
  order: typeof orders.$inferSelect;
  items: Array<typeof orderItems.$inferSelect>;
};

function getConfig(bindings?: AppBindings) {
  if (!bindings?.MISA_CLIENT_ID || !bindings.MISA_CLIENT_SECRET) return null;
  return {
    baseUrl: (bindings.MISA_API_BASE_URL ?? DEFAULT_MISA_API_BASE_URL).replace(/\/$/, ""),
    clientId: bindings.MISA_CLIENT_ID,
    clientSecret: bindings.MISA_CLIENT_SECRET,
    // MISA issues the api-key when it approves the integration; its docs require it on every call.
    apiKey: bindings.MISA_API_KEY?.trim() || null,
  };
}

export function isMisaConfigured(bindings: AppBindings) {
  return getConfig(bindings) !== null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractId(value: unknown): string | null {
  if (typeof value === "string" || typeof value === "number") return String(value);
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ["id", "ID", "record_id", "recordId"]) {
    const candidate = record[key];
    if (typeof candidate === "string" || typeof candidate === "number") return String(candidate);
  }
  for (const key of ["data", "results"]) {
    const nested = record[key];
    const values = Array.isArray(nested) ? nested : [nested];
    for (const value of values) {
      const id = extractId(value);
      if (id) return id;
    }
  }
  return null;
}

function responseError(payload: MisaResponse, status: number) {
  if (payload.error_message || payload.ErrorMessage) {
    return (
      payload.error_message ?? payload.ErrorMessage ?? `MISA request failed with HTTP ${status}`
    );
  }
  if (Array.isArray(payload.results)) {
    for (const result of payload.results) {
      const record = asRecord(result);
      const infos = record?.validate_infos ?? record?.validate_result;
      if (!Array.isArray(infos)) continue;
      for (const info of infos) {
        const validation = asRecord(info);
        const message = validation?.error_message ?? validation?.ErrorMessage;
        const fieldName = validation?.field_name ?? validation?.FieldName;
        if (typeof message === "string" && message) {
          return typeof fieldName === "string" && fieldName ? `${fieldName}: ${message}` : message;
        }
      }
    }
  }
  return `MISA request failed with HTTP ${status}`;
}

async function readResponse(
  response: Response,
  request: { method: string; resource: string },
): Promise<MisaResponse> {
  const payload = (await response.json().catch(() => ({}))) as MisaResponse;
  const failedResult = Array.isArray(payload.results)
    ? payload.results.find((item) => asRecord(item)?.success === false)
    : null;
  const failed =
    !response.ok ||
    payload.success === false ||
    (payload.code !== undefined && ![0, 200].includes(Number(payload.code))) ||
    Boolean(failedResult);
  if (failed)
    throw new MisaRequestError(responseError(payload, response.status), response.status, request);
  return payload;
}

/** A MISA call that has not answered by then is aborted, so a hung connection cannot stall checkout. */
const MISA_REQUEST_TIMEOUT_MS = 15_000;

async function requestToken(config: NonNullable<ReturnType<typeof getConfig>>) {
  const response = await fetchWithRetry(
    config.baseUrl + "/Account",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.apiKey ? { "api-key": config.apiKey } : {}),
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }),
    },
    { retryUnsafe: true, timeoutMs: MISA_REQUEST_TIMEOUT_MS },
    rateLimitedFetch("account"),
  );
  const payload = await readResponse(response, {
    method: "POST",
    resource: "/Account",
  });
  if (typeof payload.data !== "string" || !payload.data)
    throw new Error("MISA token response did not contain a token");
  return payload.data;
}

const MISA_TOKEN_TTL_MS = 5 * 60 * 1000;
const misaTokenCache = new Map<string, { token: string; expiresAt: number }>();

let misaTokenCacheEnabled = true;

/** Test hook: clear cached MISA tokens and optionally switch caching on/off. */
export function resetMisaTokenCache(options: { enabled?: boolean } = {}) {
  misaTokenCache.clear();
  if (options.enabled !== undefined) misaTokenCacheEnabled = options.enabled;
}

async function getMisaToken(
  config: NonNullable<ReturnType<typeof getConfig>>,
  forceRefresh = false,
) {
  const key = `${config.baseUrl}|${config.clientId}|${config.apiKey ?? ""}`;
  const cached = misaTokenCache.get(key);
  if (!forceRefresh && misaTokenCacheEnabled && cached && cached.expiresAt > Date.now())
    return cached.token;
  const token = await requestToken(config);
  misaTokenCache.set(key, { token, expiresAt: Date.now() + MISA_TOKEN_TTL_MS });
  return token;
}

async function misaFetch(
  bindings: AppBindings,
  resource: string,
  init: RequestInit = {},
  forceRefreshToken = false,
  /** Longest wait for a free slot under MISA's per-minute limit; bulk jobs may wait longer than checkout. */
  maxRateLimitWaitMs?: number,
): Promise<MisaResponse> {
  const config = getConfig(bindings);
  if (!config) throw new Error("MISA integration is not configured");
  const token = await getMisaToken(config, forceRefreshToken);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (config.apiKey) headers.set("api-key", config.apiKey);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetchWithRetry(
    config.baseUrl + resource,
    { ...init, headers },
    { timeoutMs: MISA_REQUEST_TIMEOUT_MS },
    rateLimitedFetch(misaRateGroup(resource), maxRateLimitWaitMs),
  );
  try {
    return await readResponse(response, {
      method: init.method ?? "GET",
      resource,
    });
  } catch (error) {
    if (error instanceof MisaRequestError) {
      // A cached token may have expired early: refresh it once and retry.
      if (error.status === 401 && !forceRefreshToken) {
        return misaFetch(bindings, resource, init, true, maxRateLimitWaitMs);
      }
      console.error("MISA request rejected", {
        method: error.method,
        resource: error.resource,
        status: error.status,
        message: error.message,
      });
    }
    throw error;
  }
}

function normalizeProduct(value: unknown): MisaProduct | null {
  const record = asRecord(value);
  if (!record || typeof record.product_code !== "string" || !record.product_code.trim())
    return null;
  const id = record.id ?? record.ID;
  return {
    id: typeof id === "number" || typeof id === "string" ? String(id) : null,
    product_code: record.product_code,
    product_name:
      typeof record.product_name === "string" ? record.product_name : record.product_code,
    product_category: typeof record.product_category === "string" ? record.product_category : null,
    usage_unit: typeof record.usage_unit === "string" ? record.usage_unit : null,
    unit_price:
      typeof record.unit_price === "number" || typeof record.unit_price === "string"
        ? String(record.unit_price)
        : null,
    inactive: record.inactive === true,
  };
}

function normalizeContact(value: unknown): MisaContact | null {
  const record = asRecord(value);
  if (!record || typeof record.contact_code !== "string" || !record.contact_code.trim())
    return null;
  return {
    contact_code: record.contact_code,
    contact_name:
      typeof record.contact_name === "string" ? record.contact_name : record.contact_code,
    account_name: typeof record.account_name === "string" ? record.account_name : null,
    account_code: typeof record.account_code === "string" ? record.account_code : null,
    email: typeof record.email === "string" ? record.email : null,
    mobile: typeof record.mobile === "string" ? record.mobile : null,
  };
}

function normalizeCustomer(value: unknown): MisaCustomer | null {
  const record = asRecord(value);
  if (!record || typeof record.account_number !== "string" || !record.account_number.trim())
    return null;
  return {
    account_number: record.account_number,
    account_name:
      typeof record.account_name === "string" ? record.account_name : record.account_number,
  };
}

function normalizeSaleOrder(value: unknown): MisaSaleOrder | null {
  const record = asRecord(value);
  if (!record || typeof record.sale_order_no !== "string" || !record.sale_order_no.trim())
    return null;
  const id = record.id ?? record.ID;
  return {
    id: typeof id === "number" || typeof id === "string" ? String(id) : null,
    sale_order_no: record.sale_order_no,
  };
}

export async function findMisaProductsByCodes(bindings: AppBindings, codes: string[]) {
  if (codes.length === 0) return [];
  const params = new URLSearchParams();
  for (const code of codes) params.append("code", code);
  const payload = await misaFetch(bindings, "/Products/code?" + params.toString());
  return Array.isArray(payload.data)
    ? payload.data.map(normalizeProduct).filter((item): item is MisaProduct => item !== null)
    : [];
}

export async function findMisaContactsByCodes(bindings: AppBindings, codes: string[]) {
  if (codes.length === 0) return [];
  const params = new URLSearchParams();
  for (const code of codes) params.append("code", code);
  const payload = await misaFetch(bindings, "/Contacts/code?" + params.toString());
  return Array.isArray(payload.data)
    ? payload.data.map(normalizeContact).filter((item): item is MisaContact => item !== null)
    : [];
}

export const MISA_CUSTOMER_PAGE_SIZE = 100;
/** Mirror sync may wait out a full 60 s window; it is not on the checkout path. */
const MISA_BULK_RATE_LIMIT_WAIT_MS = 70_000;

/** Raw records of one list page, newest-modified first (the only listing MISA offers). */
async function fetchMisaPageRaw(
  bindings: AppBindings,
  resource: "Customers" | "Contacts",
  page: number,
) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(MISA_CUSTOMER_PAGE_SIZE),
    orderBy: "modified_date",
    isDescending: "true",
  });
  const payload = await misaFetch(
    bindings,
    `/${resource}?${params}`,
    {},
    false,
    MISA_BULK_RATE_LIMIT_WAIT_MS,
  );
  return Array.isArray(payload.data) ? payload.data : [];
}

export function fetchMisaCustomerPageRaw(bindings: AppBindings, page: number) {
  return fetchMisaPageRaw(bindings, "Customers", page);
}

export async function fetchMisaContactPage(bindings: AppBindings, page: number) {
  const records = await fetchMisaPageRaw(bindings, "Contacts", page);
  return {
    contacts: records
      .map(normalizeMirroredContact)
      .filter((item): item is MirroredContact => item !== null),
    received: records.length,
  };
}

export async function fetchMisaCustomerPage(bindings: AppBindings, page: number) {
  const records = await fetchMisaCustomerPageRaw(bindings, page);
  return {
    customers: records
      .map(normalizeMirroredCustomer)
      .filter((item): item is MirroredCustomer => item !== null),
    /** Records MISA returned, including ones the mirror cannot use. */
    received: records.length,
  };
}

/** The mirror only ever speeds checkout up: any failure reading or writing it is a miss. */
async function mirrorSafely<T>(action: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await action();
  } catch (error) {
    console.error("MISA customer mirror unavailable", describeMirrorError(error));
    return fallback;
  }
}

/** Best effort: copies a Customer just created in MISA into the mirror. Never fails checkout. */
async function mirrorCreatedCustomer(bindings: AppBindings, accountNumber: string) {
  if (!(await mirrorSafely(() => isMirrorReady(bindings), false))) return;
  try {
    const params = new URLSearchParams({ code: accountNumber });
    const payload = await misaFetch(bindings, "/Customers/code?" + params.toString());
    const records = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
    const mirrored = records
      .map(normalizeMirroredCustomer)
      .filter((item): item is MirroredCustomer => item !== null);
    await upsertMirroredCustomers(bindings, mirrored);
  } catch (error) {
    console.error("MISA customer mirror update failed", describeMirrorError(error));
  }
}

async function findMisaCustomersByCodes(bindings: AppBindings, codes: string[]) {
  if (codes.length === 0) return [];
  const params = new URLSearchParams();
  for (const code of codes) params.append("code", code);
  const payload = await misaFetch(bindings, "/Customers/code?" + params.toString());
  return Array.isArray(payload.data)
    ? payload.data.map(normalizeCustomer).filter((item): item is MisaCustomer => item !== null)
    : [];
}

async function findMisaSaleOrdersByCodes(bindings: AppBindings, codes: string[]) {
  if (codes.length === 0) return [];
  const params = new URLSearchParams();
  for (const code of codes) params.append("code", code);
  const payload = await misaFetch(bindings, "/SaleOrders/code?" + params.toString());
  return Array.isArray(payload.data)
    ? payload.data.map(normalizeSaleOrder).filter((item): item is MisaSaleOrder => item !== null)
    : [];
}

export async function checkMisaSaleOrderById(bindings: AppBindings, saleOrderId: string) {
  const params = new URLSearchParams({ ids: saleOrderId });
  const payload = await misaFetch(bindings, "/SaleOrders/id?" + params.toString());
  const values = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
  const match = values.find((value) => extractId(value) === saleOrderId);
  const record = asRecord(match);
  const label = (key: string) => {
    const value = record?.[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  return {
    found: match !== undefined,
    responseHadData: payload.data !== undefined,
    // Verbatim MISA labels (e.g. "Đang thực hiện", "Đề nghị ghi", "Đã thanh toán").
    snapshot:
      match === undefined
        ? null
        : {
            orderStatus: label("status"),
            revenueStatus: label("revenue_status"),
            payStatus: label("pay_status"),
          },
  };
}

export async function fetchMisaProducts(
  bindings: AppBindings,
  options: { query?: string; page?: number; pageSize?: number } = {},
) {
  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 100));
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    orderBy: "modified_date",
    isDescending: "true",
  });
  const payload = await misaFetch(bindings, "/Products?" + params.toString());
  const items = Array.isArray(payload.data)
    ? payload.data.map(normalizeProduct).filter((item): item is MisaProduct => item !== null)
    : [];
  const query = options.query?.trim().toLocaleLowerCase();
  const filtered = query
    ? items.filter((item) =>
        [item.product_code, item.product_name, item.product_category]
          .filter(Boolean)
          .some((value) => value!.toLocaleLowerCase().includes(query)),
      )
    : items;
  return {
    items: filtered,
    page,
    pageSize,
    totalRecords: payload.total_records ?? filtered.length,
  };
}

export type MisaPayStatus = "Chưa thanh toán" | "Đã thanh toán một phần" | "Đã thanh toán";

export function resolveMisaPayStatus(paidAmount: number, totalAmount: number): MisaPayStatus {
  if (paidAmount <= 0) return "Chưa thanh toán";
  return paidAmount >= totalAmount ? "Đã thanh toán" : "Đã thanh toán một phần";
}

/**
 * Pushes the amount received to an existing MISA SaleOrder (`PUT /SaleOrders`, `id` + the required
 * `form_layout` plus the changed fields). `balance_receipt_amount` is computed by MISA, so it is not sent.
 */
export async function updateMisaSaleOrderPayment(
  bindings: AppBindings,
  input: { saleOrderId: string; paidAmount: number; totalAmount: number; paidAt: Date | null },
) {
  const payStatus = resolveMisaPayStatus(input.paidAmount, input.totalAmount);
  return misaFetch(bindings, "/SaleOrders", {
    method: "PUT",
    body: JSON.stringify([
      {
        id: input.saleOrderId,
        form_layout: "Mẫu tiêu chuẩn",
        pay_status: payStatus,
        total_receipted_amount: input.paidAmount,
        ...(payStatus === "Đã thanh toán" && input.paidAt
          ? { paid_date: formatMisaOrderDate(input.paidAt) }
          : {}),
      },
    ]),
  });
}

/** Deletes SaleOrders only. Contacts are deliberately retained in MISA. */
export async function deleteMisaSaleOrders(bindings: AppBindings, ids: number[]) {
  if (ids.length === 0) return null;
  return misaFetch(bindings, "/SaleOrders", {
    method: "DELETE",
    body: JSON.stringify(ids),
  });
}

function compactText(parts: Array<string | null | undefined>) {
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(", ");
}

function formatOrderAddress(address: ReturnType<typeof parseOrderAddress>) {
  if (!address) return null;
  return compactText([
    address.line1,
    address.line2,
    address.city,
    address.province,
    address.postalCode,
    address.country,
  ]);
}

function formatMisaOrderDate(createdAt: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(createdAt);
  const value = Object.fromEntries(
    parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  return `${value.day}/${value.month}/${value.year}`;
}

type MisaAddressFields = {
  address?: string;
  country?: string;
  province?: string;
  street?: string;
  code?: string;
};

function buildMisaAddressFields(address: ReturnType<typeof parseOrderAddress>): MisaAddressFields {
  const addressText = formatOrderAddress(address);
  if (!address || !addressText) return {};
  return {
    address: addressText,
    // ...(address.country ? { country: address.country } : {}),
    // ...((address.province ?? address.city)
    //   ? { province: address.province ?? address.city }
    //   : {}),
    // ...(address.line1 ? { street: address.line1 } : {}),
    // ...(address.postalCode ? { code: address.postalCode } : {}),
  };
}

function prefixMisaAddressFields(prefix: "billing" | "shipping", fields: MisaAddressFields) {
  return {
    ...(fields.address ? { [`${prefix}_address`]: fields.address } : {}),
    ...(fields.country ? { [`${prefix}_country`]: fields.country } : {}),
    ...(fields.province ? { [`${prefix}_province`]: fields.province } : {}),
    ...(fields.street ? { [`${prefix}_street`]: fields.street } : {}),
    ...(fields.code ? { [`${prefix}_code`]: fields.code } : {}),
  };
}

/** Why a SaleOrder is created without a MISA Customer. */
export type MisaCustomerIssue =
  | { kind: "duplicate_tax_code" }
  | { kind: "rejected"; message: string };

/** Most other codes a duplicate notice lists: MISA has placeholder phones shared by hundreds. */
const MAX_NOTICE_CODES = 5;

/** Tells MISA staff that several records matched and which one the order was attached to. */
function buildDuplicateMatchNotice(
  kind: "Customer" | "Contact",
  matchedBy: string,
  used: string,
  others: string[],
) {
  if (others.length === 0) return null;
  const hidden = others.length - MAX_NOTICE_CODES;
  return [
    kind === "Customer" ? "CANH BAO TRUNG KHACH HANG" : "CANH BAO TRUNG CONTACT",
    `${matchedBy} dang co ${others.length + 1} ${kind} tren MISA.`,
    `Da gan ${kind} cap nhat gan nhat: ${used}`,
    `${kind} khac: ${others.slice(0, MAX_NOTICE_CODES).join(", ")}${hidden > 0 ? ` va ${hidden} ma nua` : ""}`,
    `Admin kiem tra va gan lai ${kind} neu chua dung.`,
  ].join("\n");
}

/** Tells MISA staff that an order without a tax code was attached to a company by phone alone. */
function buildCompanyPhoneNotice(phone: string, used: string, others: string[]) {
  const hidden = others.length - MAX_NOTICE_CODES;
  return [
    "CANH BAO GAN CONG TY THEO SDT",
    `Don khong co MST. SDT ${phone} chi khop voi cong ty tren MISA.`,
    `Da gan cong ty${others.length > 0 ? " cap nhat gan nhat" : ""}: ${used}`,
    others.length > 0
      ? `Cong ty khac: ${others.slice(0, MAX_NOTICE_CODES).join(", ")}${hidden > 0 ? ` va ${hidden} ma nua` : ""}`
      : null,
    "Admin kiem tra: neu la don ca nhan thi gan lai Customer.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Notices about an order whose MISA records staff should double-check. */
type MisaMatchNotices = { customer?: string | null; contact?: string | null };

/** What staff must check about a SaleOrder that was created; undefined when nothing. */
function collectMisaOrderWarnings(
  customerIssue: MisaCustomerIssue | null,
  hasDuplicateContactEmail: boolean,
  notices: MisaMatchNotices,
): string[] | undefined {
  const warnings = [
    notices.customer,
    notices.contact,
    customerIssue?.kind === "duplicate_tax_code"
      ? "MST đã có trên MISA nhưng không tìm thấy khách hàng. Đơn chưa gắn khách hàng."
      : null,
    customerIssue?.kind === "rejected"
      ? `MISA không nhận khách hàng: ${customerIssue.message}\nĐơn chưa gắn khách hàng.`
      : null,
    hasDuplicateContactEmail
      ? "Email người đặt đã có trên MISA. Đơn chưa gắn người liên hệ."
      : null,
  ].filter((warning): warning is string => Boolean(warning));
  return warnings.length > 0 ? warnings : undefined;
}

function buildMisaOrderDescription(
  source: MisaOrderSource,
  customerIssue: MisaCustomerIssue | null = null,
  hasDuplicateContactEmail = false,
  adminAppOrigin?: string,
  notices: MisaMatchNotices = {},
) {
  const note = source.order.notes?.trim();
  const noteBlock = note ? `GHI CHU KHACH\n${note}` : null;
  const vat = parseVatDetails(source.order.vatDetailsJson);
  const adminOrderUrl = buildAdminOrderUrl(adminAppOrigin, source.order.id);
  const customerLines =
    customerIssue?.kind === "rejected"
      ? [
          "CANH BAO KHACH HANG",
          `Khong tao duoc Customer tren MISA: ${customerIssue.message}`,
          "SaleOrder chua duoc gan Customer. Admin tao/gan Customer thu cong.",
          `Ten: ${source.order.customerName}`,
          `SDT: ${normalizePhoneForLookup(source.order.customerPhone)}`,
          `Email: ${source.order.customerEmail?.trim() || "(trong)"}`,
        ].join("\n")
      : null;
  if (!vat || !Object.values(vat).some(Boolean)) {
    return [
      adminOrderUrl ? `TROPHY ADMIN\n${adminOrderUrl}` : null,
      customerLines,
      notices.customer,
      noteBlock,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  const vatLines = [
    "YEU CAU XUAT HOA DON",
    `Don vi: ${vat.name}`,
    `MST: ${vat.taxId}`,
    `Email hoa don: ${vat.email}`,
    `Dia chi hoa don: ${vat.address}`,
  ];
  const duplicateVatTaxCodeNotice =
    customerIssue?.kind === "duplicate_tax_code"
      ? [
          "CANH BAO KHACH HANG VAT",
          `MST ${vat.taxId} da ton tai tren MISA; khach hang co the da tung mua hang.`,
          "SaleOrder chua duoc gan Customer. Admin cap nhat Customer dung thu cong.",
        ].join("\n")
      : null;
  const duplicateContactEmailNotice = hasDuplicateContactEmail
    ? [
        "CANH BAO CONTACT",
        `Email ${source.order.customerEmail ?? "(trong)"} da ton tai tren MISA.`,
        "SaleOrder chua duoc gan Contact. Admin cap nhat Contact dung thu cong.",
      ].join("\n")
    : null;
  return [
    adminOrderUrl ? `TROPHY ADMIN\n${adminOrderUrl}` : null,
    customerLines,
    vatLines.join("\n"),
    duplicateVatTaxCodeNotice,
    notices.customer,
    duplicateContactEmailNotice,
    notices.contact,
    noteBlock,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function buildMisaCustomerPayload(source: MisaCustomerSource): MisaCustomerPayload {
  const phone = normalizePhoneForLookup(source.order.customerPhone);
  const vat = parseVatDetails(source.order.vatDetailsJson);
  const taxId = vat?.taxId ? normalizeVietnamTaxId(vat.taxId) : "";
  const isCompany = Boolean(taxId);
  const billingAddress = parseOrderAddress(source.order.primaryAddressJson);
  const differentShippingAddress = parseDifferentShippingAddress(source.order.shippingAddressJson);
  const shippingAddress = differentShippingAddress?.address ?? billingAddress;
  return {
    form_layout: "Mẫu tiêu chuẩn",
    account_number: isCompany ? `KH-TAX-${taxId}` : `KH-${phone}`,
    account_name: isCompany && vat?.name?.trim() ? vat.name.trim() : source.order.customerName,
    is_personal: !isCompany,
    ...(isCompany ? { tax_code: taxId } : {}),
    ...(isCompany
      ? {
          ...(vat?.email?.trim() ? { office_email: vat.email.trim() } : {}),
          ...(vat?.address?.trim() ? { billing_address: vat.address.trim() } : {}),
        }
      : {
          office_tel: phone,
          ...(source.order.customerEmail
            ? { office_email: source.order.customerEmail.trim() }
            : {}),
          ...prefixMisaAddressFields("billing", buildMisaAddressFields(billingAddress)),
          ...prefixMisaAddressFields("shipping", buildMisaAddressFields(shippingAddress)),
        }),
  };
}

export function buildMisaContactPayload(
  source: MisaOrderSource,
  accountCode: string,
  includeEmail = true,
): MisaContactPayload {
  const phone = normalizePhoneForLookup(source.order.customerPhone);
  return {
    form_layout: "Mẫu tiêu chuẩn",
    contact_code: `LH-${phone}`,
    contact_name: source.order.customerName,
    account_name: accountCode,
    mobile: phone,
    ...(includeEmail && source.order.customerEmail
      ? { email: source.order.customerEmail.trim() }
      : {}),
  };
}

/**
 * MISA sale order number: the reference sent to Jetpay as `orderId` (`DPT<order number>`), plus
 * `MISA_ORDER_SUFFIX` where set, so test orders never share a number with production in MISA.
 */
export function resolveMisaSaleOrderNo(order: { orderNumber: string }, suffix = "") {
  return toOrderReference(order.orderNumber) + suffix.trim();
}

type QuotedVatLine = {
  variantId: number;
  lineSubtotalAmount: number;
  vatRate: string | null;
  vatAmount: number;
};

/** Per-line VAT stored by checkout in `orders.quote_snapshot_json`, in the order the items were inserted. */
function parseQuotedVatLines(quoteSnapshotJson: string | null): QuotedVatLine[] {
  if (!quoteSnapshotJson) return [];
  try {
    const lines = asRecord(JSON.parse(quoteSnapshotJson))?.lines;
    if (!Array.isArray(lines)) return [];
    return lines.map((value) => {
      const line = asRecord(value);
      return {
        variantId: Number(line?.variantId),
        lineSubtotalAmount: Number(line?.lineSubtotalAmount),
        vatRate: typeof line?.vatRate === "string" && line.vatRate ? line.vatRate : null,
        vatAmount: Number(line?.vatAmount ?? 0),
      };
    });
  } catch {
    return [];
  }
}

/** The order's lines with the checkout VAT and the MISA product code each one is sold under. */
function resolveMisaOrderLines(source: MisaOrderSource, costPercent?: number) {
  const vatLines = parseQuotedVatLines(source.order.quoteSnapshotJson);
  // Items are inserted in quote-line order, so the item ids line up with the snapshot lines.
  const items = [...source.items].sort((a, b) => a.id - b.id);
  return items.map((item, index) => {
    const variant = parseVariantSnapshot(item.variantSnapshotJson);
    if (!variant || !Number.isInteger(variant.id) || variant.id <= 0) {
      throw new Error(
        `Order ${source.order.orderNumber} item ${item.id} has no variant ID for MISA`,
      );
    }
    const vatLine = vatLines[index];
    const vat =
      vatLine &&
      vatLine.variantId === variant.id &&
      vatLine.lineSubtotalAmount === item.lineSubtotalAmount &&
      Number.isFinite(vatLine.vatAmount)
        ? vatLine
        : null;
    return {
      item,
      variant,
      vat,
      productCode: misaProductCode(item.unitPriceAmount, vat?.vatRate ?? null, costPercent),
    };
  });
}

/** MISA must already have every product code of the order: Trophy never creates products there. */
async function assertMisaProductsExist(bindings: AppBindings, source: MisaOrderSource) {
  const costPercent = readCostPercent(bindings.MISA_PRODUCT_COST_PERCENT);
  const codes = [
    ...new Set(resolveMisaOrderLines(source, costPercent).map((line) => line.productCode)),
  ];
  const found = new Set(
    (await findMisaProductsByCodes(bindings, codes)).map((product) => product.product_code),
  );
  const missing = codes.filter((code) => !found.has(code));
  if (missing.length > 0) {
    throw new Error(
      `MISA chưa có mã hàng hóa ${missing.join(", ")}. Hãy tạo mã này trên MISA rồi gửi lại đơn.`,
    );
  }
}

export function buildMisaSaleOrderPayload(
  source: MisaOrderSource,
  accountCode?: string,
  contactCode?: string,
  saleOrderNumber = resolveMisaSaleOrderNo(source.order),
  customerIssue: MisaCustomerIssue | null = null,
  hasDuplicateContactEmail = false,
  adminAppOrigin?: string,
  costPercent?: number,
  notices: MisaMatchNotices = {},
): MisaSaleOrderPayload {
  const billingAddress = parseOrderAddress(source.order.primaryAddressJson);
  const differentShippingAddress = parseDifferentShippingAddress(source.order.shippingAddressJson);
  const shippingAddress = differentShippingAddress?.address ?? billingAddress;
  const resolvedAccountCode =
    accountCode ??
    (customerIssue ? undefined : `KH-${normalizePhoneForLookup(source.order.customerPhone)}`);
  const description = buildMisaOrderDescription(
    source,
    customerIssue,
    hasDuplicateContactEmail,
    adminAppOrigin,
    notices,
  );
  const mappings = resolveMisaOrderLines(source, costPercent).map(
    ({ item, variant, vat, productCode }) => {
      const productTitle = parseProductSnapshot(item.productSnapshotJson)?.title;
      return {
        product_code: productCode,
        amount: item.quantity,
        shipping_amount: item.quantity,
        price: String(item.unitPriceAmount),
        to_currency: item.lineSubtotalAmount,
        ...(vat
          ? {
              ...(vat.vatRate ? { tax_percent: vat.vatRate } : {}),
              tax: vat.vatAmount,
              total: item.lineSubtotalAmount + vat.vatAmount,
            }
          : {}),
        // The code only says the price, so the line names what was actually bought.
        description: [productTitle, variant.title].filter(Boolean).join(" - "),
      };
    },
  );
  return {
    sale_order_no: saleOrderNumber,
    sale_order_name: `Đơn hàng bán cho ${source.order.customerName}`,
    shipping_contact_name: source.order.customerName,
    sale_order_date: formatMisaOrderDate(source.order.createdAt),
    ...(resolvedAccountCode
      ? {
          billing_account: resolvedAccountCode,
          account_name: resolvedAccountCode,
        }
      : {}),
    ...(contactCode ? { contact_name: contactCode } : {}),
    phone: normalizePhoneForLookup(source.order.customerPhone),
    to_currency_summary: String(source.order.subtotalAmount),
    tax_summary: String(source.order.vatAmount),
    total_summary: String(source.order.totalAmount),
    sale_order_amount: source.order.totalAmount,
    ...(description ? { description } : {}),
    form_layout: "Mẫu tiêu chuẩn",
    ...prefixMisaAddressFields("billing", buildMisaAddressFields(billingAddress)),
    ...prefixMisaAddressFields("shipping", buildMisaAddressFields(shippingAddress)),
    sale_order_product_mappings: mappings,
  };
}

function isDuplicateSaleOrderError(error: unknown) {
  if (!(error instanceof MisaRequestError)) return false;
  return /trùng|duplicate|sale_order_no/i.test(error.message);
}

function isMisaCustomerAccountNumberError(error: unknown) {
  return (
    error instanceof MisaRequestError &&
    error.resource === "/Customers" &&
    /^account_number:/i.test(error.message)
  );
}

function isMisaContactEmailError(error: unknown) {
  return (
    error instanceof MisaRequestError &&
    error.resource === "/Contacts" &&
    /^email:/i.test(error.message)
  );
}

function isDuplicateMisaContactEmailError(error: unknown) {
  return (
    error instanceof MisaRequestError &&
    isMisaContactEmailError(error) &&
    /trùng|duplicate/i.test(error.message)
  );
}

function customerAccountNumberWithSuffix(accountNumber: string, suffix: number) {
  return suffix === 0 ? accountNumber : `${accountNumber}-${suffix}`;
}

async function createMisaCustomerWithAvailableAccountNumber(
  bindings: AppBindings,
  source: MisaCustomerSource,
) {
  const customer = buildMisaCustomerPayload(source);
  let lastError: unknown = null;

  for (let suffix = 0; suffix <= 99; suffix += 1) {
    const accountNumber = customerAccountNumberWithSuffix(customer.account_number, suffix);
    const existing = await findMisaCustomersByCodes(bindings, [accountNumber]);
    if (existing.some((item) => item.account_number === accountNumber)) {
      return { customerCode: accountNumber };
    }
    try {
      await misaFetch(bindings, "/Customers", {
        method: "POST",
        body: JSON.stringify([{ ...customer, account_number: accountNumber }]),
      });
      await mirrorCreatedCustomer(bindings, accountNumber);
      return { customerCode: accountNumber };
    } catch (error) {
      if (!isMisaCustomerAccountNumberError(error)) throw error;
      lastError = error;
    }
  }

  throw lastError ?? new Error("MISA customer account number suffix limit reached");
}

async function ensureMisaCustomer(bindings: AppBindings, source: MisaCustomerSource) {
  return createMisaCustomerWithAvailableAccountNumber(bindings, source);
}

async function recreateMisaCustomer(bindings: AppBindings, source: MisaCustomerSource) {
  return createMisaCustomerWithAvailableAccountNumber(bindings, source);
}

export async function validateMisaCheckoutCustomer(
  bindings: AppBindings,
  source: MisaCustomerSource,
) {
  return ensureMisaCustomer(bindings, source);
}

/** Companies one phone can order for before the Contact codes run out. */
const MAX_CONTACT_SUFFIX = 20;

/** Best effort: copies a Contact just created in MISA into the mirror. */
async function mirrorSavedContact(bindings: AppBindings, contactCode: string) {
  await mirrorSafely(async () => {
    if (!(await isMirrorReady(bindings, CONTACT_SYNC))) return;
    const params = new URLSearchParams({ code: contactCode });
    const payload = await misaFetch(bindings, "/Contacts/code?" + params.toString());
    const records = Array.isArray(payload.data) ? payload.data : [];
    await upsertMirroredContacts(
      bindings,
      records
        .map(normalizeMirroredContact)
        .filter((item): item is MirroredContact => item !== null),
    );
  }, undefined);
}

/**
 * The Customer's Contacts with the shopper's phone or email, from the mirror, last changed first. MISA
 * is asked once by code, because it never reports deletions and a SaleOrder must not point at a
 * missing Contact.
 */
async function findExistingContacts(
  bindings: AppBindings,
  source: MisaOrderSource,
  accountCode: string,
) {
  const mirrored = await mirrorSafely(async () => {
    if (!(await isMirrorReady(bindings, CONTACT_SYNC))) return [];
    return findMirroredContacts(bindings, {
      accountCode,
      phone: source.order.customerPhone,
      email: source.order.customerEmail,
    });
  }, []);
  if (mirrored.length === 0) return [];
  const live = new Map(
    (await findMisaContactsByCodes(bindings, mirrored)).map((item) => [
      item.contact_code,
      item.account_code,
    ]),
  );
  for (const code of mirrored) {
    if (!live.has(code))
      await mirrorSafely(() => markMirroredContactRemoved(bindings, code), undefined);
  }
  return mirrored.filter((code) => live.get(code) === accountCode);
}

/**
 * The Contact for a company order: one the Customer already has, else a new one. A Contact of another
 * company is never changed; the same person ordering for a second company gets `LH-<phone>-1`, and so on.
 */
async function ensureMisaContact(
  bindings: AppBindings,
  source: MisaOrderSource,
  accountCode: string,
): Promise<{
  contactCode: string | undefined;
  hasDuplicateEmail: boolean;
  notice?: string | null;
}> {
  const [known, ...others] = await findExistingContacts(bindings, source, accountCode);
  if (known) {
    const matchedBy = `SDT/email nguoi dat (${normalizePhoneForLookup(source.order.customerPhone)})`;
    return {
      contactCode: known,
      hasDuplicateEmail: false,
      notice: buildDuplicateMatchNotice("Contact", matchedBy, known, others),
    };
  }

  const contact = buildMisaContactPayload(source, accountCode);
  const baseCode = contact.contact_code;
  let candidates = [baseCode];
  let taken = await findMisaContactsByCodes(bindings, candidates);
  if (taken.some((item) => item.contact_code === baseCode && item.account_code !== accountCode)) {
    candidates = Array.from({ length: MAX_CONTACT_SUFFIX }, (_, n) => `${baseCode}-${n + 1}`);
    taken = await findMisaContactsByCodes(bindings, candidates);
  }
  const own = taken.find(
    (item) => candidates.includes(item.contact_code) && item.account_code === accountCode,
  );
  if (own) return { contactCode: own.contact_code, hasDuplicateEmail: false };

  const takenCodes = new Set(taken.map((item) => item.contact_code));
  const contactCode = candidates.find((code) => !takenCodes.has(code));
  if (!contactCode) throw new Error(`MISA has no free Contact code left for ${baseCode}`);
  try {
    await misaFetch(bindings, "/Contacts", {
      method: "POST",
      body: JSON.stringify([{ ...contact, contact_code: contactCode }]),
    });
  } catch (error) {
    if (!contact.email || !isDuplicateMisaContactEmailError(error)) throw error;
    return { contactCode: undefined, hasDuplicateEmail: true };
  }
  await mirrorSavedContact(bindings, contactCode);
  return { contactCode, hasDuplicateEmail: false };
}

async function createMisaSaleOrder(
  bindings: AppBindings,
  source: MisaOrderSource,
  accountCode: string | undefined,
  contactCode: string | undefined,
  saleOrderNumber: string,
  customerIssue: MisaCustomerIssue | null = null,
  hasDuplicateContactEmail = false,
  notices: MisaMatchNotices = {},
) {
  const saleOrder = buildMisaSaleOrderPayload(
    source,
    accountCode,
    contactCode,
    saleOrderNumber,
    customerIssue,
    hasDuplicateContactEmail,
    bindings.ADMIN_APP_ORIGIN,
    readCostPercent(bindings.MISA_PRODUCT_COST_PERCENT),
    notices,
  );

  const response = await misaFetch(bindings, "/SaleOrders", {
    method: "POST",
    body: JSON.stringify([saleOrder]),
  });

  const saleOrderId = extractId(response);
  if (!saleOrderId) throw new Error("MISA SaleOrder create response did not contain an ID");

  return {
    saleOrderId,
    saleOrderNumber,
    warnings: collectMisaOrderWarnings(customerIssue, hasDuplicateContactEmail, notices),
  };
}

function isDeletedMisaCustomerError(error: unknown) {
  return error instanceof MisaRequestError && /khách hàng đã bị xóa/i.test(error.message);
}

async function createMisaSaleOrderWithCustomerRecovery(
  bindings: AppBindings,
  source: MisaOrderSource,
  accountCode: string,
  contactCode: string | undefined,
  saleOrderNumber: string,
  hasDuplicateContactEmail = false,
  notices: MisaMatchNotices = {},
) {
  try {
    return await createMisaSaleOrder(
      bindings,
      source,
      accountCode,
      contactCode,
      saleOrderNumber,
      null,
      hasDuplicateContactEmail,
      notices,
    );
  } catch (error) {
    if (!isDeletedMisaCustomerError(error)) throw error;
    await mirrorSafely(() => markMirroredCustomerRemoved(bindings, accountCode), undefined);
    // Another Customer may match as well; only create one when none is left.
    const next = await findCustomerInMirror(bindings, source);
    const replacement =
      next && next.customerCode !== accountCode
        ? next
        : { ...(await recreateMisaCustomer(bindings, source)), notice: null };
    return createMisaSaleOrder(
      bindings,
      source,
      replacement.customerCode,
      contactCode,
      saleOrderNumber,
      null,
      hasDuplicateContactEmail,
      { ...notices, customer: replacement.notice },
    );
  }
}

/** MISA refuses the Customer because another Customer already owns this tax code (MST). */
export function isDuplicateMisaTaxCode(error: unknown) {
  return (
    error instanceof MisaRequestError &&
    /^tax_code:/i.test(error.message) &&
    /trùng|duplicate/i.test(error.message)
  );
}

/** MISA rejected the Customer itself (not an outage): the SaleOrder can still be created without it. */
function isMisaCustomerRejection(error: unknown): error is MisaRequestError {
  return (
    error instanceof MisaRequestError &&
    error.resource === "/Customers" &&
    error.status < 500 &&
    ![401, 408, 429].includes(error.status)
  );
}

/** Orders with a tax code match by it; the others by phone, individuals before companies. */
async function findCustomerInMirror(bindings: AppBindings, source: MisaCustomerSource) {
  const taxId = parseVatDetails(source.order.vatDetailsJson)?.taxId;
  const lookup = taxId
    ? { taxCode: normalizeVietnamTaxId(taxId) }
    : { phone: normalizePhoneForLookup(source.order.customerPhone) };
  return mirrorSafely(async () => {
    if (!(await isMirrorReady(bindings))) return null;
    const match = await findMirroredCustomer(bindings, lookup);
    if (!match) return null;
    if (lookup.phone !== undefined && match.isCompany) {
      return {
        customerCode: match.accountNumber,
        notice: buildCompanyPhoneNotice(lookup.phone, match.accountNumber, match.others),
      };
    }
    const matchedBy = lookup.phone === undefined ? `MST ${lookup.taxCode}` : `SDT ${lookup.phone}`;
    return {
      customerCode: match.accountNumber,
      notice: buildDuplicateMatchNotice("Customer", matchedBy, match.accountNumber, match.others),
    };
  }, null);
}

async function refreshMirrorThenFind(bindings: AppBindings, source: MisaCustomerSource) {
  const refreshed = await mirrorSafely(async () => {
    if (!(await isMirrorReady(bindings))) return false;
    const { refreshMisaCustomerMirror } = await import("./misa-customer-sync");
    await refreshMisaCustomerMirror(bindings);
    return true;
  }, false);
  return refreshed ? findCustomerInMirror(bindings, source) : null;
}

/**
 * Resolves the Customer for a SaleOrder. When MISA will not take the Customer (a tax code already
 * owned by another Customer, or any other rejection of the payload), the SaleOrder is created
 * without one and its description carries the details for MISA staff to reconcile. Outages and
 * timeouts still throw, so the order is retried with a Customer later.
 */
async function resolveMisaOrderCustomer(
  bindings: AppBindings,
  source: MisaOrderSource,
): Promise<
  | { customer: { customerCode: string; notice?: string | null }; issue: null }
  | { customer: null; issue: MisaCustomerIssue }
> {
  const mirrored = await findCustomerInMirror(bindings, source);
  if (mirrored) return { customer: mirrored, issue: null };
  try {
    return { customer: await ensureMisaCustomer(bindings, source), issue: null };
  } catch (error) {
    if (isDuplicateMisaTaxCode(error)) {
      // The mirror missed a Customer MISA already owns: refresh it once and look again.
      const refreshed = await refreshMirrorThenFind(bindings, source);
      if (refreshed) return { customer: refreshed, issue: null };
      return { customer: null, issue: { kind: "duplicate_tax_code" } };
    }
    if (isMisaCustomerRejection(error))
      return { customer: null, issue: { kind: "rejected", message: error.message } };
    throw error;
  }
}

export type SyncedMisaOrder = {
  saleOrderId: string;
  saleOrderNumber: string;
  /** What staff must check in MISA, set when the SaleOrder was created just now. */
  warnings?: string[];
  /** The order already pointed at this SaleOrder, so nothing new happened. */
  alreadyLinked?: true;
};

export async function syncMisaOrder(
  bindings: AppBindings,
  orderId: number,
): Promise<SyncedMisaOrder> {
  const db = getDb(bindings);
  const order = (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  if (!order) throw new Error("Order not found");
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const source = { order, items } satisfies MisaOrderSource;
  const originalNumber = resolveMisaSaleOrderNo(order, bindings.MISA_ORDER_SUFFIX);
  const linkedNumber = order.misaSaleOrderNo ?? originalNumber;
  const existing =
    (await findMisaSaleOrdersByCodes(bindings, [...new Set([linkedNumber, originalNumber])])).find(
      (saleOrder) => saleOrder.sale_order_no === linkedNumber,
    ) ??
    (linkedNumber !== originalNumber
      ? (await findMisaSaleOrdersByCodes(bindings, [originalNumber])).find(
          (saleOrder) => saleOrder.sale_order_no === originalNumber,
        )
      : undefined);
  if (existing) {
    if (!existing.id) throw new Error("MISA SaleOrder lookup did not contain an ID");
    return {
      saleOrderId: existing.id,
      saleOrderNumber: existing.sale_order_no,
      ...(existing.id === order.misaSaleOrderId ? { alreadyLinked: true as const } : {}),
    };
  }

  await assertMisaProductsExist(bindings, source);

  const { customer, issue: customerIssue } = await resolveMisaOrderCustomer(bindings, source);
  const contact =
    customer && parseVatDetails(source.order.vatDetailsJson)?.taxId
      ? await ensureMisaContact(bindings, source, customer.customerCode)
      : null;
  const hasDuplicateContactEmail = contact?.hasDuplicateEmail ?? false;
  const notices = { customer: customer?.notice, contact: contact?.notice };
  try {
    // `await` so a rejected create reaches the catch below and is logged.
    return await (customer
      ? createMisaSaleOrderWithCustomerRecovery(
          bindings,
          source,
          customer.customerCode,
          contact?.contactCode,
          originalNumber,
          hasDuplicateContactEmail,
          notices,
        )
      : createMisaSaleOrder(
          bindings,
          source,
          undefined,
          undefined,
          originalNumber,
          customerIssue,
          false,
        ));
  } catch (error) {
    console.error("MISA SaleOrder synchronization failed", {
      orderId,
      orderNumber: originalNumber,
      productCodes: resolveMisaOrderLines(
        source,
        readCostPercent(bindings.MISA_PRODUCT_COST_PERCENT),
      ).map((line) => line.productCode),
      message: error instanceof Error ? error.message : "Unknown error",
    });
    if (!isDuplicateSaleOrderError(error)) throw error;
  }

  const afterDuplicate = (await findMisaSaleOrdersByCodes(bindings, [originalNumber])).find(
    (saleOrder) => saleOrder.sale_order_no === originalNumber,
  );
  if (afterDuplicate) {
    if (!afterDuplicate.id) throw new Error("MISA SaleOrder lookup did not contain an ID");
    return {
      saleOrderId: afterDuplicate.id,
      saleOrderNumber: afterDuplicate.sale_order_no,
    };
  }

  for (let revision = 2; revision <= 99; revision += 1) {
    const saleOrderNumber = `${originalNumber}-R${revision}`;
    try {
      return await (customer
        ? createMisaSaleOrderWithCustomerRecovery(
            bindings,
            source,
            customer.customerCode,
            contact?.contactCode,
            saleOrderNumber,
            hasDuplicateContactEmail,
            notices,
          )
        : createMisaSaleOrder(
            bindings,
            source,
            undefined,
            undefined,
            saleOrderNumber,
            customerIssue,
            false,
          ));
    } catch (error) {
      if (!isDuplicateSaleOrderError(error)) throw error;
    }
  }

  throw new Error("MISA SaleOrder revision limit reached");
}
