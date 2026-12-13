import { apiFetch, apiPath } from '@/lib/api';
import type { ModelTokenPeriod, ModelTokenResponse } from './types';

export class ModelTokenApiError extends Error {
  status: number;
  code: string;

  constructor(code: string, status: number) {
    super(code);
    this.name = 'ModelTokenApiError';
    this.status = status;
    this.code = code;
  }
}

export const fetchModelTokenUsage = async (
  period: ModelTokenPeriod,
  signal?: AbortSignal,
  viewerScope = false,
): Promise<ModelTokenResponse> => {
  const query = new URLSearchParams({ period });
  const path = viewerScope ? '/key-model-tokens' : '/model-tokens';
  const response = await apiFetch(apiPath(`${path}?${query.toString()}`), {
    credentials: 'include',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) {
    let code = 'model_tokens_request_failed';
    try {
      const payload = await response.json() as { error?: string };
      code = payload.error?.trim() || code;
    } catch {
      // Non-JSON error bodies keep the stable local code.
    }
    throw new ModelTokenApiError(code, response.status);
  }
  return response.json() as Promise<ModelTokenResponse>;
};
