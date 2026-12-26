# CPA Usage Keeper — Functional Specification

This document describes what CPA Usage Keeper does: its purpose, users, domain
model, HTTP API surface, and business rules. It is the functional contract for
the system; see [ARCHITECTURE.md](ARCHITECTURE.md) for how it is implemented.

---

## 1. Purpose & Scope

CPA Usage Keeper is a standalone persistence and analytics companion for
[CLIProxyAPI (CPA)](https://github.com/router-for-me/CLIProxyAPI). CPA itself
keeps usage data in memory; Usage Keeper ingests every usage event CPA
produces, stores it permanently in SQLite, and serves a web dashboard for
exploration, cost analysis, quota monitoring, and community ranking.

**In scope**

- Durable ingestion of CPA usage events (Redis pub/sub, Redis queue, or HTTP
  polling) with at-least-once delivery semantics.
- Long-term storage, retention (90 days hot + permanent cold archive), and
  automated SQLite backups.
- Analytics: overviews, time-series activity, token/cost/latency analysis,
  per-API-key and per-identity breakdowns.
- Request-level request logs (when enabled on the CPA side).
- Mirror and management of CPA metadata: Auth Files, API Keys, AI Providers,
  and model pricing rules.
- Quota tracking and refresh for AI providers (Claude, Codex, Gemini CLI,
  Kimi, Meta/Muse, xAI, Antigravity) attached to Auth Files.
- Optional, opt-in community ranking against the official center; local API key ranking is available by default.
- Web UI (admin) and a read-only per-API-key viewer page.
- Authenticated API-key viewers can open the Models catalog without pricing
  controls. Each catalog model can run a bounded regular or streaming probe;
  viewers use only the active session key, while administrators use the
  separately configured Admin Settings key.

**Out of scope**

- Proxying LLM traffic (that is CPA's job).
- Multi-tenant SaaS operation; Usage Keeper is a single-instance,
  single-admin tool.
- Production capacity benchmarking. The capacity suite under
  `internal/benchmark/` is internal, test-only tooling with no runtime API
  surface and no user-visible behavior; it exists to validate deployment
  capacity and is documented in its own README/REPORT.

---

## 2. Users & Roles

| Role | How they authenticate | Capabilities |
|------|-----------------------|--------------|
| **Admin** | Password login (`LOGIN_PASSWORD`), required when `AUTH_ENABLED=true` (default) | Full dashboard: all usage data, identities, pricing, quota, settings, auth files, API keys, update checks. |
| **Anonymous admin** | No login when `AUTH_ENABLED` is explicitly set to `false` | Same as admin. Intended only for trusted networks. |
| **API-key viewer** | One of the sync'd CPA API Keys (`/api/auth/api-key-login` or a per-tab key session) | Read-only, scoped view: overview, realtime activity, analysis, local ranking (always enabled), request events and full request logs for their own events, and live flow (global metadata view). Rate-limited per viewer session. Cannot access admin settings, auth files management, or other keys' data. |

There is no user management beyond the single admin password and the CPA API
keys that are synchronized from CPA itself.

---

## 3. Use Cases / User Stories

### Admin

- **UC-1 — Monitor usage.** As an admin, I open the Overview page to see
  requests, tokens, cost, cache hit rate, success rate, RPM/TPM, and latency
  for a selectable time window, including a realtime view.
- **UC-2 — Explore events.** As an admin, I browse the request-level event
  stream, filter by API key, auth file, model, provider, status, and time
  range, and choose which columns to display.
- **UC-2a — Inspect Live Flow.** As an admin, I open the standalone `/live-flow`
  menu page to view CLIProxyAPI’s current metadata-only request stream. The
  visual canvas is mounted before traffic arrives and explains whether it is
  waiting, reconnecting, or unavailable. It must not expose prompts, request
  bodies, headers, credentials, or Keeper’s upstream keys. A fullscreen control
  expands only the flow canvas; the user can exit with the same control or the
  browser’s native fullscreen exit (including Escape).
- **UC-2b — Browse Request Events.** As an admin or API key viewer, I browse
  request events with filters (time range, API key, model, provider, status),
  inspect individual event details, download request logs when enabled, and
  export filtered results to CSV or JSON. API key viewers see only their own
  events; admins see all events.
- **UC-2c — Monitor Live Flow.** As an API key viewer, I open `/key-live-flow`
  to observe real-time metadata for all requests across all API keys. A privacy
  notice explains the global scope. No prompts, bodies, headers, or credentials
  are shown. The same fullscreen canvas control is available to viewers and
  administrators, and native fullscreen exit remains available. This provides
  operational visibility into current CPA activity.
- **UC-2d — Review Live Flow model history.** As an admin or API key viewer, I
  select one of six calendar periods (Today, Yesterday, Current Week, Last Week,
  Current Month, Last Month) in the Live Flow period dropdown and see every
  model used in that period as a persistent canvas node. Model blocks are named
  by model alias: when an alias exists it is the block name, otherwise the real
  model name is used, so prefixed real names sharing one alias collapse into a
  single block. Model names are shown in full: the block width grows to fit the
  longest name, and the ring radius grows with it so blocks still never overlap.
  The ring also keeps a minimum clearance from the center CLIProxyAPI block, so a
  model block never overlaps it. An active block stays in front, so a
  block handling traffic and its label are never hidden behind a neighbour. Each
  model block annotates its request count plus the **current** (in-flight) and
  **last** API key **name**; only the configured key name or operator alias is
  shown, never the raw or masked key. A speaker toggle plays a notification sound
  for each incoming request and a lower tone for failed completions; the default
  notification is the bundled `hidup-jokowi.webm`, and the settings popover can
  switch to any other bundled sound or the synthesized ping. It is on by default
  and the preference is remembered. Its settings popover offers volume, a
  notification-sound selector, a visibility mode (always / hidden / visible), a
  per-model mute list, and a sample preview. Edges anchor on the side that faces the
  other block: when a model block sits above CLIProxyAPI, the CLIProxyAPI edge
  leaves its top and the model edge enters its bottom, and the same rule applies
  below, left, and right. The view reports the
  period's distinct-model count, total requests, and a per-model trend against
  the immediately preceding period of the same kind. History is aggregated on
  demand from `usage_events` (generation traffic only, hot retention of 90 local
  calendar days); no archive table is queried. The selected period survives a
  page refresh, and a history failure never disables the live canvas.

- **UC-3 — Analyze trends.** As an admin, I open Analysis to see time-series
  trends, cost composition, usage heatmaps, and latency diagnostics per model
  or provider.
- **UC-4 — Track identities.** As an admin, I see usage grouped by identity
  (API key and/or auth file) with display names, so I can attribute cost to
  people or projects.
- **UC-5 — Manage quota.** As an admin, I view and refresh provider quotas
  for each Auth File, configure auto-refresh, inspect raw provider payloads,
  and reset credit counters after a billing-cycle reset. Known provider
  subscription plans (Claude Max/Pro/Team/Free, Codex tiers, Antigravity
  tiers) appear as badges on the credentials. The credential detail drawer
  also presents cumulative counters, recent activity from cached health, the
  current quota, and per-model usage for Today, the last 7 days, or the last
  30 days with token composition, cache rate, and cost-availability state.
- **UC-6 — Manage pricing.** As an admin, I view the model price catalog
  synced from CPA, override rules (multipliers, custom rates), preview the
  effect of a sync, and apply pricing changes at batch or single-model level.
- **UC-7 — Mirror CPA metadata.** As an admin, Auth Files, API Keys, and AI
  Providers are automatically synchronized from CPA so the dashboard stays
  current without manual edits. The Credentials and AI-provider credential
  sections offer switchable card and list layouts with independent persisted
  preferences; the protected `/ai-provider` grouped provider table is unaffected.
- **UC-7a — Inspect provider usage.** As an admin, I open `/ai-provider` to
  see one aggregate row per AI provider, with key count, requests, success
  rate, token total, and last-use information. I can sort the provider list by
  success rate and open `/ai-provider/:providerId` to inspect that provider's
  keys. The detail list paginates keys and supports success-rate sorting.
  Provider identifiers are URL encoded as a single route segment, and detail
  URLs can be loaded directly or refreshed at any nesting depth. API-key
  viewers cannot enter either provider route; the backend remains responsible
  for authorizing all provider API responses. **UC-7a is permanent:** the
  provider grouping table (`ProviderSummarySection`), the detail page
  (`ProviderDetailPage`), and the provider API endpoints
  (`GET /api/v1/usage/providers`, `GET /api/v1/usage/providers/:providerId/keys`)
  must not be removed, hidden, or replaced without an explicit, documented
  architectural decision. See [MERGE-PRESERVATION.md](MERGE-PRESERVATION.md) PF-06.
- **UC-8 — Per-key sharing.** As an admin, I share an API key with a user so
  they can view their own usage on a read-only page.
- **UC-9 — Local & community ranking.** As an admin, I view local API key usage
  ranking by default (showing API key names from CPA and masked keys). I can
  optionally switch to community ranking to compare against other Keeper
  instances; my instance publishes an ed25519-signed identity and appears on
  the official leaderboard (opt-in).
- **UC-9a — Model ranking (Phase 2.25).** As an admin, I view a second
  leaderboard on `/ranking` that ranks models over six periods (Today,
  Yesterday, Current Week, Previous Week, Current Month, Previous Month;
  default Today) using
  seven quantitative metrics (total tokens, request count, cache read rate,
  TTFT average, latency average, peak TPM, peak RPM; default total tokens).
  Models served through different providers under one alias appear once with
  the combined totals, and the row lists the contributing providers. The
  leaderboard is read-only and metadata-only: it never returns prompts,
  bodies, headers, or credentials, and it never queries the archive. The admin
  view supports provider filtering and contribution shares, estimated cost with
  an unavailable state, a model-population overall score, previous-period
  trends, an optional period-link control, and the top-spending API key per
  model.
- **UC-9b — Wide-scoped model ranking for API-key viewers.** As an API-key
  viewer, I open `/key-ranking` and see the same model leaderboard an
  administrator sees on `/ranking`: a **wide-scoped, instance-wide** board. The
  server authenticates my session and forbids the global admin route to viewers;
  client-provided API key IDs or scope fields are rejected. The viewer card
  supports the same quantitative metrics, overall score, provider filter, trend,
  and cost state, and its rows, providers, cost, and trend are the instance
  totals. The **Top spender** column is therefore counted across every API key
  user — it names the key that genuinely leads each model across the whole
  instance, so a viewer who has never sent a request still sees the ranked models
  with the real leaders instead of an empty board or their own name.
- **UC-9c — Total Token Usage by Model.** As an admin or API-key viewer, I open
  `/models` and see a **Total Token Usage by Model** card below the model catalog
  (admin: below Model Pricing Settings). It lists every model with the total
  tokens CPA recorded for it, grouped by the **model alias** when the event
  carries one: several real model names that share one alias
  (`deepseek-v4.1-flash-1017-free`, `DeepSeek-V4.1-Flash`,
  `deepseek-v4.1-flash`, `deepseek-v4.1-flash-free`) collapse into one row named
  by that alias. Events without an alias fall back to the prefix-normalized
  model name (`openai/gpt-4o`, `openrouter/openai/gpt-4o` and `gpt-4o` collapse
  into one `gpt-4o` row), matching the model ranking and Live Flow grouping
  contract. I can filter by **Today**,
  **Yesterday**, **Current week**, **Last week**, **Current month**,
  **Last month**, and **All time**. The card reads a pre-aggregated rollup, so
  switching periods never re-sums raw usage events; a background cronjob keeps
  the rollup current and a first-run backfill is labelled on screen. The totals
  are the **global** instance-wide totals for both roles — an API-key viewer sees
  the same global total as the administrator, never a per-key slice — matching
  the wide-scoped model ranking board, and the card never returns prompts,
  bodies, headers, or credentials.
- **UC-10 — Stay current.** As an admin, I see a notification when a newer
  release is available (hidden for dev builds).
- **UC-11 — Data safety.** As an admin, daily backups and the 90-day →
  archive retention policy happen automatically; I can rely on the cold
  archive for future long-range rebuilds.
- **UC-12 — Provider topology via GNN.** As an admin, I view the provider ↔
  model relationship as an interactive **Graph Neural Network (GNN)** diagram
  (Usage overview tab), built from a sanitized snapshot of the CPA management
  config. This GNN supports rich analytics (learned node/edge features,
  structural learning, and prediction). **UC-12 is permanent:** the GNN
  diagram (`ProviderModelGNNPanel` + `GET /api/provider-model-gnn`) is a
  mandatory part of the Usage overview tab and must not be removed, hidden,
  or replaced without an explicit, documented architectural decision. The
  feature is additionally isolated in a dedicated domain — backend
  `internal/gnn` + `internal/gnn/httpapi`, frontend `web/src/features/model-gnn/`
  — so upstream merges cannot remove or replace it.

### API-key viewer

- **UC-13 — View my usage.** As a key holder, I authenticate with my CPA API
  key and see overview, realtime activity, and analysis statistics scoped
  strictly to my key.
- **UC-14 — Local ranking.** As a key holder, I open **Ranking** in my viewer
  navigation and get the same view as the administrator's `/ranking` tab: the
  local API-key leaderboard card (metric and period selectors, podium, table,
  score explanation, stale badge, and the loading/empty/error states) followed by
  the model-ranking card. The two pages share the same components and layout; the
  viewer page only differs in its data source (`/key-ranking/local/leaderboards`
  and the wide-scoped viewer model card at `/key-model-ranking/leaderboards`) and
  in that it cannot edit ranking profiles,
  because `PATCH /ranking/local/profiles/:id` is an administrator route. Local
  ranking is always enabled when available, so the Ranking entry is part of the
  viewer navigation by default.
- **UC-15 — Request events.** As a key holder, I browse my own request events
  with filters (time range, model, provider, status), inspect event details,
  download request logs when enabled, and export my events to CSV or JSON.
  I cannot see events from other API keys.
- **UC-16 — Live Flow monitoring.** As a key holder, I open the Live Flow page
  to observe real-time metadata for all requests across all API keys in the
  Keeper instance. A privacy notice explains the global scope: I see metadata
  (models, providers, latency, status, and the current/last API key **name** per
  model) but no prompts, bodies, headers, or credentials. The viewer page uses
  the same canvas, annotations, edge anchoring, and optional request sound as the
  administrator page. This provides operational visibility into current CPA
  activity.
- **UC-17 — Notify the administrator of a failed model test.** As a key holder
  (and, likewise, an administrator), when a model probe fails the administrator
  is notified automatically through a Telegram bot reporting me by **API Key
  Name**, the tested model, and a bounded failure reason; the same failure can
  be re-sent explicitly with **Notify admin**. The bot token, chat id, optional
  topic id, an enable toggle, and a per-model mute list are managed in
  `/settings` → Admin Settings, which also provides **Send test message**. The
  reporter and failure details are derived from my session and the server-side
  failure record; notifications are rate-limited per reporter, no credential is
  ever included, and the bot token is never returned by the API.



---

## 4. Domain Model

Entities live in `internal/entities/` (GORM models).

| Entity | Purpose | Key fields / notes |
|--------|---------|--------------------|
| `UsageEvent` | One ingested CPA usage record (hot storage). | Request/response token counts (input, output, cache read/write, reasoning), model, provider, API key, auth file, status, latency, cost inputs, timestamps. Hot retention: 90 local calendar days. |
| `UsageEventArchive` | Cold storage for events aged out of `usage_events`. | Same shape; custom `TableName`; permanent; not queried by APIs; reserved for future schema rebuilds. |
| `RedisUsageInbox` | Durable inbox between ingestion and processing. | `source` column records origin (redis subscribe / redis pull / http pull); retention: current day after success, 7 days after failure. |
| `UsageOverviewHourlyStat` / `UsageOverviewDailyStat` | Pre-aggregated overview counters per hour/day. | Produced by the aggregation runner. |
| `UsageActivityStat` (+`UsageActivityGrain`) | Time-series activity rollups at multiple grains. | Powers charts/heatmaps. |
| `UsageLatencyStat` (+`UsageLatencyBucketType`) | Latency rollups and sketch buckets (p50/p90/p99 diagnostics). | Bucketed by type. |
| `UsageAggregationCheckpoint` (+`UsageAggregationCheckpointName`) | Monotonic cursors for the three aggregation pipelines (overview, activity, latency). | `AdvanceUsageAggregationCheckpoint` applies a name+expected-cursor optimistic-concurrency update *inside the caller's transaction*; `RowsAffected == 1` is required. |
| `UsageIdentity` (+`UsageIdentityAuthType`) | Identity dimension for grouping usage (API key, auth file). | Display names resolved via `usage_identity_display_name` helper. |
| `CPAAPIKey` | Mirrored CPA API key with local alias/settings. | Drives the read-only viewer role. |
| `ModelPriceSetting` / `ModelPriceRule` | Persisted pricing snapshot and admin overrides. | Loaded once at boot into the pricing catalog. |
| `AuthSession` | Persistent login sessions (when auth enabled). | In-memory session manager is the non-persistent alternative. |
| `AppSetting` | Generic key/value settings store. | Holds quota auto-refresh settings, ranking identity, etc. |

---

## 5. HTTP API Reference

Base path: `/api` under the configured `APP_BASE_PATH`. Auth edge routes and
the SPA/embedding assets are public; everything else requires a session
(HttpOnly cookie or the per-tab header token used by the embed fallback).

### 5.1 Public routes (no session required)

| Method & path | Description |
|---|---|
| `GET /` (+ SPA assets) | Embedded web UI. |
| `GET /cpamc.css`, `/cpamc.js`, `/cpamc.html`, `/tab.html`, `/embed.js` | CPAMC embed transports for the iframe plugin. |
| `GET /api/healthz` | Liveness/readiness probe. |
| `GET /api/auth/status` | Whether auth is enabled and the caller has a session. |
| `GET /api/auth/api-keys` | Whether API-key login is available (key list metadata for the login screen). |
| `POST /api/auth/login` | Password login. Rate-limited (failed-attempt counters). |
| `POST /api/auth/api-key-login` | Viewer login using a CPA API key. Rate-limited. |
| `GET /api/auth/api-key-session` | Establish/refresh a per-tab viewer session. |
| `POST /api/auth/logout` | Destroy the caller's session. |

### 5.2 Authenticated admin routes (`/api`, session required)

| Method & path | Description |
|---|---|
| `GET /api/usage/events` | Paginated request-level usage events with query filters. Default page size is 50; custom date ranges are capped at 90 days. |
| `GET /api/usage/events/filter-options` | Dimension values available for filtering. |
| `GET /api/usage/events/export` | Export filtered events. |
| `POST /api/usage/events/import` | Administrators import CSV/XLSX usage-event exports and attach them to a selected identity and native API key. |

| `POST /api/usage/events/request-log-download-token` + token-gated download | Short-lived tokens guarding request-log downloads (only when `CPA_REQUEST_LOG_ACCESS_ENABLED`). |
| `GET /api/usage/overview` | Aggregated overview for a time window. |
| `GET /api/usage/overview/realtime` | Realtime overview snapshot. |
| `GET /api/usage/activity` | Time-series activity rollups. |
| `GET /api/usage/analysis` | Analysis: trends, cost composition, heatmaps. |
| `GET /api/usage/analysis/latency` | Latency diagnostics. |
| `GET /api/usage/identities`, `GET /api/usage/identities/page` | Usage grouped by identity. Codex auth-file identities may carry a `subscription` (`{provider, plan}`) derived from their stored plan metadata. |
| `GET /api/v1/usage/identities/:id/models?range=today/7d/30d` | Per-model usage totals for one identity over a project-timezone calendar range. Reads daily rollups through the reader pool, reports cost availability, and is cost-read gated. |
| `GET /api/v1/usage/providers?sort=success_rate&order=desc` | One aggregate row per AI provider. Supports server-side sorting; the dashboard defaults to descending success rate. |
| `GET /api/v1/usage/providers/:providerId/keys?sort=success_rate&order=desc&page=1&page_size=20` | Paginated keys for one provider. The browser encodes `providerId` as one path segment; authorization is enforced server-side. |
| `GET /api/api-keys`, `/settings`, `/options`; alias `PUT` | Mirrored CPA API keys, their settings and alias updates. |
| `GET/... /api/auth-files` | Auth Files inventory, details, and management. |
| `GET /api/models/used` | Models observed in usage. |
| `GET /api/models`, `POST /api/model-test` | Authenticated model catalog and bounded regular/streaming probes (admin and API-key viewer). Viewers probe with their active key; administrators use the Admin Settings key. |
| `POST /api/model-test/notify` | Report the last failed test for a model. The body carries only `model` and `mode`; the reporter, status code, error code, and reason come from the server-side failure record (10-minute TTL) and the session. Stable failure codes: `telegram_not_configured` (409), `telegram_disabled` (409), `telegram_model_muted` (409), `notify_rate_limited` (429 + `Retry-After`), `telegram_send_failed` (502), `invalid_notify_request` (400). |
| `POST /api/telegram/test-message` | Admin-only configuration check: sends a fixed sample message through the configured bot, chat, and topic. Requires a configured target; `telegram_not_configured` (409) or `telegram_send_failed` (502) otherwise. |
| `GET/PUT /api/admin-settings` | Admin Settings: encrypted model-test key, request timeout (1–600 s), and Telegram configuration (`bot_token`, `chat_id`, optional `message_thread_id`, `enabled`, `muted_models`). `GET` returns only `api_key_configured`, `request_timeout_seconds`, and `telegram {bot_token_configured, chat_id, message_thread_id, enabled, muted_models}`; the bot token is never returned. |
| `GET /api/pricing` (+`/rules`, `/sync/preview`, `/batch/:model`) | Price catalog, rule CRUD, sync preview, batch/single-model mutation. |
| `GET/POST /api/quota/...` | Quota reads, refresh, auto-refresh settings/cache, raw payload inspection, per-provider and global credit resets. Quota responses may include a response-level `subscription` object (`{provider, plan, tierId?, tierName?}`) when the provider exposes subscription metadata (see §6.5). |
| `GET /api/quota/history/:auth_index` | Codex quota efficiency history for an Auth File. Returns the real window series (primary/secondary), current-cycle Token/USD-per-percentage-point chart data, and completed-cycle details from the last 30 days. Cost is computed dynamically against the current pricing snapshot; no tokens or costs are persisted in the history tables. Optional query: `window_role`, `window_seconds`. |
| `GET /api/provider-model-gnn` | Provider ↔ model relationship as a Graph Neural Network (GNN), proxied from the CPA `/v0/management/config` endpoint through a whitelisted-field DTO (secrets never parsed — see §7). The GNN exposes current structure and optional learned node/edge state. |
| `GET /api/update/check` | GitHub release check (suppressed for dev builds). |

### 5.3 Viewer routes (API-key session only)

| Method & path | Description |
|---|---|
| `GET /api/key-overview`, `GET /api/key-overview/realtime` | Overview scoped to the viewer's key. |
| `GET /api/key-activity` | Activity scoped to the viewer's key. |
| `GET /api/key-viewer/usage/analysis` | Analysis (latency diagnostics) scoped to the viewer's key. |
| `GET /api/key-viewer/usage/events` | Request events list scoped to the viewer's key. Supports filters (time range, model, provider, status) and pagination. |
| `GET /api/key-viewer/usage/events/:id` | Event detail for a single event. Returns 404 if the event belongs to a different key. |
| `GET /api/key-viewer/usage/events/:id/request-log` | Request log download token (when `CPA_REQUEST_LOG_ACCESS_ENABLED=true`). Returns 404 for cross-key access. API key viewers see the full request log for their own events (may contain request or response data). |
| `GET /api/usage/providers` | Provider groups evidenced by the viewer's own `apikey` events (`usage_events.api_group_key`). Aggregate statistics are calculated from only those events. |
| `GET /api/usage/providers/:providerId/keys` | Paginated provider keys evidenced by the viewer's own `apikey` events. An unowned or nonexistent provider returns 404 to prevent enumeration; `prefix` and `base_url` are returned as `***` when non-empty. |
| `POST /api/key-viewer/usage/events/export` | Export filtered events to CSV or JSON. Scoped to the viewer's key. |
| `/api/live-flow/ws` | WebSocket connection for real-time metadata stream. API key viewers see metadata for ALL requests across all keys (global view). No prompts, bodies, headers, or credentials relayed. |
| `GET /api/key-viewer/ranking/local` | Local API key ranking leaderboard (always enabled when local ranking provider is available). |
| `PUT /api/key-viewer/ranking/local/profile` | Update the viewer's key alias for local ranking display. |

Viewer endpoints are rate-limited per viewer session. Request events, provider groups, and provider keys are strictly scoped to the authenticated key; unavailable cross-key detail access returns 404. Legacy `/usage/identities*` responses never expose `base_url`; the provider-key endpoint alone exposes it so that viewer masking can be applied. Live Flow is a global metadata view with no sensitive data relayed.


---

## 6. Business Rules

### 6.1 Ingestion pipeline

1. **Source priority.** If `REDIS_QUEUE_ADDR` is configured, Usage Keeper
   prefers a Redis **SUBSCRIBE** source; failing that, it pulls the Redis
   list queue (`cpa:usage:queue`); the HTTP usage-queue pull against
   `CPA_BASE_URL` is the fallback when Redis is not configured.
2. **Durable inbox.** Every received event is first written to
   `redis_usage_inboxes` (at-least-once). A separate process runner consumes
   the inbox into `usage_events`, so ingestion never blocks on analytics
   writes.
3. **Control messages.** Non-usage control messages from CPA are routed to
   the Metadata Sync runner (Auth Files / API Keys / providers changed).
4. **Backoff.** Redis consumption retries with exponential backoff from 1s up
   to 30s on errors.
5. **Inbox retention.** Successful inbox rows are kept for the current day;
   failed rows are retained 7 days for diagnosis.

### 6.2 Aggregation

- A **single serial** aggregation runner advances three independent
  monotonic checkpoints (overview, activity, latency). Serial execution plus
  transactional checkpoint advance (optimistic concurrency on
  name+expected-cursor) guarantees each event is rolled up exactly once even
  after restarts.
- Rollups feed `usage_overview_hourly_stats`,
  `usage_overview_daily_stats`, `usage_activity_stats`, and
  `usage_latency_stats` (including latency sketches for percentile
  diagnostics).

### 6.3 Retention & maintenance

- Daily maintenance window: **04:30 local time**.
- `usage_events` older than **90 local calendar days** are moved to
  `usage_events_archive` (cold, permanent, not queried by APIs).
- Backups: `BACKUP_ENABLED=true` by default; default interval **24h**,
  retention **7 days**; written using a dedicated store on the writer pool.
- Log retention: `LOG_RETENTION_DAYS` (default 7; error logs 30 days).

### 6.4 Pricing & cost

- A default pricing catalog ships with the binary; at boot it is overlaid
  with the persisted snapshot (`ModelPriceSetting`/`ModelPriceRule`).
- Cost is computed from token fields: input, output, cache-read, cache-write,
  and reasoning tokens, multiplied by the resolved per-model rates and admin
  multipliers.
- Pricing syncs from CPA metadata; a preview mode shows the diff before
  applying; batch and single-model mutations are supported.

### 6.5 Quota

- Providers: **claude, codex (incl. codex_header), gemini_cli, kimi, meta
  (Muse), xai, antigravity**.
- Manual refresh, scheduled auto-refresh (settings stored in SQLite), raw
  payload inspection, and credit resets (per provider or global).
- Meta/Muse quota checks download a short-lived DCA token through CPA and call
  the fixed official quota endpoint. Only bounded usage windows and the
  subscription plan are retained; the token and raw response are not persisted.
- Concurrency: `QUOTA_REFRESH_WORKER_LIMIT` (default 10, hard cap 100);
  header-based providers use a snapshot/cache worker.
- **Provider subscription contract.** Providers that expose subscription
  metadata (claude, codex, antigravity, meta) return a response-level
  `subscription` (`{provider, plan, tierId?, tierName?}`) alongside the
  quota rows; the classification runs offline over the already-fetched
  provider payloads (no extra upstream requests). Canonical plan values:
  - *claude*: `max` → `pro` → `team` (`claude_team` org with active
    subscription) → `free` (only when both `hasClaudeMax` and `hasClaudePro`
    are explicitly false); unrecognized non-free org types yield no
    subscription instead of being misclassified as Free.
  - *codex*: `free`, `plus`, `team`, `pro-5x`, `pro-20x`, `enterprise`;
    upstream aliases are canonicalized (`pro`→`pro-20x`,
    `prolite`/`pro-lite`/`pro_lite`→`pro-5x`) and unknown plans pass through
    as their display value.
  - *antigravity*: `free`, `pro`, `ultra-lite`, `ultra`, or `unknown`,
    mapped from tier IDs (`free-tier`, `g1-pro-tier`, `g1-ultra-lite-tier`,
    `g1-ultra-tier`); `paidTier` overrides `currentTier` only when it has a
    non-empty ID, and the tier ID/name are echoed as `tierId`/`tierName`.
  - *meta*: Muse plans `everyday usage`, `high usage`, `power usage`, and
    `maximum usage` are surfaced from the quota response; unknown plans are not
    badged.
  Codex auth-file identities additionally surface their stored plan as
  `subscription` on the identities endpoints. Quota rows no longer carry a
  per-row `planType` field — subscription info lives at the response level.

### 6.6 Ranking

- **Local API-key ranking** is available by default. It stores current-day,
  yesterday, and current-month per-key snapshots in `local_ranking_period_stats`
  and refreshes them every five minutes. If the snapshot of a requested window
  is absent after startup or a schema migration, the first matching leaderboard
  read builds that window before returning, so current usage does not appear as
  an empty board while waiting for the background interval.
- **`/ranking` and `/key-ranking` render the same view.** Both pages mount the
  same `RankingPage` API-key card and the same `ModelRankingSection` card in the
  same order, with identical selectors, metrics, periods, podium/table columns,
  stale badge, and loading/empty/error states. They differ only in scope and
  route: the admin tab reads `GET /api/v1/ranking/local/leaderboards` and the
  administrator model card, while the viewer page reads
  `GET /api/v1/key-ranking/local/leaderboards` (key viewer middleware) and
  `GET /api/v1/key-model-ranking/leaderboards` (session-authenticated,
  wide-scoped instance board). The viewer model board is wide-scoped, so its rows,
  values, providers, cost, and trend match the administrator board and its Top
  spender is counted across every API key. The
  viewer page omits the local profile editor because
  `PATCH /api/v1/ranking/local/profiles/:id` exists only on the administrator
  route group; the podium and table stay read-only there instead of offering a
  control that would fail with 403. Because local ranking is always enabled when
  available, the **Ranking** entry is part of the API-key viewer navigation by
  default and `/key-ranking` is a normal viewer route.
- **Period-zone changes invalidate local snapshots.** When the saved period
  timezone name or UTC offset no longer matches the running configuration, every
  snapshot is cleared. The next current-month read rebuilds the current month
  from its complete days, the next today/yesterday read rebuilds that day, and
  the background pass re-settles the remaining complete days at a bounded rate
  (at most 31 per run). Reads never run the historical pass, so a rebuild can
  neither return an error nor leave the API-key leaderboard empty.
- **Model ranking names the top spender of every model.** Each row carries the
  API key that contributed most to the model in the selected period, measured on
  the same metric the board is ranked by: `Tokens` names the heaviest token
  consumer, `Requests` the key with the most calls, `Cache` the key with the most
  cache-read tokens, and `TPM`/`RPM` follow those volumes because a peak is a
  bucket maximum the per-key period aggregate does not retain. `Overall` is a
  composite and `TTFT`/`Latency` are lower-is-better quality signals rather than
  volumes, so those boards keep the spend order: highest estimated cost, then
  total tokens (a period without pricing still names its heaviest consumer), then
  request count. Every order ends with the API group key as the deterministic
  tie-break. The aggregate reads only the API-key-scoped rollup slices of the
  ranked models (`model_ranking_period_stats.scope_key <> ''`) and never the
  global rows, which duplicate them without a key identity, but it is never
  narrowed to one key: the top spender is the instance-wide leader of the model.
  For an API-key viewer the Model Ranking board is wide-scoped, so its rows and
  value columns are the instance totals and the column names the key that
  actually leads the model. The label resolves through `cpa_api_keys` in the
  API-key ranking order
  (CPA key name → operator alias → masked key); an unknown key renders masked,
  never raw. The provider filter also narrows the attribution, and a failed
  attribution read fails the request instead of serving a silently wrong name.

- **Community ranking** is opt-in. When enabled, the instance generates an
  **ed25519** identity persisted via `AppSetting` (saved transactionally with
  deleted-state protection).
- Talks to the official center `https://keepers.cc.cd/`
  (`/api/v1/leaderboards`, `/api/v1/leaderboards/metadata`); leaderboard
  reads are cached in memory for 30s.
- **Ranking failures must never affect usage collection.**

### 6.7 Update checks

- Queries the GitHub Releases API (`https://api.github.com`) for the upstream
  repository; suppressed for `dev` builds. Release binaries inject the
  version with
  `-ldflags -X cpa-usage-keeper/internal/version.Version=${VERSION}`.

### 6.8 Session Client Metadata and Activity Tracking

Password-authenticated admin sessions now carry optional client metadata:

- **Login-time capture.** On password login, the session is stamped with:
  - `login_ip` — the client IP, resolved from the **rightmost** parseable
    entry in the `X-Forwarded-For` header (entries are trimmed; IPv4-mapped
    IPv6 is unmapped). Falls back to Gin's `c.ClientIP()` when no valid XFF
    entry exists, which is the trusted-proxy-aware IP. This field is for
    **presentation only** — unlike login rate limiting (which keys on
    `c.ClientIP()` hardened by `TRUSTED_PROXY_CIDRS`), the session IP
    capture does not gate authentication, rate limits, or authorization.
  - `user_agent` — the raw `User-Agent` HTTP header string at login time.
- **Activity "touch" (best-effort).** On any authenticated request, the
  session's `last_seen_at` and `last_seen_ip` are updated asynchronously.
  If the write fails, the in-memory session remains usable — activity
  tracking is a non-blocking, presentation-only concern.
- **Session sorting.** In the managed sessions list, the current session is
  pinned first. Remaining sessions are sorted by `last_seen_at` descending
  (most recently active first), so stale sessions sink naturally to the
  bottom.
- **Retroactive backfill.** The additive migration
  `20260813_add_auth_session_client_metadata` sets `last_seen_at = created_at`
  for pre-existing rows where `last_seen_at IS NULL`, so old sessions
  immediately have a meaningful "last active" value.
- **Best-effort guarantee.** Activity persistence must never block
  authentication, session validation, or any request pipeline. A slow or
  failing DB write is silently tolerated — the session stays valid and
  the metadata is simply not updated until the next successful touch.

### 6.9 Login-IP Geo/Enrichment (opt-in)

Optional, privacy-preserving enrichment of `login_ip` / `last_seen_ip` for
the Session Settings panel. Controlled by `IP_ENRICHMENT_ENABLED` (default
`false`):

- **Privacy-first provider.** The only built-in provider is reverse-DNS (PTR)
  via the standard library. No third-party service is contacted and no data
  leaves the host beyond an ordinary DNS query. Private, loopback, link-local,
  documentation (RFC 5737 / 2001:db8), CGNAT (100.64/10), benchmark
  (198.18/15), limited-broadcast, and other reserved addresses are classified
  locally as `private` and are never resolved.
- **Non-blocking, async.** The `GET /api/v1/auth/sessions` endpoint never
  waits on DNS. A cache hit is returned immediately; a cache miss reserves the
  address and schedules a single background resolution, returning
  `pending: true`. The in-memory cache applies `IP_ENRICHMENT_TTL` (default
  `24h`) and per-lookup `IP_ENRICHMENT_TIMEOUT` (default `2s`).
- **Response shape.** Each session item may carry `loginGeo` / `lastSeenGeo`,
  each an object: `{ enabled, hostname?, private?, pending? }`. Because the
  fields are `omitempty`, responses are unchanged while the feature is off, so
  the change is backward-compatible for existing clients.
- **Presentation only.** Enrichment never factors into authentication, rate
  limiting, or authorization — it is displayed in the Session Settings card
  only.

---

## 7. Security Requirements

- **Sessions.** HttpOnly cookie transport; a per-tab header token is
  supported only as the CPAMC iframe embed fallback. Sessions are in-memory,
  or persisted in SQLite (`auth_sessions`) when password auth is enabled.
  Sessions now capture `login_ip`, `last_seen_ip`, `user_agent`, and
  `last_seen_at` in SQLite, adding client metadata alongside the session
  hash. Like all raw data, the SQLite database and its unencrypted backups
  contain these original values.
- **Login hardening.** Failed-attempt counters and rate limiting on both
  admin and API-key login endpoints; viewer API endpoints are rate-limited
  per viewer session.
- **CSP / embedding.** The `frame-ancestors` CSP is built only from the
  `CPA_PUBLIC_URL` origin; no wildcard framing.
- **TLS.** Optional direct TLS (`TLS_ENABLED`, `TLS_CERT_FILE`,
  `TLS_KEY_FILE`) or termination at a reverse proxy; `TLS_SKIP_VERIFY`
  applies to the outbound CPA client only.
- **Secrets handling.** Management keys and access tokens are redacted in
  logs and API responses (`internal/helper/redact.go`). The
  provider-model-GNN proxy decodes only whitelisted fields from the CPA
  management config (`internal/cpa/dto/providerconfig`); secret-bearing
  fields such as `api-key`, `base-url`, or `headers` are never parsed,
  stored, or forwarded.
- **Telegram notification settings.** The bot token is encrypted at rest with the
  same AES-GCM key derived from `CPA_MANAGEMENT_KEY` used for the model-test key
  and is never returned, logged, or echoed; `GET /api/admin-settings` exposes
  only a configured flag. Failure reports are server-authored: the browser sends
  only `model` and `mode`, while the reason is read from an in-memory,
  per-session failure record, re-bounded to 240 characters, stripped of control
  characters, and stripped of key-like substrings before delivery. Sends are
  rate-limited per reporter server-side, and the enable toggle plus per-model
  mute list are enforced before delivery.
- **Password storage.** `LOGIN_PASSWORD` is provided via environment; it is
  never returned by any endpoint.
- **Request logs.** When `CPA_REQUEST_LOG_ACCESS_ENABLED=true`, administrators
  can view/download logs and API-key viewers can view every section only for
  events owned by their key. Logs may include headers, prompts, and request or
  response payloads; restrict account access accordingly. Cross-key requests
  return 404.
- **Backup safety.** Backups contain the full database and must be stored
  with filesystem-level protection.

---

## 8. Related Documents

- [ARCHITECTURE.md](ARCHITECTURE.md) — internals, data flow, deployment.
- [CONFIGURATION.md](CONFIGURATION.md) — every env var and CLI flag.
- [ROADMAP.md](ROADMAP.md) — phased future work.
- [CONTRIBUTING.md](CONTRIBUTING.md) — development setup and conventions.
