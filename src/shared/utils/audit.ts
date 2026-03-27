/**
 * audit.ts — Fire-and-forget audit logging for the AuthBox platform.
 *
 * Design principles:
 *   1. NON-BLOCKING: audit() returns void immediately. Database writes happen
 *      asynchronously. Audit logging must never cause a request to fail or slow.
 *   2. LOSSLESS on failure: if the DB write fails, the entry is logged to the
 *      structured application logger as a fallback so that it survives in the
 *      log aggregator even if it does not reach the audit table.
 *   3. REDACTED: sensitive field values (passwords, secrets, tokens, OTPs) are
 *      replaced with "[REDACTED]" in diffs before persistence. Field names are
 *      kept for forensic utility (knowing "password was changed" is useful;
 *      knowing the new value is not).
 *   4. IMMUTABLE: audit records must never be updated or deleted by application
 *      code. The database table should be append-only, enforced at the DB level
 *      (e.g., no UPDATE/DELETE privileges for the application role).
 *
 * Database dependency:
 *   This module imports the shared database client. It expects the `audit_logs`
 *   table to exist with the columns that correspond to AuditEntry. The
 *   migration that creates this table must be applied before the service starts.
 *
 * Usage:
 *   audit({
 *     actor: { type: 'user', id: userId },
 *     tenantId,
 *     action: 'user.password.changed',
 *     objectType: 'user',
 *     objectId: userId,
 *     diff: { before: { password: '...' }, after: { password: '...' } },
 *     ip: req.ip,
 *     userAgent: req.headers['user-agent'],
 *     requestId: req.requestId,
 *     success: true,
 *   });
 */

import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// Logger shim
// ---------------------------------------------------------------------------
// Replace with your actual structured logger (e.g., pino, winston).
// This shim writes to stderr so that audit fallback entries always reach the
// log aggregator even if the main logger is not yet initialised.

