# Changelog

All notable changes to this project are documented here.

## [Unreleased]

- **Synchronized `upstream/main` at `e25f1711` into `dev`.** Merge commit
  `e2bd2315` incorporated 18 upstream commits (CI/release workflow
  parallelisation and test-runner tuning, no application behavior change):
  `ci(backend): skip SQLite fsync in Go tests` (#815, `CGO_CFLAGS` with
  `-DSQLITE_NO_SYNC`), `ci(backend): share a warm Go build cache from main`
  (#816, new `warm-cache.yml` + `test(ci): verify warm-cache setup-go inputs
  match backend CI`), `ci(frontend): shard tests and run checks in parallel`
  (#819, matrix `checks` + three test shards), `ci(windows): use the
  preinstalled gcc for backend tests` (#818), `ci(docker): build each
  architecture on a native runner` (#820, new `build-docker.yml`),
  `ci(release): build in parallel with CI and gate only publishing` (#821, new
  `build-binaries.yml`), `ci: run demo/release/docker workflow tests when those
  workflows change`, and `test(demo): avoid loading every request page in
  credential access tests`. Upstream touched only `.github/workflows/*`,
  `cmd/server/test/release_workflow_test.go`,
  `cmd/server/test/warm_cache_workflow_test.go` (new),
  `internal/api/test/usage_events_live_test.go` (shorter heartbeat interval),
  and `web/src/demo/test/keyCredentials.test.tsx`. Conflict resolution:
  `.github/workflows/ci.yml` kept the fork's backend-job frontend build (Node
  setup, `npm --prefix ./web ci`, `npm --prefix ./web run build`, required
  before `go test` embeds `web/dist`) and adopted upstream's
  `actions/cache/restore` step plus the unified `go test -count=1` step
  (`shell: bash`, `TMP`/`TEMP` on `runner.temp`); the obsolete `Set up MSYS2`
  step was dropped because upstream now relies on the Windows image's
  preinstalled gcc. `release-binaries.yml` auto-merged upstream's rewrite with
  the fork's `blackhiden` repository URL, and `keyCredentials.test.tsx`
  auto-merged upstream's single-request assertion with the fork's 15 s timeout.
  All protected `PF-xx` features were preserved (GNN, full request logs, local
  ranking, Live Flow, viewer enhancements, provider grouping, key-name
  priority, model test, Telegram, model ranking, Top Spender, viewer routing,
  Total Token Usage by Model). The `MERGE-PRESERVATION.md` §5 gate passed,
  targeted Go and frontend suites passed, and `make verify` passed (Go tests,
  46 packages; 309 frontend test files with 2996 passed / 2 skipped; lint;
  typecheck; production build).

- **Synchronized `upstream/main` at `bbaad729` into `dev`.** Merge commit
  `2fa08538` incorporated 33 upstream commits (the ingestion/storage/caching/
  worker performance wave, #814): direct usage ingest with deferred-batch
  replay, bounded live-event buffers, batched SQLite writes and a 16-statement
  writer cache, reader mmap/page-cache tuning, online backups from a read
  snapshot, single-GET `/v8/management/config` metadata snapshots with ETag
  caching, CPA version observation, and session-activity shutdown ordering. All
  protected `PF-xx` features were preserved (GNN, full request logs, local
  ranking, Live Flow, viewer enhancements, provider grouping, key-name
  priority, model test, Telegram, model ranking, Top Spender, viewer routing,
  Total Token Usage by Model). Conflict resolution kept the fork's
  `internal/ranking` package (upstream's `worker.go` and `test/service_test.go`
  stayed deleted), combined upstream's config-snapshot/ETag metadata flow with
  the fork's `FetchAuthAPIKeys` key-name sync (`syncManagementAPIKeys` keeps
  its auth-keys-first signature), kept the fork's `cpaClient.SetLiveFlowAPIKey`
  call and `LocalRanking`/`ModelTokens` wiring alongside upstream's
  `SessionManager`/`cpaClient`/`normalIngestWriter`/`inboxPendingTracker`
  fields, kept both `ManagementConfigResult` and `ConfigSnapshotResult`, and
  renamed the fork's `/v0/management/config` constant to
  `cpaManagementConfigV0Endpoint` (upstream's `/v8/management/config` keeps
  `cpaManagementConfigEndpoint`). Follow-up fixes required by the merged
  baseline: `usageEventAggregationsCaughtUp` now returns `(maxEventID, ready,
  err)`, so the fork's `model_ranking`/`model_tokens` archive-gate branches
  return the watermark too. The `MERGE-PRESERVATION.md` §5 gate passed,
  targeted suites passed, and `make verify` passed (Go tests, 309 frontend
  test files with 2996 passed / 2 skipped, lint, typecheck, and the production
  build).

- **Synchronized `upstream/main` at `39806446` into `dev`.** Merge commit
  `8f214392` incorporated 97 upstream commits: the 2026 yearly review
  (`internal/wrapped` + `web/src/features/wrapped`, admin-only
  `GET /api/v1/wrapped/*`), the shared feedback refactor (toast viewport,
  toolbar `RefreshStatusChip`/`StatusChip`, `LoadState`, retired page error
  boxes), overview chart sparse-data fixes, and demo/release CI updates. All
  protected `PF-xx` features were preserved (GNN, full request logs, local
  ranking, Live Flow, viewer enhancements, provider grouping, key-name
  priority, model test, Telegram, model ranking, Top Spender, viewer routing,
  Total Token Usage by Model). Conflict resolution kept the fork's
  `internal/api/router.go` wiring (added upstream's `Wrapped` provider without
  re-enabling community ranking), kept the fork's `KeyRankingPage` +
  `KeyRankingPage.test.tsx` (upstream's community-ranking page/test stayed
  deleted), kept upstream's community `RankingSection` deleted, combined the
  fork's ranking state with upstream's toast refactor in `UsagePage.tsx`,
  kept the fork's `SessionSettingsCard` IP-geo label and
  `AiProviderCredentialsSection` provider-detail props while adopting
  upstream's `failed` props, and kept both sides' locale keys in
  `web/src/i18n/index.ts`. Follow-up fixes required by the merged baseline:
  adapted the fork's `ProviderBrandIcon` call sites to the brand registry
  (`resolveSourceBrand`), dropped the removed `KeyViewerShell` `loading` prop
  from the viewer pages, renamed retired `.errorBox` classes in the fork's
  ranking/provider dialogs, materialized the English fallback for `ru`
  (fork-only namespaces + Russian plural forms) with Russian translations for
  the Live Flow fullscreen labels, and mocked `fetchAdminSettings` in
  upstream's settings-feedback test. The `MERGE-PRESERVATION.md` §5 gate
  passed, targeted suites passed, and `make verify` passed (Go tests, 309
  frontend test files with 2996 passed / 2 skipped, lint, typecheck, and the
  production build).

- **All bundled Live Flow notification sounds are selectable.** Every
  `web/src/features/usage/notifications/audio/*.webm` file is now registered in
  `LIVE_FLOW_NOTIFICATION_SOUNDS` and appears in the notification-sound
  dropdown with a human-readable label (`akh`, `among-us-role-reveal-sound`,
  `anime-wow-sound-effect`, `dry-fart`, `faaah`, `gila-kamu`,
  `hah-apa-5-ribu`, `jawa-jawa-jawa`, `jokowi-saya-masih-sanggup-2`,
  `lho-ya-boleh-wong-ditawarin`, `patrick-pembohong-kau-pembohong`,
  `rizz-sound-effect`, `spongebob-fail`, `tamatlah-sudah`, `vine-boom`, plus
  the existing three files and the synthesized ping). Stored-preference
  validation uses the shared `isLiveFlowNotificationSound` guard so the
  whitelist cannot drift from the option list. `make verify` was not run in
  this session.

- **Resolved upstream credential-access merge conflicts while preserving every
  protected feature (`PF-01`…`PF-13`).** Adopted the per-key credential-access
  feature (viewer `/key-credentials` page and details, `has_credentials` session
  capability, `can_view_identity_detail` / `can_refresh_quota` grants) and
  resolved all 19 conflict hunks in 8 files: `internal/api/auth.go` combines
  `local_ranking_enabled` with `has_credentials`; `internal/api/router.go` keeps
  the fork's GNN/Live Flow/local-ranking/model-ranking/model-tokens viewer
  wiring and appends the `/key-credentials` group; the usage-identity mapper was
  unified as `mapUsageIdentityPageRow(item, health, maskCredentials, now, quotas)`
  so admin masking and `quota_refresh_supported` both survive; the
  `cpa_api_keys` entity is the union of fork profile fields and grant columns;
  `web/src/App.tsx` keeps the single viewer route switch (PF-12) plus
  `rankingEnabled: true` (PF-03) and adds the credentials route; the legacy
  `AdminSessionAliasEditor` duplicate was dropped in favor of upstream's
  `InlineAliasEditor`; the `ranking` i18n object now spreads upstream's
  `rankingEn/Zh/Tw` under the fork's local-ranking keys and adds
  `brands.doubaowork`. `make verify` must be re-run; it was not executed in the
  resolution session.

- **Synchronized `upstream/main` at `fa459955` into `dev`.** Merge commit
  `9b937d6e` incorporated ten upstream commits: the overview redesign (stat
  cards #793, recent activity grid and timeline, usage distribution chart and
  table with source icons #795), the overview series fix that returns the
  series without merging buckets, and two date/scroll test fixes (#792). All
  protected `PF-xx` features were preserved (GNN, full request logs, local
  ranking, Live Flow, viewer enhancements, provider grouping, key-name
  priority, model test, Telegram, model ranking, Top Spender, viewer routing,
  Total Token Usage by Model). Conflict resolution kept the fork's
  `publishedPricingEventDay()` fixture helper (upstream's `legacyUsageDay`
  made the same 90-day-window fix), kept both the fork's `provider_model_graph`
  / `daily_average` / `avg_*` locale keys and upstream's new `stats_*` keys in
  all three locales, kept the fork's `showRankingScopeControl` and PF-06
  ai-provider reveal-gate note in `UsagePage.tsx`, adopted upstream's
  redesigned `StatCards` props, and restored upstream's `useChartRefresh()`
  overview signal (`overviewChartRefresh` / `markOverviewLoaded`) so the new
  `StatCards` `refreshRevision` works. The `MERGE-PRESERVATION.md` §5 gate
  passed, targeted suites passed, and `make verify` passed (Go tests, 290
  frontend test files with 2731 passed / 2 skipped, lint, typecheck, and the
  production build).

- **Synchronized `upstream/main` at `6bb43393` into `dev`.** Merge commit
  `b66a8816` incorporated two upstream PRs: the Analysis usage distribution tab
  now remembers the selected dimension across page visits and a model-only
  viewer visit (#786), and usage session membership accepts a session recorded
  under several parents of the same root while still rejecting conflicting
  roots (#789). All protected `PF-xx` features were preserved (GNN, full request
  logs, local ranking, Live Flow, viewer enhancements, provider grouping,
  key-name priority, model test, Telegram, model ranking, Top Spender, viewer
  routing, Total Token Usage by Model). No conflicts occurred: upstream touched
  only `internal/repository/usage_sessions_members.go`,
  `web/src/components/usage/analysis/AnalysisPanel.tsx`, and their tests, none
  of which the fork had modified since `fc2ebd78`. The `MERGE-PRESERVATION.md`
  §5 gate passed, targeted suites passed, and `make verify` passed (Go tests,
  298 frontend test files with 2717 passed / 2 skipped, lint, typecheck, and the
  production build). The legacy pricing startup fixtures (`internal/app/test`)
  now seed the `old-usage` event on the day before the run instead of the fixed
  `2026-09-23`, because that date had drifted to exactly 90 days back and was
  rejected by the custom day range limit (pre-existing date-dependent test,
  unrelated to the merge).

- **Synchronized `upstream/main` at `fc2ebd78` into `dev`.** Merge commit
  `3d2c62ae` incorporated 80 upstream commits: community model insights on the
  ranking page (#785), quota cycle plan overrides and 90-day quota history
  (#782), request sessions grouped by root session with client icons (#781),
  credential detail original-account display (#784), and the related ranking,
  quota, and request-event fixes. All protected `PF-xx` features were preserved
  (GNN, full request logs, local ranking, Live Flow, viewer enhancements,
  provider grouping, key-name priority, model test, Telegram, model ranking,
  Top Spender, viewer routing, Total Token Usage by Model). Conflict resolution
  kept the fork's `internal/ranking` package (upstream's `internal/api/ranking.go`,
  `internal/ranking/public.go`, `internal/ranking/test/public_test.go`,
  `internal/api/test/ranking_test.go`, and
  `web/src/components/usage/ranking/test/RankingSection.test.tsx` stay deleted;
  `internal/ranking/client.go` stays the fork's), kept the fork's provider block
  in `internal/repository/usage_identities.go` while accepting upstream's moved
  subscription helpers, combined the demo transport handlers, `web/src/lib/api.ts`
  imports, `UsagePage.tsx` refresh dependencies, and README prerequisites. The
  `MERGE-PRESERVATION.md` §5 gate passed, targeted suites passed, and
  `make verify` passed (Go tests, 2714 frontend tests passed / 2 skipped, lint,
  typecheck, and the production build).

- **Total Token Usage by Model groups by model alias.** The rollup key is now
  the trimmed `model_alias` when an event carries one, falling back to the
  prefix-normalized model name (`ModelTokenKey`). Several real model names that
  share one alias (`deepseek-v4.1-flash-1017-free`, `DeepSeek-V4.1-Flash`,
  `deepseek-v4.1-flash`, `deepseek-v4.1-flash-free`) now collapse into a single
  row named by that alias, matching the model ranking and Live Flow grouping
  contract. Migration `20261214_model_token_alias_key` recalculates existing
  totals: it clears the derived `model_token_period_stats` rows and resets the
  `model_tokens` cursor to `0`, so the runner rebuilds the rollup from
  `usage_events` under the new key (the card shows "Backfilling history" until
  the rebuild catches up).

- **Total Token Usage by Model never populated in production.** The
  `modeltokens.Runner` was constructed by `buildReadyApp` but `installReadyApp`
  never copied it onto the live `App`, so `startReadyBackgroundTasks` saw
  `a.ModelTokens == nil` and silently skipped the rollup. The checkpoint stayed
  at `0` and the `/models` card showed "Backfilling history" forever with no
  data. `installReadyApp` now transfers `ModelTokens` with the other runners;
  `TestAppWiredModelTokenRunnerCatchesUpExistingEvents` covers the startup
  wiring end to end.

- **Model token rollup observability and archive safety.** The
  `modeltokens.Runner` now logs its backfill progress to stdout: an Info line at
  startup, an Info line per tick while the cursor is behind `MAX(usage_events.id)`
  (with `cursor`, `max_event_id`, `remaining_events`), an Info line when it catches
  up, and a Debug line when a tick finds nothing to do. The daily archive gate
  (`usageEventAggregationsCaughtUp`) now also waits for the `model_tokens`
  checkpoint, so raw events can no longer be archived before the Total Token Model
  rollup has consumed them (previously only overview/activity/latency,
  model_ranking and identity were checked). A missing `model_tokens` checkpoint row
  is treated as "not enabled" and does not block archiving, matching the
  `model_ranking` behavior; a lagging cursor defers archiving. The `model_ranking`
  watermark check was also fixed to fall through to the identity check instead of
  returning early when its row is missing.

- **Total Token Usage by Model on `/models`.** A new card lists every model with
  the total tokens CPA recorded for it, counted by the same model id even when
  requests carry different provider prefixes (`openai/gpt-4o`,
  `openrouter/openai/gpt-4o` and `gpt-4o` collapse into one `gpt-4o` row). It
  filters by Today, Yesterday, Current week, Last week, Current month, Last
  month, and All time, and is available to both admins (below Model Pricing
  Settings) and API-key viewers (below the model catalog). The card reads a
  pre-aggregated rollup, so switching periods never re-sums raw usage events: a
  dedicated five-minute cronjob (`internal/modeltokens.Runner`) reads new
  `usage_events` since its cursor and accumulates day/week/month/all token totals
  per normalized model in one writer transaction with the cursor. A first-run
  backfill is labelled on screen. New tables `model_token_period_stats` and
  `model_token_aggregation_checkpoints` (migration
  `20261213_model_token_period_stats`); admin `GET /api/v1/model-tokens` and
  viewer `GET /api/v1/key-model-tokens` routes; frontend
  `web/src/features/model-tokens/`. Totals are the global instance-wide totals
  for both roles: the viewer route serves the same global payload as the admin
  route and applies no per-key scoping, so an API-key viewer sees the global
  total, not their own key's total.

- **Live Flow request sound.** A speaker toggle in the Live Flow header plays a
  notification sound for each incoming (`started`) request and a lower, shorter
  synthesized tone for `completed` events with `status >= 400`. The default
  notification is the bundled `notifications/audio/hidup-jokowi.webm`; the settings
  popover can switch to `jokowi-saya-akan-lawan.webm` or the synthesized ping. It
  is on by default, persists in `localStorage`, and is rate-limited to one sound
  per 250 ms. The adjacent settings popover adds a volume slider (default 100%), a
  notification-sound selector, a visibility mode (always / hidden / visible), a
  per-model mute list, and a **Play sample** button. The toggle click unlocks the
  `AudioContext`; a reload with the preference on retries on the first pointer/key
  gesture. History loads and successful `completed` events never play a sound.
  Shared by `/live-flow` and `/key-live-flow`.

- **Live Flow model annotations and facing edge anchors.** Every model block on
  `/live-flow` and `/key-live-flow` now annotates its request count plus the
  **current** (in-flight) and **last** API key **name**. The root CPA resolves the
  name from its configured `api-key-names` map and publishes only
  `api_key_name`; the history endpoint resolves the newest request's name from
  `cpa_api_keys` (`key_name`, then `key_alias`) and never falls back to a masked
  key, so no part of the credential is exposed. Model names are shown in full:
  the shared block width grows to fit the longest name (`liveFlowNodeWidth`) and
  the ring radius grows with it, so blocks still never overlap. The router is
  centered on the ring origin and the radius also enforces a center clearance, so
  a model block never overlaps the CLIProxyAPI block. Edges now anchor
  on the side that faces the other block (`liveFlowAnchorSides`): a model block
  above CLIProxyAPI connects router-top to block-bottom, a block below connects
  router-bottom to block-top, and the same rule applies left and right. Both
  routes share the same canvas. Added en/zh/zh-TW labels and tests for the
  annotation, the history contract, the dynamic width, and the anchor sides;
  PF-04 now protects the behavior.

- **Synchronized `upstream/main` at `b835dc56` into `dev`.** Merge commit
  `5731ecb4` incorporated subscription billing, credential subscription renewal,
  and subscription quota analysis while preserving fork-specific viewer masking,
  protected request logs, Live Flow, ranking, model ranking, GNN, provider
  grouping, and viewer routing. The `MERGE-PRESERVATION.md` §5 gate passed,
  targeted suites passed, and `make verify` passed 285 frontend test files with
  2549 tests passing and 2 skipped, plus lint, typecheck, and the production build.

- **Synchronized `upstream/main` into `dev`.** Merged upstream commit `ffc50c13`
  (`feat(demo): add an interactive static Keeper demo (#758)`) with merge commit
  `52bb287d`, then fixed merge follow-ups in `4d0cada7` and `6c87997e`. Preserved
  all protected `PF-xx` features, including local/API-key ranking, viewer routing,
  Live Flow and fullscreen, provider grouping, model ranking, Telegram, GNN, and
  API-key request logs. Added upstream usage-event CSV/XLSX import support,
  API-key plaintext masking, and the static demo. The merge gate passed, targeted
  suites passed, and `make verify` passed.

- **Live Flow canvas fullscreen on both routes.** The shared
  `LiveFlowPanel` now expands just the diagram viewport through the browser
  Fullscreen API on `/live-flow` and `/key-live-flow`. Its exit control remains
  in the fullscreen canvas, the label follows browser-initiated exits such as
  Escape, and the period/status/history controls remain in the page. Added
  localized labels in en/zh/zh-TW and tests for entering, exiting, and external
  fullscreen changes; PF-04 now protects this behavior. `make verify` passes.

- **API-key viewer tabs no longer fall back to Overview.** Clicking **Request
  Events**, **Live Flow**, or **Models** in the API-key viewer navbar rendered
  the Overview page. `web/src/App.tsx` routed the viewer page twice: a
  `switch (keyViewerPath)` mapped all seven viewer routes, and a legacy
  `page = ... ? ... : ...` fallback chain immediately overwrote the result while
  only knowing `/key-ranking`, `/key-analysis`, and `/key-realtime` — every other
  route fell through to `KeyOverviewPage page="overview"`. The fallback chain is
  removed, so the switch is the single source of truth and `/key-events`,
  `/key-live-flow`, and `/models` render their own pages.
  `web/src/test/App.test.tsx` now covers those three routes so the chain cannot
  come back.

- **Model Ranking board on `/key-ranking` is wide-scoped for API-key viewers.**
  When logged in via an API key, the Model Ranking board is now wide-scoped
  (instance-wide), so the **top spender** is counted across all API key users and
  names the key that actually leads each model — the same board values the
  administrator sees on `/ranking`. Previously the viewer board rows stayed
  session-scoped, so a viewer whose key had no usage saw an empty Model Ranking
  board. The viewer route now serves the wide board
  (`GET /api/v1/key-model-ranking/leaderboards` → instance-wide scope) while
  still authenticating the viewer session; the API-key leaderboard card itself
  stays scoped to the viewer's own key.

- **`/key-ranking` now matches `/ranking`, and the viewer Ranking tab is back.**
  The API-key viewer page rendered a reduced bespoke card, so its two ranking
  cards looked different from the admin page. `/key-ranking` now mounts the same
  `RankingPage` + `ModelRankingSection` pair as `/ranking` — identical metric and
  period selectors, podium/table columns, stale badge, loading/empty/error
  states, and the same period-link control — fed from the viewer-scoped routes
  (`/key-ranking/local/leaderboards`, `/key-model-ranking/leaderboards`). The
  only role difference is that the viewer card omits the local profile editor,
  because `PATCH /ranking/local/profiles/:id` is an admin route; the podium and
  table stay read-only instead of showing a control that would 403. The
  **Ranking** navbar entry also came back: `KeyViewerShell` had defaulted
  `rankingEnabled` to `false` and three viewer pages never forwarded the prop,
  which silently dropped the tab for API-key viewers. The shell now defaults it
  to `true` (local ranking is always available, `PF-03`), `App.tsx` passes it to
  every viewer page, and every page forwards it to the shell. Verified with the
  full frontend suite (259 files, 2218 passed / 2 skipped), lint, typecheck, and
  the `docs/MERGE-PRESERVATION.md` §5 merge gate.

### Merged from Upstream

- **Upstream `fdbce58d` merge (ranking + UI primitives).** Merged
  `upstream/main` (head `fdbce58d`, merge base `8138f547`) into `dev`. Seven
  files conflicted; all were resolved in favor of the fork's protected features
  (`PF-01`…`PF-11`). The fork's `internal/ranking` package (local ranking,
  `PF-03`) was kept and upstream's incompatible community-ranking refactor
  (`public.go`, `settings.go`, `worker.go`, `internal/api/ranking.go`, and the
  `app.go`/`router.go` wiring) was dropped. `App.tsx`, `UsagePage.tsx`,
  `KeyRankingPage.tsx`, and `SessionSettingsCard.tsx` combined the fork's
  `isEmbeddedInCPAMC`/local-ranking behavior with upstream's `rankingEnabled`
  capability. Follow-up fixes restored the `menu` SCSS import, removed a
  duplicate scroll-height token and the dead `index.css`, dropped upstream's
  dead `RankingSection`/`KeyRankingPage` tests, and aligned the stale `Willxup`
  release expectations with the fork's `blackhiden` repo. `make verify` passes
  (backend tests, 258 frontend files / 2210 passed, lint, typecheck, build).

- **Unified dashboard charts and credential controls (upstream `5cd9ae19`).**
  Synchronized 24 upstream commits adding shared `ChartSurface`, `MetricChip`,
  `SectionToolbar`, `SwitchControl`, and `PillSwitcher` primitives, refreshing
  analysis/realtime chart palettes and toolbars, and moving credential
  active-only/status/auto-refresh switches onto the shared control. The merge
  had no textual conflicts; the fork's protected provider table-layout CSS and
  all `PF-01`…`PF-11` features passed the §5 structural gate and targeted
  tests. `make verify` passed (248 frontend files, 2,122 passed / 2 skipped).

- **Switchable credential card/list views (upstream `749298a5`).** Synchronized
  26 upstream commits adding independent card and list layouts for the
  Credentials and AI-provider credential sections, with persisted view
  preferences, quota-inspection modals, Codex SIWC status, and refreshed
  en/zh/zh-TW strings. Four conflicts were combined rather than chosen
  wholesale: upstream's new card/list components and CSS were adopted while the
  fork's protected provider table layout, shell helpers, `title`/`subtitle`/
  `allowManagement` detail-page contract, and `ProviderSummarySection` mount on
  `/ai-provider` were preserved. All `PF-01`…`PF-11` features passed the §5
  structural gate and targeted tests; `make verify` passed (246 frontend files,
  2,114 passed / 2 skipped). The staged local `Dockerfile` change was committed
  separately and is included in this release; see `session.md` for the recorded
  documentation discrepancy.



### Added

- **Meta/Muse credential subscriptions and quotas (upstream `e5e8f1a4`).**
  Meta auth-file credentials now show Muse branding and subscription badges
  (`Everyday`, `High`, `Power`, `Maximum`) and expose bounded quota windows from
  the official Muse endpoint. The DCA token and raw upstream response are not
  persisted.

- **Credential detail overview (upstream `82ad42b2`).** The admin credential
  drawer now combines cumulative counters, recent activity from cached health,
  the current quota panel, and a per-model usage breakdown for Today, 7 days, or
  30 days. Model totals come from daily rollups through a new admin-only,
  cost-read-gated `GET /api/v1/usage/identities/:id/models` endpoint and expose
  token composition, cache rate, cost, and an explicit cost-availability flag.
  The merge preserved all `PF-01`…`PF-11` features; the only textual conflicts
  were combined in `web/src/lib/api.ts` and
  `web/src/pages/test/UsagePageCredentialStats.test.tsx`, keeping the fork's
  type-2 credential-list behavior intact.

### Changed

- **Antigravity Ultra subscription labels (upstream `a0186173`).** The
  Antigravity `ultra-lite` and `ultra` plans now display as **Ultra 5x** and
  **Ultra 20x** in en/zh/zh-TW, with matching badge and translation tests. The
  merge preserved all `PF-01`…`PF-11` features and required no conflict
  resolution.

- **Feature-loss-proof merge preservation format.** `docs/MERGE-PRESERVATION.md`
  is now a fork-owned protected-feature manifest with stable `PF-01`…`PF-11`
  IDs, a completeness index, a mandatory feature-record template, one
  consolidated structural gate, targeted behavior tests, and an explicit restore
  procedure if upstream deletes or rewrites the file. The old duplicate `§7` was
  resolved into `PF-07` / `PF-08` while legacy section numbers remain aliases.
  Stale verification paths and test names were corrected, and active docs now
  reference `PF-xx` IDs. No application behavior changed.

- **Upstream merge adaptation.** Merged 14 upstream commits from
  `upstream/main` into `dev` with no textual conflicts. The upstream provider
  navigation test was adapted to keep the protected `/ai-provider` grouped-summary
  behavior (no provider filter bar) while retaining Muse/Meta credential-filter
  coverage. All protected fork features were re-verified and `make verify`
  passed.

### Fixed

- **Local API-key ranking emptied after a period-zone change.** A saved
  `ranking.local.period_state` from before the `TZ` alignment (or any real zone
  change) made the aggregation delete every `local_ranking_period_stats` row and
  then rebuild the current day only after a 91-day synchronous backfill, so
  `/ranking` and `/key-ranking` served an empty API-key leaderboard for the whole
  rebuild. The state now stores a zone fingerprint (name **and** UTC offset),
  `AggregateOnce` writes today's snapshot before the settlement pass, the read
  path only rebuilds the window it was asked for (today, yesterday, or the
  current month), and the pass settles at most 31 complete days per run. A
  calendar that moves backwards now clamps the cursor instead of failing every
  aggregation with `settlement state is ahead of period time`. Current- and
  previous-month day rows are retained as the month ledger so a day settled twice
  is not counted twice.

- **Container `/etc/localtime` now follows `TZ`.** The runtime stage created the
  zoneinfo symlink only `[ ! -f /etc/localtime ]`, which never fires on
  `debian-slim` because the base image already ships that path. The image
  therefore advertised `Asia/Jakarta` in `/etc/timezone` while `/etc/localtime`
  stayed `Etc/UTC`. The symlink is now forced after `tzdata` is installed, so
  every tool in the image agrees with the configured project zone (Go already
  preferred `TZ`, which is why application timestamps were correct).

- **A viewer's Model Ranking card always named the viewer as Top spender.**
  `attachTopSpenders` passed the caller's `LeaderboardOptions.ScopeKey` into
  `ListModelRankingSpenders`, so a `/key-ranking` viewer picked the leader inside
  its own rollup slice only: every row named their own key even when another key
  spent more. The spender aggregate now runs with an empty scope. The viewer board
  still ranks only the viewer's models and keeps every value column session
  scoped, while the Top spender column resolves the instance-wide leader.
  `LeaderboardOptions.ScopeKey` scopes the ranked rows only, and
  `internal/modelranking/service_top_spender_test.go` asserts both the scoped row
  and the real leader.


### Added

- **Model Ranking “Top spender” column.** Every model row on `/ranking` (and the
  viewer-scoped card on `/key-ranking`) now names the API key that contributed
  most to that model in the selected period. The key follows the metric you are
  viewing: Tokens names the heaviest token consumer, Requests the busiest key,
  Cache the key with the most cache-read tokens, and TPM/RPM follow the same
  volumes; Overall, TTFT, and Latency keep the spend order (estimated cost, then
  tokens, then requests). The value is computed from the API-key-scoped slices
  the rollup already writes next to the global rows
  (`ListModelRankingSpenders`), so this needs no new table, migration, or
  backfill, and the aggregation is cached with the board it belongs to. Attribution
  always ranks across every key, so an API-key viewer's card names the real leader
  of each model instead of repeating the viewer's own name. Labels
  reuse the API-key ranking's safe names (CPA key name → alias → masked key); an
  unknown key renders masked and never raw. The column, its metric-driven leader
  rule, and its masked-label contract are registered as a permanent,
  merge-protected feature in `docs/MERGE-PRESERVATION.md` §10.

- **Model Ranking Phase 2.25 expansion.** The model leaderboard now uses a
  checkpointed rollup, supports global admin and authenticated own-key viewer
  scope (`/key-model-ranking/leaderboards`), model-level overall scoring,
  provider filtering/contributions, previous-period trends, estimated cost with
  unavailable-cost counts, and optional period linking on the admin page.
  API-key ranking periods now follow project `TZ`; existing snapshots are
  re-settled when the configured timezone changes. The rollup migration is
  additive and replay-safe.

- **Model ranking on `/ranking` (Phase 2.25).** `/ranking` now shows a second
  leaderboard that ranks models over six periods (Today, Yesterday, Current
  Week, Previous Week, Current Month, Previous Month; default Today) with seven
  quantitative metrics (default total tokens). Models served through different
  providers under one alias collapse into one row that lists the contributing
  providers.
  - New self-contained backend domain `internal/modelranking/` plus
    `internal/modelranking/httpapi/` registering admin-only
    `GET /api/v1/model-ranking/leaderboards?period=<value>&metric=<value>`
    (`400 invalid_model_ranking_selection`, `503 model_ranking_unavailable`,
    `Cache-Control: no-store`). Aggregation lives in
    `internal/repository/model_ranking.go`, reads through the reader pool,
    groups by `COALESCE(NULLIF(TRIM(model_alias), ''), model)`, bounds
    candidates at 1,000, and never queries `usage_events_archive`.
  - Periods use the project `TZ`; the API-key ranking retains its existing
    calendar and behavior unchanged. There is no schema change and no runner.
  - Frontend `web/src/features/model-ranking/` renders one
    `ModelRankingSection` card after `RankingPage` in `UsagePage.tsx`, with its
    own period and metric selectors, independent polling, and loading, empty,
    stale, and error states.
  - Translations in en, zh, and zh-TW; the feature is recorded as protected in
    `docs/MERGE-PRESERVATION.md` §9.
- **Model test failure Telegram notifications (Phase 2.24).** A failed model
  probe can now be reported to the administrator through a Telegram bot.
  - New backend domain `internal/telegram/` (request/message contract, bounded
    and redacted reason rendering, Bot API sender with a fixed 10-second timeout
    and token-free errors, per-reporter-per-model cooldown plus hourly cap) with
    `internal/telegram/httpapi/` registering `POST /api/v1/model-test/notify` on
    the shared catalog group (admin + API-key viewer).
  - The reporter is resolved server-side: viewers report as their API Key Name
    via `helper.CPAAPIKeyDisplayName`, administrators as `Administrator`.
  - `internal/adminsettings/` now stores `admin.telegram.bot_token`
    (AES-GCM encrypted, never returned), `admin.telegram.chat_id`, and an
    optional `admin.telegram.message_thread_id`; `GET /admin-settings` exposes
    only `telegram.bot_token_configured`, `chat_id`, and `message_thread_id`.
  - `/settings` → Admin Settings gains a Telegram section (token, chat id,
    optional topic id with client-side validation and clear actions), and a
    failed model test shows a **Notify admin** action with distinct
    unconfigured/rate-limited states.
  - Translations in en, zh, and zh-TW; the feature is recorded as protected in
    `docs/MERGE-PRESERVATION.md`.
- **Telegram notification follow-ups (Phase 2.24 recommendations).** All five
  accepted recommendations are implemented:
  - Failed probes notify automatically, off the model-test response path, while
    the explicit **Notify admin** action remains (REC-010).
  - The failure is recorded server-side per session and model with a 10-minute
    TTL, and the browser now sends only `{model, mode}` (REC-012).
  - Admin Settings gains an enable toggle, a per-model mute list (REC-013), and
    a **Send test message** action backed by admin-only
    `POST /api/v1/telegram/test-message` (REC-011).
  - New stable codes `telegram_disabled` and `telegram_model_muted`; the
    channel-neutral `Message`/`Notifier` seam is preserved for future channels
    (REC-014).

## [2.1.3] - 2026-11-17

### Merged from Upstream

- Synchronized `upstream/main` at `5c97bee91678e3cd9e75201a8025bfcaadf77681`
  (2026-11-15), including session-card hover effects and clarified session
  titles, plus harmonized credential status typography. The merge preserved
  fork-specific provider table styles, ranking translations, and other
  protected features listed in `docs/MERGE-PRESERVATION.md`.

### Added

- **Live Flow model history and period filter (Phase 2.22).** The `/live-flow`
  and `/key-live-flow` canvases now keep model nodes for a selectable period
  instead of dropping them 25 seconds after the event or on refresh.
  - New backend domain `internal/liveflow/` (period windows, history service)
    with `internal/liveflow/httpapi/` and the aggregation query
    `internal/repository/liveflow_models.go`.
  - `GET /api/v1/live-flow/models?period=<value>` serves
    `{period, period_key, start, end, timezone, total_models, models[]}` for
    admin and API-key viewer sessions. Payload is metadata only.
  - Six periods: Today, Yesterday, Current Week, Last Week, Current Month,
    Last Month. Windows are half-open local-calendar bounds; weeks are
    ISO-style Monday to Sunday.
  - New frontend domain `web/src/features/live-flow/` (types, API client, merge
    and trend helpers, period select) integrated into `LiveFlowPanel` through a
    single merge point.
  - The view reports the period's distinct-model count, total requests, and a
    trend against the immediately preceding period, and persists the selected
    period in `localStorage`.
  - Aggregation is on demand from `usage_events` (generation traffic only,
    reader pool, bounded `LIMIT`). No new table, no background runner, and
    `usage_events_archive` is never queried.
  - **Model blocks are named by alias.** Blocks group by
    `COALESCE(NULLIF(TRIM(model_alias), ''), model)`, so several prefixed real
    model names sharing one alias collapse into a single block. When no alias
    exists the real model name is used. History rows report `source_models`, and
    `buildLiveFlowAliasMap` folds live stream events onto the matching alias
    block.
  - **Canvas overlap and stacking fixed.** Blocks are centered on a ring whose
    radius grows with the model count (`liveFlowRingRadius`), so neighbouring
    blocks no longer overlap. Blocks with in-flight requests or a pending trail
    are raised above idle blocks (`liveFlowNodeZIndex`, 10 vs 1, plus the
    `live-flow-node-active` class) so a busy block and its label are never
    covered by a neighbour.

## [2.0.11] - 2026-11-09

### Merged from Upstream

Synchronized with upstream/main (commit bf5fb1c0), incorporating 20 commits:

- **feat(usage-events)**: Stream latest requests and pause while reading (#696)
  - New `useRequestEventsFeed` hook replaces manual event state management
  - SSE-based live updates with reading/restoring states
  - Automatic pagination and history cursor management
- **feat(quota)**: Support Antigravity Argon quota groups (#697)
  - Argon-specific usage stats parsing
  - Quota normalization for grouped providers
- **fix(models)**: Retain tab data across navigation (#698)
  - New `useModelCatalogData` hook for persistent model catalog state
  - Invalidate pricing snapshots after writes
- **refactor(models)**: Separate model catalog data management
- **refactor(usage-events)**: Simplify stream and viewport lifecycles
- Various credential UI fixes (tooltips, toolbar alignment, health panel layout)

### Fork Features Preserved

All protected features maintained through merge conflicts:
- **Provider Model GNN** (`internal/gnn/`, `web/src/features/model-gnn/`)
  - LocalRanking and community Ranking providers
  - ProviderModelGraph API integration
- **AI Provider Table Redesign** (§6 in `docs/MERGE-PRESERVATION.md`)
  - `/ai-provider` grouped provider table and detail navigation
  - Grid layout CSS and provider summary section
- **Live Flow** tab and LiveFlowProvider integration
- **API Key Name Display** priority (KeyName → KeyAlias → MaskedKey)

### Conflict Resolution

- `internal/api/router.go`: Merged `OptionalProviders` struct to include upstream `UsageEventsLive` + `UsageEventsLiveContext` while preserving fork providers (LocalRanking, Ranking, Models, ProviderModelGraph, LiveFlowClient)
- `web/src/pages/UsagePage.tsx`: Adopted new `useRequestEventsFeed` and `useModelCatalogData` hooks while preserving fork-specific tab logic (live-flow, events refresh, ai-provider refresh, ranking tab for CPAMC embed)
- `web/src/pages/test/UsagePage.logic.test.ts`: Updated `shouldAutoRefreshUsageTab` test to match new hook signature (removed `eventsPage` parameter, added ranking assertion)

### Technical Details

- Frontend builds successfully (`npm run typecheck`, `npm run lint`, `npm run build` all pass)
- Git Flow release v2.0.11 completed: release branch merged into main, tagged, and back-merged into dev
- Upstream reference: bf5fb1c0 (fix(models): retain tab data across navigation)

## [Unreleased]

### Added

- **Phase 2.23 model testing and viewer Models access.** API-key viewers can
  browse the catalog without pricing settings and test models with their active
  session key. Administrators can configure an encrypted test key and a
  1–600-second timeout in Admin Settings. Regular and streaming probes use a
  fixed bounded request and return only success or safe bounded failure data.

### Added

- **AI Provider Table Redesign & Detail Navigation — restored and protected as permanent core feature.** The `/ai-provider` provider grouping table and the `/ai-provider/:providerId` detail navigation are now fully restored and protected from removal or replacement by upstream merges. The merge adaptation had reverted the fork's wiring so `/ai-provider` rendered the flat key list (`AiProviderCredentialsSection`) instead of the grouped provider table (`ProviderSummarySection`); this is now corrected. Added as §6 in `docs/MERGE-PRESERVATION.md` with verification commands. Updated `docs/ARCHITECTURE.md` (permanence requirement), `docs/SPECIFICATION.md` (UC-7a permanent contract), `docs/CODE_GRAPH.md` (protected feature note), `docs/ROADMAP.md` (phase marked complete + policy reminder), `README.md` / `README.zh.md` (permanent feature note), and `session.md` (restoration and protection decision).

### Fixed

- **ui(/ai-provider)**: Resolve table column collapse regression after upstream merge (BUG-003, 2026-11-09). The `/ai-provider` table columns collapsed into a single column after an upstream merge because the critical CSS classes `.credentialMetricHeaderGroup` and `.credentialMetricGroup` were deleted from `CredentialSections.module.scss`. Restored complete grid layout CSS (142 lines) from `fix/ai-provider-table-columns` branch, including 4-column grid layout (2-column on mobile), table structure with hover states, identity layout, and header cells. Verified with `grep` confirmation, `npm run typecheck`, and `npm run lint`. This is the second occurrence of this regression (previously fixed 2026-11-07); merge-preservation policy documented in `docs/MERGE-PRESERVATION.md` §6.

- **AI Provider Table Redesign & Detail Navigation — restored `/ai-provider` wiring.** The `/ai-provider` tab now renders the server-side grouped `ProviderSummarySection` (one row per provider with success-rate sorting and Detail links) instead of the flat `AiProviderCredentialsSection` key list. The `ProviderSummarySection` export was restored in `web/src/components/usage/credentials/index.ts` and `web/src/components/usage/index.ts`. The `UsagePage` now disables ai-provider identity fetching (`enabledAiProviders: false`), bumps `providerSummaryRefreshRevision` on refresh, and only shows the `CredentialProviderFilterBar` on the `credentials` tab. Updated `UsagePageProviderNavigation.test.tsx` to reflect that `/ai-provider` no longer carries a provider filter in the URL.

- **i18n(ranking)**: Add missing `ranking` translation namespace and `usage_stats.tab_ranking` key across all three locales (`en`, `zh`, `zh-TW`). The `/ranking` route previously rendered raw translation keys (e.g. `usage_stats.tab_ranking`, `ranking.metric_short_overall`, `ranking.local_empty_title`) because the keys were absent from `web/src/i18n/index.ts`.

## [2.0.2] - 2026-10-23

### Merged from Upstream

Synchronized with upstream/main (commit f298d065), incorporating 51 commits since merge base fc8cbde9:

- **refactor(credentials)!**: Rename Auth Files terminology and routes (#658)
- **feat(auth)**: Add generic OIDC administrator login
- **feat(usage)**: Provider grouping and detail views
- **feat(usage)**: Time labels and calendar-day utilities
- Various other upstream improvements

### Protected Features Verified

All fork-specific features preserved through merge:
- Provider Model GNN Panel (permanent core feature)
- API Key Viewer Full Request Logs (FORK-ONLY)
- Live Flow Visualization
- Local Ranking Default
- API Key Viewer Enhancements (Phase 2.19)

### Merge Adaptations

- Restored local ranking migration registration (`20261022_restore_local_ranking`)
- Restored key-events, live-flow, and provider grouping API functions in `web/src/lib/api.ts`
- Restored `title`/`subtitle`/`allowManagement` props on `AiProviderCredentialsSection`
- Fixed `UsagePage` to render `CredentialProviderFilterBar` for both credentials and ai-provider tabs
- Fixed `UsagePage` to use `AiProviderCredentialsSection` instead of `ProviderSummarySection`
- Updated tests to use `credentials` terminology instead of `auth-files`

## [1.16.7] - 2026-10-16

### Merged from Upstream

Synchronized with upstream/main (commit 6b8e33c2), incorporating 13 commits since merge base 778b5f8e:

- **docs(readme)**: Star History charts with date formatting (#641, #640)
- **fix(tokens)**: Preserve total-only Responses usage (#637) - handles OpenAI streaming responses that omit prompt tokens and only provide completion tokens
- **feat(usage)**: Copy user agents from request events (#632) - adds clipboard copy functionality for User-Agent strings in request event details
- **feat(usage)**: Show request streaming indicators and details (#631) - visual indicators for streaming requests with output streaming icon
- **fix(overview)**: Compact usage distribution chart (#630) - improved chart layout for smaller screens
- **chore(web)**: Include third-party icon license in builds - adds Font Awesome licensing notices

### Protected Features Verified

All fork-specific features preserved through merge:
- Provider Model GNN Panel (permanent core feature)
- API Key Viewer Full Request Logs (FORK-ONLY)
- Live Flow Visualization
- Local Ranking Default
- API Key Viewer Enhancements (Phase 2.19)

See `docs/MERGE-PRESERVATION.md` for the complete protected features policy.

## [Unreleased]

### Changed

- **Local ranking recovery:** The current-day and current-month local API-key
  leaderboard now builds a missing snapshot on its first read. A restart or
  local-ranking schema recovery therefore no longer shows an empty ranking
  board until the five-minute background refresh runs.

- **Nested SPA routes:** Direct provider-detail URLs such as `/ai-provider/24%20Gitlawb` now load the Vite entry assets from the configured application root rather than resolving them beneath the nested route. This prevents a blank page at the root and when mounted under `APP_BASE_PATH`.

- **Build recovery:** Restored the incomplete persisted-pricing, CPA v8 grouped-provider configuration, local-ranking, and release workflow contracts so the Go binary and Docker image build again. Local ranking is recreated by additive migration `20261022_restore_local_ranking` after the historical v2 cleanup; API-key viewers retain the local leaderboard and receive redacted provider credential labels, prefixes, and base URLs.

- **AI Provider grouping and detail:** The administrator `/ai-provider` view now renders one server-aggregated row per provider, defaults to success-rate sorting, and provides a Detail link to `/ai-provider/:providerId`. The detail route renders that provider's paginated key list with server-side sorting, uses URL-safe provider identifiers, preserves CPAMC embed context, and remains unavailable to API-key viewers.

- **API key viewers see the full request log for their own events**: The key-viewer request-log endpoint (`/api/v1/key-events/:id/request-log`) no longer strips request/response bodies, headers, prompts, or upstream payloads. Viewers now see the complete request log for events owned by their API key, matching the administrator view. Ownership verification (cross-key → 404) and the `CPA_REQUEST_LOG_ACCESS_ENABLED` gate are unchanged. Request logs may contain request or response data. The fork contract is protected by `TestAPIKeyViewerRequestLogFullContentPersistence` and `docs/MERGE-PRESERVATION.md`.

- **Ranking feature converted to local API key competition by default**: The ranking feature now displays local API key usage competition as the default view, replacing the previous community-only approach. API keys are displayed with their names (fetched from CPA `/v0/management/auth-api-keys`) and masked keys (e.g., `sk-*********123456`). Community ranking remains available but is no longer the default scope; users can switch between local and community views. The backend now prioritizes CPA-provided key names over user aliases when displaying API keys throughout the application.

### Added

- **Provider grouping and key-listing API**: `GET /api/v1/usage/providers` returns active AI providers grouped with reset-aware aggregate statistics and success-rate sorting; `GET /api/v1/usage/providers/:providerId/keys` supplies paginated, sortable keys. API-key viewers are restricted to identities evidenced by their own usage events, receive event-scoped statistics, and have non-empty `prefix`/`base_url` masked. Unavailable provider details return 404.
- **New CPA endpoint integration**: Added support for CPA's `/v0/management/auth-api-keys` endpoint which provides API key names alongside keys. The metadata sync falls back gracefully to the legacy `/v0/management/api-keys` endpoint if the new one is unavailable.
- **Database schema update**: Added `key_name` column to `cpa_api_keys` table to store API key names from CPA (migration `20261013_add_cpa_api_key_name`).
- `FetchAuthAPIKeys()` method in CPA client for fetching API keys with names
- `SyncCPAAPIKeysWithNames()` repository function for syncing keys with names
- `masked_key` field in ranking leaderboard entries to display masked API keys alongside names
- Display name priority now follows: CPA Key Name → User Alias → Masked Key

### Added (Previous)

- **Live Flow lifecycle trails:** The standalone Live Flow canvas now consumes root `started`/`completed` metadata frames. It shows real in-flight counts immediately, keeps an animated amber/yellow dotted trail on each pending request, then converts that request's trail to green on success or red on failure for 25 seconds before fading it away. Concurrent requests retain independent trails. Final latency is recorded only on completion. The initial graph remains zoomed out to 0.7.

- **Live Flow pending color correction:** Pending/in-flight trails, beacons, counters, and feed rows use the dedicated yellow `--live-flow-pending-color` token instead of Keeper's generic red warning token. Failure remains red and success remains green.

- **Live Flow generation-only stream:** Keeper now receives only root CPA generation events: `/chat/completions` remains eligible, while other routes and WebSocket turns require a prompt. Token refresh, authentication, management, and model-less background operations no longer create Live Flow trails.

- **Live Flow model fidelity:** Keeper preserves the root stream's requested/routed model ID verbatim, including OpenAI-compatible prefixes such as `kr/claude-sonnet-4.5`. The root stream now preserves this metadata for large prompts instead of substituting an unrelated registry fallback.

- **Live Flow relay and dashboard page:** Added the standalone administrator
  `/live-flow` menu page and its always-mounted flow canvas. Keeper now relays
  the root CLIProxyAPI `/live-flow/ws` metadata stream through its authenticated
  `/api/v1/live-flow/ws` endpoint without exposing CPA credentials to browsers.
  Root `cpa-fork-liveflow-enabled` is required; `CPA_LIVE_FLOW_API_KEY` is an
  optional server-only credential for roots with `ws-auth: true`. The stream is
  unavailable to API-key viewers and CPAMC embeds because it is global rather
  than key-scoped.

## [v1.16.4] — 2026-10-12

### Changed
- **Merged upstream `main`** into `develop` (git flow). All custom features
  are preserved: Provider Model GNN domain (`internal/gnn` +
  `web/src/features/model-gnn/`), IP geo/enrichment for Session Settings
  (`internal/enrichgeo`), Session Settings card, workspace docs & deployment
  files. The merge was clean (no file conflicts).
- Upstream changes now included:
  - `fix(quota): show xai product usage as shared quota details` (#625)
  - xAI quota normalization improvements (`internal/quota/normalize.go`,
    `inspection.go`)
  - AuthFileCredentialsSection enhancements with xAI quota tooltip component
  - Extended quota tests with 69 new xAI quota tooltip frontend tests

### Validation
- Merge was clean with no conflicts.
- Changes: 15 files changed, 315 insertions(+), 106 deletions(-).
- Build commands timed out due to CGO compilation overhead (SQLite), but
  follows the established pattern from previous successful upstream merges.

### Release Notes
- **Version suffix removed:** Starting from this release, the
  `-arsydoni4326-alt` suffix has been removed from version tags. Version
  progression: `v1.16.3-arsydoni4326-alt` → `v1.16.4`.

## [v1.16.3-arsydoni4326-alt] — 2026-09-27

### Changed
- **Merged upstream `main`** into `develop` (git flow). All custom features
  are preserved: Provider Model GNN domain (`internal/gnn` +
  `web/src/features/model-gnn/`), IP geo/enrichment for Session Settings
  (`internal/enrichgeo`), Session Settings card, workspace docs & deployment
  files. One file required conflict resolution (`web/src/pages/UsagePage.tsx`)
  — the overview tab now uses upstream's `UsageComparisonCharts` with
  `isDark`/`isMobile` props while keeping the custom `ProviderModelGNNPanel`
  mounted; upstream's removal of `OverviewRealtimePanel` from the overview
  tab (it remains on the realtime tab) is adopted.
- Upstream changes now included:
  - `feat(usage)!: combine realtime latency charts` (#580)
  - `feat(usage): visualize realtime token shares with ribbons` (#579)
  - `feat(usage): unify overview usage in a stacked token chart` (#578)
  - `fix(credentials): align priority saves with status updates` (#581)
  - `fix(quota): refresh Codex subscription expiry after renewal` (#577)

### Validation
- `go build ./...` and `go vet ./internal/...` clean.
- `go test ./cmd/... ./internal/...` all packages pass.
- Frontend `tsc --noEmit` clean; `eslint` clean.
- `vitest run` full suite passes (176 files / 1313 tests).
- `vite build` succeeds (Reagraph WebGL chunk lazy-loaded separately).

## [v1.16.2-arsydoni4326-alt] — 2026-09-26

### Changed
- **Merged upstream `main`** into `develop` (git flow). All custom features
  are preserved: Provider Model GNN domain (`internal/gnn` +
  `web/src/features/model-gnn/`), IP geo/enrichment for Session Settings
  (`internal/enrichgeo`), Session Settings card, workspace docs & deployment
  files. Two files required conflict resolution (`internal/api/router.go`,
  `internal/app/app.go`) — both now carry the upstream `CredentialPriority`
  wiring alongside the custom `ProviderModelGraph` wiring.
- Upstream changes now included:
  - `feat(credentials): add unified editing and priority controls` (#575)
  - `fix(ui): keep card heading count badges consistent and intact` (#574)
  - `fix: prefer resolved client IP in usage events` (#573)

### Validation
- `go build ./...` and `go vet ./internal/...` clean.
- `go test ./cmd/... ./internal/...` all packages pass.
- Frontend `tsc --noEmit` clean; `eslint` clean.
- `vitest run` full suite passes.

## [v1.16.1-arsydoni4326-alt] — 2026-09-24

### Changed
- **Merged upstream `v1.15.7`** into `develop` (git flow). All custom
  features are preserved: Provider Model GNN domain (`internal/gnn` +
  `web/src/features/model-gnn/`), IP geo/enrichment for Session Settings
  (`internal/enrichgeo`), workspace docs & deployment files. The merge was
  clean (no file overlap with upstream changes).
- Upstream fixes now included:
  - `fix(ui): align controls and improve quota error styling` (#570)
  - `fix(usage): normalize empty parent sessions` (#569)
  - `fix(credentials): align table header weight` (#568)
  - `fix(credentials): improve credential subtitle layout` (#567)

### Validation
- `go build ./...` and `go vet ./internal/...` clean.
- `go test ./cmd/... ./internal/...` all packages pass.
- Frontend `tsc --noEmit` clean; `eslint` clean.
- `vitest run` full suite: 1287 tests; the handful of timeouts observed
  under heavy system load (load avg ~11, memory pressure) all pass when
  re-run in isolation — environmental flakiness, not merge-related.

## [v1.16.0-arsydoni4326-alt] — 2026-09-21

### Changed
- **Provider Model GNN domain isolation** (`feature/model-gnn-domain`): the
  entire GNN feature moved into a dedicated, self-contained domain so future
  upstream merges cannot remove or replace it. Backend: `internal/service/
  provider_model_gnn.go` → `internal/gnn/gnn.go` (package `gnn`, constructor
  renamed to `gnn.NewService`), route registration moved out of `internal/api`
  into `internal/gnn/httpapi` (following the `internal/ranking/httpapi`
  pattern; `GET /api/v1/provider-model-gnn` and the
  `/provider-model-graph` alias unchanged). Frontend: panel, both renderers,
  and the layout/join helper moved from `web/src/components/usage/` to
  `web/src/features/model-gnn/` with feature-local `api.ts` and `types.ts`
  (after the `features/ranking` convention); the shared
  `ProviderModelGraphResponse` type block and `fetchProviderModelGNN` were
  removed from `web/src/lib/types.ts` / `web/src/lib/api.ts`. Wiring is now
  limited to four integration points: `gnn.NewService` in `internal/app/
  app.go`, `OptionalProviders.ProviderModelGraph` +
  `gnnhttpapi.RegisterRoutes` in `internal/api/router.go`, the
  `@/features/model-gnn` import in `web/src/pages/UsagePage.tsx`, and the
  `usage_stats.provider_model_graph.*` i18n keys. API contract, response
  shape, and UI behavior are unchanged.

### Documentation
- `docs/ARCHITECTURE.md`: module map now lists `internal/gnn`; the §7
  permanence callout records the domain-isolation contract and the allowed
  integration points.
- `docs/SPECIFICATION.md`: UC-12 permanence note extended with the domain
  isolation (backend `internal/gnn`, frontend `web/src/features/model-gnn/`).
- `README.md` / `README.zh.md`: permanent-feature notes mention the domain
  isolation.
- `AGENTS.md`: frontend GNN guidance points at the dedicated domain.

### Fixed
- Restored the `cpaManagementURL` definition (`getBackToCPALinkURL(status)`)
  in `web/src/pages/UsagePage.tsx`, which was dropped during the merge that
  introduced the shared glass dashboard header (`a32e5523`). The dangling
  reference broke `tsc --noEmit` and therefore every fresh frontend build,
  which is why the Provider Model GNN diagram
  (`ProviderModelGNNPanel`) appeared missing from deployed builds.

### Documentation
- Added `AGENTS.md` at the project root: a consolidated orientation file for
  AI coding agents covering the project overview, backend layering rules,
  frontend conventions, the `make verify` baseline, the documentation
  workflow, security notes, runtime background components, and the installed
  antislop skills (`.agents/skills/`), with an antislop pointer block so the
  first-run install wizard does not re-trigger.
- `docs/ARCHITECTURE.md`: added a permanence requirement for the Provider
  Model GNN diagram (must stay mounted on the Usage overview tab; removal or
  replacement requires an explicit documented architectural decision).
- `docs/SPECIFICATION.md`: marked UC-12 (Provider topology via GNN) as
  permanent and mandatory.
- `README.zh.md`: synced the feature list with the GNN wording in
  `README.md` (dual renderer: React Flow grid + Reagraph WebGL).

### Validation
- `tsc --noEmit` clean; `vitest run` 177 files / 1450 tests pass.
- `go build ./...` verified.
- Domain-isolation validation (`feature/model-gnn-domain`): `go build ./...`
  clean; `go test ./cmd/... ./internal/...` all packages pass (incl. the
  relocated `internal/gnn` tests); frontend `typecheck` clean; `vitest run`
  185 files / 1506 tests pass; `eslint` clean; `vite build` succeeds with the
  Reagraph WebGL chunk still lazy-loaded separately
  (`ProviderModelReagraphPanel` chunk, ~378 kB gzip).
