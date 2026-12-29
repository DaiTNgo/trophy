import { Hono } from "hono";
import type { AppEnv } from "./lib/env";
import { getAppBindings } from "./lib/env";
import { AUTH_BASE_PATH, getAuth } from "./lib/auth";
import {
  SESSION_CORS_POLICY,
  STOREFRONT_CORS_POLICY,
  createCorsMiddleware,
  getAppCorsOrigins,
} from "./lib/cors";
import { adminRoute } from "./routes/admin";
import { storefrontRoute } from "./routes/storefront";
import { logsRoute } from "./routes/logs";
import { webhooksRoute } from "./routes/webhooks";
import { logger } from "./lib/logger";
import { logger as honoPino } from "hono-pino";
import { requestId } from "hono/request-id";
import { requestContext } from "./lib/request-context";
import { requestLogBindings, requestLogLevel } from "./lib/request-log";

const app = new Hono<AppEnv>();

// Sets c.var.requestId and the X-Request-Id response header; hono-pino adds it as reqId.
app.use("*", requestId());
// Lets every line logged while serving the request carry the same reqId.
app.use("*", (c, next) => requestContext.run(c.get("requestId"), next));

app.use(
  "*",
  honoPino({
    pino: logger,
    http: { onReqBindings: requestLogBindings, onResLevel: requestLogLevel },
  }),
);

app.use("*", async (c, next) => {
  (c as any).env = getAppBindings(c.env);
  await next();
});

app.use("/api/admin/*", createCorsMiddleware(SESSION_CORS_POLICY));
app.use("/api/storefront/*", createCorsMiddleware(STOREFRONT_CORS_POLICY));
app.use("/api/logs/*", createCorsMiddleware(STOREFRONT_CORS_POLICY));

app.get("/", (c) => {
  return c.json(
    {
      name: "backend",
      message: "Hono RPC backend scaffold is ready",
    },
    200,
  );
});

app.on(["GET", "POST"], `${AUTH_BASE_PATH}/*`, (c) => {
  return getAuth(c.env).handler(c.req.raw);
});

app.onError((err, c) => {
  logger.error(
    {
      event: "unhandled.error",
      reqId: c.get("requestId"),
      path: c.req.path,
      method: c.req.method,
      message: err.message,
      // Drizzle wraps database errors ("Failed query: ..."); the Postgres reason is in `cause`.
      cause: err.cause instanceof Error ? err.cause.message : err.cause,
      stack: err.stack,
    },
    "[backend error]",
  );

  const requestOrigin = c.req.header("origin");
  const allowedOrigins = getAppCorsOrigins(c.env);
  const isPublic =
    c.req.path.startsWith("/api/assets") ||
    c.req.path.startsWith("/fonts") ||
    c.req.path.startsWith("/api/storefront");

  const origin = isPublic
    ? "*"
    : allowedOrigins.includes(requestOrigin ?? "")
      ? requestOrigin
      : (allowedOrigins[0] ?? "*");

  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    Vary: "Origin, Access-Control-Request-Headers",
  };

  if (origin !== "*") {
    headers["Access-Control-Allow-Credentials"] = "true";
  }

  return c.json(
    {
      // The reason stays in the log: database messages quote the SQL and its values.
      error: "Internal Server Error",
    },
    500,
    headers,
  );
});

export const routes = app
  .basePath("/api")
  .get("/health", (c) => c.json({ ok: true }, 200))
  .route("/admin", adminRoute)
  .route("/storefront", storefrontRoute)
  .route("/logs", logsRoute)
  .route("/webhooks", webhooksRoute);

export type AppType = typeof routes;

export { app };
