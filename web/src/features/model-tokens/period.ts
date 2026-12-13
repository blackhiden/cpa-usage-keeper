import type { ModelTokenPeriod } from './types';

export interface ModelTokenPeriodOption {
  value: ModelTokenPeriod;
  labelKey: string;
  triggerLabelKey: string;
}

// Display order matches the requested seven-period dropdown.
export const MODEL_TOKEN_PERIOD_OPTIONS: ReadonlyArray<ModelTokenPeriodOption> = [
  { value: 'today', labelKey: 'model_tokens.period_today', triggerLabelKey: 'model_tokens.period_trigger_today' },
  { value: 'yesterday', labelKey: 'model_tokens.period_yesterday', triggerLabelKey: 'model_tokens.period_trigger_yesterday' },
  { value: 'current_week', labelKey: 'model_tokens.period_current_week', triggerLabelKey: 'model_tokens.period_trigger_current_week' },
  { value: 'previous_week', labelKey: 'model_tokens.period_previous_week', triggerLabelKey: 'model_tokens.period_trigger_previous_week' },
  { value: 'current_month', labelKey: 'model_tokens.period_current_month', triggerLabelKey: 'model_tokens.period_trigger_current_month' },
  { value: 'previous_month', labelKey: 'model_tokens.period_previous_month', triggerLabelKey: 'model_tokens.period_trigger_previous_month' },
  { value: 'all_time', labelKey: 'model_tokens.period_all_time', triggerLabelKey: 'model_tokens.period_trigger_all_time' },
];

export const MODEL_TOKEN_PERIOD_STORAGE_KEY = 'cpa-usage-keeper-model-token-period';
export const MODEL_TOKEN_DEFAULT_PERIOD: ModelTokenPeriod = 'today';

const validPeriods = new Set<string>(MODEL_TOKEN_PERIOD_OPTIONS.map((option) => option.value));

export function isModelTokenPeriod(value: unknown): value is ModelTokenPeriod {
  return typeof value === 'string' && validPeriods.has(value);
}

export function readStoredModelTokenPeriod(storage: Pick<Storage, 'getItem'> | undefined): ModelTokenPeriod {
  if (!storage) return MODEL_TOKEN_DEFAULT_PERIOD;
  try {
    const stored = storage.getItem(MODEL_TOKEN_PERIOD_STORAGE_KEY);
    return isModelTokenPeriod(stored) ? stored : MODEL_TOKEN_DEFAULT_PERIOD;
  } catch {
    return MODEL_TOKEN_DEFAULT_PERIOD;
  }
}

export function storeModelTokenPeriod(storage: Pick<Storage, 'setItem'> | undefined, period: ModelTokenPeriod): void {
  if (!storage) return;
  try {
    storage.setItem(MODEL_TOKEN_PERIOD_STORAGE_KEY, period);
  } catch {
    // Persisting the selection is best-effort; the view still works without it.
  }
}
