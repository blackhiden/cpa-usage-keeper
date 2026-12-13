// Notification sounds for Live Flow. The WebM files live next to this module so
// the whole notification-sound feature stays self-contained. Vite rewrites the
// imports to hashed asset URLs at build time.
import hidupJokowiUrl from './hidup-jokowi.webm'
import jokowiSayaAkanLawanUrl from './jokowi-saya-akan-lawan.webm'
import animeAhh from './anime-ahh.webm'

export type LiveFlowNotificationSound = 'anime-ahh' | 'hidup-jokowi' | 'jokowi-saya-akan-lawan' | 'synth'

export interface LiveFlowNotificationSoundOption {
  id: LiveFlowNotificationSound
  url?: string
}

export const LIVE_FLOW_NOTIFICATION_SOUNDS: readonly LiveFlowNotificationSoundOption[] = [
  { id: 'anime-ahh', url: animeAhh },
  { id: 'hidup-jokowi', url: hidupJokowiUrl },
  { id: 'jokowi-saya-akan-lawan', url: jokowiSayaAkanLawanUrl },
  { id: 'synth' },
]

export const LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND: LiveFlowNotificationSound = 'hidup-jokowi'

export function liveFlowNotificationSoundUrl(sound: LiveFlowNotificationSound): string | undefined {
  return LIVE_FLOW_NOTIFICATION_SOUNDS.find((option) => option.id === sound)?.url
}
