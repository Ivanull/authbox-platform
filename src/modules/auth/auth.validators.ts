/**
 * auth.validators.ts — Zod schemas for authentication request bodies.
 *
 * All string fields are trimmed at the schema level to handle accidental
 * whitespace from copy-paste or mobile keyboards. Email is normalized to
 * lowercase so that lookups are case-insensitive without a DB collation change.
 *
 * Password rules enforce NIST 800-63B complexity requirements while keeping
 * the UX burden reasonable: min 12 chars, at least one uppercase, lowercase,
 * digit, and special character.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Reusable field definitions
// ---------------------------------------------------------------------------

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .email('Must be a valid email address')
  .max(320, 'Email must be 320 characters or fewer');

const passwordField = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .refine((v) => /[A-Z]/.test(v), {
    message: 'Password must contain at least one uppercase letter',
  })
  .refine((v) => /[a-z]/.test(v), {
    message: 'Password must contain at least one lowercase letter',
  })
  .refine((v) => /\d/.test(v), {
    message: 'Password must contain at least one digit',
  })
  .refine((v) => /[^A-Za-z0-9]/.test(v), {
    message: 'Password must contain at least one special character',
  });

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /auth/register.
 *
 * Creates a new tenant and its first OWNER user in a single transaction.
 * tenantSlug is validated here only for format; uniqueness is enforced in the
 * service layer where a database lookup can be made.
 */
export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(255, 'Name must be 255 characters or fewer'),
  tenantName: z
    .string()
    .trim()
    .min(1, 'Tenant name is required')
    .max(255, 'Tenant name must be 255 characters or fewer'),
  tenantSlug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Tenant slug is required')
    .max(63, 'Tenant slug must be 63 characters or fewer')
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      'Tenant slug may only contain lowercase letters, digits, and hyphens, and must not start or end with a hyphen',
    ),
});

export type RegisterInput = z.infer<typeof registerSchema>;

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /auth/login.
 *
 * tenantSlug is required because email uniqueness is scoped per tenant.
 * Without it the service would have to enumerate all tenants — which both
 * leaks information and is ambiguous when the same email exists in multiple
 * tenants (a valid state for a reseller platform).
 */
export const loginSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128, 'Password must be 128 characters or fewer'),
  tenantSlug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Tenant slug is required')
    .max(63, 'Tenant slug must be 63 characters or fewer'),
});

export type LoginInput = z.infer<typeof loginSchema>;

// ---------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /auth/refresh.
 */
export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export type RefreshInput = z.infer<typeof refreshSchema>;
