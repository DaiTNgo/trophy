import { describe, expect, it, vi } from "vite-plus/test";
import { fetchWithRetry } from "./http-retry";

const ok = () => new Response("ok", { status: 200 });
const status = (code: number) => new Response("x", { status: code });

describe("fetchWithRetry", () => {
  it("retries a GET after a 503 and returns the later 200", async () => {
    const f = vi.fn().mockResolvedValueOnce(status(503)).mockResolvedValueOnce(ok());
    const res = await fetchWithRetry("http://x", {}, { minTimeoutMs: 1 }, f as any);
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retries a network error and then succeeds", async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(ok());
    const res = await fetchWithRetry("http://x", {}, { minTimeoutMs: 1 }, f as any);
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("returns the last 500 response after exhausting retries", async () => {
    const f = vi.fn().mockImplementation(async () => status(500));
    const res = await fetchWithRetry("http://x", {}, { retries: 2, minTimeoutMs: 1 }, f as any);
    expect(res.status).toBe(500);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("does not retry a POST unless retryUnsafe is set", async () => {
    const f = vi.fn().mockImplementation(async () => status(503));
    const res = await fetchWithRetry("http://x", { method: "POST" }, { minTimeoutMs: 1 }, f as any);
    expect(res.status).toBe(503);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("does not retry a 400", async () => {
    const f = vi.fn().mockImplementation(async () => status(400));
    await fetchWithRetry("http://x", {}, { minTimeoutMs: 1 }, f as any);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("aborts an attempt that does not answer within timeoutMs instead of waiting forever", async () => {
    const f = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
        ),
    );
    await expect(fetchWithRetry("http://x", {}, { timeoutMs: 20, minTimeoutMs: 1 }, f as any)).rejects.toMatchObject({
      name: "TimeoutError",
    });
    // A timeout is not retried: the caller's own retry (outbox sweep, shopper retry) takes over.
    expect(f).toHaveBeenCalledTimes(1);
  });
});
