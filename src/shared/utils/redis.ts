/**
 * ioredis client singleton for AuthBox Platform.
 *
 * The exported `redis` instance is used by the rate limiter and any
 * other cache/queue code that needs raw Redis access. The connection
 * is established lazily on first use; the `isRedisAvailable()` helper
 * lets callers check health before attempting a command.
 */

import Redis from 'ioredis';
import { logger } from './logger.js';

function createRedisClient(): Redis {
  const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

  const client = new Redis(redisUrl, {
    // Retry with backoff up to 3 attempts before marking as unavailable.
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      if (times > 5) {
        logger.error('Redis connection failed permanently after retries', { times });
        return null; // stop retrying
      }
      const delay = Math.min(times * 200, 2000);
      return delay;
    },
    enableOfflineQueue: false, // fail fast rather than queuing commands when down
    lazyConnect: false,
  });

  client.on('connect', () => {
    logger.info('Redis connected');
  });

  client.on('error', (err: Error) => {
    logger.error('Redis error', { message: err.message });
  });

  client.on('close', () => {
    logger.warn('Redis connection closed');
  });

  return client;
}

declare global {
  // eslint-disable-next-line no-var
  var __redis: Redis | undefined;
}

export const redis: Redis =
  process.env.NODE_ENV === 'production'
    ? createRedisClient()
    : (globalThis.__redis ??= createRedisClient());

/**
 * Returns true when the Redis client is in a connected state.
 * Rate limiters and other Redis-dependent code should check this
 * before issuing commands and fall back gracefully when false.
 */
export function isRedisAvailable(): boolean {
  return redis.status === 'ready';
}
