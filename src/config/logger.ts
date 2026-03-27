import winston from "winston";

/**
 * Determine log level from the environment.
 * - test:        "warn"  — suppress noise during test runs
 * - production:  "info"  — structured JSON, no debug output in prod
 * - development: "debug" — verbose for local iteration
 */
function resolveLogLevel(): string {
  const env = process.env["NODE_ENV"] ?? "development";
  if (env === "test") return "warn";
  if (env === "production") return "info";
  return "debug";
}

const isDevelopment =
  (process.env["NODE_ENV"] ?? "development") === "development";

/**
 * Production format: newline-delimited JSON.
 * Each log line is a single JSON object suitable for ingestion by log
 * aggregators (Datadog, Loki, CloudWatch, etc.).
 */
const productionFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json(),
);

/**
 * Development format: colourised human-readable output.
 * Timestamp is shortened to HH:mm:ss so it doesn't overwhelm the terminal.
 */
const developmentFormat = winston.format.combine(
  winston.format.timestamp({ format: "HH:mm:ss" }),
  winston.format.errors({ stack: true }),
  winston.format.colorize({ all: true }),
  winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
    const metaStr =
      Object.keys(meta).length > 0
        ? "\n" + JSON.stringify(meta, null, 2)
        : "";
    return `${timestamp} [${service ?? "authbox"}] ${level}: ${message}${metaStr}`;
  }),
);

/**
 * Root logger instance. Shared across the application.
 * Import and use this directly, or call createChildLogger() for request-scoped
 * child loggers that automatically attach contextual metadata to every log line.
 */
export const logger = winston.createLogger({
  level: resolveLogLevel(),
  defaultMeta: { service: "authbox-platform" },
  format: isDevelopment ? developmentFormat : productionFormat,
  transports: [
    new winston.transports.Console({
      // Silence console output during test runs unless LOG_LEVEL is explicitly
      // set so tests don't have to silence the logger themselves.
      silent:
        process.env["NODE_ENV"] === "test" &&
        process.env["LOG_LEVEL"] === undefined,
    }),
  ],
  // Do not exit on handled exceptions — let the process-level handlers decide.
  exitOnError: false,
});

/**
 * Create a child logger that merges additional metadata into every log line it
 * emits. Use this at the request boundary to attach request-scoped fields such
 * as requestId, tenantId, and userId so they appear on every log entry
 * produced while handling that request — without having to pass the logger
 * through every function call.
 *
 * @example
 * const log = createChildLogger({ requestId: req.id, tenantId: req.tenantId });
 * log.info("Processing OTP request", { channel: "sms" });
 * // → { service: "authbox-platform", requestId: "...", tenantId: "...", ... }
 */
export function createChildLogger(
  meta: Record<string, unknown>,
): winston.Logger {
  return logger.child(meta);
}

export type Logger = winston.Logger;
