/**
 * types/index.ts — Shared TypeScript type definitions for the AuthBox platform.
 *
 * This file defines:
 *   - Request context injected by middleware into every Express request.
 *   - Pagination parameter and response shapes.
 *   - The standard API response envelope.
 *   - Express Request augmentation so that TypeScript recognizes the custom
 *     properties added by authentication and request-context middleware.
 */

// ---------------------------------------------------------------------------
// Request context
// ---------------------------------------------------------------------------

/**
 * Context bag attached to every inbound request by the requestContext
 * middleware. Passed down to services and included in audit log entries.
 */
export interface RequestContext {
  /** UUID v4 generated per request for distributed tracing. */
  requestId: string;
  /** The tenant (organization) the request is scoped to. Undefined for
   *  unauthenticated or cross-tenant admin requests. */
  tenantId?: string;
  /** The authenticated user ID. Undefined for unauthenticated requests. */
  userId?: string;
  /** Client IP address (resolved from X-Forwarded-For or socket). */
  ip: string;
  /** Verbatim User-Agent header value. */
  userAgent: string;
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

/**
 * Parsed and validated pagination parameters derived from query-string inputs.
 * Use these to build LIMIT/OFFSET clauses or cursor-based fetches.
 */
export interface PaginationParams {
  /** 1-based page number. */
  page: number;
  /** Maximum records per page (capped by the API layer). */
  limit: number;
  /** Pre-computed offset: (page - 1) * limit. */
  offset: number;
}

/**
 * Generic paginated response wrapper. The `data` array contains the records
 * for the current page; `pagination` carries the metadata a client needs to
 * render pagers and request subsequent pages.
 */
export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    /** Current page (1-based). */
    page: number;
    /** Records per page as requested. */
    limit: number;
    /** Total number of matching records across all pages. */
    total: number;
    /** Total number of pages: Math.ceil(total / limit). */
    totalPages: number;
  };
}

// ---------------------------------------------------------------------------
// Standard API response envelope
// ---------------------------------------------------------------------------

/**
 * Every endpoint returns this shape, making client-side error handling
 * consistent and predictable.
 *
 * Success response:  { success: true, data: <T> }
 * Error response:    { success: false, error: { code, message, details? } }
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    /** Machine-readable error code (matches AppError.code values). */
    code: string;
    /** Human-readable description safe for display to end users. */
    message: string;
    /** Optional structured details (e.g., field-level validation errors). */
    details?: unknown;
  };
}

// ---------------------------------------------------------------------------
// Express Request augmentation
// ---------------------------------------------------------------------------

declare global {
  namespace Express {
    interface Request {
      /**
       * UUID v4 request identifier injected by the requestId middleware.
       * Included in all log lines and returned as the X-Request-ID response header.
       */
      requestId: string;

      /**
       * The tenant ID extracted from the verified JWT. Undefined for
       * unauthenticated requests or machine-to-machine requests that are
       * not scoped to a specific tenant.
       */
      tenantId?: string;

      /**
       * The authenticated user's ID, extracted from the verified JWT.
       * Undefined on unauthenticated routes.
       */
      userId?: string;

      /**
       * The authenticated user's RBAC role (e.g., "admin", "member", "viewer").
       * Undefined on unauthenticated routes.
       */
      userRole?: string;

      /**
       * The API client ID used to authenticate a machine-to-machine request
       * via API key. Undefined for user-session-authenticated requests.
       */
      apiClientId?: string;
    }
  }
}

// Ensure this file is treated as a module (required for global augmentation
// to be recognised without `isolatedModules` issues).
export {};
