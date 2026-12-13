package modeltokens

import (
	"context"
	"errors"
	"fmt"
	"time"

	"cpa-usage-keeper/internal/repository"
	"cpa-usage-keeper/internal/timeutil"

	"gorm.io/gorm"
)

// ErrInvalidSelection is returned for an unknown period. The HTTP layer maps it
// to 400 invalid_model_token_selection.
var ErrInvalidSelection = errors.New("invalid model token selection")

// Entry is one model's token total for the selected period.
type Entry struct {
	Model        string `json:"model"`
	TotalTokens  int64  `json:"total_tokens"`
	RequestCount int64  `json:"request_count"`
}

// Response is the read-only per-model token total payload for one period.
type Response struct {
	Period      Period    `json:"period"`
	PeriodKey   string    `json:"period_key"`
	Start       time.Time `json:"start"`
	End         time.Time `json:"end"`
	Timezone    string    `json:"timezone"`
	GeneratedAt time.Time `json:"generated_at"`
	Entries     []Entry   `json:"entries"`
	// Backfilling is true while the rollup cursor has not reached the newest
	// usage event, so the totals are still catching up on first run.
	Backfilling bool `json:"backfilling"`
}

// ServiceOptions only exposes the project clock the tests need to pin.
type ServiceOptions struct {
	Now func() time.Time
}

// Service reads the pre-aggregated per-model token totals. It has no runner and
// no persisted state beyond the short-lived read cache.
type Service struct {
	db    *gorm.DB
	now   func() time.Time
	cache *modelTokenReadCache
}

// NewService builds the model token service over the given database.
func NewService(db *gorm.DB) (*Service, error) {
	return NewServiceWithOptions(db, ServiceOptions{})
}

// NewServiceWithOptions builds the service with an optional fixed clock.
func NewServiceWithOptions(db *gorm.DB, options ServiceOptions) (*Service, error) {
	if db == nil {
		return nil, fmt.Errorf("database is nil")
	}
	if err := repository.EnsureModelTokenCheckpoint(context.Background(), db, time.Now()); err != nil {
		return nil, fmt.Errorf("initialize model token checkpoint: %w", err)
	}
	now := options.Now
	if now == nil {
		now = time.Now
	}
	return &Service{db: db, now: now, cache: newModelTokenReadCache()}, nil
}

// Usage returns the per-model token totals for one period. An empty period
// returns an empty list, not an error. Successful responses are cached for 30
// seconds keyed by period kind + period key.
func (s *Service) Usage(ctx context.Context, period Period) (Response, error) {
	if s == nil || s.db == nil || s.now == nil {
		return Response{}, fmt.Errorf("model token service is not configured")
	}
	if _, err := ParsePeriod(string(period)); err != nil {
		return Response{}, ErrInvalidSelection
	}
	now := timeutil.NormalizeStorageTime(s.now())
	window, err := ResolveWindow(period, now)
	if err != nil {
		return Response{}, ErrInvalidSelection
	}
	if cached, ok := s.cache.usage(window.Kind, window.Key, now); ok {
		return cached, nil
	}

	rows, err := repository.ListModelTokenPeriodStats(ctx, s.db, string(window.Kind), window.Key)
	if err != nil {
		return Response{}, err
	}
	entries := make([]Entry, 0, len(rows))
	for _, row := range rows {
		entries = append(entries, Entry{Model: row.ModelKey, TotalTokens: row.TotalTokens, RequestCount: row.RequestCount})
	}
	backfilling, err := s.backfilling(ctx)
	if err != nil {
		return Response{}, err
	}
	response := Response{
		Period:      period,
		PeriodKey:   window.Key,
		Start:       window.Start,
		End:         window.End,
		Timezone:    time.Local.String(),
		GeneratedAt: now,
		Entries:     entries,
		Backfilling: backfilling,
	}
	s.cache.store(window.Kind, window.Key, response, now)
	return response, nil
}

func (s *Service) backfilling(ctx context.Context) (bool, error) {
	cursor, err := repository.ModelTokenCheckpoint(ctx, s.db)
	if err != nil {
		return false, err
	}
	maxID, err := repository.ModelTokenMaxEventID(ctx, s.db)
	if err != nil {
		return false, err
	}
	return cursor < maxID, nil
}
