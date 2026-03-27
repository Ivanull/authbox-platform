import type { Metadata } from "next"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { CodeBlock } from "@/components/code-block"
import { ApiRefToc } from "@/components/api-ref-toc"

export const metadata: Metadata = {
  title: "API Reference",
  description:
    "Complete AuthBox REST API documentation — authentication, verification, admin endpoints, and error model.",
}

// ─── Shared types ──────────────────────────────────────────────────────────────

type HttpMethod = "GET" | "POST" | "DELETE" | "PATCH" | "PUT"

const METHOD_STYLES: Record<HttpMethod, string> = {
  GET: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  POST: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  DELETE: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  PATCH: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  PUT: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
}

function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span
      className={`inline-flex h-5 items-center rounded px-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${METHOD_STYLES[method]}`}
    >
      {method}
    </span>
  )
}

interface HeaderRow {
  name: string
  type: string
  required: boolean
  description: string
}

interface ErrorRow {
  code: string
  status: number
  description: string
}

interface EndpointProps {
  id: string
  method: HttpMethod
  path: string
  description: string
  auth?: string
  headers?: HeaderRow[]
  requestBody?: string
  responseBody?: string
  errors?: ErrorRow[]
  note?: string
}

function Endpoint({
  id,
  method,
  path,
  description,
  auth,
  headers,
  requestBody,
  responseBody,
  errors,
  note,
}: EndpointProps) {
  return (
    <div id={id} className="scroll-mt-20">
      {/* Method + path */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <MethodBadge method={method} />
        <code className="rounded bg-muted px-2 py-1 font-mono text-sm text-foreground">
          {path}
        </code>
      </div>
      <p className="mb-6 text-sm leading-relaxed text-muted-foreground">{description}</p>

      {note && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/50 dark:bg-amber-950/30">
          <p className="text-sm text-amber-800 dark:text-amber-300">{note}</p>
        </div>
      )}

      {auth && (
        <div className="mb-6">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Authentication
          </p>
          <p className="text-sm text-foreground">{auth}</p>
        </div>
      )}

      {headers && headers.length > 0 && (
        <div className="mb-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Request Headers
          </p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Header
                  </th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Type
                  </th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Required
                  </th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Description
                  </th>
                </tr>
              </thead>
              <tbody>
                {headers.map((h, i) => (
                  <tr
                    key={h.name}
                    className={i < headers.length - 1 ? "border-b border-border" : ""}
                  >
                    <td className="px-4 py-3 font-mono text-xs text-foreground">
                      {h.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {h.type}
                    </td>
                    <td className="px-4 py-3">
                      {h.required ? (
                        <Badge variant="default" className="text-xs">
                          required
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs">
                          optional
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {h.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {requestBody && (
        <div className="mb-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Request Body
          </p>
          <CodeBlock code={requestBody} language="json" />
        </div>
      )}

      {responseBody && (
        <div className="mb-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Response
          </p>
          <CodeBlock code={responseBody} language="json" />
        </div>
      )}

      {errors && errors.length > 0 && (
        <div className="mb-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Error Codes
          </p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Code
                  </th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    HTTP Status
                  </th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Description
                  </th>
                </tr>
              </thead>
              <tbody>
                {errors.map((e, i) => (
                  <tr
                    key={e.code}
                    className={i < errors.length - 1 ? "border-b border-border" : ""}
                  >
                    <td className="px-4 py-3 font-mono text-xs text-foreground">
                      {e.code}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          e.status >= 500
                            ? "text-red-600 dark:text-red-400"
                            : e.status >= 400
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-green-600 dark:text-green-400"
                        }`}
                      >
                        {e.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {e.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function SectionHeading({
  id,
  title,
  description,
}: {
  id: string
  title: string
  description?: string
}) {
  return (
    <div id={id} className="scroll-mt-20 mb-8">
      <h2 className="text-xl font-bold tracking-tight text-foreground">{title}</h2>
      {description && (
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      )}
    </div>
  )
}

// ─── Endpoint data ─────────────────────────────────────────────────────────────

const authRegisterBody = `{
  "name": "Jane Smith",
  "email": "jane@example.com",
  "password": "super-secret-password",
  "tenantName": "Acme Corp",
  "tenantSlug": "acme-corp"
}`

const authRegisterResponse = `{
  "success": true,
  "data": {
    "userId": "usr_01HZ2X9K4Q",
    "email": "jane@example.com",
    "tenantId": "ten_01HZ2X9K4R",
    "tenantSlug": "acme-corp"
  }
}`

const authLoginBody = `{
  "email": "jane@example.com",
  "password": "super-secret-password",
  "tenantSlug": "acme-corp"
}`

const authLoginResponse = `{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "rt_01HZ2X9K4QRefresh...",
    "expiresIn": 3600
  }
}`

const authRefreshBody = `{
  "refreshToken": "rt_01HZ2X9K4QRefresh..."
}`

const authRefreshResponse = `{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "rt_01HZ2X9K4QNewRefresh...",
    "expiresIn": 3600
  }
}`

const authLogoutBody = `{
  "refreshToken": "rt_01HZ2X9K4QRefresh..."
}`

const sendOtpBody = `{
  "channel": "sms",
  "destination": "+14155552671",
  "metadata": {
    "userId": "usr_abc123",
    "ipAddress": "203.0.113.42"
  }
}`

const sendOtpResponse = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "channel": "sms",
    "status": "PENDING",
    "expiresAt": "2026-03-26T12:15:00Z"
  }
}`

const checkOtpBody = `{
  "verificationId": "ver_01HZ2X9K4QRST8ABCD",
  "code": "482917"
}`

const checkOtpResponse = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "status": "VERIFIED",
    "channel": "sms"
  }
}`

const verificationStatusResponse = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "status": "PENDING",
    "channel": "sms",
    "destination": "+1415555****",
    "createdAt": "2026-03-26T12:10:00Z",
    "expiresAt": "2026-03-26T12:15:00Z",
    "attemptCount": 0
  }
}`

const dashboardResponse = `{
  "success": true,
  "data": {
    "totalVerifications": 15832,
    "verificationsByChannel": {
      "sms": 10241,
      "email": 4891,
      "whatsapp": 700
    },
    "successRate": 0.943,
    "activeApiKeys": 3,
    "last24Hours": {
      "sent": 412,
      "verified": 389,
      "failed": 23
    }
  }
}`

const auditLogsResponse = `{
  "success": true,
  "data": {
    "items": [
      {
        "id": "evt_01HZ2X9K4Q",
        "action": "VERIFICATION_SENT",
        "actorId": "key_01HZ2API",
        "resourceType": "verification",
        "resourceId": "ver_01HZ2X9K4Q",
        "metadata": { "channel": "sms" },
        "createdAt": "2026-03-26T12:10:00Z",
        "ipAddress": "203.0.113.42"
      }
    ],
    "cursor": "eyJpZCI6ImV2dF8wMUhaM..."
  }
}`

const createApiKeyBody = `{
  "name": "production-backend",
  "scopes": ["verify:send", "verify:check"]
}`

const createApiKeyResponse = `{
  "success": true,
  "data": {
    "id": "key_01HZ2API",
    "name": "production-backend",
    "key": "ak_live_Abc123XyzSec••••",
    "scopes": ["verify:send", "verify:check"],
    "createdAt": "2026-03-26T12:00:00Z"
  }
}`

const listApiKeysResponse = `{
  "success": true,
  "data": [
    {
      "id": "key_01HZ2API",
      "name": "production-backend",
      "scopes": ["verify:send", "verify:check"],
      "lastUsedAt": "2026-03-26T11:59:00Z",
      "createdAt": "2026-03-26T12:00:00Z"
    }
  ]
}`

const errorModelExample = `{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": {
      "email": ["Invalid email format"],
      "destination": ["Must be a valid E.164 phone number"]
    }
  }
}`

const statusCodes = [
  { status: 400, code: "VALIDATION_ERROR", description: "Request body failed schema validation." },
  { status: 401, code: "UNAUTHORIZED", description: "Missing or invalid authentication credentials." },
  { status: 403, code: "FORBIDDEN", description: "Authenticated but lacking required permission scope." },
  { status: 404, code: "NOT_FOUND", description: "The requested resource does not exist." },
  { status: 409, code: "CONFLICT", description: "A resource with the same unique key already exists." },
  { status: 429, code: "RATE_LIMITED", description: "Request rate limit exceeded. See Retry-After header." },
  { status: 500, code: "INTERNAL_ERROR", description: "Unexpected server error. Safe to retry with backoff." },
]

// ─── Page ──────────────────────────────────────────────────────────────────────

export default function ApiReferencePage() {
  return (
    <div className="flex">
      {/* Main content */}
      <article className="min-w-0 flex-1 px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-3xl">
          {/* Header */}
          <div className="mb-10">
            <Badge variant="secondary" className="mb-4 font-mono text-xs">
              API Reference
            </Badge>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              REST API Reference
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              The AuthBox REST API is organized around predictable, resource-oriented
              URLs. It uses standard HTTP verbs, returns JSON responses, and uses
              conventional HTTP response codes.
            </p>
            <div className="mt-4 rounded-xl border border-border bg-muted/30 p-4">
              <p className="font-mono text-sm text-foreground">
                Base URL:{" "}
                <code className="font-semibold">https://api.authbox.io/api/v1</code>
              </p>
            </div>
          </div>

          <Separator className="mb-10" />

          {/* ── Authentication section ── */}
          <SectionHeading
            id="authentication"
            title="Authentication"
            description="AuthBox uses two authentication schemes: JWT bearer tokens for the admin/dashboard API, and API Keys for the public verification API."
          />

          <div className="mb-4 space-y-10">
            <Endpoint
              id="auth-register"
              method="POST"
              path="/auth/register"
              description="Create a new user account and tenant workspace. Returns the new user's ID and tenant details. Does not issue tokens — call /auth/login next."
              headers={[
                {
                  name: "Content-Type",
                  type: "string",
                  required: true,
                  description: "Must be application/json",
                },
              ]}
              requestBody={authRegisterBody}
              responseBody={authRegisterResponse}
              errors={[
                { code: "VALIDATION_ERROR", status: 400, description: "Missing or malformed fields." },
                { code: "CONFLICT", status: 409, description: "Email or tenant slug already registered." },
              ]}
            />

            <Separator />

            <Endpoint
              id="auth-login"
              method="POST"
              path="/auth/login"
              description="Authenticate with email/password and receive an access token and refresh token. Access tokens expire in 1 hour. Store the refresh token securely."
              requestBody={authLoginBody}
              responseBody={authLoginResponse}
              errors={[
                { code: "VALIDATION_ERROR", status: 400, description: "Missing or malformed fields." },
                { code: "UNAUTHORIZED", status: 401, description: "Invalid credentials." },
                { code: "NOT_FOUND", status: 404, description: "Tenant slug not found." },
              ]}
            />

            <Separator />

            <Endpoint
              id="auth-refresh"
              method="POST"
              path="/auth/refresh"
              description="Exchange a valid refresh token for a new access token and a rotated refresh token. The old refresh token is immediately invalidated."
              requestBody={authRefreshBody}
              responseBody={authRefreshResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Refresh token is invalid, expired, or already used." },
              ]}
            />

            <Separator />

            <Endpoint
              id="auth-logout"
              method="POST"
              path="/auth/logout"
              description="Revoke an active refresh token. The current access token remains valid until it expires naturally — clients should discard it locally."
              auth="Bearer {accessToken} in Authorization header."
              requestBody={authLogoutBody}
              responseBody={`{ "success": true }`}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or invalid access token." },
              ]}
            />
          </div>

          <Separator className="my-10" />

          {/* ── Verification section ── */}
          <SectionHeading
            id="verification"
            title="Verification"
            description="The public verification API uses API Keys (X-API-Key header). These endpoints are the core product — they handle OTP delivery and validation."
          />

          <div className="space-y-10">
            <Endpoint
              id="send-otp"
              method="POST"
              path="/verify/send"
              description="Send a one-time password to a destination via the specified channel. Returns a verificationId that identifies this session and is required for the check call."
              auth="X-API-Key header with a valid API key (ak_live_... or ak_test_...)."
              headers={[
                {
                  name: "X-API-Key",
                  type: "string",
                  required: true,
                  description: "Your API key. Scope: verify:send",
                },
                {
                  name: "Content-Type",
                  type: "string",
                  required: true,
                  description: "Must be application/json",
                },
                {
                  name: "Idempotency-Key",
                  type: "string",
                  required: false,
                  description: "UUID for safe retries. Same key returns the original response.",
                },
              ]}
              requestBody={sendOtpBody}
              responseBody={sendOtpResponse}
              note='The "channel" field must be one of: "sms", "email", or "whatsapp". For SMS/WhatsApp, "destination" must be an E.164 formatted phone number. For email, a valid email address.'
              errors={[
                { code: "VALIDATION_ERROR", status: 400, description: "Invalid channel, destination format, or missing fields." },
                { code: "UNAUTHORIZED", status: 401, description: "Missing or invalid API key." },
                { code: "RATE_LIMITED", status: 429, description: "OTP send limit exceeded for this destination. See Retry-After header." },
              ]}
            />

            <Separator />

            <Endpoint
              id="check-otp"
              method="POST"
              path="/verify/check"
              description="Validate a user-submitted OTP code against an active verification session. A verification can only be checked a limited number of times before it is locked. Once VERIFIED, it cannot be re-verified."
              auth="X-API-Key header with a valid API key. Scope: verify:check"
              headers={[
                {
                  name: "X-API-Key",
                  type: "string",
                  required: true,
                  description: "Your API key. Scope: verify:check",
                },
                {
                  name: "Content-Type",
                  type: "string",
                  required: true,
                  description: "Must be application/json",
                },
              ]}
              requestBody={checkOtpBody}
              responseBody={checkOtpResponse}
              errors={[
                { code: "VALIDATION_ERROR", status: 400, description: "Missing verificationId or code." },
                { code: "UNAUTHORIZED", status: 401, description: "Missing or invalid API key." },
                { code: "NOT_FOUND", status: 404, description: "verificationId does not exist." },
                { code: "INVALID_CODE", status: 400, description: "The submitted code is incorrect." },
                { code: "VERIFICATION_EXPIRED", status: 400, description: "Verification has passed its expiresAt timestamp." },
                { code: "VERIFICATION_LOCKED", status: 400, description: "Too many failed attempts. Start a new verification." },
                { code: "ALREADY_VERIFIED", status: 409, description: "This verification session was already completed." },
              ]}
            />

            <Separator />

            <Endpoint
              id="verification-status"
              method="GET"
              path="/verify/:id/status"
              description="Retrieve the current status of a verification by its ID. Useful for polling from a backend before trusting a frontend claim. The destination is partially masked in the response."
              auth="X-API-Key header. Scope: verify:read"
              headers={[
                {
                  name: "X-API-Key",
                  type: "string",
                  required: true,
                  description: "Your API key. Scope: verify:read",
                },
              ]}
              responseBody={verificationStatusResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or invalid API key." },
                { code: "NOT_FOUND", status: 404, description: "verificationId does not exist or belongs to a different tenant." },
              ]}
            />
          </div>

          <Separator className="my-10" />

          {/* ── Admin section ── */}
          <SectionHeading
            id="admin"
            title="Admin API"
            description="Admin endpoints require a valid JWT access token from /auth/login. These endpoints are not intended for use from client-side code."
          />

          <div className="space-y-10">
            <Endpoint
              id="admin-dashboard"
              method="GET"
              path="/admin/dashboard"
              description="Retrieve aggregated usage statistics for the current tenant: total verifications, per-channel breakdown, success rate, and a 24-hour summary."
              auth="Bearer {accessToken} in Authorization header."
              responseBody={dashboardResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
                { code: "FORBIDDEN", status: 403, description: "Account does not have admin role." },
              ]}
            />

            <Separator />

            <Endpoint
              id="admin-audit-logs"
              method="GET"
              path="/admin/audit-logs"
              description="Fetch a paginated list of audit log entries for the current tenant. Supports cursor-based pagination via the 'cursor' query parameter. Filter by action, actorId, resourceType, or date range."
              auth="Bearer {accessToken} in Authorization header."
              headers={[
                {
                  name: "Authorization",
                  type: "string",
                  required: true,
                  description: "Bearer {accessToken}",
                },
              ]}
              responseBody={auditLogsResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
                { code: "FORBIDDEN", status: 403, description: "Insufficient permissions." },
              ]}
            />

            <Separator />

            <Endpoint
              id="admin-verification-stats"
              method="GET"
              path="/admin/verification-stats"
              description="Get detailed verification statistics for a given time period. Period values: '1h', '24h', '7d', '30d' (default: '24h')."
              auth="Bearer {accessToken} in Authorization header."
              responseBody={`{
  "success": true,
  "data": {
    "period": "24h",
    "total": 412,
    "verified": 389,
    "failed": 23,
    "byChannel": { "sms": 300, "email": 100, "whatsapp": 12 },
    "byHour": [{ "hour": "2026-03-26T11:00:00Z", "count": 18 }]
  }
}`}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
                { code: "VALIDATION_ERROR", status: 400, description: "Invalid period value." },
              ]}
            />
          </div>

          <Separator className="my-10" />

          {/* ── API Keys section ── */}
          <SectionHeading
            id="api-keys"
            title="API Keys"
            description="Manage API keys for your tenant. Keys can be scoped to specific operations. Revoked keys are immediately invalidated — there is no grace period."
          />

          <div className="space-y-10">
            <Endpoint
              id="api-keys-create"
              method="POST"
              path="/admin/api-keys"
              description="Create a new API key. The full key value (ak_live_...) is only returned once in this response — store it immediately. Subsequent requests return only the last 4 characters."
              auth="Bearer {accessToken} in Authorization header."
              requestBody={createApiKeyBody}
              responseBody={createApiKeyResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
                { code: "FORBIDDEN", status: 403, description: "Insufficient permissions to create API keys." },
                { code: "VALIDATION_ERROR", status: 400, description: "Invalid scope values or missing name." },
              ]}
            />

            <Separator />

            <Endpoint
              id="api-keys-list"
              method="GET"
              path="/admin/api-keys"
              description="List all API keys for the current tenant. Key values are masked — only the last 4 characters are returned."
              auth="Bearer {accessToken} in Authorization header."
              responseBody={listApiKeysResponse}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
              ]}
            />

            <Separator />

            <Endpoint
              id="api-keys-delete"
              method="DELETE"
              path="/admin/api-keys/:id"
              description="Permanently revoke an API key. Any in-flight requests using this key will be rejected immediately. This action cannot be undone."
              auth="Bearer {accessToken} in Authorization header."
              responseBody={`{ "success": true }`}
              errors={[
                { code: "UNAUTHORIZED", status: 401, description: "Missing or expired access token." },
                { code: "NOT_FOUND", status: 404, description: "API key ID does not exist or belongs to a different tenant." },
              ]}
            />
          </div>

          <Separator className="my-10" />

          {/* ── Error Model section ── */}
          <SectionHeading
            id="error-model"
            title="Error Model"
            description="All error responses follow a consistent structure. The 'code' field is machine-readable and stable across versions. The 'message' is human-readable and may change. Parse 'code', not 'message'."
          />

          <div className="mb-8">
            <CodeBlock code={errorModelExample} language="json" />
          </div>

          <div className="mb-6">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Standard HTTP Status Codes
            </p>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Status
                    </th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Code
                    </th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Description
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {statusCodes.map((row, i) => (
                    <tr
                      key={row.status}
                      className={i < statusCodes.length - 1 ? "border-b border-border" : ""}
                    >
                      <td className="px-4 py-3">
                        <span
                          className={`font-mono text-sm font-semibold ${
                            row.status >= 500
                              ? "text-red-600 dark:text-red-400"
                              : row.status >= 400
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-green-600 dark:text-green-400"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-foreground">
                        {row.code}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {row.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </article>

      {/* Table of contents — right sidebar */}
      <ApiRefToc />
    </div>
  )
}
