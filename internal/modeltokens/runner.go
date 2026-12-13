package modeltokens

import (
	"context"
	"errors"
	"fmt"
	"time"

	"cpa-usage-keeper/internal/repository"

	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

// ModelTokenAggregationInterval is how often the rollup catches up with new
// usage events. Each tick processes a bounded number of pages so a large first
// backfill never blocks the single writer for long.
const ModelTokenAggregationInterval = 5 * time.Minute

// modelTokenPagesPerTick bounds one tick to 50 × 1000 events. A fresh database
// catches up over a few ticks instead of one long transaction.
const modelTokenPagesPerTick = 50

// Runner is the model token rollup cronjob. It reads new usage events since its
// checkpoint and accumulates per-model token totals into the period table.
type Runner struct {
	db       *gorm.DB
	interval time.Duration
	now      func() time.Time
	maxPages int
}

// NewRunner builds the rollup runner with the production interval.
func NewRunner(db *gorm.DB) (*Runner, error) {
	return NewRunnerWithOptions(db, RunnerOptions{})
}

// RunnerOptions only exposes the knobs the tests need to pin.
type RunnerOptions struct {
	Interval time.Duration
	Now      func() time.Time
	MaxPages int
}

// NewRunnerWithOptions builds the runner with optional overrides.
func NewRunnerWithOptions(db *gorm.DB, options RunnerOptions) (*Runner, error) {
	if db == nil {
		return nil, fmt.Errorf("model token runner database is nil")
	}
	interval := options.Interval
	if interval <= 0 {
		interval = ModelTokenAggregationInterval
	}
	now := options.Now
	if now == nil {
		now = time.Now
	}
	maxPages := options.MaxPages
	if maxPages <= 0 {
		maxPages = modelTokenPagesPerTick
	}
	return &Runner{db: db, interval: interval, now: now, maxPages: maxPages}, nil
}

// Run catches up once immediately, then on every interval until the context is
// cancelled. A failed tick is logged and retried on the next tick.
func (r *Runner) Run(ctx context.Context) error {
	if r == nil || r.db == nil || r.interval <= 0 {
		return fmt.Errorf("model token runner is not configured")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	logrus.WithFields(logrus.Fields{
		"interval":  r.interval.String(),
		"max_pages": r.maxPages,
	}).Info("model token aggregation runner started")
	r.runOnce(ctx)
	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			r.runOnce(ctx)
		}
	}
}

func (r *Runner) runOnce(ctx context.Context) {
	if err := r.processOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
		logrus.WithError(err).Error("model token aggregation failed")
	}
}

// processOnce advances at most maxPages pages. It stops early when a page is
// short, which means the cursor has caught up with ingestion. Progress is
// logged so operators can tell a running backfill from a stalled one.
func (r *Runner) processOnce(ctx context.Context) error {
	startCursor, err := repository.ModelTokenCheckpoint(ctx, r.db)
	if err != nil {
		return err
	}
	maxID, err := repository.ModelTokenMaxEventID(ctx, r.db)
	if err != nil {
		return err
	}
	if startCursor >= maxID {
		logrus.WithFields(logrus.Fields{
			"cursor":       startCursor,
			"max_event_id": maxID,
		}).Debug("model token aggregation already caught up")
		return nil
	}
	logrus.WithFields(logrus.Fields{
		"cursor":           startCursor,
		"max_event_id":     maxID,
		"remaining_events": maxID - startCursor,
	}).Info("model token aggregation backfill in progress")

	totalProcessed := 0
	caughtUp := false
	for page := 0; page < r.maxPages; page++ {
		processed, caught, err := repository.AggregateModelTokenPage(ctx, r.db, r.now())
		if err != nil {
			return err
		}
		totalProcessed += processed
		if caught || processed == 0 {
			caughtUp = true
			break
		}
	}
	endCursor, err := repository.ModelTokenCheckpoint(ctx, r.db)
	if err != nil {
		return err
	}
	fields := logrus.Fields{
		"cursor":           endCursor,
		"processed_events": totalProcessed,
	}
	if caughtUp {
		logrus.WithFields(fields).Info("model token aggregation caught up")
		return nil
	}
	remaining := maxID - endCursor
	if remaining < 0 {
		remaining = 0
	}
	fields["remaining_events"] = remaining
	logrus.WithFields(fields).Info("model token aggregation backfill progress")
	return nil
}
