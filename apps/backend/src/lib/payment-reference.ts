/** Prefix shared by the Jetpay order reference and the MISA sale order number. */
export const ORDER_REFERENCE_PREFIX = "DPT";

/** `123` → `DPT123`. Used as the Jetpay `orderId` and, with `MISA_ORDER_SUFFIX`, the MISA `sale_order_no`. */
export function toOrderReference(orderNumber: string | number): string {
  return `${ORDER_REFERENCE_PREFIX}${orderNumber}`;
}

/**
 * `DPT123` → `123`. Also accepts the earlier `PT123` references (orders created before the
 * prefix changed can still be paid) and a bare number.
 */
export function fromOrderReference(reference: string): string {
  const trimmed = reference.trim();
  const match = /^D?PT-?(.+)$/i.exec(trimmed);
  return match ? match[1]! : trimmed;
}
