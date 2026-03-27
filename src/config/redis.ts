import Redis from "ioredis";
import { config } from "./index.js";
import { logger } from "./logger.js";

/**
 * Connection retry strategy with exponential back-off capped at 30 s.
 * Returning null tells ioredis to stop retrying (only after the process-level
 * error handler has logged the failure).
 */
function retryStrategy(times: number): number | null {
  const maxRetries = 10;

  if (times > maxRetries) {
    logger.error("Redis: exceeded maximum reconnection attempts", {
      attempts: times,
    });
    return null; // stop retrying
  }

  // Exponential back-off: 100 ms, 200 ms, 400 ms … capped at 30 000 ms
  const delay = Math.min(100 * Math.pow(2, times - 1), 30_000);
  logger.warn("Redis: reconnecting", { attempt: times, delayMs: delay });
  return delay;
}

const globalForRedis = globalThis as typeof globalThis & {
  _redisClient?: Redis;
};

function createRedisClient(): Redis {
  const client = new Redis(config.redis.url, {
    // Keep trying in the background so transient network blips don't crash the
    // process — callers should check isRedisAvailable() before relying on cache.
    retryStrategy,
    // Surface errors as events rather than throwing synchronously so the
    // application can degrade gracefully when Redis is unavailable.
    enableOfflineQueue: true,
    maxRetriesPerRequest: 3,
    connectTimeout: 10_000,
    // Use a sensible command timeout to avoid hanging requests.
    commandTimeout: 5_000,
    lazyConnect: false,
  });

  client.on("connect", () => {
    logger.info("Redis: connected", { url: redactRedisUrl(config.redis.url) });
  });

  client.on("ready", () => {
    logger.info("Redis: ready to accept commands");
  });

  client.on("error", (err: Error) => {
    logger.error("Redis: connection error", {
      message: err.message,
      // Avoid logging the full stack in production to prevent noise; the
      // message is usually sufficient to diagnose connection problems.
      stack: config.server.isProduction ? undefined : err.stack,
    });
  });

  client.on("close", () => {
    logger.warn("Redis: connection closed");
  });

  client.on("reconnecting", (delay: number) => {
    logger.warn("Redis: reconnecting", { delayMs: delay });
  });

  client.on("end", () => {
    logger.warn("Redis: connection ended — no further reconnection attempts");
  });

  return client;
}

/**
 * Strip credentials from a Redis URL before logging it.
 * redis://:password@host:port → redis://<redacted>@host:port
 */
function redactRedisUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) {
      parsed.password = "<redacted>";
    }
    return parsed.toString();
  } catch {
    return "<invalid-url>";
  }
}

export const redis: Redis =
  globalForRedis._redisClient ?? createRedisClient();

if (!config.server.isProduction) {
  globalForRedis._redisClient = redis;
}

/**
 * Returns true when the Redis client is in a connected and ready state.
 * Use this to implement graceful degradation in features that depend on Redis
 * (e.g. rate limiting, caching) rather than letting them hard-fail.
 */
export function isRedisAvailable(): boolean {
  return redis.status === "ready";
}

/**
 * Gracefully disconnect from Redis. Call this in SIGTERM / SIGINT handlers.
 */
export async function disconnectRedis(): Promise<void> {
  await redis.quit();
}
