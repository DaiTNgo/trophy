import { describe, expect, it } from "vite-plus/test"
import { app } from "../app"

describe("request tracing", () => {
  it("returns an X-Request-Id header so a request can be found in the log files", async () => {
    const response = await app.request("/api/health")

    expect(response.status).toBe(200)
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/)
  })

  it("echoes a caller-supplied X-Request-Id", async () => {
    const response = await app.request("/api/health", {
      headers: { "X-Request-Id": "trace-abc-123" },
    })

    expect(response.headers.get("x-request-id")).toBe("trace-abc-123")
  })
})

describe("POST /api/logs/client", () => {
  const errorEntry = {
    ts: 1764400000000,
    messages: ["checkout failed"],
    bindings: [],
    level: { label: "error", value: 50 },
  }

  it("accepts a batch of browser log entries", async () => {
    const response = await app.request("/api/logs/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([errorEntry]),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it("rejects a body that is not valid JSON", async () => {
    const response = await app.request("/api/logs/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid JSON" })
  })

  it("rejects entries that are not in pino browser format", async () => {
    const response = await app.request("/api/logs/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([{ message: "hi" }]),
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid payload format" })
  })
})
