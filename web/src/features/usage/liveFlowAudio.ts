// Optional "new request" notification for the Live Flow canvas. The default
// notification is a bundled WebM sound; a synthesized Web Audio ping remains
// available as an option. The feature is on by default: only an explicit
// "false" turns it off.
import {
  LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND,
  liveFlowNotificationSoundUrl,
  type LiveFlowNotificationSound,
} from './notifications/audio'

export const LIVE_FLOW_AUDIO_STORAGE_KEY = 'live-flow-audio-enabled'
export const LIVE_FLOW_AUDIO_VOLUME_STORAGE_KEY = 'live-flow-audio-volume'
export const LIVE_FLOW_AUDIO_VISIBILITY_STORAGE_KEY = 'live-flow-audio-visibility'
export const LIVE_FLOW_AUDIO_MUTED_MODELS_STORAGE_KEY = 'live-flow-audio-muted-models'
export const LIVE_FLOW_AUDIO_NOTIFICATION_STORAGE_KEY = 'live-flow-audio-notification'
export const LIVE_FLOW_AUDIO_MIN_INTERVAL_MS = 250
export const LIVE_FLOW_AUDIO_DEFAULT_VOLUME = 1
export const LIVE_FLOW_AUDIO_MAX_GAIN = 0.2

export type LiveFlowAudioVisibility = 'always' | 'hidden' | 'visible'

type AudioContextConstructor = typeof AudioContext
type LiveFlowTone = 'success' | 'failure'

const toneSpecs: Record<LiveFlowTone, { duration: number; tones: ReadonlyArray<readonly [number, number]> }> = {
  // Incoming request: a bright two-tone "ping".
  success: { duration: 0.18, tones: [[880, 0], [1320, 0.04]] },
  // Failure: a lower, shorter two-tone "thud".
  failure: { duration: 0.12, tones: [[330, 0], [220, 0.03]] },
}

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null
  const candidate = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext
  return candidate ?? null
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return LIVE_FLOW_AUDIO_DEFAULT_VOLUME
  return Math.min(1, Math.max(0, value))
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

export function readStoredLiveFlowAudioVolume(storage?: Pick<Storage, 'getItem'> | null): number {
  if (!storage) return LIVE_FLOW_AUDIO_DEFAULT_VOLUME
  try {
    const raw = storage.getItem(LIVE_FLOW_AUDIO_VOLUME_STORAGE_KEY)
    if (raw === null) return LIVE_FLOW_AUDIO_DEFAULT_VOLUME
    return clampVolume(Number(raw))
  } catch {
    return LIVE_FLOW_AUDIO_DEFAULT_VOLUME
  }
}

export function storeLiveFlowAudioVolume(storage: Pick<Storage, 'setItem'> | null | undefined, volume: number): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_FLOW_AUDIO_VOLUME_STORAGE_KEY, String(clampVolume(volume)))
  } catch {
    // ignore
  }
}

export function readStoredLiveFlowAudioVisibility(storage?: Pick<Storage, 'getItem'> | null): LiveFlowAudioVisibility {
  if (!storage) return 'always'
  try {
    const raw = storage.getItem(LIVE_FLOW_AUDIO_VISIBILITY_STORAGE_KEY)
    return raw === 'hidden' || raw === 'visible' ? raw : 'always'
  } catch {
    return 'always'
  }
}

export function storeLiveFlowAudioVisibility(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  visibility: LiveFlowAudioVisibility,
): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_FLOW_AUDIO_VISIBILITY_STORAGE_KEY, visibility)
  } catch {
    // ignore
  }
}

export function readStoredLiveFlowAudioNotification(
  storage?: Pick<Storage, 'getItem'> | null,
): LiveFlowNotificationSound {
  if (!storage) return LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND
  try {
    const raw = storage.getItem(LIVE_FLOW_AUDIO_NOTIFICATION_STORAGE_KEY)
    if (raw === 'anime-ahh' || raw === 'hidup-jokowi' || raw === 'jokowi-saya-akan-lawan' || raw === 'synth') return raw
    return LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND
  } catch {
    return LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND
  }
}

export function storeLiveFlowAudioNotification(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  sound: LiveFlowNotificationSound,
): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_FLOW_AUDIO_NOTIFICATION_STORAGE_KEY, sound)
  } catch {
    // ignore
  }
}

export function readStoredLiveFlowAudioMutedModels(storage?: Pick<Storage, 'getItem'> | null): string[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(LIVE_FLOW_AUDIO_MUTED_MODELS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
  } catch {
    return []
  }
}

