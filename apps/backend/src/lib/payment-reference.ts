/** Prefix shared by the Jetpay order reference and the MISA sale order number. */
export const ORDER_REFERENCE_PREFIX = "PT";

/** `123` → `PT123`. Used as the Jetpay `orderId` and the MISA `sale_order_no`. */
export function toOrderReference(orderNumber: string | number): string {
  return `${ORDER_REFERENCE_PREFIX}${orderNumber}`;
}

/** `PT123` → `123`. Accepts a bare number too, for transactions created before the prefix existed. */
export function fromOrderReference(reference: string): string {
  const trimmed = reference.trim();
  const match = /^PT-?(.+)$/i.exec(trimmed);
  return match ? match[1]! : trimmed;
}
