import { backendClient } from "./backend-client";
import { backendFetch } from "./fetch";
import type {
  CustomizationFormField,
  CustomizationFormValues,
  CustomizationLayer,
} from "@trophy/customization";

export type AdminOrderPaymentStatus = "pending" | "paid";

export type AdminOrderListItem = {
  orderNumber: string;
  paymentStatus: AdminOrderPaymentStatus | string;
  paidAmount: number;
  /** Verbatim MISA SaleOrder labels from the last admin check; null when never checked. */
  misaOrderStatus: string | null;
  misaRevenueStatus: string | null;
  customerName: string;
  customerEmail: string | null;
  totalAmount: number;
  currencyCode: string;
  itemCount: number;
  createdAt: string;
};

export type AdminBankhubStatus = "pending" | "initialized" | "failed" | "not_configured";

export type AdminPaymentTransaction = {
  id: number;
  transId: string;
  bankTransId: string | null;
  amount: number;
  description: string | null;
  transTime: string | null;
  confirmType: number | null;
  matchStatus: string;
  createdAt: string;
};

export type AdminOrderPayment = {
  bankhubStatus: AdminBankhubStatus | string;
  bankhubLastError: string | null;
  bankhubInitializedAt: string | null;
  paymentDescription: string | null;
  vietQrUrl: string | null;
  bank: {
    bankCode: string;
    bankName: string;
    bankAccountNumber: string;
    bankAccountName: string;
    branchName: string | null;
    bankLogoUrl: string | null;
  } | null;
  overpaidAmount: number;
  paidAmount: number;
  paidAt: string | null;
  transactions: AdminPaymentTransaction[];
};

export type AdminOrderDetail = {
  id: number;
  orderNumber: string;
  paymentStatus: AdminOrderPaymentStatus | string;
  paymentMethod: string;
  customer: {
    name: string;
    phone: string;
    email: string | null;
  };
  primaryAddress: {
    line1: string;
    line2?: string;
    city: string;
    province?: string;
    postalCode?: string;
    country: string;
  } | null;
  shippingAddress: {
    recipientName: string;
    recipientPhone: string;
    address: {
      line1: string;
      line2?: string;
      city: string;
      province?: string;
      postalCode?: string;
      country: string;
    };
  } | null;
  notes: string | null;
  vat: {
    name: string;
    taxId: string;
    email: string;
    address: string;
  } | null;
  misa: {
    syncStatus: "pending" | "synced" | "failed" | "disconnected" | "missing";
    saleOrderId: string | null;
    saleOrderNo: string | null;
    lastError: string | null;
    attemptCount: number;
    paymentSyncedAmount: number;
    paymentAttemptCount: number;
    paymentLastError: string | null;
    syncedAt: string | null;
    orderStatus: string | null;
    revenueStatus: string | null;
    payStatus: string | null;
    statusCheckedAt: string | null;
    /** MISA pay_status disagrees with the amount trophy received. */
    payDrift: boolean;
    /** MISA cancelled the SaleOrder but trophy has received money for it. */
    cancelledButPaid: boolean;
  };
  payment: AdminOrderPayment;
  totals: {
    subtotalAmount: number;
    totalAmount: number;
    currencyCode: string;
    itemCount: number;
  };
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: number;
    quantity: number;
    unitPriceAmount: number;
    lineSubtotalAmount: number;
    productionStatus: string;
    product: {
      id: number;
      title: string;
      handle: string;
      status: string;
    } | null;
    variant: {
      id: number;
      title: string;
      sku: string | null;
      priceAmount: number | null;
    } | null;
    background: {
      assetId: string;
      previewUrl: string;
      contentUrl?: string | null;
      mimeType?: string | null;
      widthPx: number | null;
      heightPx: number | null;
    } | null;
    customization: {
      values: Array<{
        fieldId: string;
        label: string;
        valueSummary: string;
      }>;
      hasRenderedDesign: boolean;
      preview?: {
        values: CustomizationFormValues;
        templateSnapshot: {
          layers: CustomizationLayer[];
          formFields: CustomizationFormField[];
          canvasWidthPx: number | null;
          canvasHeightPx: number | null;
        };
      };
    } | null;
  }>;
};