export function storeLiveFlowAudioMutedModels(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  models: readonly string[],
): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_FLOW_AUDIO_MUTED_MODELS_STORAGE_KEY, JSON.stringify(models))
  } catch {
    // ignore
  }
}

export function isLiveFlowAudioModelMuted(model: string | undefined, mutedModels: readonly string[]): boolean {
  const name = model?.trim().toLowerCase()
  if (!name) return false
  return mutedModels.some((entry) => entry.trim().toLowerCase() === name)
}

export function shouldPlayLiveFlowAudio(
  enabled: boolean,
  visibility: LiveFlowAudioVisibility,
  mutedModels: readonly string[],
  model: string | undefined,
  visibilityState: DocumentVisibilityState = typeof document === 'undefined' ? 'visible' : document.visibilityState,
): boolean {
  if (!enabled) return false
  if (isLiveFlowAudioModelMuted(model, mutedModels)) return false
  if (visibility === 'hidden' && visibilityState !== 'hidden') return false
  if (visibility === 'visible' && visibilityState !== 'visible') return false
  return true
}

export interface LiveFlowAudio {
  play(): void
  playFailure(): void
  playSample(): void
  resume(): Promise<void>
  setVolume(volume: number): void
  setNotificationSound(sound: LiveFlowNotificationSound): void
  dispose(): void
}

export function createLiveFlowAudio(
  now: () => number = () => Date.now(),
  initialVolume = LIVE_FLOW_AUDIO_DEFAULT_VOLUME,
  initialNotification: LiveFlowNotificationSound = LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND,
): LiveFlowAudio | null {
  const AudioContextClass = resolveAudioContextConstructor()
  if (!AudioContextClass) return null

  let context: AudioContext | null = null
  let lastPlayedAt = Number.NEGATIVE_INFINITY
  let volume = clampVolume(initialVolume)
  let notificationSound = initialNotification
  let audioElement: HTMLAudioElement | null = null
  let audioElementUrl = ''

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

  const playTone = (ctx: AudioContext, kind: LiveFlowTone, start: number) => {
    const spec = toneSpecs[kind]
    const peak = Math.max(0.0001, volume * LIVE_FLOW_AUDIO_MAX_GAIN)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + spec.duration)
    gain.connect(ctx.destination)
    for (const [frequency, offset] of spec.tones) {
      const oscillator = ctx.createOscillator()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, start + offset)
      oscillator.connect(gain)
      oscillator.start(start + offset)
      oscillator.stop(start + offset + spec.duration)
    }
  }

  const playKind = (kind: LiveFlowTone) => {
    const ctx = ensureContext()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    try {
      playTone(ctx, kind, ctx.currentTime)
    } catch {
      // Audio is best-effort; never break the live stream.
    }
  }

  const playFile = (url: string) => {
    try {
      if (!audioElement || audioElementUrl !== url) {
        audioElement?.pause()
        audioElement = new Audio(url)
        audioElement.preload = 'auto'
        audioElementUrl = url
      }
      audioElement.volume = volume
      audioElement.currentTime = 0
      void audioElement.play().catch(() => playKind('success'))
    } catch {
      playKind('success')
    }
  }

  const play = () => {
    const timestamp = now()
    if (timestamp - lastPlayedAt < LIVE_FLOW_AUDIO_MIN_INTERVAL_MS) return
    lastPlayedAt = timestamp
    if (notificationSound === 'synth') {
      playKind('success')
      return
    }
    const url = liveFlowNotificationSoundUrl(notificationSound)
    if (url) playFile(url)
    else playKind('success')
  }

  const playFailure = () => {
    const timestamp = now()
    if (timestamp - lastPlayedAt < LIVE_FLOW_AUDIO_MIN_INTERVAL_MS) return
    lastPlayedAt = timestamp
    playKind('failure')
  }

  const playSample = () => {
    if (notificationSound === 'synth') {
      playKind('success')
    } else {
      const url = liveFlowNotificationSoundUrl(notificationSound)
      if (url) playFile(url)
      else playKind('success')
    }
    setTimeout(() => playKind('failure'), 350)
  }

  const setVolume = (next: number) => {
    volume = clampVolume(next)
  }

  const setNotificationSound = (next: LiveFlowNotificationSound) => {
    notificationSound = next
  }

  const dispose = () => {
    if (audioElement) {
      try {
        audioElement.pause()
      } catch {
        // ignore
      }
      audioElement = null
      audioElementUrl = ''
    }
    if (!context) return
    try {
      void context.close()
    } catch {
      // ignore
    }
    context = null
  }

  return {
    play,
    playFailure,
    playSample,
    resume,
    setVolume,
    setNotificationSound,
    dispose,
  }
}
