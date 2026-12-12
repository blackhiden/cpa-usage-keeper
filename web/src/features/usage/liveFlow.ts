export type LiveFlowEventPhase = 'started' | 'completed'

export interface LiveFlowEvent {
  id: string
  ts: number
  event: LiveFlowEventPhase
  method: string
  path: string
  model?: string
  /** Display name of the client API key; the raw key is never sent. */
  api_key_name?: string
  status: number
  latency_ms: number
}

export interface LiveFlowModel {
  id: string
  name: string
  requestCount: number
  activeRequests: number
  failures: number
  latestStatus: number
  latestLatencyMs: number
  lastSeenAt: number
  /** API key name of an in-flight request for this model. */
  currentApiKeyName?: string
  /** API key name of the newest completed request for this model. */
  lastApiKeyName?: string
}

export type LiveFlowTrailState = 'pending' | 'success' | 'failure'

export interface LiveFlowTrail {
  id: string
  modelID: string
  state: LiveFlowTrailState
  status: number
  timestamp: number
}

export type LiveFlowActiveRequests = Record<string, string>

const maxLiveFlowEvents = 80
export const LIVE_FLOW_COMPLETED_TRAIL_DURATION_MS = 25_000
export const LIVE_FLOW_PENDING_COLOR = 'var(--live-flow-pending-color)'

export interface LiveFlowRelayError {
  kind: 'keeper_live_flow_error'
  code: string
  message: string
  retryable: boolean
}

export function parseLiveFlowRelayError(payload: unknown): LiveFlowRelayError | null {
  if (!payload || typeof payload !== 'object') return null
  const value = payload as Partial<LiveFlowRelayError>
  if (
    value.kind !== 'keeper_live_flow_error'
    || typeof value.code !== 'string'
    || typeof value.message !== 'string'
    || typeof value.retryable !== 'boolean'
  ) {
    return null
  }
  return value as LiveFlowRelayError
}

export function parseLiveFlowEvent(payload: unknown): LiveFlowEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const value = payload as Partial<LiveFlowEvent>
  const phase = value.event ?? 'completed'
  if (
    typeof value.id !== 'string'
    || typeof value.ts !== 'number'
    || (phase !== 'started' && phase !== 'completed')
    || typeof value.method !== 'string'
    || typeof value.path !== 'string'
    || typeof value.status !== 'number'
    || typeof value.latency_ms !== 'number'
  ) {
    return null
  }
  return {
    id: value.id,
    ts: value.ts,
    event: phase,
    method: value.method,
    path: value.path,
    model: typeof value.model === 'string' ? value.model : undefined,
    api_key_name: typeof value.api_key_name === 'string' ? value.api_key_name : undefined,
    status: value.status,
    latency_ms: value.latency_ms,
  }
}

export function appendLiveFlowEvent(events: readonly LiveFlowEvent[], event: LiveFlowEvent): LiveFlowEvent[] {
  return [...events, event].slice(-maxLiveFlowEvents)
}

export function liveFlowModelID(event: Pick<LiveFlowEvent, 'model'>): string {
  return event.model?.trim() || 'unresolved'
}

export function applyLiveFlowEvent(activeRequests: LiveFlowActiveRequests, event: LiveFlowEvent): LiveFlowActiveRequests {
  if (event.event === 'started') {
    return { ...activeRequests, [event.id]: liveFlowModelID(event) }
  }
  if (!(event.id in activeRequests)) return activeRequests
  const next = { ...activeRequests }
  delete next[event.id]
  return next
}

export function toLiveFlowTrail(event: LiveFlowEvent): LiveFlowTrail {
  return {
    id: event.id,
    modelID: liveFlowModelID(event),
    state: event.event === 'started'
      ? 'pending'
      : event.status >= 400 ? 'failure' : 'success',
    status: event.status,
    timestamp: event.ts,
  }
}

export function deriveLiveFlowModels(events: readonly LiveFlowEvent[], activeRequests: LiveFlowActiveRequests = {}): LiveFlowModel[] {
  const models = new Map<string, LiveFlowModel>()
  // Started events carry the API key name of the in-flight request; keep it
  // keyed by request id so the active-request pass can attach it to the model.
  const requestKeyNames = new Map<string, string>()
  for (const event of events) {
    if (event.event === 'started' && event.api_key_name) {
      requestKeyNames.set(event.id, event.api_key_name)
    }
  }
  for (const event of events) {
    if (event.event !== 'completed') continue
    const id = liveFlowModelID(event)
    const current = models.get(id)
    models.set(id, {
      id,
      name: id === 'unresolved' ? 'Unresolved model' : id,
      requestCount: (current?.requestCount ?? 0) + 1,
      activeRequests: 0,
      failures: (current?.failures ?? 0) + (event.status >= 400 ? 1 : 0),
      latestStatus: event.status,
      latestLatencyMs: event.latency_ms,
      lastSeenAt: event.ts,
      lastApiKeyName: event.api_key_name ?? current?.lastApiKeyName,
      currentApiKeyName: current?.currentApiKeyName,
    })
  }
  for (const [requestID, modelID] of Object.entries(activeRequests)) {
    const current = models.get(modelID)
    models.set(modelID, {
      id: modelID,
      name: modelID === 'unresolved' ? 'Unresolved model' : modelID,
      requestCount: current?.requestCount ?? 0,
      activeRequests: (current?.activeRequests ?? 0) + 1,
      failures: current?.failures ?? 0,
      latestStatus: current?.latestStatus ?? 0,
      latestLatencyMs: current?.latestLatencyMs ?? 0,
      lastSeenAt: current?.lastSeenAt ?? 0,
      lastApiKeyName: current?.lastApiKeyName,
      currentApiKeyName: requestKeyNames.get(requestID) ?? current?.currentApiKeyName,
    })
  }
  return [...models.values()].sort((left, right) => right.lastSeenAt - left.lastSeenAt || right.activeRequests - left.activeRequests)
}

export function formatLiveFlowTime(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(timestamp))
}
