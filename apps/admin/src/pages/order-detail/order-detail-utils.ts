import type {
  AdminOrderDetail,
} from "../../lib/orders-client";

export type OrderDetailItem = AdminOrderDetail["items"][number];

export type BadgeColor = "green" | "red" | "blue" | "orange" | "grey" | "purple";

export function getBadgeColor(status: string): BadgeColor {
  switch (status) {
    case "paid":
    case "ready":
      return "green";
    case "pending":
      return "orange";
    default:
      return "grey";
  }
}

/** Colors for the verbatim MISA SaleOrder `status` labels; unknown labels stay neutral. */
export function getMisaOrderStatusColor(label: string | null): BadgeColor {
  switch (label) {
    case "Đã thực hiện":
    case "Đã giao đủ hàng":
      return "green";
    case "Đang thực hiện":
      return "blue";
    case "Chưa thực hiện":
      return "orange";
    case "Đã hủy bỏ":
      return "red";
    default:
      return "grey";
  }
}

/** Colors for the verbatim MISA `revenue_status` labels. */
export function getMisaRevenueStatusColor(label: string | null): BadgeColor {
  switch (label) {
    case "Đã ghi":
      return "green";
    case "Đề nghị ghi":
      return "blue";
    case "Bản nháp":
      return "grey";
    case "Từ chối ghi":
      return "red";
    default:
      return "grey";
  }
}

export const MISA_NOT_CHECKED_LABEL = "Not checked";

export function renderAddress(address: AdminOrderDetail["primaryAddress"]) {
  if (!address) {
    return "No address on record.";
  }

  return [
    address.line1,
    address.line2,
    address.city,
    address.province,
    address.postalCode,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Sum of BankHub transfers credited to the order (webhook matches and admin assignments). */
export function getPaidAmount(order: AdminOrderDetail) {
  return order.payment.paidAmount;
}

export function getOutstandingAmount(order: AdminOrderDetail) {
  return Math.max(order.totals.totalAmount - order.payment.paidAmount, 0);
}

export function getPaymentNotice(order: AdminOrderDetail) {
  if (order.paymentStatus === "paid") {
    return order.payment.overpaidAmount > 0
      ? "Paid in full with a surplus; handle the refund in MISA."
      : "Paid in full by bank transfer.";
  }

  if (order.payment.paidAmount > 0) {
    return "Partial bank transfer received; waiting for the remaining amount.";
  }

  if (order.payment.bankhubStatus === "initialized") {
    return "Waiting for the bank transfer to be confirmed by JETPAY BankHub.";
  }

  return "Waiting for the bank transfer. Unmatched transfers can be assigned from Orders → Unmatched transfers.";
}

export function getProductionSummary(items: OrderDetailItem[]) {
  const customItems = items.filter((item) => item.customization?.values.length);
  const pendingItems = items.filter(
    (item) => item.productionStatus === "pending_review",
  );

  if (customItems.length === 0) {
    return "No production review is required for plain order items.";
  }

  if (pendingItems.length > 0) {
    return `${pendingItems.length} customized item${pendingItems.length === 1 ? "" : "s"} pending production review.`;
  }

  return "Customized items are ready for production.";
}
