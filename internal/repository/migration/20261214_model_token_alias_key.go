package migration

import (
	"fmt"

	"cpa-usage-keeper/internal/entities"

	"gorm.io/gorm"
)

// modelTokenAliasKeyMigration switches the Total Token Model rollup key from the
// model name to the model alias. Existing rows were grouped by name and cannot
// be split or merged in place, so the derived rollup is cleared and the cursor
// reset; modeltokens.Runner then rebuilds it from usage_events under the alias
// key. The rollup is derived data, so no backup is required.
func modelTokenAliasKeyMigration(tx *gorm.DB) error {
	if tx == nil {
		return fmt.Errorf("database is nil")
	}
	if err := tx.Where("1 = 1").Delete(&entities.ModelTokenPeriodStat{}).Error; err != nil {
		return fmt.Errorf("clear model token period stats: %w", err)
	}
	if err := tx.Model(&entities.ModelTokenAggregationCheckpoint{}).
		Where("name = ?", "model_tokens").
		Update("last_aggregated_usage_event_id", 0).Error; err != nil {
		return fmt.Errorf("reset model token checkpoint: %w", err)
	}
	return nil
}
