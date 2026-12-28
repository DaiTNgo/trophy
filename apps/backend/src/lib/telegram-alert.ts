import { fetchWithRetry } from "./http-retry";

/** The same problem is sent once per window; repeats are counted and reported when the window ends. */
export const ALERT_REPEAT_WINDOW_MS = 15 * 60 * 1000;
/** Different problems sent per window, so an outage cannot flood the chat. */
export const ALERT_MAX_PER_WINDOW = 20;
/** Order notices have their own allowance, so busy days never silence real errors. */
export const NOTICE_MAX_PER_WINDOW = 60;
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
  "saleOrderNumber",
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
  "adminUrl",
] as const;

type LogFields = Record<string, unknown>;
type RepeatedAlert = { text: string; repeats: number };

const openAlerts = new Map<string, RepeatedAlert>();
const inFlight = new Set<Promise<void>>();
const problems = { startedAt: 0, sent: 0, max: ALERT_MAX_PER_WINDOW, name: "lỗi khác nhau" };
const notices = { startedAt: 0, sent: 0, max: NOTICE_MAX_PER_WINDOW, name: "thông báo đơn hàng" };

/** `alertKind` of a log line that is news, not an error. */
const NOTICE_HEADINGS: Record<string, string> = {
  success: "✅ Đơn hàng",
  warning: "🟡 Đơn hàng cần kiểm tra",
};

function noticeHeading(fields: LogFields) {
  return typeof fields.alertKind === "string" ? NOTICE_HEADINGS[fields.alertKind] : undefined;
}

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
  const named = [fields.alertTitle, fields.event].find((value) => typeof value === "string");
  const title =
    (named as string | undefined) ?? (message ? sanitizeAlertText(message) : "Backend error");
  const warnings = Array.isArray(fields.warnings) ? fields.warnings : [];
  const details = [fields.message, fields.cause, fields.err, fields.error, ...warnings]
    .map(errorText)
    .filter(Boolean);
  const context = ALERT_FIELDS.flatMap((name) => {
    const value = fields[name];
    return typeof value === "string" || typeof value === "number"
      ? [`${name}: ${String(value).slice(0, 200)}`]
      : [];
  });
  return [
    `${fatal ? "🔴 Backend dừng đột ngột" : (noticeHeading(fields) ?? "⚠️ Lỗi")} · Trophy (${process.env.NODE_ENV || "development"})`,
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
  const allowance = noticeHeading(fields) ? notices : problems;
  if (now - allowance.startedAt >= ALERT_REPEAT_WINDOW_MS) {
    allowance.startedAt = now;
    allowance.sent = 0;
  }
  allowance.sent += 1;
  if (!fatal && allowance.sent > allowance.max) {
    if (allowance.sent === allowance.max + 1) {
      send(
        `⚠️ Trophy: quá nhiều ${allowance.name}, tạm ngừng báo tối đa 15 phút. Xem log backend.`,
      );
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
