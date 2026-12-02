import { useCallback, useState } from 'react';
import { KeyViewerShell } from '@/features/key-viewer/KeyViewerShell';
import type { KeyViewerPath } from '@/features/key-viewer/navigation';
import { fetchKeyLocalRankingLeaderboard } from '@/features/ranking/api';
import { useLocalRankingData, type LocalRankingDataAPI } from '@/features/ranking/hooks/useLocalRankingData';
import { RankingPage } from '@/features/ranking/RankingPage';
import type { RankingMetric, RankingPeriod, RankingScope } from '@/features/ranking/types';
import type { AuthSessionAPIKeySummary } from '@/lib/types';
import { ModelRankingSection } from '@/features/model-ranking/ModelRankingSection';

// 查看者只能读取自己的 Key Viewer 路由；管理员路由 /ranking/local/* 对其返回 403。
const KEY_VIEWER_LOCAL_RANKING_API: LocalRankingDataAPI = {
  leaderboard: fetchKeyLocalRankingLeaderboard,
};

const MODEL_RANKING_LINK_PERIODS_STORAGE_KEY = 'cpa-usage-keeper-model-ranking-link-periods';

// /ranking 的 API-key 榜单只有四个周期；模型榜单的周周期不参与联动。
const isRankingPeriod = (value: string): value is RankingPeriod => (
  value === 'today' || value === 'yesterday' || value === 'current_month' || value === 'previous_month'
);

const linkedPeriodsEnabled = (): boolean => {
  try { return window.localStorage.getItem(MODEL_RANKING_LINK_PERIODS_STORAGE_KEY) === 'true'; } catch { return false; }
};

export interface KeyRankingPageProps {
  apiKey?: AuthSessionAPIKeySummary;
  onNavigate: (path: KeyViewerPath) => void;
  onAuthRequired?: () => void;
}

export function KeyRankingPage({ apiKey, onNavigate, onAuthRequired }: KeyRankingPageProps) {
  // Community ranking is disabled - always use local ranking
  const effectiveScope: RankingScope = 'local';
  const [period, setPeriod] = useState<RankingPeriod>('today');
  const [metric, setMetric] = useState<RankingMetric>('overall');
  const [manualRefreshLoading, setManualRefreshLoading] = useState(false);
  // The same local board hook + card used by /ranking; the viewer variant only
  // differs in which HTTP route the hook reads and in the absent profile edit.
  const localRankingData = useLocalRankingData({
    enabled: true,
    period,
    metric,
    onAuthRequired,
    api: KEY_VIEWER_LOCAL_RANKING_API,
  });
  const refreshLeaderboard = localRankingData.refreshLeaderboard;

  const handleModelPeriodChange = useCallback((nextPeriod: string) => {
    // 与管理员页一致：仅在勾选联动时生效，且只接受 API-key 榜单支持的周期。
    if (!linkedPeriodsEnabled() || !isRankingPeriod(nextPeriod)) return;
    setPeriod(nextPeriod);
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshLoading(true);
    try {
      await refreshLeaderboard();
    } finally {
      setManualRefreshLoading(false);
    }
  }, [refreshLeaderboard]);

  return (
    <KeyViewerShell
      activePage="ranking"
      apiKey={apiKey}
      loading={localRankingData.leaderboardLoading && !localRankingData.leaderboard}
      filters={[]}
      onRefresh={() => void handleManualRefresh()}
      refreshing={manualRefreshLoading}
      onNavigate={onNavigate}
      onAuthRequired={onAuthRequired}
    >
      <RankingPage
        key={effectiveScope}
        scope={effectiveScope}
        period={period}
        metric={metric}
        status={null}
        metadata={null}
        leaderboard={localRankingData.leaderboard}
        statusLoading={false}
        metadataLoading={false}
        leaderboardLoading={localRankingData.leaderboardLoading}
        statusError={null}
        metadataError={null}
        leaderboardError={localRankingData.leaderboardError}
        action={null}
        actionError={null}
        onClearActionError={() => undefined}
        onJoin={async () => null}
        onSync={async () => null}
        onPause={async () => null}
        onResume={async () => null}
        onExit={async () => null}
        onRetryStatus={async () => null}
        onRetryMetadata={async () => null}
        onRetryLeaderboard={refreshLeaderboard}
        onPeriodChange={setPeriod}
        onMetricChange={setMetric}
      />
      {/* Model Ranking owns its selectors; the API-key card is independent. */}
      <ModelRankingSection viewerScope linkedPeriod={period} onPeriodChange={handleModelPeriodChange} />
    </KeyViewerShell>
  );
}
