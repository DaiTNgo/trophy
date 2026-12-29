import { Hono } from "hono";
import { logger as honoPino } from "hono-pino";
import pino from "pino";
import { describe, expect, it } from "vite-plus/test";
import { requestLogBindings, requestLogLevel } from "./request-log";

function setup() {
  const lines: any[] = [];
  const app = new Hono();
  app.use(
    "*",
    honoPino({
      pino: pino({ level: "info" }, { write: (line: string) => void lines.push(JSON.parse(line)) }),
      http: { onReqBindings: requestLogBindings, onResLevel: requestLogLevel },
    }),
  );
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.get("/api/down", (c) => c.json({ ok: false }, 503));
  app.options("/api/orders", (c) => c.body(null, 204));
  app.get("/api/orders", (c) => c.json({ items: [] }));
  return { app, lines };
}

describe("request log lines", () => {
  it("are not written for successful health checks and preflights", async () => {
    const { app, lines } = setup();
    await app.request("/api/health");
    await app.request("/api/orders", { method: "OPTIONS" });
    expect(lines).toEqual([]);
  });

  it("keep only the headers that help trace a problem", async () => {
    const { app, lines } = setup();
    await app.request("/api/orders", {
      headers: {
        "user-agent": "Safari",
        "cf-connecting-ip": "203.0.113.7",
        referer: "https://shop.example/pay?token=secret",
        "accept-language": "vi",
        cookie: "session=secret",
      },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0].req.headers).toEqual({
      "user-agent": "Safari",
      "cf-connecting-ip": "203.0.113.7",
      referer: "https://shop.example/pay",
    });
    expect(lines[0].res.status).toBe(200);
  });
});
