// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createLiveFlowAudio,
  LIVE_FLOW_AUDIO_MIN_INTERVAL_MS,
  LIVE_FLOW_AUDIO_STORAGE_KEY,
  readStoredLiveFlowAudioEnabled,
  storeLiveFlowAudioEnabled,
} from '../liveFlowAudio'

class FakeAudioParam {
  setValueAtTime = vi.fn()
  exponentialRampToValueAtTime = vi.fn()
}

class FakeGainNode {
  gain = new FakeAudioParam()
  connect = vi.fn()
}

class FakeOscillatorNode {
  type = 'sine'
  frequency = new FakeAudioParam()
  connect = vi.fn()
  start = vi.fn()
  stop = vi.fn()
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: AudioContextState = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn(async () => { this.state = 'running' })
  close = vi.fn(async () => { this.state = 'closed' })
  createGain = vi.fn(() => new FakeGainNode())
  createOscillator = vi.fn(() => new FakeOscillatorNode())
  constructor() { FakeAudioContext.instances.push(this) }
}

function stubAudioContext() {
  FakeAudioContext.instances = []
  vi.stubGlobal('AudioContext', FakeAudioContext as unknown as typeof AudioContext)
}

describe('live flow audio', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to on and round-trips the persisted preference', () => {
    const storage = new Map<string, string>()
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
    }
    expect(readStoredLiveFlowAudioEnabled(adapter)).toBe(true)
    storeLiveFlowAudioEnabled(adapter, false)
    expect(storage.get(LIVE_FLOW_AUDIO_STORAGE_KEY)).toBe('false')
    expect(readStoredLiveFlowAudioEnabled(adapter)).toBe(false)
    storeLiveFlowAudioEnabled(adapter, true)
    expect(readStoredLiveFlowAudioEnabled(adapter)).toBe(true)
  })

  it('returns null when the Web Audio API is unavailable', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(createLiveFlowAudio()).toBeNull()
  })

  it('rate-limits bursts to one ping per interval', () => {
    stubAudioContext()
    let now = 0
    const audio = createLiveFlowAudio(() => now)
    expect(audio).not.toBeNull()
    audio?.play()
    audio?.play()
    expect(FakeAudioContext.instances[0].createOscillator).toHaveBeenCalledTimes(2)
    now = LIVE_FLOW_AUDIO_MIN_INTERVAL_MS
    audio?.play()
    expect(FakeAudioContext.instances[0].createOscillator).toHaveBeenCalledTimes(4)
  })

  it('resumes a suspended context before playing', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0)
    void audio?.resume()
    const context = FakeAudioContext.instances[0]
    context.state = 'suspended'
    audio?.play()
    expect(context.resume).toHaveBeenCalled()
  })

  it('closes the context on dispose', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0)
    audio?.play()
    const context = FakeAudioContext.instances[0]
    audio?.dispose()
    expect(context.close).toHaveBeenCalled()
  })
})
