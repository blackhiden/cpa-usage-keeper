export const MODEL_TOKEN_PERIODS = [
  'today',
  'yesterday',
  'current_week',
  'previous_week',
  'current_month',
  'previous_month',
  'all_time',
] as const;
export type ModelTokenPeriod = (typeof MODEL_TOKEN_PERIODS)[number];

export interface ModelTokenEntry {
  model: string;
  total_tokens: number;
  request_count: number;
}

export interface ModelTokenResponse {
  period: ModelTokenPeriod;
  period_key: string;
  start: string;
  end: string;
  timezone: string;
  generated_at: string;
  entries: ModelTokenEntry[];
  /** True while the rollup cursor is still catching up on first run. */
  backfilling: boolean;
  /**
   * Client-side marker only: set by the data hook when a silent refresh fails
   * and the last successful response stays visible. The API never sends it.
   */
  stale?: boolean;
}
