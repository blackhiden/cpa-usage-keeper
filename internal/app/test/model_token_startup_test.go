package test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"cpa-usage-keeper/internal/entities"
	"cpa-usage-keeper/internal/repository"

	"gorm.io/gorm"
)

func TestAppWiredModelTokenRunnerCatchesUpExistingEvents(t *testing.T) {
	// 回归：installReadyApp 必须把 buildReadyApp 构造的 ModelTokens runner 移交给运行中的
	// App，否则 startReadyBackgroundTasks 看到 nil 会静默跳过 rollup，checkpoint 永远停在 0。
	databasePath := filepath.Join(t.TempDir(), "app-model-token-startup.db")
	cfg := databasePoolTestConfig(databasePath)
	seedDB, err := repository.OpenDatabase(cfg)
	if err != nil {
		t.Fatalf("open seed database: %v", err)
	}
	eventTime := time.Date(2026, 7, 20, 10, 0, 0, 0, time.Local)
	if _, _, err := repository.InsertUsageEvents(seedDB, []entities.UsageEvent{storedAppUsageEventFee(entities.UsageEvent{
		EventKey: "app-model-token", Model: "openai/gpt-4o", Timestamp: eventTime, TotalTokens: 42,
	}, 0, false)}); err != nil {
		t.Fatalf("seed model token usage event: %v", err)
	}
	closeDatabasePoolTestDB(t, seedDB)

	application := newInitializedApp(t, cfg)
	if application.ModelTokens == nil {
		t.Fatal("expected App to wire the model token rollup runner")
	}
	runnerContext, cancelRunner := context.WithCancel(context.Background())
	runnerDone := make(chan struct{})
	var runnerErr error
	go func() {
		runnerErr = application.ModelTokens.Run(runnerContext)
		close(runnerDone)
	}()
	t.Cleanup(func() {
		cancelRunner()
		select {
		case <-runnerDone:
		case <-time.After(2 * time.Second):
			t.Errorf("model token runner did not stop during cleanup")
		}
	})

	waitForAppModelTokenCheckpoint(t, application.DB, 1)
	var stat entities.ModelTokenPeriodStat
	if err := application.DB.Where("period_kind = ? AND period_key = ? AND model_key = ?", "all", "all", "gpt-4o").Take(&stat).Error; err != nil {
		t.Fatalf("load model token rollup: %v", err)
	}
	if stat.TotalTokens != 42 || stat.RequestCount != 1 {
		t.Fatalf("unexpected model token rollup: %+v", stat)
	}

	cancelRunner()
	select {
	case <-runnerDone:
		if runnerErr != nil {
			t.Fatalf("model token runner returned error: %v", runnerErr)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("model token runner did not stop after cancellation")
	}
}

func waitForAppModelTokenCheckpoint(t *testing.T, db *gorm.DB, targetEventID int64) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		var checkpoint entities.ModelTokenAggregationCheckpoint
		if err := db.Where("name = ?", "model_tokens").Take(&checkpoint).Error; err == nil && checkpoint.LastAggregatedUsageEventID >= targetEventID {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	var checkpoint entities.ModelTokenAggregationCheckpoint
	err := db.Where("name = ?", "model_tokens").Take(&checkpoint).Error
	t.Fatalf("model token checkpoint did not reach %d: checkpoint=%+v err=%v", targetEventID, checkpoint, err)
}
