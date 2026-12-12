import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LiveFlowAudioVisibility } from './liveFlowAudio'
import { LIVE_FLOW_NOTIFICATION_SOUNDS, type LiveFlowNotificationSound } from './notifications/audio'
import styles from './LiveFlowAudioSettings.module.scss'

interface LiveFlowAudioSettingsProps {
  volume: number
  visibility: LiveFlowAudioVisibility
  notification: LiveFlowNotificationSound
  mutedModels: string[]
  onVolumeChange: (volume: number) => void
  onVisibilityChange: (visibility: LiveFlowAudioVisibility) => void
  onNotificationChange: (sound: LiveFlowNotificationSound) => void
  onAddMutedModel: (model: string) => void
  onRemoveMutedModel: (model: string) => void
  onPlaySample: () => void
  onClose: () => void
}

const visibilityOptions: LiveFlowAudioVisibility[] = ['always', 'hidden', 'visible']

export function LiveFlowAudioSettings({
  volume,
  visibility,
  notification,
  mutedModels,
  onVolumeChange,
  onVisibilityChange,
  onNotificationChange,
  onAddMutedModel,
  onRemoveMutedModel,
  onPlaySample,
  onClose,
}: LiveFlowAudioSettingsProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const addMutedModel = () => {
    const value = draft.trim()
    if (!value) return
    onAddMutedModel(value)
    setDraft('')
  }

  return (
    <div className={styles.popover} role="dialog" aria-label={t('usage_stats.live_flow_audio_settings')}>
      <div className={styles.row}>
        <label className={styles.label} htmlFor="live-flow-audio-volume">{t('usage_stats.live_flow_audio_volume')}</label>
        <input
          id="live-flow-audio-volume"
          className={styles.range}
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(volume * 100)}
          onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
        />
        <span className={styles.value}>{Math.round(volume * 100)}%</span>
      </div>

      <div className={styles.row}>
        <label className={styles.label} htmlFor="live-flow-audio-notification">{t('usage_stats.live_flow_audio_notification')}</label>
        <select
          id="live-flow-audio-notification"
          className={styles.select}
          value={notification}
          onChange={(event) => onNotificationChange(event.target.value as LiveFlowNotificationSound)}
        >
          {LIVE_FLOW_NOTIFICATION_SOUNDS.map((option) => (
            <option key={option.id} value={option.id}>
              {t(`usage_stats.live_flow_audio_notification_${option.id.replace(/-/g, '_')}`)}
            </option>
          ))}
        </select>
      </div>

      <fieldset className={styles.fieldset}>
        <legend className={styles.label}>{t('usage_stats.live_flow_audio_visibility')}</legend>
        {visibilityOptions.map((option) => (
          <label key={option} className={styles.radio}>
            <input
              type="radio"
              name="live-flow-audio-visibility"
              checked={visibility === option}
              onChange={() => onVisibilityChange(option)}
            />
            <span>{t(`usage_stats.live_flow_audio_visibility_${option}`)}</span>
          </label>
        ))}
      </fieldset>

      <div className={styles.muteRow}>
        <input
          className={styles.input}
          type="text"
          autoComplete="off"
          placeholder={t('usage_stats.live_flow_audio_mute_placeholder')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              addMutedModel()
            }
          }}
        />
        <button type="button" className={styles.button} disabled={!draft.trim()} onClick={addMutedModel}>
          {t('usage_stats.live_flow_audio_mute_add')}
        </button>
      </div>
      {mutedModels.length > 0 ? (
        <ul className={styles.mutedList}>
          {mutedModels.map((model) => (
            <li key={model} className={styles.mutedItem}>
              <span className={styles.mutedName}>{model}</span>
              <button type="button" className={styles.button} onClick={() => onRemoveMutedModel(model)}>
                {t('usage_stats.live_flow_audio_mute_remove')}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.hint}>{t('usage_stats.live_flow_audio_mute_empty')}</p>
      )}

      <button type="button" className={styles.sampleButton} onClick={onPlaySample}>
        {t('usage_stats.live_flow_audio_play_sample')}
      </button>
    </div>
  )
}
