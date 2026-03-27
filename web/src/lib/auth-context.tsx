"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { authApi } from './api';

interface AuthUser {
  userId: string;
  tenantId: string;
  role: string;
  email: string;
  tenantName: string;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string, tenantSlug: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    name: string;
    tenantName: string;
    tenantSlug: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const STORAGE_KEY_ACCESS = 'authbox_access_token';
const STORAGE_KEY_REFRESH = 'authbox_refresh_token';
const STORAGE_KEY_EXPIRES = 'authbox_token_expires';

// Decode a JWT payload without verifying the signature.
// The signature is verified server-side on every request; this is only for
// reading claims on the client (userId, role, etc.).
function decodeJwtPayload(token: string): AuthUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    // Base64url → Base64 → JSON
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    const payload = JSON.parse(json);
    return {
      userId: payload.sub ?? payload.userId ?? '',
      tenantId: payload.tenantId ?? '',
      role: payload.role ?? '',
      email: payload.email ?? '',
      tenantName: payload.tenantName ?? '',
    };
  } catch {
    return null;
  }
}

// SSR-safe localStorage helpers
function storageGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota / security errors
  }
}

function storageRemove(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Holds the handle returned by setTimeout so we can cancel it on logout / unmount.
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  // Persist tokens and schedule the next silent refresh.
  const applyTokens = useCallback(
    (
      newAccessToken: string,
      newRefreshToken: string,
      expiresIn: number,
    ) => {
      const expiresAt = Date.now() + expiresIn * 1000;

      storageSet(STORAGE_KEY_ACCESS, newAccessToken);
      storageSet(STORAGE_KEY_REFRESH, newRefreshToken);
      storageSet(STORAGE_KEY_EXPIRES, String(expiresAt));

      setAccessToken(newAccessToken);
      setRefreshToken(newRefreshToken);
      setUser(decodeJwtPayload(newAccessToken));

      // Refresh 60 seconds before the token actually expires.
      const delay = Math.max(0, expiresIn * 1000 - 60_000);

      clearRefreshTimer();
      refreshTimerRef.current = setTimeout(async () => {
        try {
          const result = await authApi.refresh(newRefreshToken);
          applyTokens(result.accessToken, result.refreshToken, result.expiresIn);
        } catch {
          // Refresh failed — treat session as expired.
          clearState();
        }
      }, delay);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearRefreshTimer],
  );

  const clearState = useCallback(() => {
    clearRefreshTimer();
    storageRemove(STORAGE_KEY_ACCESS);
    storageRemove(STORAGE_KEY_REFRESH);
    storageRemove(STORAGE_KEY_EXPIRES);
    setAccessToken(null);
    setRefreshToken(null);
    setUser(null);
  }, [clearRefreshTimer]);

  // Rehydrate from localStorage on first client render.
  useEffect(() => {
    const storedAccess = storageGet(STORAGE_KEY_ACCESS);
    const storedRefresh = storageGet(STORAGE_KEY_REFRESH);
    const storedExpires = storageGet(STORAGE_KEY_EXPIRES);

    if (storedAccess && storedRefresh && storedExpires) {
      const expiresAt = Number(storedExpires);
      const now = Date.now();

      if (expiresAt > now + 5_000) {
        // Token still valid — restore state and schedule refresh.
        const expiresIn = Math.floor((expiresAt - now) / 1000);
        applyTokens(storedAccess, storedRefresh, expiresIn);
      } else if (storedRefresh) {
        // Token expired — attempt silent refresh immediately.
        authApi
          .refresh(storedRefresh)
          .then((result) => {
            applyTokens(result.accessToken, result.refreshToken, result.expiresIn);
          })
          .catch(() => clearState())
          .finally(() => setIsLoading(false));
        return;
      } else {
        clearState();
      }
    }

    setIsLoading(false);
  }, [applyTokens, clearState]);

  // Clean up timer on unmount.
  useEffect(() => {
    return () => clearRefreshTimer();
  }, [clearRefreshTimer]);

  const login = useCallback(
    async (email: string, password: string, tenantSlug: string) => {
      const result = await authApi.login({ email, password, tenantSlug });
      applyTokens(result.accessToken, result.refreshToken, result.expiresIn);
    },
    [applyTokens],
  );

  const register = useCallback(
    async (data: {
      email: string;
      password: string;
      name: string;
      tenantName: string;
      tenantSlug: string;
    }) => {
      await authApi.register(data);
    },
    [],
  );

  const logout = useCallback(async () => {
    const currentRefresh = storageGet(STORAGE_KEY_REFRESH);
    const currentAccess = accessToken;

    // Clear local state first so the UI reacts immediately.
    clearState();

    // Best-effort server-side session invalidation.
    if (currentRefresh && currentAccess) {
      try {
        await authApi.logout(currentRefresh, currentAccess);
      } catch {
        // Ignore — local session is already cleared.
      }
    }
  }, [accessToken, clearState]);

  const value: AuthState = {
    user,
    accessToken,
    isAuthenticated: !!accessToken,
    isLoading,
    login,
    register,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
