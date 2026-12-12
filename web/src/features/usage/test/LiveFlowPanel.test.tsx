// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'

vi.mock('../FlowTopology', () => ({
  FlowTopology: ({ trails = {} }: { trails?: Record<string, unknown> }) => (
    <div data-live-flow-canvas data-trail-count={Object.keys(trails).length} />
  ),
}))

vi.mock('@/features/live-flow/api', () => ({
  fetchLiveFlowModels: vi.fn().mockRejectedValue(new Error('History is unavailable')),
}))

const audioMocks = vi.hoisted(() => ({
  play: vi.fn(),
  playFailure: vi.fn(),
  playSample: vi.fn(),
  resume: vi.fn(async () => {}),
  setVolume: vi.fn(),
  setNotificationSound: vi.fn(),
  dispose: vi.fn(),
}))

vi.mock('../liveFlowAudio', () => ({
  LIVE_FLOW_AUDIO_STORAGE_KEY: 'live-flow-audio-enabled',
  readStoredLiveFlowAudioEnabled: () => true,
  readStoredLiveFlowAudioVolume: () => 1,
  readStoredLiveFlowAudioVisibility: () => 'always',
  readStoredLiveFlowAudioNotification: () => 'hidup-jokowi',
  readStoredLiveFlowAudioMutedModels: () => [],
  storeLiveFlowAudioEnabled: vi.fn(),
  storeLiveFlowAudioVolume: vi.fn(),
  storeLiveFlowAudioVisibility: vi.fn(),
  storeLiveFlowAudioNotification: vi.fn(),
  storeLiveFlowAudioMutedModels: vi.fn(),
  shouldPlayLiveFlowAudio: (enabled: boolean, visibility: string, muted: string[], model?: string) => {
    if (!enabled) return false
    if (model && muted.some((entry) => entry.toLowerCase() === model.toLowerCase())) return false
    if (visibility === 'hidden' && document.visibilityState !== 'hidden') return false
    if (visibility === 'visible' && document.visibilityState !== 'visible') return false
    return true
  },
  createLiveFlowAudio: () => ({
    play: audioMocks.play,
    playFailure: audioMocks.playFailure,
    playSample: audioMocks.playSample,
    resume: audioMocks.resume,
    setVolume: audioMocks.setVolume,
    setNotificationSound: audioMocks.setNotificationSound,
    dispose: audioMocks.dispose,
  }),
}))

import { LiveFlowPanel } from '../LiveFlowPanel'

class TestWebSocket {
  static instances: TestWebSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null

  constructor(readonly url: string) {
    TestWebSocket.instances.push(this)
  }

  close() {
    this.onclose?.()
  }
}

function setNativeValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('LiveFlowPanel', () => {
  let container: HTMLDivElement
  let root: Root
  let fullscreenElement: Element | null
  let requestFullscreenMock: ReturnType<typeof vi.fn>
  let exitFullscreenMock: ReturnType<typeof vi.fn>
  let originalRequestFullscreen: PropertyDescriptor | undefined
  let originalFullscreenElement: PropertyDescriptor | undefined
  let originalExitFullscreen: PropertyDescriptor | undefined

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    await i18n.changeLanguage('en')
    TestWebSocket.instances = []
    audioMocks.play.mockClear()
    audioMocks.playFailure.mockClear()
    audioMocks.playSample.mockClear()
    audioMocks.resume.mockClear()
    audioMocks.setVolume.mockClear()
    audioMocks.setNotificationSound.mockClear()
    audioMocks.dispose.mockClear()
    vi.stubGlobal('WebSocket', TestWebSocket)
    fullscreenElement = null
    originalRequestFullscreen = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'requestFullscreen')
    originalFullscreenElement = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
    originalExitFullscreen = Object.getOwnPropertyDescriptor(document, 'exitFullscreen')
    requestFullscreenMock = vi.fn(async () => {
      fullscreenElement = container.querySelector('[data-live-flow-fullscreen]')?.parentElement ?? null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    exitFullscreenMock = vi.fn(async () => {
      fullscreenElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreenMock })
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreenMock })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    if (originalRequestFullscreen) Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', originalRequestFullscreen)
    else Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen')
    if (originalFullscreenElement) Object.defineProperty(document, 'fullscreenElement', originalFullscreenElement)
    else Reflect.deleteProperty(document, 'fullscreenElement')
    if (originalExitFullscreen) Object.defineProperty(document, 'exitFullscreen', originalExitFullscreen)
    else Reflect.deleteProperty(document, 'exitFullscreen')
  })

  it('mounts the card and canvas before the first event arrives', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    expect(container.querySelector('[data-live-flow-panel]')).not.toBeNull()
    expect(container.querySelector('[data-live-flow-canvas]')).not.toBeNull()
    expect(container.textContent).toContain('Waiting for the next CPA request')
  })

  it('enters and exits fullscreen on the canvas using the Fullscreen API', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const button = container.querySelector<HTMLButtonElement>('[data-live-flow-fullscreen]')
    const canvas = button?.parentElement

    expect(button?.getAttribute('aria-label')).toBe('Expand canvas to fullscreen')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
    expect(canvas).not.toBeNull()

    await act(async () => button?.click())
    expect(requestFullscreenMock).toHaveBeenCalledOnce()
    expect(fullscreenElement).toBe(canvas)
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('auto')
    expect(button?.getAttribute('aria-label')).toBe('Exit fullscreen')
    expect(button?.getAttribute('aria-pressed')).toBe('true')

    await act(async () => button?.click())
    expect(exitFullscreenMock).toHaveBeenCalledOnce()
    expect(fullscreenElement).toBeNull()
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('')
    expect(button?.getAttribute('aria-label')).toBe('Expand canvas to fullscreen')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
  })

  it('tracks fullscreen changes initiated outside the panel', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const button = container.querySelector<HTMLButtonElement>('[data-live-flow-fullscreen]')
    const canvas = button?.parentElement

    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('')
    await act(async () => button?.click())
    expect(button?.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      fullscreenElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('')
    expect(button?.getAttribute('aria-label')).toBe('Expand canvas to fullscreen')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
    expect(canvas).not.toBeNull()
  })

  it('renders a model when the root websocket supplies a live event', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onopen?.())
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'completed', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 200, latency_ms: 42 }),
    })))
    expect(container.textContent).toContain('gpt-5')
    expect(container.textContent).toContain('POST · 200')
  })

  it('shows an in-flight count immediately when a request starts', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'started', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 0, latency_ms: 0 }),
    })))
    expect(container.textContent).toContain('1 in flight')
    expect(container.textContent).toContain('started')
  })

  it('keeps a completed request trail for the configured result window', async () => {
    vi.useFakeTimers()
    await act(async () => root.render(<LiveFlowPanel />))
    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'started', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 0, latency_ms: 0 }),
    })))
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_100, event: 'completed', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 200, latency_ms: 100 }),
    })))
    expect(container.textContent).toContain('0 in flight')
    expect(container.querySelector('[data-live-flow-canvas]')?.getAttribute('data-trail-count')).toBe('1')
    await act(async () => vi.advanceTimersByTimeAsync(24_999))
    expect(container.querySelector('[data-live-flow-canvas]')?.getAttribute('data-trail-count')).toBe('1')
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(container.querySelector('[data-live-flow-canvas]')?.getAttribute('data-trail-count')).toBe('0')
  })

  it('shows the relay diagnostic and stops automatic reconnect for a configuration failure', async () => {
    vi.useFakeTimers()
    await act(async () => root.render(<LiveFlowPanel />))
    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({
        kind: 'keeper_live_flow_error',
        code: 'upstream_feature_disabled',
        message: 'disabled',
        retryable: false,
      }),
    })))
    await act(async () => socket.onclose?.())
    await act(async () => vi.advanceTimersByTimeAsync(4_000))
    expect(container.textContent).toContain('CLIProxyAPI Live Flow is unavailable')
    expect(container.querySelector('[data-live-flow-retry]')?.textContent).toBe('Retry connection')
    expect(TestWebSocket.instances).toHaveLength(1)
  })

  it('toggles the request sound and plays it for started events only', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const toggle = container.querySelector<HTMLButtonElement>('[data-live-flow-audio]')
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')

    await act(async () => toggle?.click())
    expect(toggle?.getAttribute('aria-pressed')).toBe('false')

    await act(async () => toggle?.click())
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
    expect(audioMocks.resume).toHaveBeenCalled()

    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'started', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 0, latency_ms: 0 }),
    })))
    expect(audioMocks.play).toHaveBeenCalledTimes(1)

    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_100, event: 'completed', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 200, latency_ms: 100 }),
    })))
    expect(audioMocks.play).toHaveBeenCalledTimes(1)
  })

  it('plays the failure tone for completed events with an error status', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'completed', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 500, latency_ms: 42 }),
    })))
    expect(audioMocks.playFailure).toHaveBeenCalledTimes(1)

    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-2', ts: 1_768_000_000_100, event: 'completed', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 200, latency_ms: 42 }),
    })))
    expect(audioMocks.playFailure).toHaveBeenCalledTimes(1)
  })

  it('opens the audio settings and applies volume, mute, and sample', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const settingsButton = container.querySelector<HTMLButtonElement>('[data-live-flow-audio-settings]')
    await act(async () => settingsButton?.click())
    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()

    const volume = dialog?.querySelector<HTMLInputElement>('#live-flow-audio-volume')
    await act(async () => {
      if (volume) setNativeValue(volume, '75')
    })
    expect(audioMocks.setVolume).toHaveBeenCalledWith(0.75)

    const muteInput = dialog?.querySelector<HTMLInputElement>('input[type="text"]')
    await act(async () => {
      if (muteInput) setNativeValue(muteInput, 'gpt-5')
    })
    const muteButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((button) => button.textContent === 'Mute')
    await act(async () => muteButton?.click())
    expect(dialog?.textContent).toContain('gpt-5')

    const sampleButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((button) => button.textContent === 'Play sample')
    await act(async () => sampleButton?.click())
    expect(audioMocks.playSample).toHaveBeenCalled()
  })

  it('changes the notification sound from the settings popover', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const settingsButton = container.querySelector<HTMLButtonElement>('[data-live-flow-audio-settings]')
    await act(async () => settingsButton?.click())
    const select = container.querySelector<HTMLSelectElement>('#live-flow-audio-notification')
    expect(select?.value).toBe('hidup-jokowi')

    await act(async () => {
      if (select) {
        select.value = 'synth'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })
    expect(audioMocks.setNotificationSound).toHaveBeenCalledWith('synth')
  })

  it('skips the sound for a muted model', async () => {
    await act(async () => root.render(<LiveFlowPanel />))
    const settingsButton = container.querySelector<HTMLButtonElement>('[data-live-flow-audio-settings]')
    await act(async () => settingsButton?.click())
    const dialog = container.querySelector('[role="dialog"]')
    const muteInput = dialog?.querySelector<HTMLInputElement>('input[type="text"]')
    await act(async () => {
      if (muteInput) setNativeValue(muteInput, 'gpt-5')
    })
    const muteButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .find((button) => button.textContent === 'Mute')
    await act(async () => muteButton?.click())

    const socket = TestWebSocket.instances[0]
    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-1', ts: 1_768_000_000_000, event: 'started', method: 'POST', path: '/v1/responses', model: 'gpt-5', status: 0, latency_ms: 0 }),
    })))
    expect(audioMocks.play).not.toHaveBeenCalled()

    await act(async () => socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ id: 'flow-2', ts: 1_768_000_000_100, event: 'started', method: 'POST', path: '/v1/responses', model: 'claude', status: 0, latency_ms: 0 }),
    })))
    expect(audioMocks.play).toHaveBeenCalledTimes(1)
  })
})
