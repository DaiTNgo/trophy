import type { Context } from "hono";

/** The request headers that help trace a problem; the rest repeats on every line. */
const LOGGED_HEADERS = [
  "user-agent",
  "referer",
  "origin",
  "content-type",
  "content-length",
  "idempotency-key",
  "cf-connecting-ip",
  "cf-ray",
  "x-forwarded-host",
] as const;

export function requestLogBindings(c: Context) {
  const headers: Record<string, string> = {};
  for (const name of LOGGED_HEADERS) {
    const value = c.req.header(name);
    // A referer's query string can carry an access token.
    if (value !== undefined) headers[name] = name === "referer" ? value.split("?")[0]! : value;
  }
  return { req: { url: c.req.path, method: c.req.method, headers } };
}

/** Health checks and CORS preflights that succeed are written only at LOG_LEVEL=debug. */
export function requestLogLevel(c: Context) {
  if (c.error) return "error" as const;
  const routine = c.req.path === "/api/health" || c.req.method === "OPTIONS";
  return routine && c.res.status < 400 ? ("debug" as const) : ("info" as const);
}
