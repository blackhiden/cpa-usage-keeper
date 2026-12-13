package test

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

func openModelTokenRollupDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, reader, err := repository.OpenDatabasePools(config.Config{SQLitePath: filepath.Join(t.TempDir(), "model-token-rollup.db")})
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

func TestNormalizeModelTokenKey(t *testing.T) {
	cases := map[string]string{
		"openai/gpt-4o":                 "gpt-4o",
		"openrouter/openai/gpt-4o":      "gpt-4o",
		"gpt-4o":                        "gpt-4o",
		"  anthropic/claude-3.5-sonnet": "claude-3.5-sonnet",
		"meta-llama/Llama-3.1-70B":      "Llama-3.1-70B",
		"   ":                           "",
		"":                              "",
	}
	for input, want := range cases {
		if got := repository.NormalizeModelTokenKey(input); got != want {
			t.Fatalf("NormalizeModelTokenKey(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestModelTokenKeyPrefersAlias(t *testing.T) {
	alias := "DeepSeek V4.1 Flash"
	blank := "   "
	cases := []struct {
		model string
		alias *string
		want  string
	}{
		{"deepseek-v4.1-flash-1017-free", &alias, "DeepSeek V4.1 Flash"},
		{"DeepSeek-V4.1-Flash", &alias, "DeepSeek V4.1 Flash"},
		{"openai/gpt-4o", nil, "gpt-4o"},
		{"openai/gpt-4o", &blank, "gpt-4o"},
	}
	for _, tc := range cases {
		if got := repository.ModelTokenKey(tc.model, tc.alias); got != tc.want {
			t.Fatalf("ModelTokenKey(%q, %v) = %q, want %q", tc.model, tc.alias, got, tc.want)
		}
	}
}

func TestModelTokenRollupGroupsByAlias(t *testing.T) {
	db := openModelTokenRollupDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	alias := "DeepSeek V4.1 Flash"
	for i, event := range []entities.UsageEvent{
		{EventKey: "alias-a", Model: "deepseek-v4.1-flash-1017-free", ModelAlias: &alias, Timestamp: now, TotalTokens: 100},
		{EventKey: "alias-b", Model: "DeepSeek-V4.1-Flash", ModelAlias: &alias, Timestamp: now.Add(time.Minute), TotalTokens: 50},
		{EventKey: "alias-c", Model: "deepseek-v4.1-flash", ModelAlias: &alias, Timestamp: now.Add(2 * time.Minute), TotalTokens: 25},
		{EventKey: "alias-d", Model: "deepseek-v4.1-flash-free", ModelAlias: &alias, Timestamp: now.Add(3 * time.Minute), TotalTokens: 5},
		{EventKey: "no-alias", Model: "openai/gpt-4o", Timestamp: now.Add(4 * time.Minute), TotalTokens: 10},
	} {
		event.ID = int64(i + 1)
		if err := db.Create(&event).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, caught, err := repository.AggregateModelTokenPage(context.Background(), db, now); err != nil || !caught {
		t.Fatalf("aggregate: caught=%v err=%v", caught, err)
	}
	day, err := repository.ListModelTokenPeriodStats(context.Background(), db, "day", "2026-11-19")
	if err != nil {
		t.Fatal(err)
	}
	if len(day) != 2 {
		t.Fatalf("day rows=%+v", day)
	}
	// Ordered by total tokens descending: the shared alias (180) then gpt-4o (10).
	if day[0].ModelKey != alias || day[0].TotalTokens != 180 || day[0].RequestCount != 4 {
		t.Fatalf("day[0]=%+v", day[0])
	}
	if day[1].ModelKey != "gpt-4o" || day[1].TotalTokens != 10 || day[1].RequestCount != 1 {
		t.Fatalf("day[1]=%+v", day[1])
	}
}

func TestModelTokenRollupMergesPrefixesAndIsReplaySafe(t *testing.T) {
	db := openModelTokenRollupDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	for i, event := range []entities.UsageEvent{
		{EventKey: "tok-a", Model: "openai/gpt-4o", Timestamp: now, TotalTokens: 100},
		{EventKey: "tok-b", Model: "gpt-4o", Timestamp: now.Add(time.Minute), TotalTokens: 50},
		{EventKey: "tok-c", Model: "anthropic/claude-3", Timestamp: now.Add(2 * time.Minute), TotalTokens: 200},
	} {
		event.ID = int64(i + 1)
		if err := db.Create(&event).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, caught, err := repository.AggregateModelTokenPage(context.Background(), db, now); err != nil || !caught {
		t.Fatalf("aggregate: caught=%v err=%v", caught, err)
	}
	cursor, err := repository.ModelTokenCheckpoint(context.Background(), db)
	if err != nil || cursor != 3 {
		t.Fatalf("cursor=%d err=%v", cursor, err)
	}
	// Re-running after the committed cursor must be a no-op.
	if count, caught, err := repository.AggregateModelTokenPage(context.Background(), db, now); err != nil || !caught || count != 0 {
		t.Fatalf("replay: count=%d caught=%v err=%v", count, caught, err)
	}

	day, err := repository.ListModelTokenPeriodStats(context.Background(), db, "day", "2026-11-19")
	if err != nil {
		t.Fatal(err)
	}
	if len(day) != 2 {
		t.Fatalf("day rows=%+v", day)
	}
	// Ordered by total tokens descending: claude-3 (200) then gpt-4o (150).
	if day[0].ModelKey != "claude-3" || day[0].TotalTokens != 200 || day[0].RequestCount != 1 {
		t.Fatalf("day[0]=%+v", day[0])
	}
	if day[1].ModelKey != "gpt-4o" || day[1].TotalTokens != 150 || day[1].RequestCount != 2 {
		t.Fatalf("day[1]=%+v", day[1])
	}

	all, err := repository.ListModelTokenPeriodStats(context.Background(), db, "all", "all")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 || all[0].TotalTokens != 200 || all[1].TotalTokens != 150 {
		t.Fatalf("all rows=%+v", all)
	}
}

func TestModelTokenRollupAccumulatesAcrossPages(t *testing.T) {
	db := openModelTokenRollupDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	for i := 0; i < 3; i++ {
		event := entities.UsageEvent{EventKey: "acc-" + string(rune('a'+i)), Model: "gpt-4o", Timestamp: now, TotalTokens: 10}
		event.ID = int64(i + 1)
		if err := db.Create(&event).Error; err != nil {
			t.Fatal(err)
		}
	}
	for page := 0; page < 3; page++ {
		if _, _, err := repository.AggregateModelTokenPage(context.Background(), db, now); err != nil {
			t.Fatal(err)
		}
	}
	day, err := repository.ListModelTokenPeriodStats(context.Background(), db, "day", "2026-11-19")
	if err != nil {
		t.Fatal(err)
	}
	if len(day) != 1 || day[0].TotalTokens != 30 || day[0].RequestCount != 3 {
		t.Fatalf("accumulated rows=%+v", day)
	}
}
