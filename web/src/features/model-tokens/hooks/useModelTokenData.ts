import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchModelTokenUsage, ModelTokenApiError } from '../api';
import type { ModelTokenPeriod, ModelTokenResponse } from '../types';

export const MODEL_TOKEN_POLL_INTERVAL_MS = 60_000;

export interface ModelTokenDataAPI {
  usage: (period: ModelTokenPeriod, signal?: AbortSignal) => Promise<ModelTokenResponse>;
}

export interface UseModelTokenDataOptions {
  enabled: boolean;
  period: ModelTokenPeriod;
  viewerScope?: boolean;
  onAuthRequired?: () => void;
  onBackgroundRefreshError?: (error: unknown) => void;
  api?: ModelTokenDataAPI;
}

const isAbortError = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';
const usageKey = (period: ModelTokenPeriod, viewerScope: boolean) => `${viewerScope ? 'viewer' : 'admin'}:${period}`;

// useModelTokenData maintains the read-only per-model token totals. It aborts
// stale requests, caches per period, keeps the last response visible when a
// silent refresh fails, and polls every 60 s only while the document is visible.
export function useModelTokenData({
  enabled,
  period,
  viewerScope = false,
  onAuthRequired,
  onBackgroundRefreshError,
  api,
}: UseModelTokenDataOptions) {
  const [usage, setUsage] = useState<ModelTokenResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const cacheRef = useRef(new Map<string, ModelTokenResponse>());

  const loadUsage = useCallback(async (
    nextPeriod: ModelTokenPeriod,
    { silent = false }: { silent?: boolean } = {},
  ) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const generation = ++generationRef.current;
    const key = usageKey(nextPeriod, viewerScope);
    const cached = cacheRef.current.get(key) ?? null;
    if (!silent) {
      setLoading(true);
      setError(null);
      // Keep the previous response while the target period loads so the card
      // does not flash; the content still belongs to the new selection.
      setUsage((current) => cached ?? current);
    }
    try {
      const response = api
        ? await api.usage(nextPeriod, controller.signal)
        : await fetchModelTokenUsage(nextPeriod, controller.signal, viewerScope);
      if (generationRef.current === generation) {
        cacheRef.current.set(key, response);
        setUsage(response);
        setError(null);
      }
      return response;
    } catch (loadError) {
      if (!isAbortError(loadError) && generationRef.current === generation) {
        if (loadError instanceof ModelTokenApiError && loadError.status === 401) onAuthRequired?.();
        if (cached) {
          setUsage({ ...cached, stale: true });
          setError(null);
          onBackgroundRefreshError?.(loadError);
        } else {
          setUsage(null);
          setError(loadError);
        }
      }
      return null;
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      if (generationRef.current === generation) setLoading(false);
    }
  }, [api, onAuthRequired, onBackgroundRefreshError, viewerScope]);

  const refresh = useCallback(() => loadUsage(period), [loadUsage, period]);

  useEffect(() => {
    if (!enabled) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      setLoading(false);
      return;
    }
    void loadUsage(period);
    return () => controllerRef.current?.abort();
  }, [enabled, loadUsage, period]);

  useEffect(() => {
    if (!enabled) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadUsage(period, { silent: true });
    }, MODEL_TOKEN_POLL_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [enabled, loadUsage, period]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { usage, loading, error, refresh };
}
