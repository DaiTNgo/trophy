import { fetchWithRetry } from "./http-retry";

/** The same problem is sent once per window; repeats are counted and reported when the window ends. */
export const ALERT_REPEAT_WINDOW_MS = 15 * 60 * 1000;
/** Different problems sent per window, so an outage cannot flood the chat. */
export const ALERT_MAX_PER_WINDOW = 20;
const SEND_TIMEOUT_MS = 10_000;
const TEXT_LIMIT = 600;

/** The only log fields that leave the server. Customer data, request bodies and headers never do. */
const ALERT_FIELDS = [
  "task",
  "method",
  "path",
  "resource",
  "orderId",
  "orderNumber",
  "variantId",
  "productCode",
  "transId",
  "amount",
  "matchStatus",
  "status",
  "code",
  "errorName",
  "attempts",
  "reqId",
] as const;

type LogFields = Record<string, unknown>;
type RepeatedAlert = { text: string; repeats: number };

const openAlerts = new Map<string, RepeatedAlert>();
const inFlight = new Set<Promise<void>>();
let windowStartedAt = 0;
let sentInWindow = 0;

function getConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_ALERT_CHAT_ID?.trim();
  return token && chatId ? { token, chatId } : null;
}

/** Drops SQL parameters (they hold customer data) and masks emails and phone-like numbers. */
export function sanitizeAlertText(text: string) {
  const safe = text
    .replace(/\s*\bparams:[\s\S]*$/, "")
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[email]")
    .replace(/\+?\d(?:[ .-]?\d){8,}/g, "[number]");
  return safe.length > TEXT_LIMIT ? `${safe.slice(0, TEXT_LIMIT)}…` : safe;
}

function errorText(value: unknown): string | null {
  if (value instanceof Error) {
    // Drizzle reports "Failed query: ..." and keeps the Postgres reason in `cause`.
    const cause = value.cause instanceof Error ? value.cause.message : null;
    return [value.message, cause]
      .filter(Boolean)
      .map((text) => sanitizeAlertText(text!))
      .join("\n");
  }
  return typeof value === "string" && value ? sanitizeAlertText(value) : null;
}

export function formatAlert(fields: LogFields, message: string | undefined, fatal = false) {
  const event = typeof fields.event === "string" ? fields.event : null;
  const title = event ?? (message ? sanitizeAlertText(message) : "Backend error");
  const details = [fields.message, fields.cause, fields.err, fields.error]
    .map(errorText)
    .filter(Boolean);
  const context = ALERT_FIELDS.flatMap((name) => {
    const value = fields[name];
    return typeof value === "string" || typeof value === "number"
      ? [`${name}: ${String(value).slice(0, 200)}`]
      : [];
  });
  return [
    `${fatal ? "🔴 Backend dừng đột ngột" : "⚠️ Lỗi"} · Trophy (${process.env.NODE_ENV || "development"})`,
    title,
    ...details,
    ...(context.length > 0 ? ["", ...context] : []),
  ].join("\n");
}

function send(text: string) {
  const config = getConfig();
  if (!config) return;
  const task = fetchWithRetry(
    `https://api.telegram.org/bot${config.token}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: config.chatId, text, disable_web_page_preview: true }),
    },
    { retryUnsafe: true, timeoutMs: SEND_TIMEOUT_MS },
  )
    .then((response) => {
      // console, not logger: a failed alert must not raise another alert. The URL holds the token.
      if (!response.ok) console.error("Telegram alert rejected", { status: response.status });
    })
    .catch((error) => {
      console.error("Telegram alert not sent", {
        name: error instanceof Error ? error.name : "Unknown",
      });
    })
    .finally(() => inFlight.delete(task));
  inFlight.add(task);
}

function closeWindow(key: string) {
  const alert = openAlerts.get(key);
  openAlerts.delete(key);
  if (!alert || alert.repeats === 0) return;
  send(`${alert.text}\n\nLặp lại thêm ${alert.repeats} lần trong 15 phút qua.`);
}

/**
 * Called for every backend log line at error level or above, and for lower lines carrying an
 * `alertKey` (events a person must act on; each key is its own alert). Does nothing unless
 * TELEGRAM_BOT_TOKEN and TELEGRAM_ALERT_CHAT_ID are set.
 */
export function alertFromLog(fields: LogFields, message: string | undefined, fatal = false) {
  if (!getConfig()) return;
  // hono-pino's response line repeats the error already logged by app.onError.
  if (fields.res) return;

  const text = formatAlert(fields, message, fatal);
  const reason = [fields.message, fields.err, fields.error].map(errorText).find(Boolean) ?? "";
  // Ids differ between occurrences of one problem, so digits do not count.
  const key =
    typeof fields.alertKey === "string"
      ? fields.alertKey
      : `${fields.event ?? message}|${fields.task ?? ""}|${reason}`.replace(/\d+/g, "#");

  const open = openAlerts.get(key);
  if (open) {
    open.repeats += 1;
    return;
  }

  const now = Date.now();
  if (now - windowStartedAt >= ALERT_REPEAT_WINDOW_MS) {
    windowStartedAt = now;
    sentInWindow = 0;
  }
  sentInWindow += 1;
  if (!fatal && sentInWindow > ALERT_MAX_PER_WINDOW) {
    if (sentInWindow === ALERT_MAX_PER_WINDOW + 1) {
      send("⚠️ Trophy: quá nhiều lỗi khác nhau, tạm ngừng báo tối đa 15 phút. Xem log backend.");
    }
    return;
  }

  openAlerts.set(key, { text, repeats: 0 });
  setTimeout(() => closeWindow(key), ALERT_REPEAT_WINDOW_MS).unref();
  send(text);
}

/** Waits for alerts being sent, so a crashing process can still report why. */
export async function flushAlerts(timeoutMs = 5000) {
  await Promise.race([
    Promise.allSettled(inFlight),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
