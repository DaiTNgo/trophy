import pino from "pino";
import { sanitizeLogText } from "./log-sanitize";
import { requestContext } from "./request-context";
import { alertFromLog } from "./telegram-alert";

const ERROR_LEVEL = 50;
const FATAL_LEVEL = 60;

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

/** Free-text fields that can quote customer data (a MISA or database message). */
const TEXT_FIELDS = ["message", "cause", "stack", "warnings"] as const;

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") return sanitizeLogText(value);
  if (Array.isArray(value)) return value.map(sanitizeValue);
  return value;
}

function serializeError(error: unknown) {
  if (!(error instanceof Error)) return sanitizeValue(error);
  // Drizzle and Postgres errors carry the query's values in these properties.
  const { params, parameters, detail, ...safe } = pino.stdSerializers.err(error) as Record<
    string,
    any
  >;
  return { ...safe, message: sanitizeValue(safe.message), stack: sanitizeValue(safe.stack) };
}

export const loggerOptions: pino.LoggerOptions = {
  level,
  timestamp: pino.stdTimeFunctions.isoTime,
  // Log files persist on disk; never write session cookies or credentials.
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]',
    ],
    censor: "[redacted]",
  },
  mixin() {
    const reqId = requestContext.getStore();
    return reqId ? { reqId } : {};
  },
  serializers: { err: serializeError, error: serializeError },
  formatters: {
    log(fields) {
      const safe = { ...fields };
      for (const name of TEXT_FIELDS) {
        if (name in safe) safe[name] = sanitizeValue(safe[name]);
      }
      return safe;
    },
  },
  hooks: {
    // Error lines (and lines with an `alertKey`) also go to the operator's Telegram chat.
    logMethod(args, method, level) {
      const [first, second] = args as unknown[];
      const fields = (
        first instanceof Error ? { err: first } : first && typeof first === "object" ? first : {}
      ) as Record<string, unknown>;
      // Browser logs arrive on a public endpoint: anyone could use them to spam the chat.
      const fromClient = this.bindings().source === "client";
      if (!fromClient && (level >= ERROR_LEVEL || fields.alertKey)) {
        const message = typeof first === "string" ? first : second;
        alertFromLog(
          fields,
          typeof message === "string" ? message : undefined,
          level >= FATAL_LEVEL,
        );
      }
      // pino takes an error's message as the line's text when none is given: sanitize that too.
      const error = first instanceof Error ? first : fields.err;
      const written: unknown[] =
        second === undefined && typeof first !== "string" && error instanceof Error
          ? [first, error.message]
          : [...args];
      method.apply(
        this,
        written.map((arg) => (typeof arg === "string" ? sanitizeLogText(arg) : arg)) as Parameters<
          typeof method
        >,
      );
    },
  },
};

export const logger = pino(loggerOptions, buildTransport());
