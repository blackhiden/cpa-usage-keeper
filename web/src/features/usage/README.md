# Live Flow

`LiveFlowPanel` is shared by the administrator view at `/live-flow` and the
API-key viewer view at `/key-live-flow` in the Keeper dashboard. It renders the
flow canvas before events arrive, then updates nodes from the root CLIProxyAPI
Live Flow WebSocket stream.

## Data path

```text
Browser
  └─ authenticated Keeper WebSocket: /api/v1/live-flow/ws
       └─ Keeper server-side CPA connection: /live-flow/ws
            └─ root CPA Live Flow hub
```

Keeper relays only the root event contract:

```ts
interface LiveFlowEvent {
  id: string
  ts: number
  event: 'started' | 'completed'
  method: string
  path: string
  model?: string
  status: number
  latency_ms: number
}
```

The stream deliberately excludes prompts, request bodies, headers, and
credentials. `CPA_MANAGEMENT_KEY` and `CPA_LIVE_FLOW_API_KEY` remain server-side.
`model` is the requested/routed model ID as CPA received it (for example,
`kr/claude-sonnet-4.5`); Keeper preserves it verbatim instead of substituting
an unrelated registry default.

Root CPA publishes only generation traffic to this stream: `/chat/completions`
requests are included, while other HTTP routes and WebSocket turns must carry a
prompt-bearing `prompt`, `messages`, `input`, or `contents` field in the bounded
leading JSON prefix. A large request may make that prefix incomplete JSON; CPA
still classifies the visible field and replays the complete body unchanged to its
handler. Authentication, token refresh, management, and model-less background
operations are excluded before they reach Keeper.

## Root prerequisites

- Root CLIProxyAPI must have `cpa-fork-liveflow-enabled: true` **at startup**.
  The root route and hub are not created by configuration hot reload, so restart
  root CPA after enabling or changing this setting.
- If root CPA also enables `ws-auth: true`, configure Keeper's optional
  `CPA_LIVE_FLOW_API_KEY` with a root CPA client API key accepted by that
  WebSocket authentication layer.

## Access

Live Flow is available to administrators at `/live-flow` and to authenticated
API-key viewers at `/key-live-flow`. The viewer page explains that the stream is
global and not scoped to one client API key. CPAMC embeds do not expose this
view.

## UI behavior

- The canvas is mounted on both `/live-flow` and `/key-live-flow` before events arrive.
- Root CPA emits `started` immediately before execution and `completed` after the
  response. The canvas therefore shows long-running requests as in flight,
  rather than waiting for completion.
- A pending request owns an animated amber/yellow dotted trail on its route.
  Live Flow uses its own yellow token rather than the dashboard's generic
  warning token, which is red in the Keeper theme.
  Its matching completion turns that same trail green on success or red on
  failure and keeps the result visible for 25 seconds before fading out.
  Multiple requests to one model retain independent trails.
- It shows a specific waiting state before the first event.
- It reconnects after a root stream interruption and shows an unavailable state
  when the relay cannot connect. Relay failures send a safe control frame that
  distinguishes root unreachability, missing root Live Flow, and websocket-auth rejection.
- It keeps at most 80 recent metadata events in browser memory.
- The diagram starts at a fitted maximum zoom of `0.7`, approximately two
  React Flow zoom-out steps below the default viewport.
- The diagram uses the existing `@xyflow/react` topology components with nodes
  derived from observed model names.
- A fullscreen control is shared by the administrator and API-key viewer routes.
  It expands only the diagram viewport, keeps the exit control inside the
  fullscreen surface, and tracks browser-driven exits such as Escape. The root
  scrollbar gutter is released only while fullscreen is active so the canvas
  reaches the viewport edge. The period, connection status, history summary, and
  event feed remain in the page.
- **Model blocks are named by alias.** When `model_alias` is present it is the
  block name; otherwise the real model name is used. Because several prefixed
  real names can share one alias, the history endpoint groups by
  `COALESCE(NULLIF(TRIM(model_alias), ''), model)` so those variants collapse
  into a single block. History rows also report `source_models`, and
  `buildLiveFlowAliasMap` folds live stream events (which carry only the routed
  model name) onto the matching alias block.
- **Blocks never overlap and active blocks stay on top.** Nodes are centered on
  a ring whose radius grows with the model count
  (`liveFlowRingRadius`), so neighbouring blocks keep a visible gap. The shared
  block width grows to fit the longest model name (`liveFlowNodeWidth`), so the
  full name is shown instead of an ellipsis, and the ring radius uses that width
  so wider blocks still keep a visible gap. The router is centered on the ring
  origin and the radius also enforces a center clearance, so a model block never
  overlaps the CLIProxyAPI block. A block
  with in-flight requests or a pending trail is raised above idle blocks
  (`liveFlowNodeZIndex` returns 10 vs 1, plus the `live-flow-node-active`
  class), so a busy block and its label are never covered by a neighbour.
- **Every model block annotates its request count and API key names.** The
  annotation shows the **current** (in-flight) key name and the **last** key
  name. The root CPA publishes only the configured key name (`api_key_name`);
  the history endpoint resolves the newest request's name from `cpa_api_keys`.
  The raw or masked key is never rendered.
- **Edges anchor on the facing side.** `liveFlowAnchorSides` derives the handles
  from the block's ring angle: a model block above CLIProxyAPI connects
  router-top to block-bottom, a block below connects router-bottom to block-top,
  and the same rule applies left and right.
- **Request sound.** A speaker toggle in the header plays a notification sound for
  each `started` event, and a lower, shorter synthesized tone for `completed`
  events with `status >= 400`. The default notification is the bundled
  `notifications/audio/hidup-jokowi.webm`; the settings popover can switch to
  every other bundled `*.webm` sound in `notifications/audio/` (each shown with
  a readable label from the `live_flow_audio_notification_*` i18n keys) or the
  synthesized ping. It is on by default,
  persists in `localStorage`, and is rate-limited to one sound per 250 ms so a
  traffic burst does not become a machine gun. The adjacent settings button opens
  a popover with a volume slider (default 100%), a notification-sound selector, a
  visibility mode (always / only when the tab is hidden / only when visible), a
  per-model mute list (Telegram-style add and remove), and a **Play sample**
  button. The toggle click unlocks the `AudioContext`; a reload with the
  preference on retries on the first pointer/key gesture. History loads and
  successful `completed` events never play a sound.
