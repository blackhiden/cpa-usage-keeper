package migration

import (
	"fmt"
	"time"

	"cpa-usage-keeper/internal/entities"
	"cpa-usage-keeper/internal/timeutil"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func modelTokenPeriodStatsMigration(tx *gorm.DB) error {
	if tx == nil {
		return fmt.Errorf("database is nil")
	}
	if err := tx.AutoMigrate(&entities.ModelTokenPeriodStat{}, &entities.ModelTokenAggregationCheckpoint{}); err != nil {
		return fmt.Errorf("create model token rollup schema: %w", err)
	}
	now := timeutil.NormalizeStorageTime(time.Now())
	checkpoint := entities.ModelTokenAggregationCheckpoint{Name: "model_tokens", CreatedAt: now, UpdatedAt: now}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&checkpoint).Error; err != nil {
		return fmt.Errorf("create model token checkpoint: %w", err)
	}
	return nil
}
