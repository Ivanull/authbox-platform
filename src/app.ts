/**
 * app.ts — Express application factory for AuthBox Platform.
 *
 * This module constructs and exports the Express app instance. It does NOT
 * start the HTTP server — that is done in index.ts. This separation allows
 * the app to be imported cleanly in integration tests without binding a port.
 *
 * Middleware order matters. The chain is:
 *   1. trust proxy           — correct IP resolution behind a reverse proxy
 *   2. helmet                — security headers on every response
 *   3. cors                  — cross-origin request policy
 *   4. requestId             — assign correlation ID early so all subsequent
 *                              middleware can include it in logs
 *   5. json / urlencoded     — parse request bodies (after requestId so the
 *                              ID is present if parsing fails)
 *   6. auditLogger           — attach finish listener before routes so the
 *                              timer captures total handler time
 *   7. routes                — per-module routers
 *   8. 404 handler           — catch unmatched routes before global error handler
 *   9. errorHandler          — global error normalisation (must be last)
 *
 * Security notes:
 *   - Body size is capped at 10 KB to prevent payload-based DoS attacks.
 *   - Parameterized query limits (express-rate-limit) are applied on the
 *     auth and public verify routes that are most exposed.
 *   - CORS origins are read from the environment; the wildcard is only
 *     used as a safe development fallback.
 */

import express, { type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";
import cors from "cors";

import { config } from "./config/index.js";
import { logger } from "./config/logger.js";
import { requestId } from "./middleware/requestId.js";
import { auditLogger } from "./middleware/auditLogger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { globalRateLimiter } from "./middleware/rateLimiter.js";

// Route modules
import { healthRoutes } from "./modules/health/health.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { tenantRoutes } from "./modules/tenant/tenant.routes.js";
import { apiKeyRoutes } from "./modules/api-keys/apiKey.routes.js";
import { adminRoutes } from "./modules/admin/admin.routes.js";

// Verification routes — single router handles both API key (public) and JWT (admin) flows.
// Public endpoints (POST /send, POST /check, GET /:id/status) require X-API-Key.
// Admin endpoints (GET /) require JWT Bearer auth.
import { verificationRouter } from "./modules/verification/verification.routes.js";

// TOTP authenticator routes — JWT auth required on all endpoints.
// Allows users to store and manage TOTP accounts (Authy/Google Authenticator style).
import { totpRoutes } from "./modules/totp/totp.routes.js";

// ---------------------------------------------------------------------------
// CORS configuration
// ---------------------------------------------------------------------------

/**
 * Build the CORS options from the environment.
 *
 * In production: CORS_ORIGIN env var should be set to a comma-separated list
 * of allowed origins (e.g. "https://app.authbox.dev,https://api.authbox.dev").
 * In development: all origins are permitted for local integration convenience.
 */
function buildCorsOptions(): cors.CorsOptions {
  const rawOrigin = process.env["CORS_ORIGIN"];

  if (!rawOrigin || config.server.isDevelopment) {
    // Development / no explicit origin: allow all origins.
    // Never use this in production — set CORS_ORIGIN explicitly.
    return {
      origin: true,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-API-Key",
        "X-Request-ID",
      ],
    };
  }

  const allowed = new Set(
    rawOrigin.split(",").map((o) => o.trim()).filter(Boolean),
  );

  return {
    origin: (origin, callback) => {
      // Non-browser requests (curl, server-to-server) have no origin.
      if (!origin || allowed.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: origin '${origin}' not allowed`));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-API-Key",
      "X-Request-ID",
    ],
  };
}

// ---------------------------------------------------------------------------
// App factory
// ---------------------------------------------------------------------------

export function createApp(): express.Application {
  const app = express();

  // ---- Trust proxy ----
  // Required when running behind a reverse proxy (nginx, ALB, Cloudflare) so
  // that req.ip resolves to the real client IP rather than the proxy's IP.
  // The number "1" trusts exactly one proxy hop. Adjust if your infrastructure
  // has a different number of proxy layers.
  app.set("trust proxy", 1);

  // ---- Security headers ----
  app.use(
    helmet({
      // Content-Security-Policy: this is a pure API server (no HTML pages) so
      // CSP is not strictly necessary, but helmet's defaults are safe to enable.
      contentSecurityPolicy: config.server.isProduction,
      // HSTS: only set in production where TLS is enforced end-to-end.
      hsts: config.server.isProduction
        ? { maxAge: 63_072_000, includeSubDomains: true, preload: true }
        : false,
    }),
  );

  // ---- CORS ----
  app.use(cors(buildCorsOptions()));
  // Respond to pre-flight OPTIONS requests immediately.
  app.options("*", cors(buildCorsOptions()));

  // ---- Request ID ----
  // Must run before body parsers so the ID is available if parsing fails.
  app.use(requestId);

  // ---- Body parsers ----
  // 10 KB limit prevents large payload DoS. Adjust per endpoint if needed
  // (e.g. bulk import endpoints can override with their own limit).
  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));

  // ---- Audit logger ----
  // Attaches a 'finish' listener to log all mutating requests after they
  // complete. Runs before routes so the timer captures total latency.
  app.use(auditLogger);

  // ---- Routes ----

  // Health and readiness probes — no auth, no rate limiting.
  // These must respond quickly and reliably for infrastructure tooling.
  app.use("/api/v1", healthRoutes);

  // Auth endpoints — global rate limiter to slow brute-force attempts.
  app.use("/api/v1/auth", globalRateLimiter, authRouter);

  // Verification endpoints — single router mounts both public (API key auth)
  // and admin (JWT auth) routes. The router itself enforces the correct auth
  // middleware per route. Mounted at /api/v1/verifications.
  app.use("/api/v1/verifications", verificationRouter);

  // Admin: tenant management (JWT auth)
  app.use("/api/v1/admin/tenants", tenantRoutes);

  // Admin: API key management (JWT auth)
  app.use("/api/v1/admin/api-keys", apiKeyRoutes);

  // Admin: dashboard, audit logs, stats (JWT auth)
  app.use("/api/v1/admin", adminRoutes);

  // TOTP authenticator vault (JWT auth — all routes enforce requireAuth inside the router)
  app.use("/api/v1/totp", totpRoutes);

  // ---- 404 handler ----
  // Catch any request that reached here without being handled by a route.
  // Must run before the global error handler.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "The requested endpoint does not exist",
      },
    });
  });

  // ---- Global error handler ----
  // Express recognises this as an error handler by its four-argument signature.
  // It must be registered last.
  app.use(
    (err: unknown, req: Request, res: Response, next: NextFunction): void => {
      errorHandler(err, req, res, next);
    },
  );

  logger.debug("Express app configured", {
    nodeEnv: config.server.nodeEnv,
    port: config.server.port,
  });

  return app;
}

// Export a singleton for use in index.ts.
export const app = createApp();
