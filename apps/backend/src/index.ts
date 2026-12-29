import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { logger } from "./lib/logger";
import { flushAlerts } from "./lib/telegram-alert";
import { app } from "./app";
import { requestContext } from "./lib/request-context";
import { PUBLIC_ASSET_CORS_POLICY, createCorsMiddleware } from "./lib/cors";
import { processStorageCleanupJobs } from "./lib/storage-cleanup-outbox";
import { processMisaCustomerSync } from "./lib/misa-customer-sync";
import { processMisaOrderRetries } from "./lib/misa-order-retry";
import { processMisaPaymentSyncs } from "./lib/misa-payment-sync";
import { processExpiredShopperDraftAssets } from "./lib/shopper-draft-cleanup";
import { processScheduledArticlePublishing } from "./lib/article-schedule-publish";
import { assetsRoute } from "./routes/assets/index";
import { fontsRoute } from "./routes/fonts";
import { getAppBindings } from "./lib/env";

app.use("/fonts/*", createCorsMiddleware(PUBLIC_ASSET_CORS_POLICY));
app.route("/fonts", fontsRoute);

app.use("/api/assets/*", createCorsMiddleware(PUBLIC_ASSET_CORS_POLICY));
app.route("/api/assets", assetsRoute);

export type { AppType } from "./app";

const runScheduledTasks = async () => {
  const env = getAppBindings();
  const tasks = {
    storageCleanup: processStorageCleanupJobs,
    misaOrderRetry: processMisaOrderRetries,
    misaPaymentSync: processMisaPaymentSyncs,
    misaCustomerSync: processMisaCustomerSync,
    shopperDraftCleanup: processExpiredShopperDraftAssets,
    articlePublishing: processScheduledArticlePublishing,
  };
  await Promise.all(
    Object.entries(tasks).map(([task, run]) =>
      // One id per task run, so its lines can be told apart from the other tasks'.
      requestContext.run(`cron-${task}-${randomUUID()}`, () =>
        run(env).catch((err: unknown) =>
          logger.error({ event: "cron.task.failed", task, err }, "[cron] task failed"),
        ),
      ),
    ),
  );
};

// Start cron interval every 15 minutes (900,000 ms) in non-test environments
if (process.env.NODE_ENV !== "test") {
  const CRON_INTERVAL_MS = 15 * 60 * 1000;
  setInterval(runScheduledTasks, CRON_INTERVAL_MS);
}

const port = Number(process.env.PORT) || 8787;

if (process.env.NODE_ENV !== "test") {
  const server = serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      logger.info(`Backend server is running on http://localhost:${info.port}`);
    },
  );

  // Exit via process.exit() so pino flushes its transport worker (stdout + log file);
  // a bare SIGTERM from `docker stop` would drop the last buffered lines.
  const shutdown = (signal: NodeJS.Signals) => {
    logger.info({ signal }, "Backend server shutting down");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  // The process state is unknown after either of these: report it, then let Docker restart us.
  const crash = async (event: string, err: unknown) => {
    logger.fatal({ event, err }, "Backend crashed");
    await flushAlerts();
    process.exit(1);
  };
  process.once("uncaughtException", (err) => void crash("process.uncaught_exception", err));
  process.once("unhandledRejection", (reason) => void crash("process.unhandled_rejection", reason));
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

export default app;
