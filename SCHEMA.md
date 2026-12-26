# CPA Usage Keeper Schema

`internal/entities` is the schema source of truth. SQLite schema changes are
applied through ordered additive migrations in `internal/repository/migration`.
The application stores its database at `WORK_DIR/app.db` in this deployment;
fresh default deployments use the path documented in `docs/CONFIGURATION.md`.

## Core tables

| Table | Purpose |
| --- | --- |
| `usage_events` | Durable raw CPA usage events. |
| `redis_usage_inboxes` | At-least-once ingest inbox before event processing. |
| `cpa_api_keys` | CPA API-key metadata, display data, local-ranking profile fields, and per-key credential-access flags. |
| `cpa_api_key_identities` | Per-API-key grants linking a native CPA key to `usage_identities` credentials. |
| `usage_identities` | Aggregated credential and provider identity data. |
| `usage_overview_hourly_stats`, `usage_overview_daily_stats`, `usage_activity_stats`, `usage_latency_stats` | Derived analytics rollups. |
| `usage_aggregation_checkpoints` | Optimistic-concurrency progress cursors for rollup pipelines. |
| `model_ranking_period_stats` | Checkpointed model/provider/API-key contributions by day, ISO week, month, and five-minute peak bucket. The empty `scope_key` is the global admin population; an API group key scopes viewer rows. |
| `model_ranking_aggregation_checkpoints` | Incremental model-ranking raw-event cursor. Rollup rows and cursor advance in one writer transaction. |
| `model_token_period_stats` | Prefix-normalized per-model token totals by day, ISO week, month, and all time. Primary key `(period_kind, period_key, model_key)`. |
| `model_token_aggregation_checkpoints` | Incremental Total Token Model raw-event cursor. Rollup rows and cursor advance in one writer transaction. |
| `app_settings` | Typed application state, including ranking state. |

## Local ranking storage

`local_ranking_period_stats` stores one aggregate per API key for each active
local-ranking period: today, yesterday, the current month, and the previous
month. Its composite primary key is `(period_kind, period_key, api_key_id)`.
The local leaderboard joins these rows to `cpa_api_keys` for display metadata.
Monthly rows are cumulative, so the day rows of the current and previous month
are retained as the ledger that lets a day be settled again without counting it
twice; day rows outside those two months are pruned.

The `ranking.local.period_state` JSON setting in `app_settings` records the
settlement cursor (`last_settled_day`), the local period-zone fingerprint
(`period_timezone`, `period_offset_seconds`), and the `current_month_rebuild`
flag. A change of the zone name **or** offset invalidates every snapshot: the
rows are cleared, the cursor moves to just before the previous month window so
the background pass can rebuild it, and the current month is rebuilt from its
complete days on the next current-month read.

The `20261022_restore_local_ranking` migration recreates this table and the
nullable `cpa_api_keys.local_ranking_avatar_id` column after the v2 cleanup.
Current-day, yesterday, and current-month snapshots are created on the first
applicable leaderboard read when absent, then refreshed by the five-minute
background runner.

## Credential access grants

Migration `20261214_key_credential_grants` creates `cpa_api_key_identities`
(one row per native CPA API key and granted `usage_identities` credential), and
`20261214_key_credential_permissions` adds the `cpa_api_keys` flags
`can_view_identity_detail` and `can_refresh_quota`. Both flags default to `false`
and stay true only while at least one grant remains. The API-key viewer session
returns `has_credentials`, and the viewer `/key-credentials` routes require a
native CPA key with at least one grant.

## Model ranking expansion storage

Migration `20261119_model_ranking_rollups` creates the model-ranking rollup and
checkpoint tables. Each retained usage event contributes to global and, when an
API group key exists, scoped rows for day/week/month periods. Provider is a row
dimension; the service folds providers into alias-collapsed models for display.
Known costs are summed and rows without an explicitly available cost increment
`unavailable_cost_count`; missing cost is never interpreted as zero.

The model-ranking cursor is advanced only after the corresponding rollup page
commits. Archive cleanup treats the rollup as an additional catch-up boundary
when its table exists, while legacy fixtures/databases without the table retain
the prior three-checkpoint behavior. The API-key ranking period state records
the project timezone and clears stale local snapshots when `TZ` changes so the
next aggregation settles them under the new calendar.

`repository.BackfillModelRankingRollups(ctx, db, now, maxPages)` provides a
bounded, resumable backfill entry point. It reports processed events, the last
committed checkpoint and whether it is caught up; rerunning resumes from that
cursor. The live single-writer usage runner performs the same incremental page
work and shares the reader page when its cursor matches the existing rollups.

## Total Token Model storage

Migration `20261213_model_token_period_stats` creates
`model_token_period_stats` and `model_token_aggregation_checkpoints`. Each
retained usage event contributes one row per day, ISO week, month, and the
single `all` period, keyed by the trimmed model alias when present, otherwise
the prefix-normalized model name (`ModelTokenKey`; `NormalizeModelTokenKey`
strips everything up to the last `/`). Several real model names that share one
alias collapse into a single row, matching the model ranking and Live Flow
grouping contract. Migration `20261214_model_token_alias_key` switches an
existing database from the name key to the alias key: it clears the derived
`model_token_period_stats` rows and resets the `model_tokens` cursor to `0`, so
the runner rebuilds the rollup from `usage_events`. The dedicated
`modeltokens.Runner` cronjob reads new events since its cursor in bounded pages
and upserts the token and request increments in the same writer transaction that
advances the cursor, so replaying a page after a failure cannot double count.
The read path (`ListModelTokenPeriodStats`) is a single indexed lookup per
period, so a page visit never re-sums raw events. The cursor is compared with
`MAX(usage_events.id)` to label a first-run backfill on screen. The daily
archive gate (`usageEventAggregationsCaughtUp`) also waits for the
`model_tokens` checkpoint, so raw events are never archived before the rollup
has consumed them; a missing checkpoint row is treated as "not enabled" and
does not block archiving.

## Migration and operational rules

- Migrations are forward-only and recorded in `schema_migrations`.
- SQLite uses one writer connection and a read pool; SQL belongs in
  `internal/repository`.
- Backups contain all persisted data, including raw events and API-key values,
  and must be filesystem-protected.

For entity fields and migration ordering, consult
`/home/denny/Project/cpa/CLIProxyAPI/cpauk/internal/entities` and
`/home/denny/Project/cpa/CLIProxyAPI/cpauk/internal/repository/migration`.