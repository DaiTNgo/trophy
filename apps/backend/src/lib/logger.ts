import pino from "pino";

const env = process.env.NODE_ENV;
const isDev = env !== "production" && env !== "test";
const level = process.env.LOG_LEVEL || "info";

/** Directory for rotated JSON log files. File logging is off when unset. */
const logDir = process.env.LOG_DIR?.trim();

function buildTransport() {
  if (env === "test") return undefined;

  const targets: pino.TransportTargetOptions[] = [
    isDev
      ? {
          target: "pino-pretty",
          level,
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname",
          },
        }
      : // stdout stays JSON so `docker compose logs` keeps working.
        { target: "pino/file", level, options: { destination: 1 } },
  ];

  if (logDir) {
    targets.push({
      target: "pino-roll",
      level,
      options: {
        file: `${logDir.replace(/\/+$/, "")}/backend`,
        extension: ".log",
        frequency: "daily",
        dateFormat: "yyyy-MM-dd",
        size: process.env.LOG_FILE_MAX_SIZE || "20m",
        limit: {
          count: Number(process.env.LOG_FILE_MAX_COUNT) || 30,
          // Also prune files written before the last restart/deploy.
          removeOtherLogFiles: true,
        },
        symlink: true,
        mkdir: true,
      },
    });
  }

  return pino.transport({ targets });
}

export const logger = pino(
  {
    level,
    timestamp: pino.stdTimeFunctions.isoTime,
    // Log files persist on disk; never write session cookies or credentials.
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-api-key"]',
        'res.headers["set-cookie"]',
      ],
      censor: "[redacted]",
    },
  },
  buildTransport(),
);
