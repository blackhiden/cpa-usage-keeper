import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconButton } from '@/components/ui/IconButton'
import { IconMaximize, IconMinimize, IconSlidersHorizontal, IconVolume2, IconVolumeX } from '@/components/ui/icons'
import { liveFlowWebSocketURL } from '@/lib/api'
import { fetchLiveFlowModels } from '@/features/live-flow/api'
import { mergeLiveFlowModels } from '@/features/live-flow/merge'
import { LiveFlowPeriodSelect } from '@/features/live-flow/components/LiveFlowPeriodSelect'
import { previousComparablePeriod, readStoredLiveFlowPeriod, storeLiveFlowPeriod } from '@/features/live-flow/periods'
import { computeLiveFlowTrends } from '@/features/live-flow/trend'
import type { LiveFlowHistoricalModel, LiveFlowPeriod } from '@/features/live-flow/types'
import { FlowTopology, type Provider } from './FlowTopology'
import { appendLiveFlowEvent, applyLiveFlowEvent, deriveLiveFlowModels, formatLiveFlowTime, LIVE_FLOW_COMPLETED_TRAIL_DURATION_MS, LIVE_FLOW_PENDING_COLOR, parseLiveFlowEvent, parseLiveFlowRelayError, toLiveFlowTrail, type LiveFlowActiveRequests, type LiveFlowEvent, type LiveFlowRelayError, type LiveFlowTrail } from './liveFlow'
import {
  createLiveFlowAudio,
  readStoredLiveFlowAudioEnabled,
  readStoredLiveFlowAudioMutedModels,
  readStoredLiveFlowAudioNotification,
  readStoredLiveFlowAudioVisibility,
  readStoredLiveFlowAudioVolume,
  shouldPlayLiveFlowAudio,
  storeLiveFlowAudioEnabled,
  storeLiveFlowAudioMutedModels,
  storeLiveFlowAudioNotification,
  storeLiveFlowAudioVisibility,
  storeLiveFlowAudioVolume,
  type LiveFlowAudio,
  type LiveFlowAudioVisibility,
} from './liveFlowAudio'
import type { LiveFlowNotificationSound } from './notifications/audio'
import { LiveFlowAudioSettings } from './LiveFlowAudioSettings'
import styles from './LiveFlowPanel.module.scss'

type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'unavailable'

const reconnectDelayMs = 2_000

function connectionLabelKey(state: ConnectionState): string {
  return `usage_stats.live_flow_state_${state}`
}

function relayErrorMessageKey(code: string): string {
  return `usage_stats.live_flow_error_${code}`
}

