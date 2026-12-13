// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { ModelTokenUsageSection } from '../ModelTokenUsageSection';
import { MODEL_TOKEN_PERIOD_STORAGE_KEY } from '../period';
import type { ModelTokenResponse } from '../types';

const api = vi.hoisted(() => ({ fetchModelTokenUsage: vi.fn() }));

vi.mock('../api', () => ({
  fetchModelTokenUsage: api.fetchModelTokenUsage,
  ModelTokenApiError: class ModelTokenApiError extends Error {
    status: number;
    code: string;

    constructor(code: string, status: number) {
      super(code);
      this.status = status;
      this.code = code;
    }
  },
}));

const response = (overrides: Partial<ModelTokenResponse> = {}): ModelTokenResponse => ({
  period: 'today',
  period_key: '2026-11-19',
  start: '2026-11-19T00:00:00Z',
  end: '2026-11-20T00:00:00Z',
  timezone: 'UTC',
  generated_at: '2026-11-19T04:00:00Z',
  entries: [
    { model: 'gpt-4o', total_tokens: 1500, request_count: 3 },
    { model: 'claude-3', total_tokens: 200, request_count: 1 },
  ],
  backfilling: false,
  ...overrides,
});

describe('ModelTokenUsageSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    localStorage.clear();
    api.fetchModelTokenUsage.mockReset();
    api.fetchModelTokenUsage.mockResolvedValue(response());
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

  const render = async (viewerScope = false) => {
    await act(async () => root.render(<ModelTokenUsageSection viewerScope={viewerScope} />));
  };
  const section = () => container.querySelector<HTMLElement>('[data-model-token-section]')!;
  const periodSelect = () => container.querySelector<HTMLElement>('[data-model-token-period]')!;

  it('renders the default today selection with model token totals', async () => {
    await render();
    expect(section()).not.toBeNull();
    expect(periodSelect().getAttribute('data-model-token-period')).toBe('today');
    expect(container.querySelectorAll('[data-model-token-row]')).toHaveLength(2);
    expect(container.querySelector('[data-model-token-row] strong')?.textContent).toBe('gpt-4o');
    expect(container.querySelector('[data-model-token-updated-at]')?.textContent).toContain('Updated');
    expect(api.fetchModelTokenUsage).toHaveBeenCalledWith('today', expect.any(AbortSignal), false);
    expect(container.querySelector('thead')?.textContent).toContain('Total tokens');
    expect(container.querySelector('[data-model-token-row]')?.textContent).toContain('1.50K');
  });

  it('persists a period change and refetches', async () => {
    await render();
    await act(async () => container.querySelector<HTMLButtonElement>('[data-model-token-controls] button')!.click());
    const lastWeek = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((node) => node.textContent === 'Last week')!;
    await act(async () => lastWeek.click());
    expect(api.fetchModelTokenUsage).toHaveBeenLastCalledWith('previous_week', expect.any(AbortSignal), false);
    expect(localStorage.getItem(MODEL_TOKEN_PERIOD_STORAGE_KEY)).toBe('previous_week');
    expect(periodSelect().getAttribute('data-model-token-period')).toBe('previous_week');
  });

  it('shows the viewer scope label and calls the viewer endpoint', async () => {
    await render(true);
    expect(api.fetchModelTokenUsage).toHaveBeenCalledWith('today', expect.any(AbortSignal), true);
    expect(container.querySelector('[data-model-token-viewer-scope]')).not.toBeNull();
  });

  it('shows the backfilling badge while the rollup catches up', async () => {
    api.fetchModelTokenUsage.mockResolvedValue(response({ backfilling: true }));
    await render();
    expect(container.querySelector('[data-model-token-backfilling]')).not.toBeNull();
  });

  it('renders the empty state for a period without usage', async () => {
    api.fetchModelTokenUsage.mockResolvedValue(response({ entries: [] }));
    await render();
    expect(container.querySelector('[data-model-token-empty]')).not.toBeNull();
  });

  it('renders an error state with a working retry', async () => {
    api.fetchModelTokenUsage.mockRejectedValueOnce(new Error('boom'));
    await render();
    const error = container.querySelector('[data-model-token-error]');
    expect(error).not.toBeNull();
    api.fetchModelTokenUsage.mockResolvedValueOnce(response());
    await act(async () => error!.querySelector('button')!.click());
    expect(container.querySelector('[data-model-token-row]')).not.toBeNull();
  });
});
