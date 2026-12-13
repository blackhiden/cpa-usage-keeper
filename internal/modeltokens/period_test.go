package modeltokens

import (
	"testing"
	"time"
)

func TestAllPeriodsDisplayOrder(t *testing.T) {
	want := []Period{
		PeriodToday, PeriodYesterday, PeriodCurrentWeek,
		PeriodPreviousWeek, PeriodCurrentMonth, PeriodPreviousMonth, PeriodAllTime,
	}
	got := AllPeriods()
	if len(got) != len(want) {
		t.Fatalf("AllPeriods() length = %d, want %d", len(got), len(want))
	}
	for index := range want {
		if got[index] != want[index] {
			t.Fatalf("AllPeriods()[%d] = %q, want %q", index, got[index], want[index])
		}
	}
}

func TestParsePeriod(t *testing.T) {
	for _, period := range AllPeriods() {
		if got, err := ParsePeriod(string(period)); err != nil || got != period {
			t.Fatalf("ParsePeriod(%q) = %q, %v; want %q", period, got, err, period)
		}
	}
	for _, invalid := range []string{"", "all", "this_week", "TODAY", "current_day"} {
		if _, err := ParsePeriod(invalid); err == nil {
			t.Fatalf("ParsePeriod(%q) unexpectedly accepted", invalid)
		}
	}
}

func TestResolveWindow(t *testing.T) {
	// 2026-11-16 is a Monday.
	now := time.Date(2026, 11, 16, 15, 30, 0, 0, time.Local)

	tests := []struct {
		period    Period
		kind      PeriodKind
		wantStart string
		wantEnd   string
		wantKey   string
	}{
		{PeriodToday, PeriodKindDay, "2026-11-16T00:00:00", "2026-11-17T00:00:00", "2026-11-16"},
		{PeriodYesterday, PeriodKindDay, "2026-11-15T00:00:00", "2026-11-16T00:00:00", "2026-11-15"},
		{PeriodCurrentWeek, PeriodKindWeek, "2026-11-16T00:00:00", "2026-11-23T00:00:00", "2026-W47"},
		{PeriodPreviousWeek, PeriodKindWeek, "2026-11-09T00:00:00", "2026-11-16T00:00:00", "2026-W46"},
		{PeriodCurrentMonth, PeriodKindMonth, "2026-11-01T00:00:00", "2026-12-01T00:00:00", "2026-11"},
		{PeriodPreviousMonth, PeriodKindMonth, "2026-10-01T00:00:00", "2026-11-01T00:00:00", "2026-10"},
	}

	for _, tt := range tests {
		window, err := ResolveWindow(tt.period, now)
		if err != nil {
			t.Fatalf("ResolveWindow(%q): %v", tt.period, err)
		}
		if window.Kind != tt.kind {
			t.Errorf("%s kind = %q, want %q", tt.period, window.Kind, tt.kind)
		}
		if got := window.Start.Format("2006-01-02T15:04:05"); got != tt.wantStart {
			t.Errorf("%s start = %s, want %s", tt.period, got, tt.wantStart)
		}
		if got := window.End.Format("2006-01-02T15:04:05"); got != tt.wantEnd {
			t.Errorf("%s end = %s, want %s", tt.period, got, tt.wantEnd)
		}
		if window.Key != tt.wantKey {
			t.Errorf("%s key = %s, want %s", tt.period, window.Key, tt.wantKey)
		}
	}
}

func TestResolveWindowAllTimeHasNoBounds(t *testing.T) {
	window, err := ResolveWindow(PeriodAllTime, time.Date(2026, 11, 16, 9, 0, 0, 0, time.Local))
	if err != nil {
		t.Fatalf("ResolveWindow(all_time): %v", err)
	}
	if window.Kind != PeriodKindAll || window.Key != "all" {
		t.Fatalf("all_time window = %+v", window)
	}
	if !window.Start.IsZero() || !window.End.IsZero() {
		t.Fatalf("all_time window must be unbounded, got start=%v end=%v", window.Start, window.End)
	}
}

func TestResolveWindowRejectsUnknown(t *testing.T) {
	if _, err := ResolveWindow(Period("bogus"), time.Now()); err == nil {
		t.Fatal("expected error for unknown period")
	}
}
