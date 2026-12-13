import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Select } from '@/components/ui/Select';
import { useModelTokenData } from './hooks/useModelTokenData';
import {
  isModelTokenPeriod,
  MODEL_TOKEN_DEFAULT_PERIOD,
  MODEL_TOKEN_PERIOD_OPTIONS,
  readStoredModelTokenPeriod,
  storeModelTokenPeriod,
} from './period';
import type { ModelTokenPeriod } from './types';
import styles from './ModelTokenUsageSection.module.scss';

const resolveStorage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage);

const formatCompactNumber = (value: number): string => {
  const absolute = Math.abs(value);
  if (absolute < 1_000) return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
  if (absolute < 1_000_000) return `${(value / 1_000).toFixed(2)}K`;
  if (absolute < 1_000_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  return `${(value / 1_000_000_000).toFixed(2)}B`;
};

const formatGeneratedAt = (value: string, language: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', hour12: false }).format(date);
};

export interface ModelTokenUsageSectionProps {
  viewerScope?: boolean;
}

// ModelTokenUsageSection renders the per-model token totals card. It reads the
// pre-aggregated rollup, so switching periods never re-sums raw usage events.
export function ModelTokenUsageSection({ viewerScope = false }: ModelTokenUsageSectionProps) {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState<ModelTokenPeriod>(() => readStoredModelTokenPeriod(resolveStorage()));
  const { usage, loading, error, refresh } = useModelTokenData({ enabled: true, period, viewerScope });

  const periodOptions = useMemo(
    () => MODEL_TOKEN_PERIOD_OPTIONS.map((option) => ({
      value: option.value,
      label: t(option.labelKey),
      triggerLabel: t(option.triggerLabelKey),
    })),
    [t],
  );
  const currentPeriodLabel = periodOptions.find((option) => option.value === period)?.triggerLabel ?? period;
  const rows = useMemo(() => usage?.entries ?? [], [usage]);

  const handlePeriodChange = useCallback((value: string) => {
    const next = isModelTokenPeriod(value) ? value : MODEL_TOKEN_DEFAULT_PERIOD;
    storeModelTokenPeriod(resolveStorage(), next);
    setPeriod(next);
  }, []);

  return (
    <article className={`card ${styles.sectionCard}`} aria-busy={loading} data-model-token-section>
      <header className={styles.header}>
        <h2 className={`${styles.title} keeper-card-title`} data-model-token-title>
          {t('model_tokens.title')}
        </h2>
        {viewerScope ? <span className={styles.scopeLabel} data-model-token-viewer-scope>{t('model_tokens.viewer_scope')}</span> : null}
        <div className={styles.controls} data-model-token-controls>
          <Select
            value={period}
            options={periodOptions}
            onChange={handlePeriodChange}
            className={styles.periodSelect}
            ariaLabel={`${t('model_tokens.period_label')}: ${currentPeriodLabel}`}
            dropdownMinWidth={200}
            fullWidth={false}
            dataAttributes={{ 'data-model-token-period': period }}
          />
        </div>
      </header>
      {usage ? (
        <div className={styles.meta}>
          {usage.backfilling ? (
            <span className={styles.backfillBadge} data-model-token-backfilling>{t('model_tokens.backfilling')}</span>
          ) : null}
          <span data-model-token-updated-at>
            {t('model_tokens.updated_at', { time: formatGeneratedAt(usage.generated_at, i18n.language) })}
          </span>
        </div>
      ) : null}
      {loading && !usage ? (
        <div className={styles.loadingState}>
          <LoadingSpinner size={20} />
          <span>{t('model_tokens.loading')}</span>
        </div>
      ) : error && !usage ? (
        <div className={styles.errorState} role="alert" data-model-token-error>
          <p>{t('model_tokens.error_generic')}</p>
          <Button variant="secondary" appearance="action" onClick={() => void refresh()}>
            {t('model_tokens.retry')}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className={styles.emptyState} data-model-token-empty>
          <strong>{t('model_tokens.empty_title')}</strong>
          <p>{t('model_tokens.empty_description')}</p>
        </div>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.rankColumn}>{t('model_tokens.rank')}</th>
                <th>{t('model_tokens.model')}</th>
                <th className={styles.numberCell}>{t('model_tokens.total_tokens')}</th>
                <th className={styles.numberCell}>{t('model_tokens.requests')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry, index) => (
                <tr key={entry.model} data-model-token-row>
                  <td className={styles.rankColumn}>
                    <span className={styles.rankBadge}>{index + 1}</span>
                  </td>
                  <td>
                    <strong className={styles.modelName}>{entry.model}</strong>
                  </td>
                  <td className={`${styles.numberCell} ${styles.valueCell}`.trim()} title={entry.total_tokens.toLocaleString('en-US')}>
                    {formatCompactNumber(entry.total_tokens)}
                  </td>
                  <td className={styles.numberCell}>{entry.request_count.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
