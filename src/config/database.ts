import { PrismaClient } from "@prisma/client";
import { config } from "./index.js";

/**
 * Prisma client singleton.
 *
 * In production a single PrismaClient instance is created and reused for the
 * lifetime of the process. In development, Next.js / tsx watch mode hot-reloads
 * modules on file changes which would otherwise create a new PrismaClient on
 * every reload, quickly exhausting the database connection pool. The
 * globalThis trick stores the instance outside the module cache so it survives
 * hot-reloads while TypeScript's type system still sees the correct type.
 *
 * Reference: https://www.prisma.io/docs/guides/performance-and-optimization/connection-management
 */

const globalForPrisma = globalThis as typeof globalThis & {
  _prismaClient?: PrismaClient;
};

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    log: config.server.isProduction
      ? ["error", "warn"]
      : config.server.isTest
        ? ["error"]
        : ["query", "info", "warn", "error"],

    errorFormat: config.server.isProduction ? "minimal" : "pretty",

    datasources: {
      db: {
        url: config.database.url,
      },
    },
  });
}

export const prisma: PrismaClient =
  globalForPrisma._prismaClient ?? createPrismaClient();

if (!config.server.isProduction) {
  // Only cache on globalThis outside of production so that production processes
  // always start with a fresh connection rather than a stale cached reference.
  globalForPrisma._prismaClient = prisma;
}

/**
 * Gracefully disconnect the Prisma client. Call this during process shutdown
 * (SIGTERM / SIGINT handlers) to flush pending queries and close connections
 * cleanly before the process exits.
 */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
