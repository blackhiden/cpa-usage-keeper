package repository

import (
	"context"
	"fmt"
	"strings"
	"time"

	"cpa-usage-keeper/internal/entities"
	"cpa-usage-keeper/internal/timeutil"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/plugin/dbresolver"
)

const (
	modelTokenRollupBatchSize  = 1000
	modelTokenRollupInsertSize = 100
	modelTokenCheckpointName   = "model_tokens"
)

const modelTokenEventProjectionColumns = "id, model, model_alias, timestamp, total_tokens"

// NormalizeModelTokenKey strips any provider prefix so the same model id counts
// once: openai/gpt-4o, openrouter/openai/gpt-4o and gpt-4o all become gpt-4o.
func NormalizeModelTokenKey(model string) string {
	trimmed := strings.TrimSpace(model)
	if index := strings.LastIndex(trimmed, "/"); index >= 0 {
		trimmed = strings.TrimSpace(trimmed[index+1:])
	}
	return trimmed
}

// ModelTokenKey returns the rollup key for one event: the trimmed model alias
// when present, otherwise the prefix-normalized model name. Several real model
// names that share one alias collapse into a single row, matching the model
// ranking and Live Flow grouping contract.
func ModelTokenKey(model string, alias *string) string {
	if alias != nil {
		if trimmed := strings.TrimSpace(*alias); trimmed != "" {
			return trimmed
		}
	}
	return NormalizeModelTokenKey(model)
}

func EnsureModelTokenCheckpoint(ctx context.Context, db *gorm.DB, now time.Time) error {
	if db == nil {
		return fmt.Errorf("database is nil")
	}
	normalized := timeutil.NormalizeStorageTime(now)
	row := entities.ModelTokenAggregationCheckpoint{Name: modelTokenCheckpointName, CreatedAt: normalized, UpdatedAt: normalized}
	if err := db.Clauses(dbresolver.Write).WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
		return fmt.Errorf("ensure model token checkpoint: %w", err)
	}
	return nil
}

func ModelTokenCheckpoint(ctx context.Context, db *gorm.DB) (int64, error) {
	if db == nil {
		return 0, fmt.Errorf("database is nil")
	}
	var checkpoint entities.ModelTokenAggregationCheckpoint
	err := db.Clauses(dbresolver.Read).WithContext(ctx).Where("name = ?", modelTokenCheckpointName).Take(&checkpoint).Error
	if err != nil && err != gorm.ErrRecordNotFound {
		return 0, fmt.Errorf("load model token checkpoint: %w", err)
	}
	return checkpoint.LastAggregatedUsageEventID, nil
}

// ModelTokenMaxEventID returns the newest usage event id so the read path can
// tell whether the rollup has caught up with ingestion.
func ModelTokenMaxEventID(ctx context.Context, db *gorm.DB) (int64, error) {
	if db == nil {
		return 0, fmt.Errorf("database is nil")
	}
	var maxID int64
	if err := db.Clauses(dbresolver.Read).WithContext(ctx).Model(&entities.UsageEvent{}).Select("COALESCE(MAX(id), 0)").Scan(&maxID).Error; err != nil {
		return 0, fmt.Errorf("load model token max event id: %w", err)
	}
	return maxID, nil
}

// AggregateModelTokenPage commits one bounded page of rollup rows and the
// matching cursor together. Replaying a page after failure cannot double count.
func AggregateModelTokenPage(ctx context.Context, db *gorm.DB, now time.Time) (int, bool, error) {
	if db == nil {
		return 0, false, fmt.Errorf("database is nil")
	}
	if err := EnsureModelTokenCheckpoint(ctx, db, now); err != nil {
		return 0, false, err
	}
	var checkpoint entities.ModelTokenAggregationCheckpoint
	if err := db.Clauses(dbresolver.Read).WithContext(ctx).Where("name = ?", modelTokenCheckpointName).Take(&checkpoint).Error; err != nil {
		return 0, false, fmt.Errorf("load model token checkpoint: %w", err)
	}
	var rows []entities.UsageEvent
	if err := db.Clauses(dbresolver.Read).WithContext(ctx).Model(&entities.UsageEvent{}).
		Select(modelTokenEventProjectionColumns).
		Where("id > ?", checkpoint.LastAggregatedUsageEventID).
		Order("id ASC").Limit(modelTokenRollupBatchSize).Find(&rows).Error; err != nil {
		return 0, false, fmt.Errorf("load model token aggregation page: %w", err)
	}
	if len(rows) == 0 {
		return 0, true, nil
	}
	next := rows[len(rows)-1].ID
	if err := ApplyModelTokenAggregationPage(ctx, db, checkpoint.LastAggregatedUsageEventID, next, rows, now); err != nil {
		return 0, false, err
	}
	return len(rows), len(rows) < modelTokenRollupBatchSize, nil
}

