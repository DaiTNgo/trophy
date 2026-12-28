/** Link to the order in the admin app, or null when the origin is not a usable URL. */
export function buildAdminOrderUrl(origin: string | undefined, orderId: unknown) {
  if (!origin || typeof orderId !== "number" || !Number.isInteger(orderId) || orderId <= 0) {
    return null;
  }
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return new URL(`/orders/${orderId}`, url).toString();
  } catch {
    return null;
  }
}
