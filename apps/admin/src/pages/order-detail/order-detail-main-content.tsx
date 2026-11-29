import { getPaidAmount, getOutstandingAmount } from "./order-detail-utils";
import { OrderSummarySection, OrderPaymentsSection } from "./order-detail-sections";
import { OrderBankhubSection } from "./order-detail-bankhub-section";
import type { AdminOrderDetail } from "../../lib/orders-client";
import type { OrderDetailItem } from "./order-detail-utils";

export function OrderDetailMainContent({
  order,
  updatingAction,
  onPreviewItemChange,
  onMarkItemReady,
  onMarkItemPendingReview,
  onInitializeBankhub,
}: {
  order: AdminOrderDetail;
  updatingAction: string | null;
  onPreviewItemChange: (item: OrderDetailItem) => void;
  onMarkItemReady: (itemId: number, actionId: string) => Promise<void>;
  onMarkItemPendingReview: (itemId: number, actionId: string) => Promise<void>;
  onInitializeBankhub: () => Promise<void>;
}) {
  const paidAmount = getPaidAmount(order);
  const outstandingAmount = getOutstandingAmount(order);

  return (
    <div className="flex flex-col gap-y-4">
      <OrderSummarySection
        order={order}
        paidAmount={paidAmount}
        outstandingAmount={outstandingAmount}
        updatingAction={updatingAction}
        onPreviewItemChange={onPreviewItemChange}
        onMarkItemReady={onMarkItemReady}
        onMarkItemPendingReview={onMarkItemPendingReview}
      />
      <OrderPaymentsSection
        order={order}
        paidAmount={paidAmount}
        outstandingAmount={outstandingAmount}
      />
      <OrderBankhubSection
        order={order}
        updatingAction={updatingAction}
        onInitialize={onInitializeBankhub}
      />
    </div>
  );
}
