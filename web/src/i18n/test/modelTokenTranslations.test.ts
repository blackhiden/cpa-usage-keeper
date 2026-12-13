import { describe, expect, it } from 'vitest';
import i18n, { SUPPORTED_LANGUAGES } from '../index';

const REQUIRED_KEYS = [
  'title',
  'period_label',
  'period_today', 'period_yesterday', 'period_current_week', 'period_previous_week',
  'period_current_month', 'period_previous_month', 'period_all_time',
  'period_trigger_today', 'period_trigger_yesterday', 'period_trigger_current_week',
  'period_trigger_previous_week', 'period_trigger_current_month', 'period_trigger_previous_month',
  'period_trigger_all_time',
  'rank', 'model', 'total_tokens', 'requests', 'updated_at', 'backfilling', 'loading',
  'empty_title', 'empty_description', 'error_generic', 'retry', 'viewer_scope',
];

const bundle = (language: string) => i18n.getResourceBundle(language, 'translation').model_tokens;

describe('model token translations', () => {
  it.each(SUPPORTED_LANGUAGES)('includes every model_tokens key in %s', (language) => {
    const namespace = bundle(language);
    expect(namespace).toBeDefined();
    expect(typeof namespace).toBe('object');
    for (const key of REQUIRED_KEYS) {
      expect(namespace[key], `${language}:model_tokens.${key}`).toEqual(expect.any(String));
      expect(namespace[key].length, `${language}:model_tokens.${key}`).toBeGreaterThan(0);
    }
  });

  it('has identical key sets across all locales', () => {
    const enKeys = Object.keys(bundle('en')).sort();
    for (const language of SUPPORTED_LANGUAGES) {
      if (language === 'en') continue;
      expect(Object.keys(bundle(language)).sort(), `${language} model_tokens keys`).toEqual(enKeys);
    }
  });

  it('keeps interpolation parameters in sync', () => {
    const extractParams = (text: string) => (text.match(/\{\{[^{}]+\}\}/g) ?? []).sort();
    for (const language of SUPPORTED_LANGUAGES) {
      expect(extractParams(bundle(language).updated_at), `${language}:updated_at params`).toEqual(['{{time}}']);
    }
  });
});
