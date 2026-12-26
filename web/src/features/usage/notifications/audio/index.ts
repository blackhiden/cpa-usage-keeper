// Notification sounds for Live Flow. The WebM files live next to this module so
// the whole notification-sound feature stays self-contained. Vite rewrites the
// imports to hashed asset URLs at build time.
import akhUrl from './akh.webm'
import amongUsRoleRevealSoundUrl from './among-us-role-reveal-sound.webm'
import animeAhhUrl from './anime-ahh.webm'
import animeWowSoundEffectUrl from './anime-wow-sound-effect.webm'
import dryFartUrl from './dry-fart.webm'
import faaahUrl from './faaah.webm'
import gilaKamuUrl from './gila-kamu.webm'
import hahApa5RibuUrl from './hah-apa-5-ribu.webm'
import hidupJokowiUrl from './hidup-jokowi.webm'
import jawaJawaJawaUrl from './jawa-jawa-jawa.webm'
import jokowiSayaAkanLawanUrl from './jokowi-saya-akan-lawan.webm'
import jokowiSayaMasihSanggup2Url from './jokowi-saya-masih-sanggup-2.webm'
import lhoYaBolehWongDitawarinUrl from './lho-ya-boleh-wong-ditawarin.webm'
import patrickPembohongKauPembohongUrl from './patrick-pembohong-kau-pembohong.webm'
import rizzSoundEffectUrl from './rizz-sound-effect.webm'
import spongebobFailUrl from './spongebob-fail.webm'
import tamatlahSudahUrl from './tamatlah-sudah.webm'
import vineBoomUrl from './vine-boom.webm'

const bundledSoundFiles = [
  { id: 'akh', url: akhUrl },
  { id: 'among-us-role-reveal-sound', url: amongUsRoleRevealSoundUrl },
  { id: 'anime-ahh', url: animeAhhUrl },
  { id: 'anime-wow-sound-effect', url: animeWowSoundEffectUrl },
  { id: 'dry-fart', url: dryFartUrl },
  { id: 'faaah', url: faaahUrl },
  { id: 'gila-kamu', url: gilaKamuUrl },
  { id: 'hah-apa-5-ribu', url: hahApa5RibuUrl },
  { id: 'hidup-jokowi', url: hidupJokowiUrl },
  { id: 'jawa-jawa-jawa', url: jawaJawaJawaUrl },
  { id: 'jokowi-saya-akan-lawan', url: jokowiSayaAkanLawanUrl },
  { id: 'jokowi-saya-masih-sanggup-2', url: jokowiSayaMasihSanggup2Url },
  { id: 'lho-ya-boleh-wong-ditawarin', url: lhoYaBolehWongDitawarinUrl },
  { id: 'patrick-pembohong-kau-pembohong', url: patrickPembohongKauPembohongUrl },
  { id: 'rizz-sound-effect', url: rizzSoundEffectUrl },
  { id: 'spongebob-fail', url: spongebobFailUrl },
  { id: 'tamatlah-sudah', url: tamatlahSudahUrl },
  { id: 'vine-boom', url: vineBoomUrl },
] as const

export type LiveFlowNotificationSound = (typeof bundledSoundFiles)[number]['id'] | 'synth'

export interface LiveFlowNotificationSoundOption {
  id: LiveFlowNotificationSound
  url?: string
}

export const LIVE_FLOW_NOTIFICATION_SOUNDS: readonly LiveFlowNotificationSoundOption[] = [
  ...bundledSoundFiles,
  { id: 'synth' },
]

export const LIVE_FLOW_DEFAULT_NOTIFICATION_SOUND: LiveFlowNotificationSound = 'hidup-jokowi'

export function liveFlowNotificationSoundUrl(sound: LiveFlowNotificationSound): string | undefined {
  return LIVE_FLOW_NOTIFICATION_SOUNDS.find((option) => option.id === sound)?.url
}

export function isLiveFlowNotificationSound(value: string): value is LiveFlowNotificationSound {
  return LIVE_FLOW_NOTIFICATION_SOUNDS.some((option) => option.id === value)
}
