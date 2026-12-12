// Optional "new request" ping for the Live Flow canvas. The sound is synthesized
// with the Web Audio API so the feature ships without a binary asset, and it is
// opt-in: the toggle is the user gesture that unlocks the AudioContext.

export const LIVE_FLOW_AUDIO_STORAGE_KEY = 'live-flow-audio-enabled'
export const LIVE_FLOW_AUDIO_MIN_INTERVAL_MS = 250

type AudioContextConstructor = typeof AudioContext

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null
  const candidate = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext
  return candidate ?? null
}

export function readStoredLiveFlowAudioEnabled(storage?: Pick<Storage, 'getItem'> | null): boolean {
  // On by default: only an explicit "false" turns the sound off.
  if (!storage) return true
  try {
    return storage.getItem(LIVE_FLOW_AUDIO_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function storeLiveFlowAudioEnabled(storage: Pick<Storage, 'setItem'> | null | undefined, enabled: boolean): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_FLOW_AUDIO_STORAGE_KEY, enabled ? 'true' : 'false')
  } catch {
    // Storage can be unavailable (private mode); the toggle still works for this session.
  }
}

export interface LiveFlowAudio {
  play(): void
  resume(): Promise<void>
  dispose(): void
}

export function createLiveFlowAudio(now: () => number = () => Date.now()): LiveFlowAudio | null {
  const AudioContextClass = resolveAudioContextConstructor()
  if (!AudioContextClass) return null

  let context: AudioContext | null = null
  let lastPlayedAt = Number.NEGATIVE_INFINITY

  const ensureContext = (): AudioContext | null => {
    if (context) return context
    try {
      context = new AudioContextClass()
    } catch {
      context = null
    }
    return context
  }

  const resume = async () => {
    const ctx = ensureContext()
    if (!ctx || ctx.state !== 'suspended') return
    try {
      await ctx.resume()
    } catch {
      // Autoplay policy can still refuse; the next user gesture retries.
    }
  }

  const play = () => {
    const ctx = ensureContext()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    const timestamp = now()
    if (timestamp - lastPlayedAt < LIVE_FLOW_AUDIO_MIN_INTERVAL_MS) return
    lastPlayedAt = timestamp
    try {
      const start = ctx.currentTime
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18)
      gain.connect(ctx.destination)
      // Two short sine tones make a soft "ping" instead of a harsh beep.
      for (const [frequency, offset] of [[880, 0], [1320, 0.04]] as const) {
        const oscillator = ctx.createOscillator()
        oscillator.type = 'sine'
        oscillator.frequency.setValueAtTime(frequency, start + offset)
        oscillator.connect(gain)
        oscillator.start(start + offset)
        oscillator.stop(start + offset + 0.18)
      }
    } catch {
      // Audio is best-effort; never break the live stream.
    }
  }

  const dispose = () => {
    if (!context) return
    try {
      void context.close()
    } catch {
      // ignore
    }
    context = null
  }

  return { play, resume, dispose }
}
