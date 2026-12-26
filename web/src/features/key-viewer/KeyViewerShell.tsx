import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AuthSessionAPIKeySummary } from '@/lib/types';
import { appPath, logout } from '@/lib/api';
import { KEY_VIEWER_PAGE_PATHS, type KeyViewerPage, type KeyViewerPath } from './navigation';
import { DashboardHeader } from '@/components/dashboard/DashboardHeader';
import { DashboardToolbar } from '@/components/dashboard/DashboardToolbar';
import { PageShell } from '@/components/dashboard/PageShell';

const KEY_VIEWER_PAGE_LABEL_KEYS: Record<KeyViewerPage, string> = {
  overview: 'usage_stats.tab_overview',
  realtime: 'usage_stats.tab_realtime',
  analysis: 'usage_stats.tab_analysis',
  credentials: 'usage_stats.tab_credentials',
  ranking: 'usage_stats.tab_ranking',
  events: 'key_viewer.tab_events',
  liveflow: 'key_viewer.tab_live_flow',
  models: 'usage_stats.tab_models',
};

export interface KeyViewerPageProps {
  /** Defaults to enabled: local ranking ships on for every API key viewer. */
  rankingEnabled?: boolean;
  apiKey?: AuthSessionAPIKeySummary;
  onNavigate: (path: KeyViewerPath) => void;
  onAuthRequired?: () => void;
}

interface KeyViewerShellProps extends KeyViewerPageProps {
  activePage: KeyViewerPage;
  loading?: boolean;
  filters?: ReactNode[];
  onRefresh: () => void;
  refreshing?: boolean;
  refreshDisabled?: boolean;
  children: ReactNode;
}

export function KeyViewerShell({
  activePage,
  // Local ranking is always on for viewers (docs/MERGE-PRESERVATION.md PF-03),
  // so the Ranking tab is part of the default viewer navigation. Only an
  // explicit `false` hides it.
  rankingEnabled = true,
  apiKey,
  loading = false,
  filters,
  onRefresh,
  refreshing,
  refreshDisabled,
  children,
  onNavigate,
  onAuthRequired,
}: KeyViewerShellProps) {
  const { t } = useTranslation();
  const [loggingOut, setLoggingOut] = useState(false);
  const identityLabel = apiKey?.display_key || t('key_overview.identity_unknown');

  const handleLogout = useCallback(async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      onAuthRequired?.();
      setLoggingOut(false);
    }
  }, [onAuthRequired]);

  return (
    <PageShell
      page="key-viewer"
      mode="standalone"
      loading={loading}
      header={<DashboardHeader identity={identityLabel} onLogout={() => void handleLogout()} loggingOut={loggingOut} />}
    >
      <DashboardToolbar
        activeId={activePage}
        items={(Object.keys(KEY_VIEWER_PAGE_PATHS) as KeyViewerPage[])
          .filter((page) => page !== 'ranking' || rankingEnabled)
          .filter((page) => page !== 'credentials' || apiKey?.has_credentials)
          .map((page) => ({ id: page, label: t(KEY_VIEWER_PAGE_LABEL_KEYS[page]), href: appPath(KEY_VIEWER_PAGE_PATHS[page]) }))}
        onNavigate={(page) => onNavigate(KEY_VIEWER_PAGE_PATHS[page])}
        filters={filters}
        onRefresh={onRefresh}
        refreshing={refreshing}
        refreshDisabled={refreshDisabled}
      />

      {children}
    </PageShell>
  );
}
