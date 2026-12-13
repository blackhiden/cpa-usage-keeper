package test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	. "cpa-usage-keeper/internal/api"
	"cpa-usage-keeper/internal/auth"
	"cpa-usage-keeper/internal/entities"
	"cpa-usage-keeper/internal/modeltokens"
	modeltokenshttpapi "cpa-usage-keeper/internal/modeltokens/httpapi"
)

type modelTokenProviderStub struct {
	calls  int
	period modeltokens.Period
	value  modeltokens.Response
	err    error
}

func (s *modelTokenProviderStub) Usage(_ context.Context, period modeltokens.Period) (modeltokens.Response, error) {
	s.calls++
	s.period = period
	if s.err != nil {
		return modeltokens.Response{}, s.err
	}
	response := s.value
	response.Period = period
	if response.Entries == nil {
		response.Entries = []modeltokens.Entry{}
	}
	return response, nil
}

func newModelTokenRouter(t *testing.T, provider modeltokenshttpapi.Provider) (string, string, http.Handler) {
	t.Helper()
	sessions := auth.NewSessionManager(time.Hour)
	adminToken, _, err := sessions.Create()
	if err != nil {
		t.Fatal(err)
	}
	viewerToken, _, err := sessions.CreateAPIKeyViewer(42)
	if err != nil {
		t.Fatal(err)
	}
	config := AuthConfig{Enabled: true, LoginPassword: "secret", SessionTTL: time.Hour}
	router := NewRouter(nil, nil, nil, nil, config, NewAuthHandler(config, sessions), "", OptionalProviders{
		ModelTokens: provider,
		CPAAPIKeys:  &keyViewerRankingKeyStub{row: entities.CPAAPIKey{ID: 42, APIKey: "sk-viewer123456", KeyAlias: "Viewer"}},
	})
	return adminToken, viewerToken, router
}

func TestModelTokenRouteIsAdminOnly(t *testing.T) {
	stub := &modelTokenProviderStub{value: modeltokens.Response{PeriodKey: "2026-11-19", Entries: []modeltokens.Entry{{Model: "gpt-4o", TotalTokens: 100, RequestCount: 2}}}}
	adminToken, viewerToken, router := newModelTokenRouter(t, stub)
	target := "/api/v1/model-tokens?period=today"
	viewer := httptest.NewRecorder()
	router.ServeHTTP(viewer, modelRankingRequest(target, viewerToken))
	if viewer.Code != http.StatusForbidden || stub.calls != 0 {
		t.Fatalf("viewer status=%d body=%s calls=%d", viewer.Code, viewer.Body.String(), stub.calls)
	}
	admin := httptest.NewRecorder()
	router.ServeHTTP(admin, modelRankingRequest(target, adminToken))
	if admin.Code != http.StatusOK || stub.calls != 1 || stub.period != modeltokens.PeriodToday {
		t.Fatalf("admin status=%d body=%s period=%q", admin.Code, admin.Body.String(), stub.period)
	}
}

func TestKeyModelTokenRouteRequiresViewer(t *testing.T) {
	stub := &modelTokenProviderStub{}
	_, viewerToken, router := newModelTokenRouter(t, stub)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, modelRankingRequest("/api/v1/key-model-tokens?period=all_time", viewerToken))
	if response.Code != http.StatusOK || stub.period != modeltokens.PeriodAllTime {
		t.Fatalf("status=%d body=%s period=%q", response.Code, response.Body.String(), stub.period)
	}
	// The admin-only route stays forbidden to the viewer.
	global := httptest.NewRecorder()
	router.ServeHTTP(global, modelRankingRequest("/api/v1/model-tokens?period=today", viewerToken))
	if global.Code != http.StatusForbidden {
		t.Fatalf("global viewer route status=%d", global.Code)
	}
}

func TestKeyModelTokenRouteReturnsGlobalTotals(t *testing.T) {
	// The viewer route must serve the instance-wide totals, not a per-key slice.
	// The stub returns the same global payload for every caller, so identical
	// admin and viewer bodies prove the viewer route applies no scoping.
	stub := &modelTokenProviderStub{value: modeltokens.Response{
		PeriodKey: "2026-11-19",
		Entries: []modeltokens.Entry{
			{Model: "gpt-4o", TotalTokens: 1500, RequestCount: 3},
			{Model: "claude-3", TotalTokens: 200, RequestCount: 1},
		},
	}}
	adminToken, viewerToken, router := newModelTokenRouter(t, stub)

	admin := httptest.NewRecorder()
	router.ServeHTTP(admin, modelRankingRequest("/api/v1/model-tokens?period=today", adminToken))
	if admin.Code != http.StatusOK {
		t.Fatalf("admin status=%d body=%s", admin.Code, admin.Body.String())
	}

	viewer := httptest.NewRecorder()
	router.ServeHTTP(viewer, modelRankingRequest("/api/v1/key-model-tokens?period=today", viewerToken))
	if viewer.Code != http.StatusOK {
		t.Fatalf("viewer status=%d body=%s", viewer.Code, viewer.Body.String())
	}

	if viewer.Body.String() != admin.Body.String() {
		t.Fatalf("viewer body must equal the global admin body:\nadmin=%s\nviewer=%s", admin.Body.String(), viewer.Body.String())
	}
	if !strings.Contains(viewer.Body.String(), "gpt-4o") || !strings.Contains(viewer.Body.String(), "claude-3") {
		t.Fatalf("viewer body missing global models: %s", viewer.Body.String())
	}
}

func TestModelTokenRouteValidatesQueryParameters(t *testing.T) {
	stub := &modelTokenProviderStub{}
	adminToken, _, router := newModelTokenRouter(t, stub)
	for _, target := range []string{
		"/api/v1/model-tokens",
		"/api/v1/model-tokens?period=today&extra=1",
		"/api/v1/model-tokens?period=bad",
	} {
		response := httptest.NewRecorder()
		router.ServeHTTP(response, modelRankingRequest(target, adminToken))
		if response.Code != http.StatusBadRequest {
			t.Fatalf("%s status=%d", target, response.Code)
		}
	}
}

func TestModelTokenRouteHandlesUnavailableAndFailure(t *testing.T) {
	adminToken, _, router := newModelTokenRouter(t, nil)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, modelRankingRequest("/api/v1/model-tokens?period=today", adminToken))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("status=%d", response.Code)
	}
	stub := &modelTokenProviderStub{err: errors.New("failed")}
	adminToken, _, router = newModelTokenRouter(t, stub)
	response = httptest.NewRecorder()
	router.ServeHTTP(response, modelRankingRequest("/api/v1/model-tokens?period=today", adminToken))
	if response.Code != http.StatusInternalServerError || !strings.Contains(response.Body.String(), "model_tokens_failed") {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
}
