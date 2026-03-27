/**
 * Prisma client singleton for AuthBox Platform.
 *
 * Exports a single PrismaClient instance reused across the process
 * lifetime. In test environments a fresh client per test suite is
 * preferable; modules that need that pattern should instantiate their
 * own client rather than using this singleton.
 *
 * Connection string is read from DATABASE_URL at startup — never
 * construct it here from component parts.
 */

import { PrismaClient } from '@prisma/client';
import { logger } from './logger.js';

declare global {
  // Prevent multiple instances during hot-reloads in development.
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

function createClient(): PrismaClient {
  const client = new PrismaClient({
    log: [
      { level: 'warn', emit: 'event' },
      { level: 'error', emit: 'event' },
    ],
  });

  client.$on('warn', (e) => {
    logger.warn('Prisma warning', { message: e.message });
  });

  client.$on('error', (e) => {
    logger.error('Prisma error', { message: e.message });
  });

  return client;
}

export const db: PrismaClient =
  process.env.NODE_ENV === 'production'
    ? createClient()
    : (globalThis.__prisma ??= createClient());
