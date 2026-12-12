// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createLiveFlowAudio,
  isLiveFlowAudioModelMuted,
  LIVE_FLOW_AUDIO_DEFAULT_VOLUME,
  LIVE_FLOW_AUDIO_MIN_INTERVAL_MS,
  LIVE_FLOW_AUDIO_STORAGE_KEY,
  readStoredLiveFlowAudioEnabled,
  readStoredLiveFlowAudioMutedModels,
  readStoredLiveFlowAudioVisibility,
  readStoredLiveFlowAudioVolume,
  shouldPlayLiveFlowAudio,
  storeLiveFlowAudioEnabled,
  storeLiveFlowAudioMutedModels,
  storeLiveFlowAudioVisibility,
  storeLiveFlowAudioVolume,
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

  it('round-trips volume, visibility, and muted models', () => {
    const storage = new Map<string, string>()
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
    }
    expect(readStoredLiveFlowAudioVolume(adapter)).toBe(LIVE_FLOW_AUDIO_DEFAULT_VOLUME)
    storeLiveFlowAudioVolume(adapter, 0.75)
    expect(readStoredLiveFlowAudioVolume(adapter)).toBe(0.75)
    expect(readStoredLiveFlowAudioVisibility(adapter)).toBe('always')
    storeLiveFlowAudioVisibility(adapter, 'hidden')
    expect(readStoredLiveFlowAudioVisibility(adapter)).toBe('hidden')
    expect(readStoredLiveFlowAudioMutedModels(adapter)).toEqual([])
    storeLiveFlowAudioMutedModels(adapter, ['gpt-5', 'claude'])
    expect(readStoredLiveFlowAudioMutedModels(adapter)).toEqual(['gpt-5', 'claude'])
  })

  it('matches muted models case-insensitively', () => {
    expect(isLiveFlowAudioModelMuted('gpt-5', ['GPT-5'])).toBe(true)
    expect(isLiveFlowAudioModelMuted('gpt-5', ['claude'])).toBe(false)
    expect(isLiveFlowAudioModelMuted(undefined, ['gpt-5'])).toBe(false)
  })

  it('respects the enabled flag, visibility mode, and mute list', () => {
    expect(shouldPlayLiveFlowAudio(false, 'always', [], 'gpt-5', 'visible')).toBe(false)
    expect(shouldPlayLiveFlowAudio(true, 'always', [], 'gpt-5', 'visible')).toBe(true)
    expect(shouldPlayLiveFlowAudio(true, 'hidden', [], 'gpt-5', 'visible')).toBe(false)
    expect(shouldPlayLiveFlowAudio(true, 'hidden', [], 'gpt-5', 'hidden')).toBe(true)
    expect(shouldPlayLiveFlowAudio(true, 'visible', [], 'gpt-5', 'hidden')).toBe(false)
    expect(shouldPlayLiveFlowAudio(true, 'visible', [], 'gpt-5', 'visible')).toBe(true)
    expect(shouldPlayLiveFlowAudio(true, 'always', ['gpt-5'], 'gpt-5', 'visible')).toBe(false)
    expect(shouldPlayLiveFlowAudio(true, 'always', ['claude'], 'gpt-5', 'visible')).toBe(true)
  })

  it('plays a lower, shorter failure tone', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0)
    audio?.playFailure()
    const context = FakeAudioContext.instances[0]
    const oscillators = context.createOscillator.mock.results.map((result) => result.value as FakeOscillatorNode)
    expect(oscillators).toHaveLength(2)
    expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(330, expect.any(Number))
    expect(oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(220, expect.any(Number))
  })

  it('plays both tones for the sample', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0)
    audio?.playSample()
    expect(FakeAudioContext.instances[0].createOscillator).toHaveBeenCalledTimes(4)
  })

  it('applies the configured volume to the gain peak', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0, 0.5)
    audio?.play()
    const context = FakeAudioContext.instances[0]
    const gain = context.createGain.mock.results[0].value as FakeGainNode
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.1, expect.any(Number))
  })

  it('updates the gain when the volume changes', () => {
    stubAudioContext()
    const audio = createLiveFlowAudio(() => 0, 0.5)
    audio?.setVolume(1)
    audio?.play()
    const context = FakeAudioContext.instances[0]
    const gain = context.createGain.mock.results[0].value as FakeGainNode
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.2, expect.any(Number))
  })
})
