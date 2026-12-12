// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'

// React Flow handles need a canvas context; the annotation is what this test
// exercises, so render the handles as inert elements.
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
}))

import { ProviderNode } from '../nodes/ProviderNode'

describe('ProviderNode annotation', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    await i18n.changeLanguage('en')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  it('renders the request count and the current and last API key names', async () => {
    await act(async () => root.render(
      <ProviderNode data={{
        name: 'gpt-5',
        requestCount: 12,
        currentApiKeyName: 'Team Alpha',
        lastApiKeyName: 'Team Beta',
      }} />,
    ))

    expect(container.textContent).toContain('gpt-5')
    expect(container.textContent).toContain('12')
    expect(container.textContent).toContain('Current')
    expect(container.textContent).toContain('Team Alpha')
    expect(container.textContent).toContain('Last')
    expect(container.textContent).toContain('Team Beta')
  })

  it('shows a dash when no API key name is known', async () => {
    await act(async () => root.render(
      <ProviderNode data={{ name: 'gpt-5', requestCount: 0 }} />,
    ))

    expect(container.textContent).toContain('—')
  })
})
