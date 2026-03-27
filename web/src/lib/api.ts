// AuthBox Platform — API Client
// Single fetch wrapper that reads the access token from localStorage and
// normalises errors to ApiClientError for consistent handling in the UI.

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3002/api/v1";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public error: ApiError,
  ) {
    super(error.message);
    this.name = "ApiClientError";
  }
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    total: number;
    page: number;
    perPage: number;
    cursor?: string;
    nextCursor?: string;
  };
}

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  createdAt: string;
}

export interface ApiKey {
  id: string;
  name: string;
  clientId: string;
  scopes: ApiKeyScope[];
  status: "active" | "revoked";
  lastUsedAt?: string;
  createdAt: string;
}

export type ApiKeyScope = "verify" | "admin";

export interface CreateApiKeyResponse {
  apiKey: ApiKey;
  secret: string;
}

export type VerificationChannel = "SMS" | "EMAIL";
export type VerificationStatus =
  | "PENDING"
  | "SENT"
  | "VERIFIED"
  | "EXPIRED"
  | "FAILED"
  | "LOCKED";

export interface Verification {
  id: string;
  channel: VerificationChannel;
  destination: string;
  status: VerificationStatus;
  createdAt: string;
  expiresAt: string;
  verifiedAt?: string;
}

export interface DashboardStats {
  totalVerifications: number;
  successRate: number;
  activeApiKeys: number;
  activeTenants: number;
  verificationsByDay: { date: string; count: number; verified: number }[];
  recentVerifications: Verification[];
}

export interface AuditLog {
  id: string;
  timestamp: string;
  action: string;
  objectType: string;
  objectId?: string;
  userId?: string;
  userEmail?: string;
  ipAddress?: string;
  status: "success" | "failure";
  diff?: Record<string, { before: unknown; after: unknown }>;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface ApiOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** Explicit token override — used by auth flows before the token is stored */
  token?: string;
}

const STORAGE_KEY_ACCESS = "authbox_access_token";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY_ACCESS);
  } catch {
    return null;
  }
}

async function apiRequest<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const { method = "GET", body, headers = {}, token: explicitToken } = options;

  const token = explicitToken ?? getStoredToken();

  const reqHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...headers,
  };

  if (token) {
    reqHeaders["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: reqHeaders,
    body: body != null ? JSON.stringify(body) : undefined,
  });

  // 204 No Content — return early
  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const data = await res.json();

  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      data.error ?? { code: "UNKNOWN", message: "An error occurred" },
    );
  }

  // Unwrap { data: ... } envelopes when present
  return (data.data ?? data) as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      q.set(key, String(value));
    }
  }
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

// ---------------------------------------------------------------------------
// Auth API
// ---------------------------------------------------------------------------

export const authApi = {
  register: (data: {
    email: string;
    password: string;
    name: string;
    tenantName: string;
    tenantSlug: string;
  }) => apiRequest<unknown>("/auth/register", { method: "POST", body: data }),

  login: (data: { email: string; password: string; tenantSlug: string }) =>
    apiRequest<{ accessToken: string; refreshToken: string; expiresIn: number }>(
      "/auth/login",
      { method: "POST", body: data },
    ),

  refresh: (refreshToken: string) =>
    apiRequest<{ accessToken: string; refreshToken: string; expiresIn: number }>(
      "/auth/refresh",
      { method: "POST", body: { refreshToken } },
    ),

  logout: (refreshToken: string, token: string) =>
    apiRequest<unknown>("/auth/logout", {
      method: "POST",
      body: { refreshToken },
      token,
    }),
};

// ---------------------------------------------------------------------------
// Admin API
// ---------------------------------------------------------------------------

export const adminApi = {
  getDashboard: () =>
    apiRequest<DashboardStats>("/admin/dashboard"),

  getAuditLogs: (params?: Record<string, string>) => {
    const query = params ? "?" + new URLSearchParams(params).toString() : "";
    return apiRequest<unknown>(`/admin/audit-logs${query}`);
  },

  getVerificationStats: (period?: string) => {
    const query = period ? `?period=${period}` : "";
    return apiRequest<unknown>(`/admin/verification-stats${query}`);
  },
};

// ---------------------------------------------------------------------------
// Tenant API
// ---------------------------------------------------------------------------

