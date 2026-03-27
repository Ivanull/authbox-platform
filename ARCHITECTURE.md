# AuthBox Platform — Architecture Document

**Version:** 1.0.0
**Date:** 2026-03-26
**Status:** Authoritative — Engineering Execution Reference

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Phased Implementation Plan](#2-phased-implementation-plan)
3. [Functional Requirements](#3-functional-requirements)
4. [System Architecture](#4-system-architecture)
5. [Data Model](#5-data-model)
6. [API Design](#6-api-design)
7. [Security Architecture](#7-security-architecture)
8. [Non-Functional Requirements](#8-non-functional-requirements)
9. [Testing Strategy](#9-testing-strategy)
10. [Risks and Tradeoffs](#10-risks-and-tradeoffs)
11. [Acceptance Criteria](#11-acceptance-criteria)

---

## 1. Executive Summary

### Product

AuthBox is an enterprise-grade authentication-as-a-service (AaaS) platform. It provides multi-factor authentication (MFA) and OTP verification infrastructure that external applications integrate with via API — similar in spirit to Authy or Google Authenticator, but designed as a multi-tenant, API-first platform for SaaS products, enterprise applications, and developer tooling that need to outsource authentication channels without building their own SMS/email/TOTP pipelines.

### Target Users

**End users** interact with AuthBox indirectly: they receive OTPs via SMS, email, WhatsApp, or authenticator apps as part of a login or verification flow owned by an AuthBox tenant. End users never interact with AuthBox directly — they interact with the tenant's product, which calls AuthBox behind the scenes.

**Tenant administrators** sign up for AuthBox, create API keys, configure channels and policies, and integrate AuthBox into their products. They use the admin dashboard or admin API to manage verifications, review audit logs, rotate keys, and monitor usage.

**External services** (the primary API consumers) call the AuthBox public API with an API key to send OTPs and validate codes. These are the primary consumers of `/api/v1/verify/*`. Every API call is scoped to a tenant and an API client.

**Platform administrators** (AuthBox internal staff) manage the entire platform: tenant lifecycle, billing plan enforcement, compliance data exports, and incident response. They have access to superadmin endpoints not exposed to tenants.

### Trust Goals

AuthBox is designed with defense-in-depth from day one:

- **SOC 2 Type II awareness**: all authentication events, configuration changes, and access events are audit-logged with sufficient detail to answer "who did what, when, from where."
- **GDPR awareness**: personal data (phone numbers, email addresses, IP addresses) is treated as sensitive. Retention policies are configurable per tenant. Data is encrypted at rest.
- **Secure by default**: new tenants start with the most restrictive settings. Features are opt-in, not opt-out.
- **Zero trust internals**: services authenticate to each other; no implicit trust based on network position alone.

### Tech Stack

| Layer | Technology | Rationale |
|---|---|---|
| Runtime | TypeScript / Node.js 20 LTS | Type safety, large ecosystem, async I/O well-suited for high-concurrency OTP workloads |
| Web framework | Express 5 | Minimal, well-understood, large middleware ecosystem |
| ORM | Prisma | Type-safe database access, migration management, schema as code |
| Database | PostgreSQL 16 | ACID compliance, JSONB for flexible settings, proven reliability |
| Cache / Rate limit | Redis 7 | Sub-millisecond OTP lookups, atomic rate limit counters, session store |
| Job queue | BullMQ | Redis-backed, reliable delivery, retry/backoff, dead-letter queues |
| Logging | Winston | Structured JSON, log levels, transport plugins |
| SMS provider | Twilio (adapter pattern) | Market leader, delivery guarantees, full API |
| Email provider | SendGrid (adapter pattern) | Transactional email reliability, templates |
| Auth tokens | JWT (RS256) | Stateless access tokens, asymmetric signing allows token verification without shared secrets |

---

## 2. Phased Implementation Plan

### Phase 1 — Foundation

**Timeline target:** 6–8 weeks

**Objectives:**
Establish the core platform: multi-tenant data model, API key authentication, SMS and email OTP send/validate, audit logging, and abuse prevention. At the end of this phase, a tenant can fully integrate AuthBox as their MFA provider for login flows.

**Major Features:**

1. **Multi-tenant foundation** — Tenant registration, slug-based isolation, plan field, settings JSON column. All queries globally scoped by `tenantId`. No cross-tenant data bleed.

2. **Admin user registration and login** — Argon2id password hashing, JWT access tokens (15-minute expiry, RS256 signed), refresh token rotation with family tracking, secure HttpOnly cookie delivery.

3. **API key management** — Create, list, and revoke API client records. Secret shown exactly once at creation, stored as AES-256-GCM encrypted hash. Scopes define allowed operations.

4. **SMS OTP via Twilio** — E.164 phone number validation, premium-rate number blocking, OTP generated via `crypto.randomInt()`, SHA-256 hashed before storage, 6-digit code, 10-minute TTL, max 5 validation attempts.

5. **Email OTP via SendGrid** — Same lifecycle as SMS. Template-rendered emails. Destination normalized to lowercase before hashing.

6. **Idempotency** — `Idempotency-Key` header on `/verify/send`. Within 10 minutes, identical key returns the original response without re-sending the OTP.

7. **Audit logging** — Fire-and-forget write to `audit_logs` table on every auth event: register, login, logout, token refresh, OTP send, OTP check, key create/revoke, tenant update. Includes `requestId`, `ipAddress`, `userAgent`, `success`, and `errorMessage`. OTPs and passwords never appear in logs.

8. **Rate limiting** — Sliding window via Redis. Limits on: IP-level (global), per-user, per-tenant, per-destination (phone/email), per-channel. Returns `429` with `Retry-After` header.

9. **Anti-abuse baseline** — Block known disposable SMS aggregator prefixes, enforce E.164 format, reject private/RFC1918 IPs for any SSRF-prone configs.

10. **Health and readiness endpoints** — `/health/live` and `/health/ready` checking database and Redis connectivity.

**Dependencies:**
- PostgreSQL instance provisioned with SSL
- Redis instance provisioned
- Twilio account with verified sender
- SendGrid account with verified domain
- Environment secrets management (never hardcoded)

**Security Controls Added in Phase 1:**
- Argon2id password hashing (time cost 3, memory 65536, parallelism 4)
- JWT RS256 signing with 15-minute access token expiry
- Refresh token family invalidation on reuse detection
- OTP stored as SHA-256 hash only
- All queries parameterized via Prisma
- Helmet middleware for HTTP security headers
- CORS whitelist (no wildcard in production)
- Input validation on all endpoints (Zod schemas)
- Rate limiting on all public surfaces
- Audit log on all state-changing operations

**Exit Criteria:**
- [ ] Tenant can register and receive a tenant record
- [ ] Admin user can log in and receive JWT + refresh token
- [ ] Admin can create an API key and receive the secret once
- [ ] Calling `/verify/send` with a valid API key sends an OTP via SMS to a real phone number
- [ ] Calling `/verify/send` with a valid API key sends an OTP via email
- [ ] Calling `/verify/check` with the correct OTP returns `{ valid: true }`
- [ ] Calling `/verify/check` with an incorrect OTP returns `{ valid: false }` and increments attempt count
- [ ] After 5 failed attempts, the verification is locked and further checks return `{ valid: false, locked: true }`
- [ ] All of the above actions produce audit log entries
- [ ] Rate limiting returns `429` when thresholds are exceeded
- [ ] Idempotency key prevents duplicate OTP sends within TTL window

---

### Phase 2 — Expanded Verification

**Timeline target:** 4–6 weeks after Phase 1

**Objectives:**
Add WhatsApp OTP (pending Meta approval), TOTP enrollment and validation, backup codes, device and session management, verification attempt analytics, and notification template customization.

**Major Features:**

1. **WhatsApp OTP** — Via WhatsApp Business API (Meta). Template message approval required. Same OTP lifecycle as SMS. Channel enum extended to `WHATSAPP`.

2. **TOTP enrollment** — Generate TOTP secret per user using `speakeasy` or `otplib`. Return QR code URI (RFC 6238 compliant, SHA-1, 30-second window, 6 digits). Store encrypted TOTP secret in `UserMfaConfig` table. Enrollment not complete until first successful TOTP validation (confirmed enrollment).

3. **TOTP validation** — Accept current ± 1 window to account for clock skew. Record last-used counter to prevent replay within same window.

4. **Backup codes** — Generate 8 single-use backup codes (16 hex chars each) at TOTP enrollment. Store as SHA-256 hashes. Mark used on consumption. Allow regeneration (invalidates previous set).

5. **Device and session management** — `DeviceSession` table tracking `deviceFingerprint`, `userAgent`, `ipAddress`, `lastSeenAt`, `trusted`. Trusted devices skip step-up challenge within configurable TTL (default 30 days). Revoke individual sessions or all sessions for a user.

6. **Verification attempt tracking** — `VerificationEvent` records every state transition: `created`, `sent`, `delivered`, `check_attempted`, `validated`, `expired`, `locked`, `failed_delivery`. Enables per-tenant analytics queries.

7. **Fraud detection improvements** — Velocity checks: same destination more than N OTPs in M minutes triggers temporary block with audit event. Configurable per tenant in settings JSON.

8. **Notification templates** — Tenants can store custom SMS/email body templates. Variables: `{{code}}`, `{{app_name}}`, `{{expires_in}}`. Templates sanitized against injection. Default platform templates used when not configured.

9. **Localization** — Accept `Accept-Language` header or `locale` parameter on `/verify/send`. Platform maintains message catalog for supported locales. Defaults to `en`.

**Dependencies:**
- Phase 1 complete and stable
- Meta WhatsApp Business API approval (may be async — implement adapter, ship feature when approved)
- `UserMfaConfig` table migration
- `DeviceSession` table migration

**Security Controls Added in Phase 2:**
- TOTP last-used counter prevents same-window replay
- Backup codes stored as SHA-256, never plaintext
- Device trust TTL enforced server-side, not client-side
- Template injection prevention (whitelist variable substitution, no eval)
- WhatsApp delivery receipts recorded in `VerificationEvent`

**Exit Criteria:**
- [ ] All 5 channels (SMS, email, WhatsApp, TOTP, backup codes) operational
- [ ] TOTP enrollment produces scannable QR code and completes with first valid check
- [ ] Backup codes generated at enrollment, consumed once, rejected on reuse
- [ ] Device sessions tracked; trusted device suppresses step-up within TTL
- [ ] Velocity fraud triggers produce audit events and temporary blocks
- [ ] Custom templates render correctly with variable substitution
- [ ] Locale parameter returns translated messages

---

### Phase 3 — Enterprise Readiness

**Timeline target:** 6–8 weeks after Phase 2

**Objectives:**
Make AuthBox suitable for enterprise procurement: tenant-level policy configuration, webhook delivery for verification events, API key lifecycle management (expiry, rotation), RBAC for admin access, and compliance/data retention controls.

**Major Features:**

1. **Tenant-level policy configuration** — Tenants configure via settings JSON (enforced server-side): allowed channels, maximum OTP expiry, minimum code length, allowed country codes, velocity thresholds, session TTL, step-up requirements.

2. **Webhooks** — Tenants register webhook endpoints. On verification events (`sent`, `validated`, `failed`, `expired`), platform enqueues webhook delivery job. Signed with HMAC-SHA256 using tenant webhook secret in `X-AuthBox-Signature` header. Retry with exponential backoff up to 72 hours. Dead-letter after final failure.

3. **API key lifecycle** — API keys have optional `expiresAt`. 7-day and 1-day expiry warning events. Rotation workflow: create new key, old key valid for overlap period (configurable, default 24h), revoke old key. Key usage last-seen timestamp tracked.

4. **RBAC for admin access** — Admin users have roles: `SUPER_ADMIN`, `TENANT_ADMIN`, `SUPPORT`, `READ_ONLY`. Role encoded in JWT claims. Middleware enforces per-endpoint minimum role. Tenant admins can only see their own tenant's data.

5. **Advanced analytics** — Aggregated metrics per tenant: OTP send volume by channel/day, validation success rate, failure reasons, P95 latency. Exposed via admin API and dashboard. No raw PII in analytics endpoints — counts only.

6. **Compliance and retention controls** — Tenants configure data retention period (default 90 days, minimum 30 days, maximum 7 years). Background job purges `Verification` and `AuditLog` records older than retention period. GDPR right-to-erasure endpoint soft-deletes user PII and replaces with anonymized tokens.

7. **OAuth/OIDC integration strategy** — AuthBox can act as an OIDC provider (phase groundwork): issue `id_token` alongside access tokens, expose `/.well-known/openid-configuration`, prepare JWKS endpoint. Full OIDC Provider implementation deferred to Phase 4.

8. **SSO/SAML readiness** — Data model accommodates `ExternalIdentity` table linking internal users to external IdP subjects. SAML SP implementation deferred — foundation laid.

**Dependencies:**
- Phase 2 complete
- Webhook delivery job infrastructure
- `ExternalIdentity` migration
- `WebhookEndpoint` table migration

**Security Controls Added in Phase 3:**
- Webhook payload signed with HMAC-SHA256
- RBAC enforced at middleware level, not business logic
- API key expiry enforced before processing requests
- Retention enforcement removes data systematically (cannot accumulate indefinitely)
- Erasure endpoint produces audit log entry (who requested, when, what was erased)

**Exit Criteria:**
- [ ] Tenant policy settings enforced: blocked channel returns `403`, disallowed country code rejected
- [ ] Webhook delivers signed payload within 30 seconds of verification event
- [ ] Webhook retries on failure up to configured limit
- [ ] API key with `expiresAt` in the past returns `401`
- [ ] `SUPPORT` role cannot update tenant settings (read-only enforcement)
- [ ] Retention job removes records older than configured window
- [ ] Erasure endpoint replaces PII with anonymized tokens and creates audit entry

---

### Phase 4 — Advanced Security

**Timeline target:** 8–10 weeks after Phase 3

**Objectives:**
Implement risk-based authentication: every verification request is scored before an OTP is sent. High-risk requests are challenged further or blocked. Push authentication added as a channel. Security event monitoring integration hooks for SIEM platforms.

**Major Features:**

1. **Risk engine** — Per-request risk score (0–100) based on: IP reputation (blocklist lookup), velocity anomalies, new device, unusual hour, geo-velocity (login from two countries within impossible travel time), destination history (never used this phone before). Score thresholds configurable per tenant. Above threshold: step-up challenge or block.

2. **Device fingerprinting** — Client-side fingerprint (User-Agent, language, timezone, screen resolution hashed) sent in request header. Compared against known device fingerprints for user. Unknown fingerprint raises risk score.

3. **Step-up authentication engine** — Tenants define step-up policies: if risk score > 70, require TOTP in addition to password. Step-up challenge token issued (short-lived JWT), consumed on successful step-up. Original request proceeds only after step-up validated.

4. **Recovery workflow hardening** — Account recovery requires: email link (time-limited, single-use) + secondary verification (backup code or TOTP). Time-delayed recovery (24-hour hold on high-value accounts). Recovery events trigger webhook and audit log.

5. **Push authentication** — Integration with mobile push (APNs/FCM). `PushDevice` table stores device tokens. Verification channel `PUSH` sends approval request to registered device. User approves or denies. AuthBox polls for response (or receives callback). Approved response validates the pending verification.

6. **Security event monitoring hooks** — Structured security events emitted to configurable SIEM endpoint (CEF or JSON over HTTPS). Events: failed login burst, OTP rate limit hit, impossible travel, new device login, key rotation. Tenant-configurable. Supports Splunk, Elastic, and generic webhook targets.

7. **Incident response readiness** — Emergency tenant suspension endpoint (immediate API key disable, active session revocation). Coordinated key rotation (rotate all keys for tenant atomically). Forensic export: all audit logs for a tenant in structured format (JSON/CSV) for incident analysis.

**Dependencies:**
- Phase 3 complete
- IP reputation feed (integrate with AbuseIPDB or similar)
- Push notification infrastructure (APNs/FCM credentials)
- `PushDevice` and `RiskEvent` table migrations

**Security Controls Added in Phase 4:**
- Risk score recorded in audit log for every verification
- Step-up challenge tokens are short-lived (5 minutes) and single-use
- Impossible travel detection based on MaxMind GeoIP
- Emergency suspension revokes all sessions and keys atomically
- Push authentication uses signed payloads to prevent replay

**Exit Criteria:**
- [ ] Risk engine scores every incoming `/verify/send` request
- [ ] Risk score > configured threshold blocks send and returns `403` with `risk_blocked` code
- [ ] Step-up challenge triggers when policy requires it
- [ ] Step-up challenge token rejected after use or expiry
- [ ] Push channel sends notification, approval validates pending verification
- [ ] Security event emitted to SIEM on brute force detection
- [ ] Emergency suspension disables all API keys and revokes all active sessions for tenant

---

## 3. Functional Requirements

### 3.1 Tenant Registration and Onboarding Flow

```
1. Platform admin creates tenant record (POST /api/v1/admin/tenants)
   - Assigns slug, plan, initial status: ACTIVE
   - Returns tenantId

2. Tenant admin user created (POST /api/v1/auth/register with tenantId)
   - Password hashed with argon2id
   - Role: TENANT_ADMIN
   - Email verification OTP sent via email channel

3. Tenant admin verifies email (POST /api/v1/auth/verify-email)
   - emailVerified flag set true

4. Tenant admin logs in (POST /api/v1/auth/login)
   - Receives access JWT (15 min) + refresh token (7 days)
   - Refresh token stored as hash in database

5. Tenant admin creates API key (POST /api/v1/admin/api-keys)
   - clientId generated (UUID)
   - secret generated (32 random bytes, base64url encoded)
   - secretHash stored (AES-256-GCM encrypted)
   - Secret returned once, never again

6. Tenant integrates API key into their application
   - Application calls /api/v1/verify/send with X-API-Key header
```

### 3.2 End-User Verification Flow

This flow is triggered by a tenant's application on behalf of an end user. AuthBox has no direct relationship with the end user in this flow.

```
Tenant Application                    AuthBox API                  Channel Provider
       |                                    |                              |
       |-- POST /api/v1/verify/send ------->|                              |
       |   X-API-Key: <key>                 |                              |
       |   { channel, destination, ... }    |                              |
       |                                    |-- Validate API key           |
       |                                    |-- Check rate limits          |
       |                                    |-- Generate OTP (crypto.randomInt)
       |                                    |-- Hash OTP (SHA-256)         |
       |                                    |-- Store Verification record  |
       |                                    |-- Enqueue delivery job ------>|
       |<-- 201 { verificationId, ... } ----|                              |
       |                                    |                       (async)|
       |                                    |<-- Delivery receipt ---------|
       |                                    |-- Update VerificationEvent   |
       |                                    |                              |
       |  [End user receives OTP and submits it to tenant's UI]            |
       |                                    |                              |
       |-- POST /api/v1/verify/check ------>|                              |
       |   { verificationId, code }         |                              |
       |                                    |-- Load Verification record   |
       |                                    |-- Check expiry               |
       |                                    |-- Check attempt count        |
       |                                    |-- Hash submitted code        |
       |                                    |-- Constant-time compare      |
       |                                    |-- Update status              |
       |<-- 200 { valid: true/false } ------|                              |
```

### 3.3 Admin Dashboard Flows

**View Tenants:**
1. Admin logs in, receives JWT
2. `GET /api/v1/admin/tenants?page=1&limit=20&status=ACTIVE`
3. Returns paginated list with tenant metadata (no secrets)

**View Verifications:**
1. `GET /api/v1/admin/verifications?tenantId=<id>&channel=SMS&status=VALIDATED&from=2026-01-01`
2. Returns verification records with channel, destination (masked), status, timestamps
3. Destination masking: `+1415****89` — last 2 and country code visible only

**Query Audit Logs:**
1. `GET /api/v1/admin/audit-logs?tenantId=<id>&action=OTP_SEND&from=2026-03-01`
2. Returns structured audit entries with requestId for correlation
3. Filtered by role: `SUPPORT` role sees logs but not `diff` field values

**Update Tenant:**
1. `PATCH /api/v1/admin/tenants/:id` with settings or plan change
2. Produces audit log entry with diff (before/after values, sensitive fields redacted)

### 3.4 Account Recovery Flow

```
1. User requests recovery (POST /api/v1/auth/recover/request)
   - Submit email address
   - System finds user by email
   - Generic response regardless of whether email exists (enumeration resistance)
   - If found: generate time-limited recovery token (SHA-256 hashed, 1-hour TTL)
   - Send email with recovery link containing token

2. User clicks recovery link in email
   - Link contains token in query param
   - Frontend exchanges token (POST /api/v1/auth/recover/verify)
   - Token validated: not expired, not used
   - Short-lived session token issued for password reset only (scope: password_reset)

3. User submits new password
   - POST /api/v1/auth/recover/reset
   - Authorization: Bearer <password_reset_token>
   - New password hashed, old passwordHash replaced
   - All existing refresh tokens for user revoked (full session invalidation)
   - Recovery token marked used
   - Audit log entry created

4. (Phase 4) High-security accounts: 24-hour hold
   - Recovery initiated but not applied until hold expires
   - Email notification sent at initiation and on apply
   - Recovery can be cancelled by user logging in normally during hold period
```

### 3.5 MFA Enrollment Flow (TOTP — Phase 2)

```
1. Authenticated user requests TOTP enrollment
   POST /api/v1/mfa/totp/enroll (Bearer token required)

2. System generates TOTP secret (20 random bytes, base32 encoded)
   Returns:
   {
     "enrollmentId": "...",
     "secret": "BASE32SECRET",
     "qrCodeUri": "otpauth://totp/AuthBox:user@example.com?secret=BASE32SECRET&issuer=AuthBox"
   }
   Secret stored encrypted but NOT marked active yet

3. User scans QR code in authenticator app, submits first code
   POST /api/v1/mfa/totp/confirm
   { "enrollmentId": "...", "code": "123456" }

4. System validates code against stored secret
   If valid:
   - TOTP enrollment marked ACTIVE
   - Backup codes generated and returned (one-time display)
   - Audit log: MFA_TOTP_ENROLLED

5. Subsequent TOTP validations via /api/v1/verify/check with channel: TOTP
```

---

## 4. System Architecture

### 4.1 Component Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           TRUST BOUNDARY: INTERNET                      │
│                                                                         │
│   Tenant Applications          Admin Users          End Users           │
│         │                           │                   │               │
└─────────┼───────────────────────────┼───────────────────┼───────────────┘
          │                           │                   │
          ▼                           ▼                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         API GATEWAY LAYER                               │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Express Application                                              │  │
│  │  - Helmet (security headers)          - CORS whitelist           │  │
│  │  - Request ID injection               - Body size limits         │  │
│  │  - Structured request logging         - IP extraction            │  │
│  │  - Global error handler               - Health endpoints         │  │
│  └──────────────────┬────────────────────────────────────────────────┘  │
│                     │                                                   │
│  ┌──────────────────▼────────────────────────────────────────────────┐  │
│  │  Middleware Stack (ordered)                                       │  │
│  │  1. Request ID (uuid v4, injected into res.locals + log context) │  │
│  │  2. Rate Limiter (Redis sliding window, per IP + per key)        │  │
│  │  3. Auth Resolver (API key OR JWT Bearer, sets req.principal)    │  │
│  │  4. RBAC Guard (role check per route)                            │  │
│  │  5. Tenant Scoper (sets req.tenantId, validates active status)   │  │
│  │  6. Input Validator (Zod schema per route)                       │  │
│  └──────────────────┬────────────────────────────────────────────────┘  │
└─────────────────────┼───────────────────────────────────────────────────┘
                      │
          ┌───────────┼───────────┐
          │           │           │
          ▼           ▼           ▼
┌──────────────┐ ┌──────────┐ ┌────────────────────────────────────────┐
│  Auth Module │ │  Admin   │ │  Verification Module                   │
│              │ │  Module  │ │                                        │
│  - register  │ │          │ │  ┌─────────────────────────────────┐  │
│  - login     │ │  tenants │ │  │  Verification Orchestration     │  │
│  - refresh   │ │  verifs  │ │  │  Service                        │  │
│  - logout    │ │  audit   │ │  │                                 │  │
│  - recover   │ │  api-keys│ │  │  1. Validate API client         │  │
│              │ │          │ │  │  2. Check idempotency key       │  │
└──────┬───────┘ └─────┬────┘ │  │  3. Check rate limits          │  │
       │               │      │  │  4. Generate OTP               │  │
       │               │      │  │  5. Hash and persist           │  │
       │               │      │  │  6. Route to channel adapter   │  │
       ▼               ▼      │  └──────────────┬──────────────────┘  │
┌──────────────────────────┐  │                 │                      │
│      Auth Service        │  │  ┌──────────────▼──────────────────┐  │
│                          │  │  │  Messaging Provider Abstraction │  │
│  - argon2id hashing      │  │  │                                 │  │
│  - JWT generation (RS256)│  │  │  interface IChannelProvider {  │  │
│  - Refresh token family  │  │  │    send(to, message): Promise  │  │
│  - Session management    │  │  │  }                             │  │
└──────────┬───────────────┘  │  │                                 │  │
           │                  │  │  TwilioAdapter  (SMS)          │  │
           │                  │  │  SendGridAdapter (Email)        │  │
           │                  │  │  WhatsAppAdapter (Phase 2)      │  │
           │                  │  │  MockAdapter    (test/dev)      │  │
           │                  │  └──────────────┬──────────────────┘  │
           │                  └─────────────────┼──────────────────────┘
           │                                    │
           ▼                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                      INFRASTRUCTURE LAYER                            │
│                                                                      │
│  ┌─────────────────┐  ┌──────────────────┐  ┌────────────────────┐  │
│  │   PostgreSQL    │  │      Redis       │  │      BullMQ        │  │
│  │   (Prisma ORM)  │  │                  │  │   Job Queues       │  │
│  │                 │  │  - OTP cache     │  │                    │  │
│  │  - tenants      │  │  - Rate limits   │  │  - otp-delivery    │  │
│  │  - users        │  │  - Session data  │  │  - webhook-deliver │  │
│  │  - verifications│  │  - Idempotency   │  │  - audit-write     │  │
│  │  - audit_logs   │  │    keys          │  │  - email-send      │  │
│  │  - api_clients  │  │                  │  │                    │  │
│  │  - refresh_tokens│  └──────────────────┘  └────────────────────┘  │
│  └─────────────────┘                                                 │
└──────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    EXTERNAL PROVIDERS                                │
│                                                                      │
│        Twilio          SendGrid          WhatsApp Business           │
│        (SMS)           (Email)           (Phase 2)                   │
└──────────────────────────────────────────────────────────────────────┘
```

### 4.2 Request Flow — OTP Send

1. Request arrives at Express. `requestId` (UUID v4) injected into `req.locals` and appended to `X-Request-ID` response header.
2. Rate limiter middleware checks IP-level sliding window in Redis. If exceeded: `429` returned immediately.
3. Auth resolver extracts `X-API-Key` header, looks up `ApiClient` by `clientId` prefix, decrypts stored `secretHash` using application key, compares using `crypto.timingSafeEqual`. If invalid: `401`.
4. Rate limiter checks per-key and per-tenant windows.
5. Tenant scoper loads `Tenant` record, confirms `status === ACTIVE`. If suspended: `403`.
6. Input validator applies Zod schema. Validates `channel`, `destination` (E.164 for SMS, RFC 5322 for email), optional `metadata`.
7. Verification Orchestration Service checks idempotency key in Redis (`verify:idempotent:<tenantId>:<key>`). If hit: returns cached response.
8. Service generates OTP via `crypto.randomInt(0, 1000000)`, zero-padded to 6 digits.
9. OTP hashed with SHA-256, stored in `Verification` row with `status: PENDING`.
10. Idempotency key stored in Redis with 10-minute TTL pointing to `verificationId`.
11. Delivery job enqueued in BullMQ queue `otp-delivery` with `verificationId`.
12. `201` response returned with `verificationId` and `expiresAt`.
13. BullMQ worker picks up job, resolves channel adapter, calls provider API.
14. Delivery receipt updates `VerificationEvent` record.

### 4.3 Request Flow — OTP Check

1. Request arrives. `requestId` injected. Rate limiting on IP and per-`verificationId`.
2. Auth resolver validates API key (same as send flow).
3. Input validated: `verificationId` (UUID), `code` (6-digit string, must match `^\d{6}$`).
4. Verification record loaded by `verificationId` AND `tenantId` (tenant-scoped lookup, no cross-tenant access possible).
5. Checks in order:
   - `status === VALIDATED`: return `{ valid: false, reason: 'already_used' }`
   - `status === EXPIRED` or `expiresAt < now()`: return `{ valid: false, reason: 'expired' }`
   - `attempts >= maxAttempts`: return `{ valid: false, reason: 'max_attempts' }`
6. Increment `attempts` atomically (optimistic lock via Prisma transaction).
7. Hash submitted code with SHA-256.
8. `crypto.timingSafeEqual(Buffer.from(stored_hash), Buffer.from(submitted_hash))`.
9. If match: update `status = VALIDATED`, write `VerificationEvent(VALIDATED)`, return `{ valid: true }`.
10. If no match: write `VerificationEvent(CHECK_FAILED)`. If `attempts === maxAttempts` after increment: update `status = LOCKED`. Return `{ valid: false }`.
11. Audit log entry written (fire-and-forget via `audit-write` queue).

### 4.4 Async Processing — BullMQ Queues

| Queue | Purpose | Retry policy | Dead-letter behavior |
|---|---|---|---|
| `otp-delivery` | Send OTP via channel provider | 3 retries, exponential backoff starting 2s | Move to `otp-delivery-dlq`, emit `DELIVERY_FAILED` event, update Verification status |
| `webhook-delivery` | Deliver tenant webhook events | 10 retries over 72 hours | Move to `webhook-dlq`, notify platform ops |
| `audit-write` | Persist audit log entries | 5 retries, linear backoff 1s | Log to stderr (audit must not be silently lost), alert ops |
| `email-send` | Transactional emails (non-OTP) | 3 retries, 5s backoff | Move to `email-dlq` |

### 4.5 Project Directory Structure

```
authbox-platform/
├── src/
│   ├── config/             # Environment config, secrets loading
│   ├── middleware/         # Express middleware (auth, rate-limit, validate, etc.)
│   ├── modules/
│   │   ├── auth/           # Login, register, refresh, logout, recover
│   │   ├── verification/   # OTP send, check, status
│   │   ├── admin/          # Tenant admin, verifications, audit log views
│   │   ├── api-keys/       # API key CRUD
│   │   ├── tenant/         # Tenant self-service settings
│   │   └── health/         # /health/live, /health/ready
│   ├── providers/
│   │   ├── sms/            # TwilioAdapter, MockSmsAdapter
│   │   └── email/          # SendGridAdapter, MockEmailAdapter
│   ├── jobs/               # BullMQ worker definitions
│   └── shared/
│       ├── crypto/         # OTP generation, hashing, JWT utils
│       ├── errors/         # AppError classes, error codes
│       ├── logger/         # Winston config, log context
│       └── validators/     # Zod schemas
├── prisma/
│   ├── schema.prisma
│   └── migrations/
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

---

## 5. Data Model

### 5.1 Entity Definitions

#### Tenant

```prisma
model Tenant {
  id          String        @id @default(uuid())
  name        String
  slug        String        @unique
  plan        TenantPlan    @default(FREE)
  status      TenantStatus  @default(ACTIVE)
  settings    Json          @default("{}")
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt

  users         User[]
  apiClients    ApiClient[]
  verifications Verification[]
  auditLogs     AuditLog[]

  @@index([slug])
  @@index([status])
}

enum TenantPlan   { FREE STARTER BUSINESS ENTERPRISE }
enum TenantStatus { ACTIVE SUSPENDED DELETED }
```

`settings` JSON schema (enforced at application layer, not DB):
```json
{
  "allowedChannels": ["SMS", "EMAIL"],
  "maxOtpExpirySecs": 600,
  "codeLength": 6,
  "allowedCountryCodes": ["+1", "+44"],
  "velocityLimitPerDestination": { "count": 5, "windowSecs": 3600 },
  "sessionTtlDays": 7,
  "dataRetentionDays": 90,
  "webhookUrl": null,
  "webhookSecret": null
}
```

#### User

```prisma
model User {
  id              String      @id @default(uuid())
  tenantId        String
  email           String
  passwordHash    String
  role            UserRole    @default(TENANT_ADMIN)
  status          UserStatus  @default(ACTIVE)
  emailVerified   Boolean     @default(false)
  lastLoginAt     DateTime?
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt

  tenant          Tenant        @relation(fields: [tenantId], references: [id])
  refreshTokens   RefreshToken[]
  auditLogs       AuditLog[]

  @@unique([tenantId, email])
  @@index([tenantId])
  @@index([email])
}

enum UserRole   { SUPER_ADMIN TENANT_ADMIN SUPPORT READ_ONLY }
enum UserStatus { ACTIVE SUSPENDED DELETED }
```

**Design note:** Email is unique per tenant, not globally. Two tenants may have a user with the same email address — they are entirely separate identities.

#### RefreshToken

```prisma
model RefreshToken {
  id          String    @id @default(uuid())
  tokenHash   String    @unique  // SHA-256 of the raw token
  userId      String
  family      String             // UUID; all tokens in rotation chain share family
  expiresAt   DateTime
  revokedAt   DateTime?
  createdAt   DateTime  @default(now())

  user        User      @relation(fields: [userId], references: [id])

  @@index([userId])
  @@index([family])
  @@index([expiresAt])
}
```

**Design note on family tracking:** When a refresh token is used, it is revoked and a new token is issued with the same `family`. If a revoked token is presented again (replay attack), all tokens in the family are immediately revoked, invalidating all sessions for that user. This detects token theft.

#### ApiClient

```prisma
model ApiClient {
  id             String          @id @default(uuid())
  tenantId       String
  name           String
  clientId       String          @unique   // Public identifier prefix in API key
  secretHash     String                    // AES-256-GCM encrypted hash
  scopes         String[]        @default(["verify:send", "verify:check"])
  rateLimitTier  RateLimitTier   @default(STANDARD)
  status         ApiClientStatus @default(ACTIVE)
  expiresAt      DateTime?
  lastUsedAt     DateTime?
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt

  tenant         Tenant          @relation(fields: [tenantId], references: [id])
  verifications  Verification[]

  @@index([tenantId])
  @@index([clientId])
  @@index([status])
}

enum RateLimitTier   { STANDARD ELEVATED ENTERPRISE }
enum ApiClientStatus { ACTIVE REVOKED EXPIRED }
```

**API key format:** `authbox_<clientId>_<secret>` — `clientId` is used to look up the record without scanning the full secrets column. This is the same pattern used by Stripe and GitHub.

#### Verification

```prisma
model Verification {
  id              String             @id @default(uuid())
  tenantId        String
  apiClientId     String
  channel         VerificationChannel
  destination     String             // E.164 phone or email address
  otpHash         String             // SHA-256(otp)
  status          VerificationStatus @default(PENDING)
  attempts        Int                @default(0)
  maxAttempts     Int                @default(5)
  expiresAt       DateTime
  idempotencyKey  String?
  metadata        Json?              // Caller-supplied pass-through data
  createdAt       DateTime           @default(now())
  updatedAt       DateTime           @updatedAt

  tenant          Tenant             @relation(fields: [tenantId], references: [id])
  apiClient       ApiClient          @relation(fields: [apiClientId], references: [id])
  events          VerificationEvent[]

  @@index([tenantId])
  @@index([tenantId, status])
  @@index([tenantId, destination])
  @@index([idempotencyKey])
  @@index([expiresAt])
}

enum VerificationChannel { SMS EMAIL WHATSAPP TOTP PUSH BACKUP_CODE }
enum VerificationStatus  { PENDING SENT DELIVERED VALIDATED EXPIRED LOCKED FAILED }
```

**OTP lifecycle rules:**
- `otpHash` is `SHA-256(rawOtp)`. Raw OTP is never persisted.
- `expiresAt` is set to `now() + 600 seconds` at creation.
- `maxAttempts` default is `5`, configurable per tenant (max 10, min 3).
- On successful validation: `status = VALIDATED`, `otpHash` field zeroed (`''`) to prevent any future use of the stored hash.
- Expired verifications are not deleted immediately — they are retained for audit and analytics per tenant retention policy.
- Idempotency key prevents duplicate sends: same key within TTL window returns original `verificationId`.

#### VerificationEvent

```prisma
model VerificationEvent {
  id             String      @id @default(uuid())
  verificationId String
  event          String      // created | sent | delivered | check_attempted | validated | expired | locked | failed_delivery
  metadata       Json?       // Provider response, error detail, etc.
  createdAt      DateTime    @default(now())

  verification   Verification @relation(fields: [verificationId], references: [id])

  @@index([verificationId])
  @@index([createdAt])
}
```

#### AuditLog

```prisma
model AuditLog {
  id           String    @id @default(uuid())
  tenantId     String?
  userId       String?
  action       String    // USER_REGISTER | USER_LOGIN | OTP_SEND | OTP_CHECK | KEY_CREATE | ...
  objectType   String?   // Tenant | Verification | ApiClient | User
  objectId     String?
  diff         Json?     // { before: {...}, after: {...} } with sensitive fields redacted
  ipAddress    String?
  userAgent    String?
  requestId    String?   // Correlates to X-Request-ID
  success      Boolean
  errorMessage String?
  createdAt    DateTime  @default(now())

  tenant       Tenant?   @relation(fields: [tenantId], references: [id])
  user         User?     @relation(fields: [userId], references: [id])

  @@index([tenantId])
  @@index([tenantId, action])
  @@index([userId])
  @@index([requestId])
  @@index([createdAt])
}
```

**Audit log rules:**
- Written asynchronously via `audit-write` BullMQ queue to avoid adding latency to request path.
- `diff` field never contains: `passwordHash`, `otpHash`, `secretHash`, `tokenHash`, or any raw credential.
- `ipAddress` stored verbatim (IPv4 or IPv6). Considered PII — subject to retention policy.
- `errorMessage` is sanitized: stack traces stripped, only message string retained.
- Audit logs are append-only. No update or delete permissions on `AuditLog` table for application role.

### 5.2 Key Relationships

```
Tenant (1) ──────── (N) User
Tenant (1) ──────── (N) ApiClient
Tenant (1) ──────── (N) Verification
Tenant (1) ──────── (N) AuditLog
User   (1) ──────── (N) RefreshToken
ApiClient (1) ────── (N) Verification
Verification (1) ── (N) VerificationEvent
```

### 5.3 Database-Level Security

- Application database role (`authbox_app`) has: SELECT, INSERT, UPDATE on all tables; no DELETE (soft deletes only, except background retention job which uses a separate role with time-bounded DELETE).
- No raw SQL in application code. All queries via Prisma client (parameterized by construction).
- `audit_logs` table: `authbox_app` role has INSERT only. No UPDATE. Deletes handled by `authbox_retention` role with restricted time-bounded policy.
- Connection via SSL required (`sslmode=require`).
- Credentials in environment variables, never in connection strings checked into source.

---

## 6. API Design

### 6.1 Global Conventions

- Base path: `/api/v1`
- Content-Type: `application/json` for all requests and responses
- Dates: ISO 8601 UTC (`2026-03-26T14:30:00Z`)
- IDs: UUID v4 strings
- Pagination: cursor-based where dataset can be large (`?cursor=<lastId>&limit=20`); offset-based for bounded admin queries
- Response envelope for lists: `{ data: [...], meta: { total, cursor, limit } }`
- All endpoints return `X-Request-ID` header matching the injected request ID

**Error response format (all errors):**
```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Too many requests. Please try again in 60 seconds.",
    "details": {
      "retryAfter": 60,
      "limitType": "ip"
    }
  }
}
```

Standard error codes:

| HTTP Status | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Request body/params failed schema validation |
| 401 | `UNAUTHENTICATED` | Missing or invalid credential |
| 401 | `TOKEN_EXPIRED` | JWT has expired |
| 403 | `FORBIDDEN` | Authenticated but insufficient permissions |
| 403 | `TENANT_SUSPENDED` | Tenant account is suspended |
| 404 | `NOT_FOUND` | Resource does not exist |
| 409 | `CONFLICT` | Resource already exists |
| 409 | `IDEMPOTENCY_CONFLICT` | Idempotency key reused with different parameters |
| 429 | `RATE_LIMIT_EXCEEDED` | Rate limit hit |
| 500 | `INTERNAL_ERROR` | Unexpected server error |

---

### 6.2 Public Verification API

**Authentication:** `X-API-Key: authbox_<clientId>_<secret>` header required on all endpoints.

---

#### POST /api/v1/verify/send

Create a new verification request and send OTP to the specified destination.

**Idempotency:** Supply `Idempotency-Key` header (UUID recommended). Within 10 minutes, identical key returns the original response without re-sending. If the same key is used with different `channel` or `destination`, returns `409 IDEMPOTENCY_CONFLICT`.

**Request:**
```json
{
  "channel": "SMS",
  "destination": "+14155552671",
  "locale": "en",
  "metadata": {
    "userId": "usr_abc123",
    "action": "login"
  }
}
```

**Response 201:**
```json
{
  "verificationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "channel": "SMS",
  "status": "PENDING",
  "expiresAt": "2026-03-26T14:40:00Z",
  "createdAt": "2026-03-26T14:30:00Z"
}
```

**Response 429 (rate limited):**
```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Too many verification requests for this destination.",
    "details": { "retryAfter": 120, "limitType": "destination" }
  }
}
```

**Response 400 (invalid destination):**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Destination must be a valid E.164 phone number.",
    "details": { "field": "destination", "value": "+1415invalid" }
  }
}
```

---

#### POST /api/v1/verify/check

Validate a submitted OTP code against a pending verification.

**Request:**
```json
{
  "verificationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "code": "847291"
}
```

**Response 200 (valid):**
```json
{
  "valid": true,
  "verificationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "validatedAt": "2026-03-26T14:32:15Z"
}
```

**Response 200 (invalid):**
```json
{
  "valid": false,
  "reason": "invalid_code",
  "attemptsRemaining": 3
}
```

**Response 200 (expired):**
```json
{
  "valid": false,
  "reason": "expired"
}
```

**Response 200 (locked — max attempts exceeded):**
```json
{
  "valid": false,
  "reason": "max_attempts_exceeded",
  "attemptsRemaining": 0
}
```

**Note:** All check failure cases return `200`, not `4xx`. This is intentional — the request was processed successfully; the code was simply wrong. Using `400` for wrong codes leaks information about the validation outcome via HTTP status codes in logs and proxies.

---

#### GET /api/v1/verify/:id/status

Retrieve the current status of a verification request.

**Response 200:**
```json
{
  "verificationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "channel": "SMS",
  "status": "VALIDATED",
  "attempts": 1,
  "maxAttempts": 5,
  "expiresAt": "2026-03-26T14:40:00Z",
  "createdAt": "2026-03-26T14:30:00Z",
  "validatedAt": "2026-03-26T14:32:15Z"
}
```

**Note:** `destination` is not returned in status responses. The API client already knows the destination it submitted. Returning it here would make this endpoint a data exfiltration vector if authorization were misconfigured.

---

### 6.3 Auth API

**Authentication:** None required (public endpoints). Rate limited aggressively.

---

#### POST /api/v1/auth/register

**Request:**
```json
{
  "email": "admin@example.com",
  "password": "SuperSecureP@ssw0rd",
  "tenantId": "tenant-uuid-here",
  "inviteToken": "optional-invite-token"
}
```

**Response 201:**
```json
{
  "userId": "user-uuid",
  "email": "admin@example.com",
  "role": "TENANT_ADMIN",
  "emailVerified": false,
  "createdAt": "2026-03-26T14:30:00Z"
}
```

Password requirements enforced server-side: minimum 12 characters, at least one uppercase, one lowercase, one digit, one symbol. Checked via `zxcvbn` scoring (minimum score 3). These rules are not returned in error messages to avoid guiding password-spraying attacks — only "Password does not meet complexity requirements" is returned.

---

#### POST /api/v1/auth/login

**Request:**
```json
{
  "email": "admin@example.com",
  "password": "SuperSecureP@ssw0rd"
}
```

**Response 200:**
```json
{
  "accessToken": "eyJhbGciOiJSUzI1NiJ9...",
  "tokenType": "Bearer",
  "expiresIn": 900,
  "user": {
    "userId": "user-uuid",
    "email": "admin@example.com",
    "role": "TENANT_ADMIN",
    "tenantId": "tenant-uuid"
  }
}
```

Refresh token is set as an `HttpOnly; Secure; SameSite=Strict` cookie named `__authbox_rt`. It is not present in the response body.

**Response 401 (any failure — generic):**
```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Invalid email or password."
  }
}
```

The same message is returned whether the email doesn't exist or the password is wrong. Timing is normalized using argon2id's constant-time comparison to prevent timing oracle attacks.

---

#### POST /api/v1/auth/refresh

Refreshes the access token using the refresh token cookie. No request body required.

**Response 200:**
```json
{
  "accessToken": "eyJhbGciOiJSUzI1NiJ9...",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

New refresh token issued and set in cookie. Old refresh token revoked. If a revoked token is replayed, the entire token family is invalidated and the response is `401`.

---

#### POST /api/v1/auth/logout

Revokes the current refresh token. No request body.

**Response 204:** No content.

---

### 6.4 Admin API

**Authentication:** `Authorization: Bearer <accessToken>` (JWT). Role requirements noted per endpoint.

---

#### GET /api/v1/admin/tenants

**Required role:** `SUPER_ADMIN`

**Query params:** `status`, `plan`, `cursor`, `limit` (default 20, max 100)

**Response 200:**
```json
{
  "data": [
    {
      "id": "tenant-uuid",
      "name": "Acme Corp",
      "slug": "acme-corp",
      "plan": "BUSINESS",
      "status": "ACTIVE",
      "createdAt": "2026-01-15T09:00:00Z"
    }
  ],
  "meta": { "total": 142, "cursor": "tenant-uuid-last", "limit": 20 }
}
```

---

#### GET /api/v1/admin/tenants/:id

**Required role:** `SUPER_ADMIN` or `TENANT_ADMIN` (own tenant only)

**Response 200:**
```json
{
  "id": "tenant-uuid",
  "name": "Acme Corp",
  "slug": "acme-corp",
  "plan": "BUSINESS",
  "status": "ACTIVE",
  "settings": {
    "allowedChannels": ["SMS", "EMAIL"],
    "maxOtpExpirySecs": 600,
    "dataRetentionDays": 90
  },
  "createdAt": "2026-01-15T09:00:00Z",
  "updatedAt": "2026-03-20T11:22:00Z"
}
```

---

#### PATCH /api/v1/admin/tenants/:id

**Required role:** `SUPER_ADMIN` or `TENANT_ADMIN` (own tenant, restricted fields)

**Request:**
```json
{
  "name": "Acme Corporation",
  "settings": {
    "allowedChannels": ["SMS", "EMAIL", "TOTP"],
    "dataRetentionDays": 180
  }
}
```

**Response 200:** Updated tenant object.

`TENANT_ADMIN` role cannot change `plan` or `status` fields — those are `SUPER_ADMIN` only. Any attempt produces `403`.

---

#### GET /api/v1/admin/verifications

**Required role:** `SUPPORT` or above. Scoped to caller's tenant unless `SUPER_ADMIN`.

**Query params:** `tenantId`, `channel`, `status`, `destination` (masked search), `from`, `to`, `cursor`, `limit`

**Response 200:**
```json
{
  "data": [
    {
      "id": "verif-uuid",
      "channel": "SMS",
      "destination": "+1415****71",
      "status": "VALIDATED",
      "attempts": 1,
      "createdAt": "2026-03-26T14:30:00Z",
      "expiresAt": "2026-03-26T14:40:00Z"
    }
  ],
  "meta": { "total": 3820, "cursor": "verif-uuid-last", "limit": 20 }
}
```

---

#### GET /api/v1/admin/audit-logs

**Required role:** `SUPPORT` or above.

**Query params:** `tenantId`, `action`, `userId`, `objectType`, `objectId`, `success`, `from`, `to`, `cursor`, `limit`

**Response 200:**
```json
{
  "data": [
    {
      "id": "audit-uuid",
      "action": "OTP_SEND",
      "objectType": "Verification",
      "objectId": "verif-uuid",
      "ipAddress": "203.0.113.1",
      "requestId": "req-uuid",
      "success": true,
      "createdAt": "2026-03-26T14:30:01Z"
    }
  ],
  "meta": { "total": 98432, "cursor": "audit-uuid-last", "limit": 20 }
}
```

`diff` field omitted for `SUPPORT` role. Present for `SUPER_ADMIN`.

---

#### POST /api/v1/admin/api-keys

**Required role:** `TENANT_ADMIN` or above.

**Request:**
```json
{
  "name": "Production Integration",
  "scopes": ["verify:send", "verify:check"],
  "rateLimitTier": "STANDARD",
  "expiresAt": "2027-03-26T00:00:00Z"
}
```

**Response 201:**
```json
{
  "id": "apiclient-uuid",
  "name": "Production Integration",
  "clientId": "lk3m9x",
  "secret": "authbox_lk3m9x_Kq8rT2vXnP5dWyAzEoMcBf7hJsNgLiUe",
  "scopes": ["verify:send", "verify:check"],
  "status": "ACTIVE",
  "expiresAt": "2027-03-26T00:00:00Z",
  "createdAt": "2026-03-26T14:30:00Z"
}
```

**The `secret` field is only present in the 201 creation response. It is never returned again.** The client must store it immediately. This is explicitly documented in the response body with a `secretNote` advisory field in production.

---

#### GET /api/v1/admin/api-keys

**Required role:** `TENANT_ADMIN` or above. Returns keys for caller's tenant.

**Response 200:** List of API client records without `secretHash` or secret.

---

#### DELETE /api/v1/admin/api-keys/:id

**Required role:** `TENANT_ADMIN` or above.

**Response 204:** No content. Key status set to `REVOKED`, `updatedAt` stamped. Audit log entry created.

---

## 7. Security Architecture

### 7.1 Password Security

- Algorithm: **argon2id** (winner of Password Hashing Competition, resistant to GPU and side-channel attacks)
- Parameters: `timeCost: 3`, `memoryCost: 65536` (64 MB), `parallelism: 4`, `hashLength: 32`
- Parameters reviewed against OWASP guidelines. Increase `timeCost` as hardware improves.
- Salt: automatically generated per-hash by argon2 library (never reused)
- Raw password never logged, never stored, discarded from memory after hash comparison
- Password comparison via argon2's built-in constant-time verify — not a manual string compare

### 7.2 JWT Architecture

**Access tokens:**
- Algorithm: RS256 (asymmetric). Private key signs; public key verifies. Public key can be distributed without compromising signing ability.
- Expiry: 15 minutes
- Claims: `sub` (userId), `tid` (tenantId), `role`, `jti` (unique token ID), `iat`, `exp`
- Private key stored in secrets manager (AWS Secrets Manager / HashiCorp Vault), loaded at startup
- JWKS endpoint: `GET /.well-known/jwks.json` exposes public key for external verification

**Refresh tokens:**
- 32 random bytes, base64url encoded (256 bits of entropy)
- Stored as SHA-256 hash in `refresh_tokens` table
- Delivered via `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` cookie
- TTL: 7 days
- Family-based rotation: reuse of revoked token within family triggers full family revocation (theft detection)

### 7.3 API Key Management

**Key format:** `authbox_<clientId>_<rawSecret>`
- `clientId`: 6-character alphanumeric prefix, used for O(1) DB lookup
- `rawSecret`: 32 random bytes, base64url encoded

**Key storage:**
- `clientId` stored plaintext (lookup key)
- `rawSecret` stored as AES-256-GCM encrypted value using application encryption key
- Encryption key versioned: each key has a version ID stored alongside ciphertext. Key rotation updates version; old ciphertext re-encrypted lazily on next use
- Application encryption key stored in secrets manager, never in codebase or environment files checked into source

**Key validation flow:**
1. Parse `X-API-Key` header: split on `_` to extract `clientId` and `rawSecret`
2. Look up `ApiClient` by `clientId`
3. Decrypt `secretHash` using current encryption key
4. Compare `decrypt(secretHash)` vs `rawSecret` using `crypto.timingSafeEqual`
5. Check `status === ACTIVE` and `expiresAt > now()`
6. Update `lastUsedAt` asynchronously (non-blocking)

### 7.4 OTP Lifecycle and Security

**Generation:**
```typescript
// Cryptographically secure — NOT Math.random()
const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
```

**Hashing:**
```typescript
const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
```

**Why SHA-256 for OTP (not argon2):**
OTPs are short-lived (10 min), single-use, and guessing is constrained by attempt limits (5 max). The threat model is not offline cracking of a stolen database — it is online guessing, which is mitigated by attempt limits and rate limiting. SHA-256 is appropriate here and adds negligible latency vs argon2's intentional slowness (which would harm OTP check latency at scale).

**Validation:**
```typescript
const submittedHash = crypto.createHash('sha256').update(submittedCode).digest('hex');
const valid = crypto.timingSafeEqual(
  Buffer.from(stored.otpHash, 'hex'),
  Buffer.from(submittedHash, 'hex')
);
```

**Replay prevention:** On successful validation, `status` is set to `VALIDATED` and `otpHash` is zeroed. Subsequent check attempts return `already_used` immediately before reaching the hash comparison.

**Expiry enforcement:** `expiresAt` is checked in the application layer (not just in DB queries), so clock skew between app servers is handled with a configurable tolerance (default 0 — strict).

### 7.5 Tenant Isolation

Every database query involving tenant-owned data includes `WHERE tenantId = ?` sourced from the authenticated principal, not from the request body. This means:

```typescript
// CORRECT — tenantId from authenticated principal
const verification = await prisma.verification.findFirst({
  where: { id: verificationId, tenantId: req.tenantId }
});

// WRONG — never trust tenantId from request body
const verification = await prisma.verification.findFirst({
  where: { id: body.verificationId, tenantId: body.tenantId }  // NEVER
});
```

`req.tenantId` is set by the `tenantScoper` middleware after successful API key or JWT validation. It cannot be spoofed via request parameters.

### 7.6 Rate Limiting

**Implementation:** Redis sorted sets with sliding window algorithm. Atomic via Lua script to avoid race conditions.

**Rate limit tiers:**

| Surface | Window | Limit (Standard) | Limit (Enterprise) |
|---|---|---|---|
| IP (global, all endpoints) | 1 min | 100 req | 100 req |
| IP (auth endpoints) | 15 min | 10 attempts | 10 attempts |
| Per API key (all requests) | 1 min | 60 req | 600 req |
| Per tenant (all requests) | 1 min | 200 req | 2000 req |
| Per destination (OTP send) | 1 hour | 5 sends | 20 sends |
| Per destination (OTP check) | 15 min | 10 checks | 10 checks |

**Headers returned:**
```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 47
X-RateLimit-Reset: 1711461600
Retry-After: 43  (only on 429)
```

**Redis failure handling:** If Redis is unavailable, rate limiting degrades gracefully — requests are allowed through with a warning log. Rate limiting is defense-in-depth; a brief Redis outage should not cause an outage of the verification service. This is a deliberate tradeoff (see Section 10).

### 7.7 CSRF, XSS, and SSRF Prevention

**CSRF:**
- Admin UI: SameSite=Strict cookie + custom header (`X-Requested-With: XMLHttpRequest`) double-submit check
- API endpoints: Bearer token in Authorization header (not cookie) for API consumers — CSRF not applicable
- Refresh token cookie: `SameSite=Strict` prevents cross-origin form submission

**XSS:**
- All admin dashboard HTML rendered server-side with output encoding (no innerHTML)
- `Content-Security-Policy` header set via Helmet: `default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`
- API responses are JSON only — no HTML rendering in API endpoints
- `X-Content-Type-Options: nosniff` prevents MIME sniffing

**SSRF:**
- Outbound HTTP calls only made to whitelisted provider domains (Twilio, SendGrid)
- Webhook delivery (Phase 3): destination URL validated against SSRF blocklist before delivery
- SSRF blocklist: block `169.254.0.0/16` (AWS metadata), `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `::1`, `fd00::/8`
- DNS resolution of webhook URLs checked after resolution (DNS rebinding protection)

**HTTP Security Headers (via Helmet):**
```
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Content-Security-Policy: default-src 'self'
Permissions-Policy: geolocation=(), microphone=(), camera=()
```

### 7.8 Threat Model

| Threat | Mitigation |
|---|---|
| Brute force login | Argon2id slow hash + IP rate limit + account lockout after 10 failed attempts (30 min) |
| Credential stuffing | Same as brute force. Breach detection (Phase 4): check submitted passwords against HaveIBeenPwned API |
| OTP replay | Single-use validation, `otpHash` zeroed after use, `status` checked before hash comparison |
| OTP brute force | 5 attempt limit per verification, per-IP rate limit on `/verify/check` |
| Toll fraud (SMS pumping) | Premium-rate prefix blocklist, per-destination velocity limits, phone number reputation scoring (Phase 4) |
| SIM swap | Cannot fully prevent at SMS layer. Recommend TOTP for high-security accounts. Audit alert on phone number reuse after SIM change detection |
| Account takeover | MFA enrollment, session revocation, recovery flow security, impossible travel detection (Phase 4) |
| API key compromise | Key rotation workflow, expiry enforcement, `lastUsedAt` anomaly detection, instant revocation |
| Insider threat | Audit logging of all admin actions including reads (with `requestId`), role-based access limiting blast radius, secrets manager access logging |
| SQL injection | Prisma ORM parameterizes all queries. No raw SQL. DB-level: `authbox_app` role has no DDL permissions |
| XSS | CSP headers, output encoding, no innerHTML, HttpOnly cookies |
| SSRF | SSRF blocklist on all outbound HTTP, webhook URL validation |
| JWT tampering | RS256 asymmetric signing; token signature verified on every request; short expiry limits window of compromised token use |
| Refresh token theft | Family-based invalidation: replaying a revoked token invalidates all tokens in family |
| Data exfiltration | Tenant isolation in all queries, destination masking in admin views, PII fields subject to retention/erasure |

---

## 8. Non-Functional Requirements

### 8.1 Scalability

**Horizontal scaling:** API service is stateless — no in-memory session state. Multiple instances run behind a load balancer. Redis centralizes rate limit counters and idempotency keys.

**Database connection pooling:** PgBouncer in transaction mode deployed in front of PostgreSQL. API servers connect to PgBouncer, not directly to Postgres. Default pool: 20 connections per API server instance, 100 max at PgBouncer.

**BullMQ workers:** Run as separate processes. Scale independently of API servers. Worker count per queue based on throughput requirements.

**Target throughput:** 1 million verifications per month = ~385/hour average, ~2,000/hour peak (5x). Phase 1 infrastructure should handle 500 req/s sustained with 3 API server instances.

### 8.2 Reliability

**Uptime target:** 99.9% (allows ~8.7 hours downtime per year).

**Provider failover:**
- Phase 1: Retry with exponential backoff on provider failure (3 retries, 2s/4s/8s). If all retries fail, verification moves to `FAILED` status, `VerificationEvent(FAILED_DELIVERY)` recorded.
- Phase 2+: Secondary provider fallback. If Twilio SMS fails after retries, attempt delivery via secondary SMS provider (Vonage/MessageBird). Configuration driven.

**Database:** PostgreSQL with streaming replication (1 primary, 1 read replica minimum in production). Read replica for analytics queries. Primary for all writes.

**Redis:** Redis Sentinel or Redis Cluster for high availability. If Redis is unavailable, rate limiting degrades (allow traffic), session checks fall back to JWT-only validation.

**Health checks:**
- `GET /health/live` — returns `200` if process is running (used by Kubernetes liveness probe)
- `GET /health/ready` — returns `200` only if DB connection and Redis connection are healthy (used by readiness probe). Returns `503` with diagnostic JSON if either is down:
  ```json
  { "status": "degraded", "checks": { "database": "ok", "redis": "error" } }
  ```

### 8.3 Latency Targets

| Operation | Target P95 | Notes |
|---|---|---|
| `POST /verify/send` | < 500ms | Includes OTP generation, DB write, queue enqueue |
| `POST /verify/check` | < 100ms | Redis cache check, DB read, hash compare |
| `POST /auth/login` | < 200ms | Argon2id dominates; tune memory/time cost accordingly |
| `POST /auth/refresh` | < 50ms | Hash lookup, JWT sign |
| Actual OTP delivery (SMS) | < 30s | Provider SLA; not under AuthBox control after queue |

### 8.4 Retry and Backoff

**Exponential backoff formula:** `delay = min(baseDelay * 2^attempt + jitter, maxDelay)`
- Base delay: 2 seconds
- Max delay: 60 seconds
- Jitter: random [0, 1000ms] to prevent thundering herd

**BullMQ retry configuration:**
```typescript
{
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 }
}
```

**Dead-letter queues:** After final retry exhaustion, jobs move to `-dlq` suffixed queues. Separate worker processes these with alerting. Ops team reviews dead-letter jobs within 1 business hour.

### 8.5 Observability

**Structured logging (Winston):**
Every log line is JSON with fields:
```json
{
  "timestamp": "2026-03-26T14:30:01.234Z",
  "level": "info",
  "requestId": "req-uuid",
  "tenantId": "tenant-uuid",
  "userId": "user-uuid",
  "action": "OTP_SEND",
  "channel": "SMS",
  "durationMs": 142,
  "message": "OTP verification created"
}
```

Log levels:
- `error`: Unhandled exceptions, provider failures, security events
- `warn`: Rate limit hits, validation failures, near-capacity conditions
- `info`: All requests (method, path, status, duration), key lifecycle events
- `debug`: DB query details, queue job details (not enabled in production)

Sensitive fields never logged: `password`, `passwordHash`, `otp`, `otpHash`, `secret`, `secretHash`, `token`, `tokenHash`.

**Metrics (Prometheus-format `/metrics` endpoint):**
- `authbox_http_requests_total{method, path, status}` — counter
- `authbox_http_request_duration_seconds{method, path}` — histogram
- `authbox_otp_send_total{channel, status}` — counter
- `authbox_otp_check_total{result}` — counter
- `authbox_rate_limit_hits_total{limit_type}` — counter
- `authbox_queue_jobs_total{queue, status}` — counter
- `authbox_db_pool_connections{state}` — gauge

**Distributed tracing:** `X-Request-ID` propagated to all downstream calls (BullMQ job payload, provider API calls). Correlates log lines across async boundaries.

### 8.6 Disaster Recovery

**Recovery Point Objective (RPO):** 1 hour (daily backups + WAL archiving to S3 for point-in-time recovery)

**Recovery Time Objective (RTO):** 4 hours

**Backup strategy:**
- PostgreSQL: daily base backup via `pg_dump`, continuous WAL archiving to S3. Point-in-time recovery possible to within 5 minutes.
- Redis: RDB snapshot every 60 minutes + AOF persistence. Redis is a cache/queue — acceptable to lose up to 60 minutes of rate limit state. Persistent queue jobs are recoverable from Redis persistence.
- Restore tested monthly in staging environment.

---

## 9. Testing Strategy

### 9.1 Unit Tests

Located in `tests/unit/`. No external dependencies — all I/O mocked.

**OTP generation:**
- `crypto.randomInt` produces values in `[0, 999999]` range
- Zero-padding produces exactly 6 characters for all values
- Two successive calls produce different values (probabilistic; run 100 iterations)

**OTP hashing:**
- SHA-256 hash of known input produces expected hex output
- Hash of `"123456"` is deterministic across calls
- Different inputs produce different hashes

**Rate limiter logic:**
- Sliding window counter increments correctly
- Requests within limit return allowed
- Request at exactly limit returns denied
- Window expiry resets counter
- Multiple windows (IP + tenant) are evaluated independently

**Input validators (Zod schemas):**
- E.164 phone number: valid/invalid cases
- Email address: valid/invalid cases
- UUID format validation
- Channel enum validation
- Required field enforcement

**JWT utilities:**
- Token generation includes expected claims
- Expired token detected
- Invalid signature detected
- Missing `jti` claim detected

**Argon2id hashing:**
- Hash and verify roundtrip succeeds
- Wrong password returns false
- Different passwords produce different hashes (never collide in test set)

### 9.2 Integration Tests

Located in `tests/integration/`. Run against a real PostgreSQL and Redis test instance (Docker Compose). No mocks for infrastructure. Message providers mocked via `MockSmsAdapter` and `MockEmailAdapter`.

**Auth flow:**
1. `POST /api/v1/auth/register` → 201, user created in DB
2. `POST /api/v1/auth/login` with correct credentials → 200, access token + refresh cookie
3. `POST /api/v1/auth/refresh` with refresh cookie → 200, new access token
4. `POST /api/v1/auth/logout` → 204, refresh token revoked in DB
5. `POST /api/v1/auth/refresh` after logout → 401

**Verification flow:**
1. Create tenant and API key
2. `POST /api/v1/verify/send` with valid API key → 201, verification created, mock provider called
3. `POST /api/v1/verify/check` with correct code → 200 `{ valid: true }`
4. `POST /api/v1/verify/check` again → 200 `{ valid: false, reason: 'already_used' }`
5. New verification, check with wrong code 5 times → final check returns `reason: 'max_attempts_exceeded'`, status is `LOCKED`
6. New verification, wait for expiry (mock time), check → `reason: 'expired'`

**API key authentication:**
1. Valid API key → 200/201 as expected
2. Revoked API key → 401
3. Expired API key → 401
4. Malformed API key → 401
5. Missing API key header → 401

**Tenant isolation:**
1. Create tenant A and tenant B, each with API key
2. Tenant A sends verification, gets `verificationId`
3. Tenant B calls `GET /verify/:id/status` with tenant A's `verificationId` → 404
4. Tenant B calls `POST /verify/check` with tenant A's `verificationId` → 404

**Idempotency:**
1. Send with `Idempotency-Key: key-1` → 201, verification created, mock provider called once
2. Repeat same request with `Idempotency-Key: key-1` → 201, same `verificationId` returned, mock provider NOT called again
3. Same key with different `destination` → 409

**Audit logging:**
1. After every state-changing operation, `AuditLog` row exists with correct `action`, `tenantId`, `requestId`
2. Audit log entry for OTP_SEND contains no OTP value
3. Audit log entry for login contains no password value

### 9.3 End-to-End Tests

Located in `tests/e2e/`. Run against full application stack (Docker Compose with real Postgres, Redis, and mock providers). Tests the entire request pipeline including middleware.

**Full tenant integration flow:**
1. Admin registers (`/auth/register`)
2. Admin logs in, gets JWT
3. Admin creates API key (`/admin/api-keys`)
4. Call `/verify/send` with API key → OTP sent to mock provider
5. Retrieve OTP from mock provider's captured message
6. Call `/verify/check` with captured OTP → `{ valid: true }`
7. Query `/admin/verifications` with JWT → see the verification record
8. Query `/admin/audit-logs` → see OTP_SEND and OTP_VALIDATED entries

### 9.4 Security Tests

**Brute force simulation:**
- Submit 10 incorrect OTP codes for a single verification → first 5 return `{ valid: false }`, subsequent return `max_attempts_exceeded`, verification status is `LOCKED`
- Submit 11 login attempts with wrong password → 11th returns `429` (rate limit hit before lockout)

**Rate limit verification:**
- Send 6 OTPs to same destination within 1 hour → 6th returns `429`
- After `Retry-After` seconds, request succeeds again

**Input injection:**
- Submit SQL injection payload in `destination` field: `'+OR+1=1--` → 400 validation error, no DB error
- Submit XSS payload in `metadata` field: `<script>alert(1)</script>` → accepted as string, returned as escaped JSON (no HTML rendering in API)
- Submit oversized payload (10 MB) → 413 (body size limit middleware)
- Submit malformed JSON → 400

**Tenant isolation adversarial:**
- Attempt to access another tenant's verification by guessing UUID → 404 (not 403, to prevent oracle)
- Attempt to pass `tenantId` in request body to override scoping → body `tenantId` is ignored; principal's `tenantId` used

**JWT security:**
- Submit token with modified claims (payload tampered, signature unchanged) → 401
- Submit expired token → 401 with `TOKEN_EXPIRED` code
- Submit token signed with wrong key → 401

### 9.5 Load Tests

Using `k6` or equivalent:

**OTP send/check throughput:**
- Ramp to 1,000 concurrent virtual users sending `/verify/send`
- Target: P95 < 500ms, error rate < 0.1%
- Record P50, P95, P99 latency and throughput (req/s)

**Auth endpoint load:**
- Ramp to 200 concurrent login requests
- Target: P95 < 200ms (argon2id will dominate — tune workers accordingly)

**Rate limiter correctness under concurrency:**
- 100 concurrent clients all sending to the same destination
- Verify: exactly 5 succeed (per-destination limit), rest get 429
- No off-by-one errors from race conditions in Redis counter

### 9.6 Multi-Tenant Isolation Tests

Automated regression suite run on every PR:

1. Two tenants created with isolated data
2. All CRUD operations for Tenant A attempted using Tenant B's credentials → all return 403 or 404
3. Audit logs for Tenant A not visible to Tenant B admin
4. API keys for Tenant A rejected when calling against Tenant B resources

---

## 10. Risks and Tradeoffs

### 10.1 SMS Security Limitations

**Risk:** SMS is vulnerable to SIM swap attacks (attacker convinces carrier to transfer victim's number to attacker's SIM) and SS7 protocol attacks (network-level interception). These are real and actively exploited.

**Mitigation:**
- Document SMS as "second factor, not primary authentication" in tenant documentation
- Recommend TOTP (authenticator app) for high-security use cases
- Per-destination velocity limits and phone number reputation scoring (Phase 4) reduce automated SIM swap exploitation
- Cannot fully mitigate carrier-level SS7 attacks at the application layer

**Tradeoff accepted:** SMS OTP is the most universally accessible MFA channel (no app install required). The security limitations are known and accepted in exchange for user reach. Tenants are advised to use TOTP or push authentication for high-value accounts.

### 10.2 SMS/Email Deliverability

**Risk:** OTP delivery depends entirely on Twilio and SendGrid SLAs. Provider outages, delivery failures, or spam filter blocks are outside AuthBox control and directly impact end-user experience.

**Mitigation:**
- Provider adapter pattern allows switching providers without code changes
- BullMQ retry with backoff handles transient provider failures
- Phase 2+: Secondary provider fallback (e.g., Vonage as fallback SMS provider)
- Dead-letter queue with alerting for persistent delivery failures
- Delivery events tracked in `VerificationEvent` for tenant visibility

**Tradeoff accepted:** Building our own SMS/email delivery infrastructure (SMPP gateway, email server) is not worthwhile at this scale. We accept vendor dependency for proven deliverability.

### 10.3 WhatsApp Business API Lead Time

**Risk:** WhatsApp Business API requires Meta business verification and template message approval. Approval timelines are unpredictable (weeks to months).

**Mitigation:**
- WhatsApp adapter implemented in Phase 2 regardless of approval status
- Mock adapter enables full testing before approval
- Begin Meta approval process at Phase 1 completion to parallelize
- Feature ships when approval arrives, not when code is ready

**Tradeoff accepted:** Phase 2 exit criteria allow WhatsApp to be "operational" with adapter ready even if not yet live. Tenants informed of expected timeline.

### 10.4 TOTP Usability vs. Security

**Risk:** TOTP requires users to have their authenticator app when they want to log in. If they lose their phone or delete the app, they are locked out.

**Mitigation:**
- Backup codes generated at enrollment (8 codes)
- Recovery flow (Section 3.4) provides path back with identity verification
- Tenants can configure whether TOTP is required or optional
- Phase 4 time-delayed recovery adds friction for attackers while preserving legitimate recovery

**Tradeoff accepted:** TOTP usability friction is the price of significantly stronger second-factor security versus SMS. Backup codes and recovery flow mitigate but do not eliminate the lockout risk.

### 10.5 Account Recovery Security vs. Usability

**Risk:** Strict account recovery flows (time delays, multiple verification steps) frustrate legitimate users. Loose recovery flows are exploited by attackers for account takeover.

**Mitigation:**
- Phase 1: Email link recovery (standard, acceptable risk for most use cases)
- Phase 3: Tenant-configurable recovery policy (how many factors required, hold duration)
- Phase 4: 24-hour hold for high-value accounts; recovery attempt triggers webhook so tenant can add additional out-of-band verification

**Tradeoff accepted:** We cannot eliminate the tension between security and usability in recovery flows. The platform gives tenants policy controls so they can choose the right balance for their risk tolerance.

### 10.6 Build vs. Buy Decisions

| Component | Decision | Rationale |
|---|---|---|
| SMS delivery | Buy (Twilio) | Deliverability, number provisioning, carrier relationships — not our core competency |
| Email delivery | Buy (SendGrid) | Deliverability, reputation management, bounce handling |
| OTP verification orchestration | Build | Core product differentiator; provider abstraction gives flexibility |
| Password hashing | Buy (argon2 library) | Proven implementation; never roll your own crypto |
| JWT | Buy (jsonwebtoken library) | Proven implementation; RS256 key management handled by secrets manager |
| Rate limiting | Build on Redis | Custom sliding window behavior needed; Redis atomic operations make this straightforward |
| Job queue | Buy (BullMQ) | Reliable, battle-tested, Redis-native, active maintenance |
| ORM | Buy (Prisma) | Type safety, migration management, avoids raw SQL |

### 10.7 Redis as Single Point of Failure

**Risk:** Redis is used for rate limiting, idempotency keys, and session data. If Redis is unavailable, these features fail.

**Mitigation:**
- Rate limiting: degrade gracefully — allow requests through, log warning. A brief Redis outage should not cause auth outage.
- Idempotency keys: if Redis is unavailable, perform database-level idempotency check (slower, but correct). Adds ~20ms latency.
- Session data: JWT is stateless — session validity does not require Redis for access token validation. Refresh token validation requires DB (already handles Redis absence).
- Redis HA via Sentinel (2 replicas + sentinel quorum) reduces actual unavailability to hardware-failure scenarios.

**Tradeoff accepted:** Redis HA reduces but does not eliminate the risk. The fallback behaviors mean a Redis failure causes degraded performance, not a security failure. Rate limiting bypass during outage is an acceptable risk for a brief period given the other abuse controls in place (attempt limits, DB-level validation).

---

## 11. Acceptance Criteria

### AC-001: User Registration

```
Given: A valid email address, strong password, and active tenantId
When: POST /api/v1/auth/register is called
Then:
  - Response is 201
  - userId is returned in response body
  - emailVerified is false
  - User record exists in database with status ACTIVE
  - passwordHash stored is argon2id format (not plaintext)
  - AuditLog entry created with action USER_REGISTER, success: true
  - Response does not contain passwordHash

Given: An email already registered for the same tenantId
When: POST /api/v1/auth/register is called with the same email
Then:
  - Response is 409 with code CONFLICT
  - No duplicate user record created

Given: A password shorter than 12 characters
When: POST /api/v1/auth/register is called
Then:
  - Response is 400 with code VALIDATION_ERROR
  - Error message does not reveal password policy specifics beyond "does not meet complexity requirements"
```

### AC-002: User Login

```
Given: A registered user with valid credentials
When: POST /api/v1/auth/login is called with correct email and password
Then:
  - Response is 200
  - accessToken is returned in body (JWT, 15-minute expiry, RS256 signed)
  - Refresh token is set in HttpOnly cookie (not in response body)
  - lastLoginAt updated in database
  - AuditLog entry created with action USER_LOGIN, success: true

Given: A registered user with incorrect password
When: POST /api/v1/auth/login is called
Then:
  - Response is 401 with message "Invalid email or password."
  - AuditLog entry created with action USER_LOGIN, success: false
  - Response time is not measurably different from correct-password response (constant-time)

Given: An email address not registered in the system
When: POST /api/v1/auth/login is called
Then:
  - Response is 401 with message "Invalid email or password." (same as wrong password)
  - Response does not indicate whether email exists
```

### AC-003: OTP Send via SMS

```
Given: A valid API key with verify:send scope
And: A valid E.164 phone number as destination
And: channel is SMS
When: POST /api/v1/verify/send is called
Then:
  - Response is 201 with verificationId and expiresAt
  - Verification record created in DB with status PENDING
  - otpHash is SHA-256 hash format (not plaintext OTP)
  - BullMQ job enqueued in otp-delivery queue
  - Mock SMS adapter receives exactly one send call with correct destination
  - AuditLog entry created with action OTP_SEND, success: true
  - Response does not contain the OTP code

Given: A phone number exceeding 5 sends in 1 hour
When: POST /api/v1/verify/send is called for the 6th time in the hour
Then:
  - Response is 429 with code RATE_LIMIT_EXCEEDED
  - Retry-After header present with seconds until window resets
  - No verification record created
  - No SMS send job enqueued
```

### AC-004: OTP Send via Email

```
Given: A valid API key with verify:send scope
And: A valid email address as destination
And: channel is EMAIL
When: POST /api/v1/verify/send is called
Then:
  - Response is 201 with verificationId
  - Verification record created in DB with status PENDING and channel EMAIL
  - Mock email adapter receives exactly one send call
  - Email recipient matches normalized (lowercase) destination
  - AuditLog entry created with action OTP_SEND, channel EMAIL

Given: An invalid email address (missing @ symbol)
When: POST /api/v1/verify/send is called
Then:
  - Response is 400 with code VALIDATION_ERROR
  - field in error details is "destination"
```

### AC-005: OTP Validation — Success

```
Given: A pending verification with known OTP code
When: POST /api/v1/verify/check is called with correct verificationId and correct code
Then:
  - Response is 200 with { valid: true, validatedAt: <timestamp> }
  - Verification status updated to VALIDATED
  - otpHash field set to empty string in database
  - VerificationEvent created with event "validated"
  - AuditLog entry created with action OTP_CHECK, success: true
  - Subsequent check with same verificationId returns { valid: false, reason: "already_used" }
```

### AC-006: OTP Validation — Expired

```
Given: A verification that was created more than 600 seconds ago
When: POST /api/v1/verify/check is called with any code
Then:
  - Response is 200 with { valid: false, reason: "expired" }
  - Verification status is EXPIRED (or set to EXPIRED on first expired check)
  - No increment to attempts counter
  - AuditLog entry created with action OTP_CHECK, success: false
```

### AC-007: OTP Validation — Max Attempts Exceeded

```
Given: A pending verification
When: POST /api/v1/verify/check is called 5 times with incorrect codes
Then:
  - Responses 1–4: { valid: false, reason: "invalid_code", attemptsRemaining: N }
  - Response 5: { valid: false, reason: "invalid_code", attemptsRemaining: 0 }
  - Verification status updated to LOCKED
  - AuditLog entries created for each attempt

When: POST /api/v1/verify/check is called a 6th time (any code)
Then:
  - Response is 200 with { valid: false, reason: "max_attempts_exceeded", attemptsRemaining: 0 }
  - attempts counter does NOT increment beyond maxAttempts
  - Even correct OTP code is rejected
```

### AC-008: Rate Limiting Triggers

```
Given: A client IP making requests
When: More than 100 requests are made from the same IP within 60 seconds
Then:
  - 101st request returns 429 with code RATE_LIMIT_EXCEEDED
  - Retry-After header indicates seconds until window resets
  - X-RateLimit-Limit, X-RateLimit-Remaining headers present on all responses
  - After Retry-After seconds elapse, next request succeeds

Given: An API key with STANDARD rate limit tier
When: More than 60 requests are made with the same API key within 60 seconds
Then:
  - 61st request returns 429
  - Limit applies independently of IP rate limit (both windows evaluated)
```

### AC-009: API Key Authentication

```
Given: A valid, active API key
When: Any request is made with X-API-Key: authbox_<clientId>_<secret>
Then:
  - Request is authenticated
  - req.tenantId is set from ApiClient's tenantId
  - lastUsedAt updated asynchronously

Given: An API key with status REVOKED
When: A request is made with the revoked key
Then:
  - Response is 401 with code UNAUTHENTICATED
  - No further processing occurs

Given: A valid API key calling an endpoint with insufficient scope
When: A key with only verify:send scope calls POST /api/v1/verify/check
Then:
  - Response is 403 with code FORBIDDEN
  - Specific scope requirement NOT disclosed in error message

Given: No X-API-Key header
When: POST /api/v1/verify/send is called
Then:
  - Response is 401 with code UNAUTHENTICATED
```

### AC-010: Tenant Isolation

```
Given: Two tenants (A and B) each with their own API keys and verifications
When: Tenant B's API key is used to call GET /api/v1/verify/:id/status with Tenant A's verificationId
Then:
  - Response is 404 (not 403 — avoids disclosing resource existence)
  - No data from Tenant A's record is returned

When: Tenant B's API key is used to call POST /api/v1/verify/check with Tenant A's verificationId
Then:
  - Response is 404
  - Tenant A's verification attempt counter is NOT incremented

When: A JWT for a TENANT_ADMIN of Tenant A calls GET /api/v1/admin/tenants
Then:
  - Only Tenant A's record is returned (not all tenants)
  - Cannot access Tenant B's audit logs or verifications via any filter parameter
```

### AC-011: Audit Log Creation

```
Given: Any state-changing operation (login, OTP send, OTP check, key create/revoke)
When: The operation completes (success or failure)
Then:
  - AuditLog record created within 5 seconds of operation
  - Record contains: action, tenantId, requestId, ipAddress, success, createdAt
  - Record does NOT contain: otp, otpHash, password, passwordHash, secret, secretHash
  - requestId matches X-Request-ID response header from the operation

Given: The audit-write BullMQ queue is temporarily unavailable
When: An auditable operation is performed
Then:
  - The operation itself succeeds (audit failure is non-blocking)
  - Error is logged to stderr at error level
  - Audit record is written when queue recovers (retry with backoff)
```

### AC-012: Refresh Token Rotation

```
Given: A logged-in user with a valid refresh token in cookie
When: POST /api/v1/auth/refresh is called
Then:
  - New accessToken returned in body
  - New refresh token set in HttpOnly cookie
  - Old refresh token status set to REVOKED in database
  - New token shares same family UUID as old token

Given: The old (now-revoked) refresh token is presented again
When: POST /api/v1/auth/refresh is called with the revoked token
Then:
  - Response is 401
  - ALL refresh tokens in the same family are immediately revoked (theft detection)
  - AuditLog entry created with action TOKEN_FAMILY_COMPROMISED
  - Any subsequent refresh attempt with any token in the family returns 401

Given: An expired refresh token (expiresAt in the past)
When: POST /api/v1/auth/refresh is called
Then:
  - Response is 401 with code TOKEN_EXPIRED
  - No new token issued
```

---

*End of ARCHITECTURE.md — AuthBox Platform v1.0.0*
