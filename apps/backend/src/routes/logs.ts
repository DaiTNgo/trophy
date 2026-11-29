import { Hono } from "hono";
import type { AppEnv } from "../lib/env";
import * as v from "valibot";
import { logger } from "../lib/logger";

const clientLogger = logger.child({ source: "client" });

const pinoPayloadSchema = v.array(
  v.object({
    ts: v.number(),
    messages: v.array(v.any()),
    bindings: v.array(v.any()),
    level: v.object({
      label: v.string(),
      value: v.number()
    })
  })
);

export const logsRoute = new Hono<AppEnv>()
  .post("/client", async (c) => {
    let rawPayload;
    try {
      rawPayload = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON" }, 400);
    }
    
    const parseResult = v.safeParse(pinoPayloadSchema, rawPayload);
    if (!parseResult.success) {
      return c.json({ error: "Invalid payload format" }, 400);
    }
    const payload = parseResult.output;

    
    // Process logs from frontend
    for (const log of payload) {
      const { level, messages, ts } = log;
      const entry = { reqId: c.get("requestId"), clientTime: new Date(ts).toISOString(), messages };
      if (level.value >= 50) {
        clientLogger.error(entry, "client log");
      } else if (level.value >= 40) {
        clientLogger.warn(entry, "client log");
      } else {
        clientLogger.info(entry, "client log");
      }
    }
    
    return c.json({ ok: true });
  });
