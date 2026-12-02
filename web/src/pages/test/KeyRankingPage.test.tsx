// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { KeyRankingPage } from '../KeyRankingPage';

const json = (body: unknown) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'Content-Type': 'application/json' },
});

const keyBoard = {
  period: 'today',
  period_key: '2026-11-16',
  metric: 'overall',
  generated_at: '2026-11-16T04:00:00Z',
  stale: false,
  entries: [{
    rank: 1,
    participant_id: '7',
    display_name: 'Viewer Key',
    masked_key: 'sk-*********4321',
    avatar_id: 3,
    value: 42,
    metrics: { total_tokens: 1_500, request_count: 12 },
  }],
};

const modelBoard = {
  period: 'today',
  period_key: '2026-11-16',
  metric: 'total_tokens',
  start: '2026-11-16T00:00:00Z',
  end: '2026-11-17T00:00:00Z',
  timezone: 'UTC',
  generated_at: '2026-11-16T04:00:00Z',
  entries: [{
    rank: 1,
    model: 'gpt-5',
    providers: ['openai'],
    request_count: 3,
    success_count: 3,
    failure_count: 0,
    input_tokens: 200,
    cache_read_tokens: 50,
    total_tokens: 100,
    value: 100,
    cost_usd: 0.125,
    unavailable_cost_count: 0,
    top_spender: { display_name: 'Alpha Key', masked_key: 'sk-*********7890' },
  }],
};

describe('KeyRankingPage', () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    localStorage.clear();
    fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/key-ranking/local/leaderboards')) return json(keyBoard);
      if (url.includes('/key-model-ranking/leaderboards')) return json(modelBoard);
      return json({});
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const render = async () => {
    await act(async () => root.render(<KeyRankingPage onNavigate={() => undefined} />));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
  };

  const targets = () => fetchMock.mock.calls.map((call) => String(call[0]));

  it('keeps the Ranking entry in the API-key viewer navigation', async () => {
    await render();
    const rankingTab = Array.from(container.querySelectorAll<HTMLAnchorElement>('[data-dashboard-tabs] a'))
      .find((node) => node.textContent === 'Ranking');
    expect(rankingTab).not.toBeUndefined();
    expect(rankingTab?.getAttribute('href')).toContain('/key-ranking');
    expect(rankingTab?.getAttribute('aria-selected')).toBe('true');
  });

  it('renders the same two cards as the admin /ranking tab', async () => {
    await render();
    // Same API-key leaderboard card: metric select, period toolbar, podium + rows.
    expect(container.querySelector('[data-ranking-metric-title]')).not.toBeNull();
    expect(container.querySelector('[data-ranking-toolbar]')).not.toBeNull();
    expect(container.querySelector('[data-ranking-results]')).not.toBeNull();
    expect(container.querySelector('[data-ranking-row]')?.textContent).toContain('Viewer Key');
    expect(container.querySelector('[data-ranking-row]')?.textContent).toContain('sk-*********4321');
    // Same model card: title, viewer scope note, selector controls, Top spender.
    expect(container.querySelector('[data-model-ranking-section]')).not.toBeNull();
    expect(container.querySelector('[data-model-ranking-viewer-scope]')).not.toBeNull();
    expect(container.querySelector('[data-model-ranking-controls]')).not.toBeNull();
    expect(container.querySelector('[data-model-ranking-row]')?.textContent).toContain('gpt-5');
    expect(container.querySelector('[data-model-ranking-top-spender]')?.textContent).toBe('Alpha Key');
  });

  it('reads the viewer-scoped routes and never an admin route', async () => {
    await render();
    const calls = targets();
    expect(calls.some((target) => target.includes('/key-ranking/local/leaderboards'))).toBe(true);
    expect(calls.some((target) => target.includes('/key-model-ranking/leaderboards'))).toBe(true);
    expect(calls.some((target) => target.includes('/ranking/local/leaderboards'))).toBe(false);
    expect(calls.some((target) => target.includes('/model-ranking/leaderboards'))).toBe(false);
  });

  it('refreshes the board from the toolbar refresh control', async () => {
    await render();
    const count = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes('/key-ranking/local/leaderboards')).length;
    const before = count();
    await act(async () => container.querySelector<HTMLButtonElement>('[data-dashboard-refresh]')!.click());
    await act(async () => { await Promise.resolve(); });
    expect(count()).toBe(before + 1);
  });

  it('does not offer the admin-only local profile editor', async () => {
    await render();
    // The PATCH /ranking/local/profiles route is admin-only, so the viewer card
    // renders read-only podium rows instead of dead edit buttons.
    expect(container.querySelector('[data-ranking-local-profile-edit]')).toBeNull();
  });
});