func ApplyModelTokenAggregationPage(ctx context.Context, db *gorm.DB, expectedCursor, nextCursor int64, events []entities.UsageEvent, now time.Time) error {
	if db == nil {
		return fmt.Errorf("database is nil")
	}
	if nextCursor <= expectedCursor {
		return fmt.Errorf("invalid model token cursor advance %d -> %d", expectedCursor, nextCursor)
	}
	prepared := buildModelTokenRollupRows(events, timeutil.NormalizeStorageTime(now))
	return ApplyModelTokenRollupRows(ctx, db, expectedCursor, nextCursor, prepared, now)
}

func ApplyModelTokenRollupRows(ctx context.Context, db *gorm.DB, expectedCursor, nextCursor int64, prepared []entities.ModelTokenPeriodStat, now time.Time) error {
	if db == nil {
		return fmt.Errorf("database is nil")
	}
	if err := EnsureModelTokenCheckpoint(ctx, db, now); err != nil {
		return err
	}
	if err := db.Clauses(dbresolver.Write).WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for start := 0; start < len(prepared); start += modelTokenRollupInsertSize {
			end := min(start+modelTokenRollupInsertSize, len(prepared))
			batch := prepared[start:end]
			updates := map[string]any{
				"total_tokens":  gorm.Expr("total_tokens + excluded.total_tokens"),
				"request_count": gorm.Expr("request_count + excluded.request_count"),
				"updated_at":    timeutil.FormatStorageTime(now),
			}
			if err := tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "period_kind"}, {Name: "period_key"}, {Name: "model_key"}},
				DoUpdates: clause.Assignments(updates),
			}).Create(&batch).Error; err != nil {
				return fmt.Errorf("upsert model token rollups: %w", err)
			}
		}
		result := tx.Model(&entities.ModelTokenAggregationCheckpoint{}).
			Where("name = ? AND last_aggregated_usage_event_id = ?", modelTokenCheckpointName, expectedCursor).
			Updates(map[string]any{"last_aggregated_usage_event_id": nextCursor, "updated_at": timeutil.FormatStorageTime(now)})
		if result.Error != nil {
			return fmt.Errorf("advance model token checkpoint: %w", result.Error)
		}
		if result.RowsAffected != 1 {
			return fmt.Errorf("model token checkpoint cursor conflict")
		}
		return nil
	}); err != nil {
		return err
	}
	return nil
}

func buildModelTokenRollupRows(events []entities.UsageEvent, now time.Time) []entities.ModelTokenPeriodStat {
	type rollupKey struct {
		kind, period, model string
	}
	values := make(map[rollupKey]*entities.ModelTokenPeriodStat)
	for _, event := range events {
		model := ModelTokenKey(event.Model, event.ModelAlias)
		if model == "" {
			continue
		}
		local := event.Timestamp.In(time.Local)
		day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.Local)
		week := day.AddDate(0, 0, -((int(day.Weekday()) + 6) % 7))
		month := time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, time.Local)
		periods := []struct{ kind, key string }{
			{"day", day.Format("2006-01-02")},
			{"week", isoModelWeekKey(week)},
			{"month", month.Format("2006-01")},
			{"all", "all"},
		}
		for _, period := range periods {
			key := rollupKey{period.kind, period.key, model}
			row := values[key]
			if row == nil {
				row = &entities.ModelTokenPeriodStat{PeriodKind: period.kind, PeriodKey: period.key, ModelKey: model, UpdatedAt: now}
				values[key] = row
			}
			row.TotalTokens += event.TotalTokens
			row.RequestCount++
		}
	}
	out := make([]entities.ModelTokenPeriodStat, 0, len(values))
	for _, value := range values {
		out = append(out, *value)
	}
	return out
}

// ListModelTokenPeriodStats returns the aggregated rows for one period kind and
// key, ordered by total tokens descending.
func ListModelTokenPeriodStats(ctx context.Context, db *gorm.DB, kind, periodKey string) ([]entities.ModelTokenPeriodStat, error) {
	if db == nil {
		return nil, fmt.Errorf("database is nil")
	}
	var rows []entities.ModelTokenPeriodStat
	if err := db.Clauses(dbresolver.Read).WithContext(ctx).Model(&entities.ModelTokenPeriodStat{}).
		Where("period_kind = ? AND period_key = ?", kind, periodKey).
		Order("total_tokens DESC, model_key ASC").
		Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list model token period stats: %w", err)
	}
	return rows, nil
}
