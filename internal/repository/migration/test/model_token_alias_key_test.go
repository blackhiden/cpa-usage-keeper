package test

import (
	"testing"
	"time"

	"cpa-usage-keeper/internal/entities"
)

func TestModelTokenAliasKeyMigrationClearsRollupAndResetsCursor(t *testing.T) {
	db := openUnmigratedTestDatabase(t)
	if err := db.AutoMigrate(&entities.ModelTokenPeriodStat{}, &entities.ModelTokenAggregationCheckpoint{}); err != nil {
		t.Fatalf("create model token schema: %v", err)
	}
	now := time.Date(2026, 12, 14, 0, 0, 0, 0, time.Local)
	if err := db.Create(&entities.ModelTokenPeriodStat{
		PeriodKind: "day", PeriodKey: "2026-12-13", ModelKey: "deepseek-v4.1-flash",
		TotalTokens: 100, RequestCount: 1, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatalf("seed period stat: %v", err)
	}
	if err := db.Create(&entities.ModelTokenAggregationCheckpoint{
		Name: "model_tokens", LastAggregatedUsageEventID: 42, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatalf("seed checkpoint: %v", err)
	}

	runOnlyMigration(t, db, "20261214_model_token_alias_key")

	var stats int64
	if err := db.Model(&entities.ModelTokenPeriodStat{}).Count(&stats).Error; err != nil {
		t.Fatalf("count period stats: %v", err)
	}
	if stats != 0 {
		t.Fatalf("expected rollup cleared, got %d rows", stats)
	}
	var checkpoint entities.ModelTokenAggregationCheckpoint
	if err := db.Where("name = ?", "model_tokens").Take(&checkpoint).Error; err != nil {
		t.Fatalf("load checkpoint: %v", err)
	}
	if checkpoint.LastAggregatedUsageEventID != 0 {
		t.Fatalf("expected cursor reset to 0, got %d", checkpoint.LastAggregatedUsageEventID)
	}
}
