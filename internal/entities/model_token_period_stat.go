package entities

import "time"

// ModelTokenPeriodStat stores one normalized model's token total for a calendar
// period. ModelKey is the model name with any provider prefix removed, so
// openai/gpt-4o and gpt-4o share one row. PeriodKind is day, week, month or all.
type ModelTokenPeriodStat struct {
	PeriodKind   string    `gorm:"type:text;not null;primaryKey"`
	PeriodKey    string    `gorm:"type:text;not null;primaryKey"`
	ModelKey     string    `gorm:"type:text;not null;primaryKey"`
	TotalTokens  int64     `gorm:"not null;default:0"`
	RequestCount int64     `gorm:"not null;default:0"`
	UpdatedAt    time.Time `gorm:"serializer:storageTime;not null"`
}

func (ModelTokenPeriodStat) TableName() string { return "model_token_period_stats" }

// ModelTokenAggregationCheckpoint is the incremental raw-event cursor for the
// model token rollup. Rollup rows and the cursor advance in one writer
// transaction, so replaying a page after a failure cannot double count it.
type ModelTokenAggregationCheckpoint struct {
	Name                       string    `gorm:"type:text;primaryKey"`
	LastAggregatedUsageEventID int64     `gorm:"not null;default:0"`
	CreatedAt                  time.Time `gorm:"serializer:storageTime;not null"`
	UpdatedAt                  time.Time `gorm:"serializer:storageTime;not null"`
}

func (ModelTokenAggregationCheckpoint) TableName() string {
	return "model_token_aggregation_checkpoints"
}