export function LiveFlowPanel() {
  const { t, i18n } = useTranslation()
  const [events, setEvents] = useState<LiveFlowEvent[]>([])
  const [activeRequests, setActiveRequests] = useState<LiveFlowActiveRequests>({})
  const [trails, setTrails] = useState<Record<string, LiveFlowTrail>>({})
  const trailTimersRef = useRef<Record<string, number>>({})
  const canvasRef = useRef<HTMLDivElement>(null)
  const previousScrollbarGutterRef = useRef<{ value: string; priority: string } | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const fullscreenSupported = typeof document !== 'undefined'
    && typeof document.exitFullscreen === 'function'
    && typeof HTMLDivElement !== 'undefined'
    && typeof HTMLDivElement.prototype.requestFullscreen === 'function'
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting')
  const [relayError, setRelayError] = useState<LiveFlowRelayError | null>(null)
  const [retryGeneration, setRetryGeneration] = useState(0)
  const [period, setPeriod] = useState<LiveFlowPeriod>(() => readStoredLiveFlowPeriod(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [historicalModels, setHistoricalModels] = useState<LiveFlowHistoricalModel[]>([])
  const [previousHistoricalModels, setPreviousHistoricalModels] = useState<LiveFlowHistoricalModel[] | null>(null)
  const [historyStatus, setHistoryStatus] = useState<'ready' | 'error'>('ready')
  const [historyPeriodKey, setHistoryPeriodKey] = useState<string>('')
  // Set only after a request settles, so the effect never sets state synchronously.
  const [resolvedPeriod, setResolvedPeriod] = useState<LiveFlowPeriod | null>(null)
  const historyState: 'loading' | 'ready' | 'error' =
    resolvedPeriod !== period ? 'loading' : historyStatus === 'error' ? 'error' : 'ready'

  const [audioEnabled, setAudioEnabled] = useState(() => readStoredLiveFlowAudioEnabled(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [audioVolume, setAudioVolume] = useState(() => readStoredLiveFlowAudioVolume(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [audioVisibility, setAudioVisibility] = useState<LiveFlowAudioVisibility>(() => readStoredLiveFlowAudioVisibility(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [audioMutedModels, setAudioMutedModels] = useState<string[]>(() => readStoredLiveFlowAudioMutedModels(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [audioNotification, setAudioNotification] = useState<LiveFlowNotificationSound>(() => readStoredLiveFlowAudioNotification(
    typeof window === 'undefined' ? undefined : window.localStorage,
  ))
  const [audioSettingsOpen, setAudioSettingsOpen] = useState(false)
  const audioControlsRef = useRef<HTMLDivElement>(null)
  const audioEnabledRef = useRef(audioEnabled)
  const audioVolumeRef = useRef(audioVolume)
  const audioVisibilityRef = useRef(audioVisibility)
  const audioMutedModelsRef = useRef(audioMutedModels)
  const audioNotificationRef = useRef(audioNotification)
  const audioRef = useRef<LiveFlowAudio | null>(null)

  useEffect(() => {
    audioEnabledRef.current = audioEnabled
  }, [audioEnabled])

  useEffect(() => {
    audioVolumeRef.current = audioVolume
    audioRef.current?.setVolume(audioVolume)
  }, [audioVolume])

  useEffect(() => {
    audioVisibilityRef.current = audioVisibility
  }, [audioVisibility])

  useEffect(() => {
    audioMutedModelsRef.current = audioMutedModels
  }, [audioMutedModels])

  useEffect(() => {
    audioNotificationRef.current = audioNotification
    audioRef.current?.setNotificationSound(audioNotification)
  }, [audioNotification])

  useEffect(() => () => {
    audioRef.current?.dispose()
    audioRef.current = null
  }, [])

  // A reload can leave the AudioContext suspended until a user gesture; unlock
  // it on the first interaction when the preference is already on.
  useEffect(() => {
    if (!audioEnabled) return
    const unlock = () => {
      if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, audioVolumeRef.current, audioNotificationRef.current)
      void audioRef.current?.resume()
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [audioEnabled])

  useEffect(() => {
    if (!audioSettingsOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (audioControlsRef.current?.contains(event.target as Node)) return
      setAudioSettingsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [audioSettingsOpen])

  const closeAudioSettings = useCallback(() => setAudioSettingsOpen(false), [])

  const toggleAudio = () => {
    const next = !audioEnabled
    audioEnabledRef.current = next
    setAudioEnabled(next)
    storeLiveFlowAudioEnabled(typeof window === 'undefined' ? undefined : window.localStorage, next)
    if (next) {
      if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, audioVolumeRef.current, audioNotificationRef.current)
      void audioRef.current?.resume()
    }
  }

  const handleAudioVolumeChange = (next: number) => {
    audioVolumeRef.current = next
    setAudioVolume(next)
    storeLiveFlowAudioVolume(typeof window === 'undefined' ? undefined : window.localStorage, next)
    if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, next, audioNotificationRef.current)
    audioRef.current?.setVolume(next)
  }

  const handleAudioVisibilityChange = (next: LiveFlowAudioVisibility) => {
    audioVisibilityRef.current = next
    setAudioVisibility(next)
    storeLiveFlowAudioVisibility(typeof window === 'undefined' ? undefined : window.localStorage, next)
  }

  const handleAudioNotificationChange = (next: LiveFlowNotificationSound) => {
    audioNotificationRef.current = next
    setAudioNotification(next)
    storeLiveFlowAudioNotification(typeof window === 'undefined' ? undefined : window.localStorage, next)
    if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, audioVolumeRef.current, next)
    audioRef.current?.setNotificationSound(next)
  }

  const handleAddMutedModel = (model: string) => {
    const value = model.trim()
    if (!value) return
    if (audioMutedModels.some((entry) => entry.toLowerCase() === value.toLowerCase())) return
    const next = [...audioMutedModels, value]
    audioMutedModelsRef.current = next
    setAudioMutedModels(next)
    storeLiveFlowAudioMutedModels(typeof window === 'undefined' ? undefined : window.localStorage, next)
  }

  const handleRemoveMutedModel = (model: string) => {
    const next = audioMutedModels.filter((entry) => entry !== model)
    audioMutedModelsRef.current = next
    setAudioMutedModels(next)
    storeLiveFlowAudioMutedModels(typeof window === 'undefined' ? undefined : window.localStorage, next)
  }

  const handlePlaySample = () => {
    if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, audioVolumeRef.current, audioNotificationRef.current)
    audioRef.current?.playSample()
  }

  // Period history is fetched on demand; the live WebSocket keeps running so a
  // history failure never disables the canvas.
  useEffect(() => {
    const controller = new AbortController()
    let active = true

    const comparison = previousComparablePeriod(period)
    const load = async () => {
      try {
        const response = await fetchLiveFlowModels(period, controller.signal)
        if (!active) return
        setHistoricalModels(response.models)
        setHistoryPeriodKey(response.period_key)
        setHistoryStatus('ready')
        setResolvedPeriod(period)
      } catch {
        if (!active || controller.signal.aborted) return
        setHistoricalModels([])
        setHistoryStatus('error')
        setResolvedPeriod(period)
      }

      if (!comparison) {
        if (active) setPreviousHistoricalModels(null)
        return
      }
      try {
        const previous = await fetchLiveFlowModels(comparison, controller.signal)
        if (active) setPreviousHistoricalModels(previous.models)
      } catch {
        if (active) setPreviousHistoricalModels(null)
      }
    }

    void load()
    return () => {
      active = false
      controller.abort()
    }
  }, [period])

  const handlePeriodChange = (next: LiveFlowPeriod) => {
    setPeriod(next)
    storeLiveFlowPeriod(typeof window === 'undefined' ? undefined : window.localStorage, next)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !fullscreenSupported) return

    const restoreScrollbarGutter = () => {
      const previous = previousScrollbarGutterRef.current
      if (!previous) return
      if (previous.value) {
        document.documentElement.style.setProperty('scrollbar-gutter', previous.value, previous.priority)
      } else {
        document.documentElement.style.removeProperty('scrollbar-gutter')
      }
      previousScrollbarGutterRef.current = null
    }
    const syncFullscreenState = () => {
      const active = document.fullscreenElement === canvas
      setIsFullscreen(active)
      if (active) {
        if (!previousScrollbarGutterRef.current) {
          previousScrollbarGutterRef.current = {
            value: document.documentElement.style.getPropertyValue('scrollbar-gutter'),
            priority: document.documentElement.style.getPropertyPriority('scrollbar-gutter'),
          }
        }
        document.documentElement.style.setProperty('scrollbar-gutter', 'auto')
      } else {
        restoreScrollbarGutter()
      }
    }
    document.addEventListener('fullscreenchange', syncFullscreenState)

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState)
      restoreScrollbarGutter()
    }
  }, [fullscreenSupported])

  const toggleFullscreen = async () => {
    const canvas = canvasRef.current
    if (!canvas || !fullscreenSupported) return

    try {
      if (document.fullscreenElement === canvas) {
        await document.exitFullscreen()
      } else {
        await canvas.requestFullscreen()
      }
    } catch {
      setIsFullscreen(document.fullscreenElement === canvas)
    }
  }

  useEffect(() => {
    let active = true
    let socket: WebSocket | null = null
    let reconnectTimer: number | null = null
    let terminalRelayError = false
    let upstreamRelayError = false

    const connect = () => {
      if (!active) return
      terminalRelayError = false
      upstreamRelayError = false
      setConnectionState((state) => state === 'connected' ? 'reconnecting' : state)
      socket = new WebSocket(liveFlowWebSocketURL())
      socket.onopen = () => {
        if (!active) return
        setRelayError(null)
        setConnectionState('connected')
      }
      socket.onmessage = (message) => {
        try {
          const payload = JSON.parse(String(message.data))
          const error = parseLiveFlowRelayError(payload)
          if (error) {
            upstreamRelayError = true
            terminalRelayError = !error.retryable
            setRelayError(error)
            setConnectionState('unavailable')
            return
          }
          const event = parseLiveFlowEvent(payload)
          if (!event || !active) return
          const wantsSound = event.event === 'started' || (event.event === 'completed' && event.status >= 400)
          if (wantsSound && shouldPlayLiveFlowAudio(
            audioEnabledRef.current,
            audioVisibilityRef.current,
            audioMutedModelsRef.current,
            event.model,
          )) {
            if (!audioRef.current) audioRef.current = createLiveFlowAudio(undefined, audioVolumeRef.current, audioNotificationRef.current)
            if (event.event === 'started') {
              audioRef.current?.play()
            } else {
              audioRef.current?.playFailure()
            }
          }
          const trail = toLiveFlowTrail(event)
          setEvents((current) => appendLiveFlowEvent(current, event))
          setActiveRequests((current) => applyLiveFlowEvent(current, event))
          setTrails((current) => ({ ...current, [trail.id]: trail }))
          if (trailTimersRef.current[trail.id] !== undefined) {
            window.clearTimeout(trailTimersRef.current[trail.id])
            delete trailTimersRef.current[trail.id]
          }
          if (trail.state !== 'pending') {
            trailTimersRef.current[trail.id] = window.setTimeout(() => {
              setTrails((current) => current[trail.id]?.timestamp === trail.timestamp
                ? Object.fromEntries(Object.entries(current).filter(([id]) => id !== trail.id))
                : current)
              delete trailTimersRef.current[trail.id]
            }, LIVE_FLOW_COMPLETED_TRAIL_DURATION_MS)
          }
        } catch {
          // Ignore malformed upstream frames; the root stream is best-effort.
        }
      }
      socket.onerror = () => active && setConnectionState('unavailable')
      socket.onclose = () => {
        if (!active || terminalRelayError) return
        setConnectionState(upstreamRelayError ? 'unavailable' : 'reconnecting')
        reconnectTimer = window.setTimeout(connect, reconnectDelayMs)
      }
    }

    connect()
    return () => {
      active = false
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      Object.values(trailTimersRef.current).forEach((timer) => window.clearTimeout(timer))
      trailTimersRef.current = {}
      socket?.close()
    }
  }, [retryGeneration])

  const retry = () => setRetryGeneration((generation) => generation + 1)
  const unavailableMessage = relayError
    ? t(relayErrorMessageKey(relayError.code), { defaultValue: relayError.message })
    : t('usage_stats.live_flow_unavailable_description')

  const liveModels = useMemo(() => deriveLiveFlowModels(events, activeRequests), [events, activeRequests])
  const mergedModels = useMemo(
    () => mergeLiveFlowModels(historicalModels, liveModels),
    [historicalModels, liveModels],
  )
  const trends = useMemo(
    () => computeLiveFlowTrends(historicalModels, previousHistoricalModels),
    [historicalModels, previousHistoricalModels],
  )
  const providers = useMemo<Provider[]>(() => mergedModels.map((model, index) => ({
    id: model.id,
    name: model.name,
    requestCount: model.requestCount,
    activeRequests: model.activeRequests,
    failures: model.failures,
    latestStatus: model.latestStatus,
    latestLatencyMs: model.latestLatencyMs,
    currentApiKeyName: model.currentApiKeyName,
    lastApiKeyName: model.lastApiKeyName,
    isActive: model.activeRequests > 0,
    color: model.activeRequests > 0
      ? LIVE_FLOW_PENDING_COLOR
      : model.latestStatus >= 400
        ? 'var(--error-color)'
        : index % 2 === 0 ? 'var(--success-color)' : 'var(--primary-active)',
  })), [mergedModels])

  const latestEvent = events.at(-1)
  const activeRequestCount = Object.keys(activeRequests).length

  return (
    <section className={styles.panel} aria-labelledby="live-flow-title" data-live-flow-panel>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{t('usage_stats.live_flow_eyebrow')}</p>
          <h2 id="live-flow-title" className={styles.title}>{t('usage_stats.live_flow_title')}</h2>
          <p className={styles.subtitle}>{t('usage_stats.live_flow_subtitle')}</p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.audioControls} ref={audioControlsRef}>
            <IconButton
              className={styles.audioButton}
              size="sm"
              ariaLabel={t(audioEnabled ? 'usage_stats.live_flow_audio_disable' : 'usage_stats.live_flow_audio_enable')}
              title={t(audioEnabled ? 'usage_stats.live_flow_audio_disable' : 'usage_stats.live_flow_audio_enable')}
              aria-pressed={audioEnabled}
              data-live-flow-audio
              onClick={toggleAudio}
            >
              {audioEnabled ? <IconVolume2 size={16} /> : <IconVolumeX size={16} />}
            </IconButton>
            <IconButton
              className={styles.audioButton}
              size="sm"
              ariaLabel={t('usage_stats.live_flow_audio_settings')}
              title={t('usage_stats.live_flow_audio_settings')}
              aria-expanded={audioSettingsOpen}
              data-live-flow-audio-settings
              onClick={() => setAudioSettingsOpen((open) => !open)}
            >
              <IconSlidersHorizontal size={16} />
            </IconButton>
            {audioSettingsOpen && (
              <LiveFlowAudioSettings
                volume={audioVolume}
                visibility={audioVisibility}
                notification={audioNotification}
                mutedModels={audioMutedModels}
                onVolumeChange={handleAudioVolumeChange}
                onVisibilityChange={handleAudioVisibilityChange}
                onNotificationChange={handleAudioNotificationChange}
                onAddMutedModel={handleAddMutedModel}
                onRemoveMutedModel={handleRemoveMutedModel}
                onPlaySample={handlePlaySample}
                onClose={closeAudioSettings}
              />
            )}
          </div>
          <LiveFlowPeriodSelect period={period} onPeriodChange={handlePeriodChange} />
          <div className={styles.status} data-state={connectionState} aria-live="polite">
            <span className={styles.statusDot} aria-hidden="true" />
            {t(connectionLabelKey(connectionState))}
          </div>
        </div>
      </header>

      <div ref={canvasRef} className={styles.canvas}>
        <IconButton
          className={styles.fullscreenButton}
          size="lg"
          ariaLabel={t(isFullscreen ? 'usage_stats.live_flow_exit_fullscreen' : 'usage_stats.live_flow_enter_fullscreen')}
          title={t(isFullscreen ? 'usage_stats.live_flow_exit_fullscreen' : 'usage_stats.live_flow_enter_fullscreen')}
          aria-pressed={isFullscreen}
          disabled={!fullscreenSupported}
          data-live-flow-fullscreen
          onClick={() => void toggleFullscreen()}
        >
          {isFullscreen ? <IconMinimize size={18} /> : <IconMaximize size={18} />}
        </IconButton>
        <FlowTopology providers={providers} trails={trails} />
        {providers.length === 0 && (
          <div className={styles.emptyState} role="status">
            <strong>{relayError || connectionState === 'unavailable' ? t('usage_stats.live_flow_unavailable_title') : t('usage_stats.live_flow_waiting_title')}</strong>
            <span>{relayError || connectionState === 'unavailable' ? unavailableMessage : t('usage_stats.live_flow_waiting_description')}</span>
            {(relayError || connectionState === 'unavailable') && <button type="button" data-live-flow-retry className={styles.retryButton} onClick={retry}>{t('usage_stats.live_flow_retry')}</button>}
          </div>
        )}
      </div>

      <div className={styles.historySummary} data-live-flow-history={historyState} data-history-period={period}>
        <span data-history-models>{t('usage_stats.live_flow_models_count', { count: trends.totalCurrent > 0 ? mergedModels.length : 0 })}</span>
        <span data-history-requests>{t('usage_stats.live_flow_period_requests', { count: trends.totalCurrent })}</span>
        {historyPeriodKey && <span data-history-period-key>{historyPeriodKey}</span>}
        {trends.deltaPercent === null
          ? <span data-history-trend="unavailable">{t('usage_stats.live_flow_trend_unavailable')}</span>
          : trends.deltaPercent === 0
            ? <span data-history-trend="flat">{t('usage_stats.live_flow_trend_flat')}</span>
            : <span data-history-trend={trends.deltaPercent > 0 ? 'up' : 'down'}>
              {t(trends.deltaPercent > 0 ? 'usage_stats.live_flow_trend_up' : 'usage_stats.live_flow_trend_down', {
                value: `${Math.abs(trends.deltaPercent).toFixed(1)}%`,
              })}
            </span>}
        {historyState === 'loading' && <span role="status">{t('usage_stats.live_flow_history_loading')}</span>}
        {historyState === 'error' && <span role="alert">{t('usage_stats.live_flow_history_error')}</span>}
        {historyState === 'ready' && mergedModels.length === 0 && <span>{t('usage_stats.live_flow_history_empty')}</span>}
      </div>

      <div className={styles.footer}>
        <div className={styles.summary}>
          <span>{t('usage_stats.live_flow_events', { count: events.filter((event) => event.event === 'completed').length })}</span>
          <span>{t('usage_stats.live_flow_inflight', { count: activeRequestCount })}</span>
          {latestEvent && <span>{t('usage_stats.live_flow_latest', { value: formatLiveFlowTime(latestEvent.ts, i18n.language) })}</span>}
        </div>
        <div className={styles.feed} aria-label={t('usage_stats.live_flow_recent_events')}>
          {events.slice(-6).reverse().map((event) => (
            <div key={`${event.id}-${event.event}-${event.ts}`} className={styles.feedItem} data-phase={event.event} data-failed={event.event === 'completed' && event.status >= 400}>
              <time dateTime={new Date(event.ts).toISOString()}>{formatLiveFlowTime(event.ts, i18n.language)}</time>
              <span className={styles.feedModel}>{event.model || t('usage_stats.live_flow_unresolved_model')}</span>
              <span>{event.event === 'started' ? t('usage_stats.live_flow_started') : `${event.method} · ${event.status}`}</span>
              <span>{event.event === 'started' ? t('usage_stats.live_flow_pending') : `${event.latency_ms}ms`}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
