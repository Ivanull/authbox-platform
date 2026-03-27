/**
 * Express Request augmentation for AuthBox Platform.
 *
 * Every property added to `req` by middleware is declared here so
 * that downstream route handlers get full type-safety without casting.
 * The middleware files set these; the types live here to avoid circular
 * imports.
 */

declare namespace Express {
  interface Request {
    /** UUID v4 assigned (or echoed) per request by requestId middleware. */
    requestId: string;

    /** Authenticated user ID — set by auth or apiKeyAuth middleware. */
    userId?: string;

    /** Tenant ID — set by auth, apiKeyAuth, or tenantContext middleware. */
    tenantId?: string;

    /** Coarse-grained role from the JWT payload. */
    userRole?: string;

    /** ID of the API client used for this request (API key auth path). */
    apiClientId?: string;

    /** Full tenant record attached by tenantContext middleware. */
    tenant?: {
      id: string;
      name: string;
      status: string;
      rateLimitTier: string;
    };
  }
}