export type AdminOrderItemProductionUpdate = {
  productionStatus: "not_required" | "pending_review" | "ready";
};

function readJson<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}

export async function fetchAdminOrders() {
  const response = await backendFetch("/api/admin/orders");
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to load orders");
  }

  const body = await readJson<{ orders: AdminOrderListItem[] }>(response);
  return body.orders;
}

export async function fetchAdminOrderDetail(orderNumber: string) {
  const response = await backendFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}`);
  if (!response.ok) {
    if (response.status === 404) {
      return null;
    }
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to load order detail");
  }

  const body = await readJson<{ order: AdminOrderDetail }>(response);
  return body.order;
}

export async function purgeAdminOrder(orderNumber: string) {
  const response = await backendFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to permanently delete order");
  }
}

export async function runAdminOrderMisaAction(
  orderNumber: string,
  action: "connect" | "refresh" | "disconnect",
) {
  const response = await backendFetch(
    `/api/admin/orders/${encodeURIComponent(orderNumber)}/misa/${action}`,
    { method: "POST" },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to update MISA connection");
  }
  const body = await readJson<{ order: AdminOrderDetail }>(response);
  return body.order;
}

export async function initializeAdminOrderBankhub(orderNumber: string) {
  const response = await backendClient.api.admin.orders[":orderNumber"].bankhub.initialize.$post({
    param: { orderNumber },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to initialize BankHub transaction");
  }
  const body = await response.json();
  return (body as unknown as { order: AdminOrderDetail }).order;
}

export async function retryAdminOrderMisaPayment(orderNumber: string) {
  const response = await backendClient.api.admin.orders[":orderNumber"].misa.payment.retry.$post({
    param: { orderNumber },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Failed to push the payment to MISA");
  }
  const body = await response.json();
  return (body as unknown as { order: AdminOrderDetail }).order;
}

export type AdminUnmatchedTransaction = {
  id: number;
  transId: string;
  bankTransId: string | null;
  orderRef: string | null;
  amount: number;
  description: string | null;
  transTime: string | null;
  createdAt: string;
};

export async function fetchUnmatchedPaymentTransactions(): Promise<AdminUnmatchedTransaction[]> {
  const response = await backendClient.api.admin["payment-transactions"].$get({
    query: { matchStatus: "unmatched" },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Failed to load unmatched transfers");
  }
  return (await response.json()).transactions;
}

export async function assignPaymentTransaction(transactionId: number, orderNumber: string) {
  const response = await backendClient.api.admin["payment-transactions"][":id"].assign.$post({
    param: { id: String(transactionId) },
    json: { orderNumber },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Failed to assign the transfer");
  }
  return (await response.json()).order;
}

export async function checkAdminOrderMisaLink(orderNumber: string) {
  const response = await backendFetch(`/api/admin/orders/${encodeURIComponent(orderNumber)}/misa/check`, { method: "POST" });
  if (!response.ok) throw new Error("Failed to check MISA link");
  return (await readJson<{ misa: AdminOrderDetail["misa"] }>(response)).misa;
}

export async function updateAdminOrderItemProductionStatus(
  orderNumber: string,
  itemId: number,
  payload: AdminOrderItemProductionUpdate,
) {
  const response = await backendFetch(
    `/api/admin/orders/${encodeURIComponent(orderNumber)}/items/${itemId}/production`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? "Failed to update production status");
  }

  const body = await readJson<{ order: AdminOrderDetail }>(response);
  return body.order;
}

export function formatAdminCurrency(amount: number, currencyCode: string) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: currencyCode,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatAdminDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function formatStatusLabel(value: string) {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
