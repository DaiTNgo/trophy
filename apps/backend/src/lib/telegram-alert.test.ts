import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fetchMock = vi.fn(
  async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }),
);

const texts = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).text as string);

describe("Telegram error alerts", () => {
  let logger: typeof import("./logger").logger;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T00:00:00Z") });
    vi.resetModules();
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "test-token");
    vi.stubEnv("TELEGRAM_ALERT_CHAT_ID", "42");
    ({ logger } = await import("./logger"));
    // Keep the test output quiet; the hook runs before the line is written.
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends an error logged by a child logger to the configured chat", () => {
    logger
      .child({ module: "bankhub" })
      .error({ event: "bankhub.init.failed", orderId: 7, message: "timeout" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.telegram.org/bottest-token/sendMessage");
    expect(JSON.parse(String(init.body)).chat_id).toBe("42");
    expect(texts()[0]).toContain("bankhub.init.failed\ntimeout\n\norderId: 7");
  });

  it("stays silent when Telegram is not configured", () => {
    vi.stubEnv("TELEGRAM_ALERT_CHAT_ID", "");
    logger.error({ event: "x" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores warnings, browser logs and the duplicate HTTP response line", () => {
    logger.warn({ event: "x" });
    logger.child({ source: "client" }).error({ messages: ["boom"] }, "client log");
    logger.error({ res: { status: 500 } }, "boom");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("alerts on a warning with an alertKey, once per key", () => {
    logger.warn({ event: "bankhub.webhook.record", transId: "A1", alertKey: "A1" });
    logger.warn({ event: "bankhub.webhook.record", transId: "A2", alertKey: "A2" });
    logger.warn({ event: "bankhub.webhook.record", transId: "A2", alertKey: "A2" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("groups the same failure on different orders and reports the count after 15 minutes", async () => {
    for (const orderId of [1, 2, 3])
      logger.error({ event: "misa.order.failed", orderId, message: `order ${orderId} rejected` });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(texts()[1]).toContain("Lặp lại thêm 2 lần");
  });

  it("stops after 20 different problems with one notice", () => {
    for (let i = 0; i < 30; i += 1) logger.error({ event: `problem.${"x".repeat(i + 1)}` });
    expect(fetchMock).toHaveBeenCalledTimes(21);
    expect(texts()[20]).toContain("quá nhiều lỗi");
  });

  it("keeps reporting errors after many order notices", () => {
    for (let i = 0; i < 70; i += 1)
      logger.info({ alertKind: "success", alertTitle: "Đơn mới", alertKey: `o${i}`, orderId: i });
    expect(fetchMock).toHaveBeenCalledTimes(61);
    logger.error({ event: "db.down" });
    expect(texts().at(-1)).toContain("⚠️ Lỗi");
    expect(texts().at(-1)).toContain("db.down");
  });

  it("sends each order warning without the shopper's phone", () => {
    logger.warn({
      alertKind: "warning",
      alertTitle: "Đơn đã sang MISA nhưng cần kiểm tra",
      alertKey: "o7",
      warnings: [
        "SDT 0901234567 dang co 2 Customer tren MISA.\nDa gan: KH00456",
        "Email a@b.vn trùng",
      ],
      orderId: 7,
      saleOrderNumber: "DPT7",
      adminUrl: "https://admin.example.test/orders/7",
    });
    expect(texts()).toEqual([
      [
        "🟡 Đơn hàng cần kiểm tra · Trophy (test)",
        "Đơn đã sang MISA nhưng cần kiểm tra",
        "SDT [number] dang co 2 Customer tren MISA.",
        "Da gan: KH00456",
        "Email [email] trùng",
        "",
        "orderId: 7",
        "saleOrderNumber: DPT7",
        "adminUrl: https://admin.example.test/orders/7",
      ].join("\n"),
    ]);
  });

  it("never sends SQL parameters, emails, phone numbers or fields outside the allowlist", () => {
    const cause = new Error("relation missing");
    logger.error({
      event: "cron.task.failed",
      err: new Error("Failed query: select 1\nparams: Nguyen Van A,secret", { cause }),
      message: "customer a@example.com 0912 345 678 rejected",
      requestBody: { name: "Nguyen Van A" },
    });
    expect(texts()[0]).toContain("customer [email] [number] rejected");
    expect(texts()[0]).toContain("Failed query: select 1\nrelation missing");
    expect(texts()[0]).not.toMatch(/Nguyen|secret|example\.com|0912/);
  });

  it("does not throw or alert again when Telegram is unreachable", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 403 }));
    logger.error({ event: "x" });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith("Telegram alert rejected", { status: 403 });
  });
});
