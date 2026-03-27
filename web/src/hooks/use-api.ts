"use client";

import { useState, useCallback } from 'react';
import { ApiClientError } from '@/lib/api';
import { toast } from 'sonner';

export function useApi<T, A extends unknown[]>(apiFn: (...args: A) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(
    async (...args: A): Promise<T | null> => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await apiFn(...args);
        setData(result);
        return result;
      } catch (err) {
        const message =
          err instanceof ApiClientError ? err.error.message : 'An unexpected error occurred';
        setError(message);
        toast.error(message);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    // apiFn is captured in closure; callers are responsible for stabilising it
    // (e.g. wrapping in useCallback) to avoid unnecessary re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiFn],
  );

  return { data, isLoading, error, execute, setData };
}
