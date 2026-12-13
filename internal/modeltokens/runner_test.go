package modeltokens

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"cpa-usage-keeper/internal/entities"

	"github.com/sirupsen/logrus"
)

func TestRunnerLogsBackfillProgressAndCatchUp(t *testing.T) {
	db := openModelTokenServiceDB(t)
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.Local)
	for i, event := range []entities.UsageEvent{
		{EventKey: "runner-1", Model: "gpt-4o", Timestamp: now, TotalTokens: 10},
		{EventKey: "runner-2", Model: "gpt-4o", Timestamp: now, TotalTokens: 20},
	} {
		event.ID = int64(i + 1)
		if err := db.Create(&event).Error; err != nil {
			t.Fatal(err)
		}
	}

	var logs bytes.Buffer
	previousOutput := logrus.StandardLogger().Out
	previousLevel := logrus.GetLevel()
	logrus.SetOutput(&logs)
	logrus.SetLevel(logrus.DebugLevel)
	t.Cleanup(func() {
		logrus.SetOutput(previousOutput)
		logrus.SetLevel(previousLevel)
	})

	runner, err := NewRunnerWithOptions(db, RunnerOptions{Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	if err := runner.processOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	output := logs.String()
	if !strings.Contains(output, "model token aggregation backfill in progress") {
		t.Fatalf("expected backfill progress log, got %q", output)
	}
	if !strings.Contains(output, "model token aggregation caught up") {
		t.Fatalf("expected caught up log, got %q", output)
	}

	// A second tick with nothing to do must not log backfill progress again.
	logs.Reset()
	if err := runner.processOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(logs.String(), "backfill in progress") {
		t.Fatalf("expected no backfill log once caught up, got %q", logs.String())
	}
}