export const tenantApi = {
  list: () => apiRequest<Tenant[]>("/admin/tenants"),
  get: (id: string) => apiRequest<Tenant>(`/admin/tenants/${id}`),
  getCurrent: (id: string) => apiRequest<Tenant>(`/admin/tenants/${id}`),
  update: (id: string, data: Partial<Pick<Tenant, "name">>) =>
    apiRequest<Tenant>(`/admin/tenants/${id}`, { method: "PATCH", body: data }),
};

// ---------------------------------------------------------------------------
// API Keys
// ---------------------------------------------------------------------------

export const apiKeysApi = {
  list: () => apiRequest<ApiKey[]>("/admin/api-keys"),

  create: (data: { name: string; scopes?: ApiKeyScope[] }) =>
    apiRequest<CreateApiKeyResponse>("/admin/api-keys", {
      method: "POST",
      body: data,
    }),

  revoke: (id: string) =>
    apiRequest<void>(`/admin/api-keys/${id}`, { method: "DELETE" }),
};

// ---------------------------------------------------------------------------
// Verify API (verification records viewed by admin)
// ---------------------------------------------------------------------------

export const verifyApi = {
  // Admin JWT routes — list verifications
  list: (params?: {
    channel?: VerificationChannel;
    status?: VerificationStatus;
    page?: number;
    perPage?: number;
  }) =>
    apiRequest<PaginatedResponse<Verification>>(
      `/verifications${buildQuery({
        channel: params?.channel,
        status: params?.status,
        page: params?.page,
        perPage: params?.perPage,
      })}`,
    ),

  get: (id: string) => apiRequest<Verification>(`/verifications/${id}`),

  // Public API key routes
  send: (
    apiKey: string,
    data: {
      channel: string;
      destination: string;
      metadata?: Record<string, unknown>;
    },
  ) =>
    apiRequest<unknown>("/verifications/send", {
      method: "POST",
      body: data,
      headers: { "X-API-Key": apiKey },
    }),

  check: (apiKey: string, data: { verificationId: string; code: string }) =>
    apiRequest<unknown>("/verifications/check", {
      method: "POST",
      body: data,
      headers: { "X-API-Key": apiKey },
    }),

  status: (apiKey: string, id: string) =>
    apiRequest<unknown>(`/verifications/${id}/status`, {
      headers: { "X-API-Key": apiKey },
    }),
};

// ---------------------------------------------------------------------------
// TOTP Authenticator API
// ---------------------------------------------------------------------------

export interface TotpAccount {
  id: string;
  issuer: string;
  label: string;
  algorithm: string;
  digits: number;
  period: number;
  createdAt: string;
}

export interface TotpEnrollment {
  id: string;
  issuer: string;
  label: string;
  secret: string;
  otpauthUri: string;
}

export interface TotpCode {
  code: string;
  expiresIn: number;
  period: number;
}

export const totpApi = {
  list: () =>
    apiRequest<TotpAccount[]>("/totp"),

  enroll: (data: { issuer: string; label: string }) =>
    apiRequest<TotpEnrollment>("/totp/enroll", { method: "POST", body: data }),

  verify: (id: string, code: string) =>
    apiRequest<{ valid: boolean }>(`/totp/${id}/verify`, {
      method: "POST",
      body: { code },
    }),

  getCode: (id: string) =>
    apiRequest<TotpCode>(`/totp/${id}/code`),

  delete: (id: string) =>
    apiRequest<void>(`/totp/${id}`, { method: "DELETE" }),

  import: (data: {
    issuer: string;
    label: string;
    secret: string;
    algorithm?: string;
    digits?: number;
    period?: number;
  }) =>
    apiRequest<TotpAccount>("/totp/import", { method: "POST", body: data }),
};

// ---------------------------------------------------------------------------
// Audit Logs API
// ---------------------------------------------------------------------------

export const auditLogsApi = {
  list: (params?: {
    action?: string;
    userId?: string;
    from?: string;
    to?: string;
    cursor?: string;
    perPage?: number;
  }) =>
    apiRequest<PaginatedResponse<AuditLog>>(
      `/admin/audit-logs${buildQuery({
        action: params?.action,
        userId: params?.userId,
        from: params?.from,
        to: params?.to,
        cursor: params?.cursor,
        perPage: params?.perPage,
      })}`,
    ),
};
