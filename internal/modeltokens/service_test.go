package modeltokens

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"cpa-usage-keeper/internal/config"
	"cpa-usage-keeper/internal/entities"
	"cpa-usage-keeper/internal/repository"
	"gorm.io/gorm"
)

func openModelTokenServiceDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, reader, err := repository.OpenDatabasePools(config.Config{SQLitePath: filepath.Join(t.TempDir(), "model-token-service.db")})
	if err != nil {
		t.Fatalf("open pools: %v", err)
	}
	readerSQL, err := reader.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = readerSQL.Close() })
	return db
}

func TestServiceUsageResolvesPeriods(t *testing.T) {
	db := openModelTokenServiceDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	for i, event := range []entities.UsageEvent{
		{EventKey: "svc-today", Model: "openai/gpt-4o", Timestamp: now, TotalTokens: 100},
		{EventKey: "svc-yesterday", Model: "gpt-4o", Timestamp: now.AddDate(0, 0, -1), TotalTokens: 40},
		{EventKey: "svc-old", Model: "anthropic/claude-3", Timestamp: now.AddDate(0, 0, -40), TotalTokens: 7},
	} {
		event.ID = int64(i + 1)
		if err := db.Create(&event).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, _, err := repository.AggregateModelTokenPage(context.Background(), db, now); err != nil {
		t.Fatal(err)
	}
	service, err := NewServiceWithOptions(db, ServiceOptions{Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}

	today, err := service.Usage(context.Background(), PeriodToday)
	if err != nil {
		t.Fatal(err)
	}
	if today.PeriodKey != "2026-11-19" || len(today.Entries) != 1 || today.Entries[0].Model != "gpt-4o" || today.Entries[0].TotalTokens != 100 {
		t.Fatalf("today=%+v", today)
	}
	if today.Backfilling {
		t.Fatalf("today should be caught up: %+v", today)
	}

	yesterday, err := service.Usage(context.Background(), PeriodYesterday)
	if err != nil {
		t.Fatal(err)
	}
	if yesterday.PeriodKey != "2026-11-18" || len(yesterday.Entries) != 1 || yesterday.Entries[0].TotalTokens != 40 {
		t.Fatalf("yesterday=%+v", yesterday)
	}

	all, err := service.Usage(context.Background(), PeriodAllTime)
	if err != nil {
		t.Fatal(err)
	}
	if all.PeriodKey != "all" || len(all.Entries) != 2 {
		t.Fatalf("all=%+v", all)
	}
	// gpt-4o merges today + yesterday (140), claude-3 keeps its 7.
	if all.Entries[0].Model != "gpt-4o" || all.Entries[0].TotalTokens != 140 {
		t.Fatalf("all[0]=%+v", all.Entries[0])
	}
	if all.Entries[1].Model != "claude-3" || all.Entries[1].TotalTokens != 7 {
		t.Fatalf("all[1]=%+v", all.Entries[1])
	}
}

func TestServiceUsageRejectsUnknownPeriod(t *testing.T) {
	db := openModelTokenServiceDB(t)
	service, err := NewService(db)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Usage(context.Background(), Period("bogus")); err != ErrInvalidSelection {
		t.Fatalf("err=%v, want ErrInvalidSelection", err)
	}
}

func TestServiceUsageReportsBackfilling(t *testing.T) {
	db := openModelTokenServiceDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	event := entities.UsageEvent{EventKey: "pending", Model: "gpt-4o", Timestamp: now, TotalTokens: 5}
	event.ID = 1
	if err := db.Create(&event).Error; err != nil {
		t.Fatal(err)
	}
	// No aggregation yet: the cursor (0) is behind the newest event (1).
	service, err := NewServiceWithOptions(db, ServiceOptions{Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	response, err := service.Usage(context.Background(), PeriodToday)
	if err != nil {
		t.Fatal(err)
	}
	if !response.Backfilling {
		t.Fatalf("expected backfilling=true, got %+v", response)
	}
}
