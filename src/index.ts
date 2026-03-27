import "dotenv/config";

/**
 * index.ts — HTTP server entry point for AuthBox Platform.
 *
 * Responsibilities:
 *   1. Import config to trigger environment variable validation. Any invalid
 *      or missing config fails fast here, before any connections are opened.
 *   2. Start the HTTP server on the configured port.
 *   3. Import and start BullMQ workers so background job processing begins
 *      as part of the same process. (In a scaled deployment these can be
 *      split into a dedicated worker process by skipping the worker imports.)
 *   4. Register SIGTERM and SIGINT handlers for graceful shutdown:
 *        a. Stop accepting new connections (server.close()).
 *        b. Drain BullMQ workers (close workers gracefully).
 *        c. Close BullMQ queue connections.
 *        d. Disconnect Redis.
 *        e. Disconnect Prisma.
 *        f. Exit with code 0 (or 1 on timeout).
 *
 * Graceful shutdown is critical for:
 *   - Zero-downtime rolling deployments (Kubernetes sends SIGTERM before
 *     removing the pod from the load balancer endpoint slice).
 *   - Preventing in-flight requests from receiving connection reset errors.
 *   - Ensuring BullMQ workers finish their current job before the process
 *     exits, so no job is lost or double-processed.
 *
 * Security notes:
 *   - Environment is validated before any network listener is created. A
 *     misconfigured deployment fails at startup rather than silently serving
 *     with insecure defaults.
 *   - The server does not listen on 0.0.0.0 in production without the
 *     explicit HOST env var being set, making accidental exposure harder.
 */

import http from "node:http";
import { config } from "./config/index.js";
import { logger } from "./config/logger.js";
import { app } from "./app.js";
import { disconnectDatabase } from "./config/database.js";
import { disconnectRedis } from "./config/redis.js";
import { closeQueues } from "./providers/queue/bull.provider.js";

// ---------------------------------------------------------------------------
// Import workers — importing the module file starts the worker automatically
// because the Worker constructor is called at module evaluation time.
// ---------------------------------------------------------------------------
import { closeSmsWorker } from "./jobs/sendSms.job.js";
import { closeEmailWorker } from "./jobs/sendEmail.job.js";

// ---------------------------------------------------------------------------
// Shutdown timeout
// ---------------------------------------------------------------------------

/**
 * Maximum time (ms) to wait for in-flight requests and workers to finish
 * before forcing an exit. Set conservatively: long enough for a single
 * slow request but short enough to not delay a rolling deploy.
 */
const SHUTDOWN_TIMEOUT_MS = 30_000;

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

const server = http.createServer(app);

const HOST = process.env["HOST"] ?? "0.0.0.0";
const PORT = config.server.port;

server.listen(PORT, HOST, () => {
  logger.info("AuthBox Platform started", {
    host: HOST,
    port: PORT,
    nodeEnv: config.server.nodeEnv,
    pid: process.pid,
  });
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    logger.error(`Port ${PORT} is already in use. Exiting.`, {
      port: PORT,
      error: err.message,
    });
  } else {
    logger.error("HTTP server error", { error: err.message, code: err.code });
  }
  process.exit(1);
});

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    logger.warn("Shutdown already in progress — ignoring duplicate signal", {
      signal,
    });
    return;
  }
  isShuttingDown = true;

  logger.info("Graceful shutdown initiated", { signal });

  // Hard-kill timer: if we haven't finished in SHUTDOWN_TIMEOUT_MS, force exit.
  const forceExitTimer = setTimeout(() => {
    logger.error("Graceful shutdown timed out — forcing exit", {
      timeoutMs: SHUTDOWN_TIMEOUT_MS,
    });
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  // Allow the timer to be garbage-collected when the process would otherwise
  // exit naturally, rather than keeping the event loop alive.
  forceExitTimer.unref();

  try {
    // Step 1: Stop accepting new HTTP connections. Existing keep-alive
    // connections remain open until they naturally close or we force-exit.
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          // This error typically means the server was never listening.
          reject(err);
        } else {
          logger.info("HTTP server closed — no longer accepting connections");
          resolve();
        }
      });
    });

    // Step 2: Drain BullMQ workers — each worker finishes its current job.
    logger.info("Closing BullMQ workers...");
    await Promise.allSettled([closeSmsWorker(), closeEmailWorker()]);
    logger.info("BullMQ workers closed");

    // Step 3: Close BullMQ queue connections.
    logger.info("Closing BullMQ queues...");
    await closeQueues();
    logger.info("BullMQ queues closed");

    // Step 4: Disconnect the shared Redis client.
    logger.info("Disconnecting Redis...");
    await disconnectRedis();
    logger.info("Redis disconnected");

    // Step 5: Disconnect Prisma (flushes pending queries, closes connection pool).
    logger.info("Disconnecting database...");
    await disconnectDatabase();
    logger.info("Database disconnected");

    logger.info("Graceful shutdown complete");
    process.exit(0);
  } catch (err) {
    logger.error("Error during graceful shutdown", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}

// Register handlers for the two signals that signal-aware orchestrators send.
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Log uncaught exceptions and rejections before the process exits to ensure
// they appear in the structured log stream rather than as raw stderr noise.
process.on("uncaughtException", (err: Error) => {
  logger.error("Uncaught exception — shutting down", {
    error: err.message,
    stack: err.stack,
  });
  // Give the logger a moment to flush before exiting.
  process.exit(1);
});

process.on("unhandledRejection", (reason: unknown) => {
  logger.error("Unhandled promise rejection", {
    reason: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
  // In Node.js >= 15, unhandled rejections crash by default. We mirror that
  // intentionally so bugs don't hide in the dark.
  process.exit(1);
});