interface Logger {
  error(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
}

const logger: Logger = {
  error: (msg, meta) => process.stderr.write(JSON.stringify({ level: "error", msg, ...meta }) + "\n"),
  warn:  (msg, meta) => process.stderr.write(JSON.stringify({ level: "warn",  msg, ...meta }) + "\n"),
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ActorType = "user" | "api_client" | "system";

export interface Actor {
  type: ActorType;
  /** User ID, API client ID, or "system" for automated processes. */
  id: string;
}

export interface AuditEntry {
  /** Who performed the action. */
  actor: Actor;
  /** The tenant context. Undefined for super-admin or cross-tenant actions. */
  tenantId?: string;
  /**
   * Dot-namespaced action identifier.
   * Convention: <resource>.<sub-resource?>.<verb>
   * Examples: "user.created", "api_key.rotated", "tenant.billing.updated"
   */
  action: string;
  /** The type of the primary object affected (e.g., "user", "api_key"). */
  objectType: string;
  /** The ID of the primary object affected. */
  objectId: string;
  /**
   * Optional before/after diff. Values of sensitive fields are automatically
   * redacted by {@link redactDiff} before storage.
   */
  diff?: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
  /** Client IP address. */
  ip: string;
  /** Raw User-Agent string. */
  userAgent?: string;
  /** Distributed trace request ID. */
  requestId?: string;
  /** Whether the action completed successfully. */
  success: boolean;
  /** Human-readable error description when success === false. */
  errorMessage?: string;
}

// Internal persisted record — extends AuditEntry with database-managed fields.
interface AuditRecord extends Omit<AuditEntry, "diff"> {
  id: string;
  createdAt: Date;
  diff?: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
}

// ---------------------------------------------------------------------------
// Sensitive field redaction
// ---------------------------------------------------------------------------

/**
 * Field name patterns that should have their values redacted in diffs.
 * Matching is case-insensitive and checks whether the key CONTAINS any of
 * these substrings — so "passwordHash", "apiSecret", "refreshToken", etc.
 * are all caught.
 */
const SENSITIVE_FIELD_PATTERNS: RegExp[] = [
  /secret/i,
  /password/i,
  /credential/i,
  /token/i,
  /apikey/i,
  /api_key/i,
  /otp/i,
  /pin/i,
  /cvv/i,
  /ssn/i,
  /privatekey/i,
  /private_key/i,
];

function isSensitiveField(key: string): boolean {
  return SENSITIVE_FIELD_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * Returns a shallow copy of `obj` with sensitive field values replaced by
 * "[REDACTED]". Nested objects are recursively redacted one level deep.
 *
 * @param obj  A flat or shallow-nested key-value record from a diff.
 */
export function redactDiff(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (isSensitiveField(key)) {
      result[key] = "[REDACTED]";
    } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      // Recurse one level for nested objects.
      result[key] = redactDiff(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Diff computation
// ---------------------------------------------------------------------------

/**
 * Computes a shallow diff between `before` and `after` state objects.
 *
 * Returns an object with:
 *   - `before`: the old values of changed keys only
 *   - `after`:  the new values of changed keys only
 *
 * Keys that are identical between before and after are omitted to keep
 * audit records compact.
 */
export function computeDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const changedBefore: Record<string, unknown> = {};
  const changedAfter: Record<string, unknown> = {};

  // Changed or removed keys.
  for (const key of Object.keys(before)) {
    if (before[key] !== after[key]) {
      changedBefore[key] = before[key];
      changedAfter[key] = after[key];
    }
  }

  // Newly added keys.
  for (const key of Object.keys(after)) {
    if (!(key in before)) {
      changedBefore[key] = undefined;
      changedAfter[key] = after[key];
    }
  }

  return { before: changedBefore, after: changedAfter };
}

// ---------------------------------------------------------------------------
// Database writer
// ---------------------------------------------------------------------------
// This section is intentionally thin. Replace the placeholder implementation
// with your actual ORM/query-builder insert. The function signature and error
// handling contract must be preserved.

/**
 * Writes an audit record to the `audit_logs` table.
 * Throws on failure so the caller can fall back to structured logging.
 *
 * REPLACE the body of this function with your actual database client call,
 * e.g.:
 *   await db.auditLogs.create({ data: record });
 */
async function writeAuditRecord(record: AuditRecord): Promise<void> {
  // Dynamic import keeps this module testable without a live database
  // connection during unit tests. In production this resolves immediately.
  // Replace with your actual DB client, e.g.:
  //   const { db } = await import("../../infrastructure/database/client.js");
  //   await db.auditLog.create({ data: record });
  //
  // The throw below is intentional — it surfaces misconfiguration early
  // rather than silently dropping audit events.
  void record; // suppress unused-variable lint warning on the placeholder
  throw new Error(
    "audit.ts: writeAuditRecord() is not yet wired to a database client. " +
    "Replace this placeholder with your ORM insert.",
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fire-and-forget audit log entry.
 *
 * This function is SYNCHRONOUS from the caller's perspective — it returns
 * void immediately. The actual database write happens on the next tick and
 * errors are swallowed (with a structured log fallback) so that the audit
 * path can never cause a request to fail.
 *
 * @param entry  The audit event to record.
 */
export function audit(entry: AuditEntry): void {
  // Build the persisted record synchronously — this is cheap and ensures the
  // data is captured at call time, not later when the promise executes.
  const record: AuditRecord = {
    id: crypto.randomUUID(),
    createdAt: new Date(),
    actor: entry.actor,
    tenantId: entry.tenantId,
    action: entry.action,
    objectType: entry.objectType,
    objectId: entry.objectId,
    ip: entry.ip,
    userAgent: entry.userAgent,
    requestId: entry.requestId,
    success: entry.success,
    errorMessage: entry.errorMessage,
    // Redact sensitive values before handing off to the async write.
    diff: entry.diff
      ? {
          before: entry.diff.before ? redactDiff(entry.diff.before) : undefined,
          after:  entry.diff.after  ? redactDiff(entry.diff.after)  : undefined,
        }
      : undefined,
  };

  // Schedule the DB write asynchronously. We intentionally do NOT await it.
  void writeAuditRecord(record).catch((err: unknown) => {
    // Fallback: write the full audit record to the structured log so it is
    // not lost even if the database is unavailable.
    logger.error("audit: failed to persist audit record to database; falling back to log", {
      auditRecord: record,
      error: err instanceof Error ? err.message : String(err),
    });
  });
}
