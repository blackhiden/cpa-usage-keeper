package api

import (
	"bytes"
	"context"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"cpa-usage-keeper/internal/adminsettings"
	adminsettingshttpapi "cpa-usage-keeper/internal/adminsettings/httpapi"
	"cpa-usage-keeper/internal/auth"
	"cpa-usage-keeper/internal/entities"
	gnnhttpapi "cpa-usage-keeper/internal/gnn/httpapi"
	liveflowhttpapi "cpa-usage-keeper/internal/liveflow/httpapi"
	"cpa-usage-keeper/internal/logging"
	modelrankinghttpapi "cpa-usage-keeper/internal/modelranking/httpapi"
	"cpa-usage-keeper/internal/modeltest"
	modeltesthttpapi "cpa-usage-keeper/internal/modeltest/httpapi"
	modeltokenshttpapi "cpa-usage-keeper/internal/modeltokens/httpapi"
	"cpa-usage-keeper/internal/poller"
	"cpa-usage-keeper/internal/quota"
	rankinghttpapi "cpa-usage-keeper/internal/ranking/httpapi"
	"cpa-usage-keeper/internal/repository"
	"cpa-usage-keeper/internal/service"
	"cpa-usage-keeper/internal/telegram"
	telegramhttpapi "cpa-usage-keeper/internal/telegram/httpapi"
	"cpa-usage-keeper/internal/updatecheck"
	"cpa-usage-keeper/internal/version"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

const appBasePathPlaceholder = "__APP_BASE_PATH__"

var loopbackTrustedProxyCIDRs = []string{"127.0.0.1/32", "::1/128"}

type StatusProvider interface {
	Status() poller.Status
}

type QuotaProvider interface {
	SupportsQuotaRefresh(entities.UsageIdentity) bool
	GetCodexQuotaHistory(context.Context, quota.CodexQuotaHistoryRequest) (quota.CodexQuotaHistoryResponse, error)
	DeleteCodexQuotaHistoryCycle(context.Context, string, int64) error
	SetQuotaCyclePlan(context.Context, string, int64, *string) (quota.QuotaCyclePlan, error)
	GetCachedQuota(context.Context, quota.CacheRequest) (quota.CacheResponse, error)
	Refresh(context.Context, quota.RefreshRequest) (quota.RefreshResponse, error)
	GetRefreshTaskByAuthIndex(context.Context, string) (quota.RefreshTaskResponse, error)
	GetInspectionStatus(context.Context) (quota.InspectionStatus, error)
	StartInspection(context.Context) (quota.InspectionStatus, error)
	GetAutoRefreshSettings(context.Context) (quota.AutoRefreshSettings, error)
	UpdateAutoRefreshSettings(context.Context, quota.AutoRefreshSettings) (quota.AutoRefreshSettings, error)
	GetResetCredits(context.Context, quota.ResetCreditsRequest) (quota.ResetCreditsResponse, error)
	Reset(context.Context, quota.ResetRequest) (quota.ResetResponse, error)
}

type StatusRouteConfig struct {
	RankingEnabled             bool
	CPAPublicURL               string
	CPARequestLogAccessEnabled bool
}

type LiveFlowProvider interface {
	DialLiveFlow(context.Context) (*websocket.Conn, *http.Response, error)
}

type OptionalProviders struct {
	CostReadGate           *service.CostReadGate
	UsageEventsLive        *service.UsageEventsNotifier
	UsageEventsLiveContext context.Context
	UsageEventImport       *service.UsageEventImportService
	UsageIdentity          service.UsageIdentityProvider
	ErrorEvents            service.ErrorEventProvider
	Quota                  QuotaProvider
	Wrapped                WrappedProvider
	CPAAPIKeys             service.CPAAPIKeyProvider
	HideAPIKeyPlaintext    bool
	Credentials            service.CredentialsManagementProvider
	CredentialStatus       service.CredentialStatusProvider
	CredentialPriority     service.CredentialPriorityProvider
	RequestLogs            service.RequestLogProvider
	// Local ranking provider (fork feature)
	LocalRanking rankinghttpapi.LocalProvider
	// Model Ranking (Phase 2.25 fork feature)
	ModelRanking modelrankinghttpapi.ScopedProvider
	// Total Token Model (fork feature)
	ModelTokens modeltokenshttpapi.Provider
	// Community ranking provider (disabled but preserved)
	Ranking rankinghttpapi.Provider
	// Models provider (upstream feature)
	Models        service.ModelsFetcher
	ModelTest     *modeltest.Service
	AdminSettings *adminsettings.Service
	// Model-test failure notifications (Phase 2.24 fork feature)
	Telegram *telegram.Service
	// Provider Model GNN (permanent fork feature)
	ProviderModelGraph gnnhttpapi.Provider
	// Live Flow model history (fork feature)
	LiveFlowModels liveflowhttpapi.Provider
	Status         StatusRouteConfig
	LiveFlowClient LiveFlowProvider
}

// newRouterEngine 为启动外壳和完整业务路由装配相同的可信代理与异常恢复设置。
func newRouterEngine(authConfig AuthConfig) *gin.Engine {
	router := gin.New()
	trustedProxyCIDRs := append([]string{}, loopbackTrustedProxyCIDRs...)
	trustedProxyCIDRs = append(trustedProxyCIDRs, authConfig.TrustedProxyCIDRs...)
	_ = router.SetTrustedProxies(trustedProxyCIDRs)
	router.RemoteIPHeaders = []string{"X-Forwarded-For"}
	router.Use(logging.NewGinRecovery())
	return router
}

func NewRouter(
	staticFS fs.FS,
	statusProvider StatusProvider,
	usageProvider service.UsageProvider,
	pricingProvider service.PricingProvider,
	authConfig AuthConfig,
	authHandler *authHandler,
	basePath string,
	optionalProviders ...OptionalProviders,
) *gin.Engine {
	router := newRouterEngine(authConfig)

	appGroup := router.Group(basePath)
	registerHealthRoutes(appGroup, readyStartupStatus)

	apiV1 := appGroup.Group("/api/v1")
	registerStartupStatusRoute(apiV1, func() StartupStatus { return readyStartupStatus() })
	apiV1.Use(unauthenticatedLoginRequestLimits(basePath))
	apiV1.Use(requestIntentMiddleware())
	if debugAPIRoutesEnabled() {
		registerPingRoutes(apiV1)
	}

	authGroup := apiV1.Group("/auth")
	if authHandler == nil {
		authHandler = NewAuthHandler(authConfig, nil)
	}
	authHandler.registerRoutes(authGroup)

	var usageIdentityProvider service.UsageIdentityProvider
	var costReadGate *service.CostReadGate
	var usageEventsLive *service.UsageEventsNotifier
	var usageEventsLiveContext context.Context
	var usageEventImport *service.UsageEventImportService
	var errorEventProvider service.ErrorEventProvider
	var quotaProvider QuotaProvider
	var cpaAPIKeyProvider service.CPAAPIKeyProvider
	var hideAPIKeyPlaintext bool
	var credentialsProvider service.CredentialsManagementProvider
	var credentialStatusProvider service.CredentialStatusProvider
	var credentialPriorityProvider service.CredentialPriorityProvider
	var requestLogProvider service.RequestLogProvider
	// Local ranking provider (fork feature)
	var localRankingProvider rankinghttpapi.LocalProvider
	// Model Ranking (Phase 2.25 fork feature)
	var modelRankingProvider modelrankinghttpapi.ScopedProvider
	// Total Token Model (fork feature)
	var modelTokensProvider modeltokenshttpapi.Provider
	// Community ranking is disabled but preserved
	var _ rankinghttpapi.Provider // rankingProvider - disabled but type preserved
	// Provider Model GNN (permanent fork feature)
	var providerModelGraphProvider gnnhttpapi.Provider
	// Models provider (upstream feature)
	var modelsProvider service.ModelsFetcher
	var modelTestProvider *modeltest.Service
	var adminSettingsProvider *adminsettings.Service
	var telegramProvider *telegram.Service
	var wrappedProvider WrappedProvider
	var statusConfig StatusRouteConfig
	var liveFlowClient LiveFlowProvider
	var liveFlowModelsProvider liveflowhttpapi.Provider
	if len(optionalProviders) > 0 {
		usageIdentityProvider = optionalProviders[0].UsageIdentity
		costReadGate = optionalProviders[0].CostReadGate
		usageEventsLive = optionalProviders[0].UsageEventsLive
		usageEventsLiveContext = optionalProviders[0].UsageEventsLiveContext
		usageEventImport = optionalProviders[0].UsageEventImport
		errorEventProvider = optionalProviders[0].ErrorEvents
		quotaProvider = optionalProviders[0].Quota
		cpaAPIKeyProvider = optionalProviders[0].CPAAPIKeys
		hideAPIKeyPlaintext = optionalProviders[0].HideAPIKeyPlaintext
		credentialsProvider = optionalProviders[0].Credentials
		credentialStatusProvider = optionalProviders[0].CredentialStatus
		credentialPriorityProvider = optionalProviders[0].CredentialPriority
		requestLogProvider = optionalProviders[0].RequestLogs
		// Local ranking is enabled for both admin and key viewer
		localRankingProvider = optionalProviders[0].LocalRanking
		// Model Ranking is admin-only (Phase 2.25 fork feature)
		modelRankingProvider = optionalProviders[0].ModelRanking
		// Total Token Model is available to admins and API-key viewers
		modelTokensProvider = optionalProviders[0].ModelTokens
		// Community ranking is disabled but code preserved
		// rankingProvider = optionalProviders[0].Ranking
		// Provider Model GNN is a permanent fork feature
		providerModelGraphProvider = optionalProviders[0].ProviderModelGraph
		// Models fetcher (upstream feature)
		modelsProvider = optionalProviders[0].Models
		modelTestProvider = optionalProviders[0].ModelTest
		adminSettingsProvider = optionalProviders[0].AdminSettings
		telegramProvider = optionalProviders[0].Telegram
		wrappedProvider = optionalProviders[0].Wrapped
		statusConfig = optionalProviders[0].Status
		liveFlowClient = optionalProviders[0].LiveFlowClient
		// Live Flow model history shares the relay's authorization
		liveFlowModelsProvider = optionalProviders[0].LiveFlowModels
	}
	authHandler.setCPAAPIKeyProvider(cpaAPIKeyProvider)
	requestLogDownloadTokens := newRequestLogDownloadTokenStore()

	registerUsageEventRequestLogDownloadTokenRoutes(apiV1, requestLogProvider, requestLogDownloadTokens, statusConfig.CPARequestLogAccessEnabled)

	versionProtected := apiV1.Group("")
	versionProtected.Use(authHandler.roleMiddleware(auth.RoleAdmin, auth.RoleAPIKeyViewer))
	registerVersionRoutes(versionProtected)

	catalogProtected := apiV1.Group("")
	catalogProtected.Use(authHandler.roleMiddleware(auth.RoleAdmin, auth.RoleAPIKeyViewer))
	catalogProtected.Use(authHandler.activeAPIKeyViewerIfPresentMiddleware())
	registerModelsRoutes(catalogProtected, modelsProvider)
	modeltesthttpapi.RegisterAuthenticatedRoutes(catalogProtected, modelTestProvider, func(c *gin.Context) (string, bool) {
		_, viewerKey, ok := activeAPIKeyViewerContext(c)
		if !ok {
			return "", false
		}
		return viewerKey.APIKey, true
	}, modelTestFailureObserver(telegramProvider))
	// Model-test failure notifications are available to both roles. The
	// reporter is derived from the session only: a viewer reports as its API
	// Key Name and an administrator reports as the fixed admin label.
	telegramhttpapi.RegisterRoutes(catalogProtected, telegramProvider, telegramReporterResolver)

	// Live Flow is available to both admin and API key viewers (global metadata-only view)
	liveFlowProtected := apiV1.Group("")
	liveFlowProtected.Use(authHandler.roleMiddleware(auth.RoleAdmin, auth.RoleAPIKeyViewer))
	registerLiveFlowRoutes(liveFlowProtected, liveFlowClient)
	// Live Flow model history shares the relay's authorization (admin + key viewer)
	liveflowhttpapi.RegisterRoutes(liveFlowProtected, liveFlowModelsProvider)

	providerProtected := apiV1.Group("")
	providerProtected.Use(authHandler.roleMiddleware(auth.RoleAdmin, auth.RoleAPIKeyViewer))
	providerProtected.Use(authHandler.activeAPIKeyViewerIfPresentMiddleware())
	providerProtected.Use(costReadMiddleware(costReadGate, basePath))
	registerProviderRoutes(providerProtected, usageIdentityProvider)

	adminProtected := apiV1.Group("")
	adminProtected.Use(authHandler.adminMiddleware())
	adminProtected.Use(costReadMiddleware(costReadGate, basePath))
	registerStatusRoutes(adminProtected, statusProvider, statusConfig)
	registerUpdateRoutes(adminProtected, nil)
	registerUsageOverviewRoute(adminProtected, usageProvider, cpaAPIKeyProvider)
	registerUsageActivityRoute(adminProtected, usageProvider)
	subscriptionQuotaProvider, _ := quotaProvider.(SubscriptionQuotaAnalysisProvider)
	registerUsageAnalysisRoute(adminProtected, usageProvider, cpaAPIKeyProvider, subscriptionQuotaProvider)
	registerUsageEventsRoute(adminProtected, usageProvider, usageIdentityProvider, cpaAPIKeyProvider, requestLogProvider, requestLogDownloadTokens, statusConfig.CPARequestLogAccessEnabled, usageEventsLive != nil)
	registerUsageSessionsRoute(adminProtected, usageProvider, usageIdentityProvider, cpaAPIKeyProvider)
	if wrappedProvider != nil {
		registerWrappedRoutes(adminProtected, wrappedProvider)
	}
	registerUsageEventImportRoute(adminProtected, usageEventImport)
	registerUsageEventsLiveRoute(adminProtected, usageProvider, usageIdentityProvider, cpaAPIKeyProvider, usageEventsLive, costReadGate, authHandler, usageEventsLiveContext)
	registerUsageIdentityRoutes(adminProtected, usageIdentityProvider, quotaProvider)
	registerErrorEventRoutes(adminProtected, errorEventProvider)
	registerCredentialManagementRoutes(adminProtected, credentialsProvider)
	registerCredentialStatusRoutes(adminProtected, credentialStatusProvider)
	registerCredentialPriorityRoutes(adminProtected, credentialPriorityProvider)
	registerAuthSessionManagementRoutes(adminProtected, authHandler)
	registerCPAAPIKeyRoutes(adminProtected, cpaAPIKeyProvider, usageProvider, hideAPIKeyPlaintext)
	registerPricingRoutes(adminProtected, pricingProvider)
	adminsettingshttpapi.RegisterRoutes(adminProtected, adminSettingsProvider)
	// Telegram configuration check (REC-011); admin-only.
	telegramhttpapi.RegisterAdminRoutes(adminProtected, telegramProvider)
	registerQuotaRoutes(adminProtected, quotaProvider)
	// Provider Model GNN is a permanent, self-contained feature domain
	// (docs/ARCHITECTURE.md §7); routes are registered by the domain itself.
	gnnhttpapi.RegisterRoutes(adminProtected, providerModelGraphProvider)
	// Community ranking routes (admin + key viewer) are disabled.
	// The code is kept intact but not wired up - only local ranking is enabled.
	// if rankingProvider != nil {
	// 	rankinghttpapi.RegisterRoutes(adminProtected, rankingProvider)
	// }
	if localRankingProvider != nil {
		rankinghttpapi.RegisterLocalRoutes(adminProtected, localRankingProvider)
	}
	// Model Ranking is a self-contained feature domain (Phase 2.25). It is
	// admin-only because it aggregates usage across every API key, and the route
	// is always mounted so an unconfigured provider returns 503.
	modelrankinghttpapi.RegisterRoutes(adminProtected, modelRankingProvider)
	// Total Token Model is a self-contained feature domain. The admin route
	// aggregates usage across every API key; the viewer route is mounted below.
	modeltokenshttpapi.RegisterRoutes(adminProtected, modelTokensProvider)
	keyViewerProtected := apiV1.Group("")
	keyViewerProtected.Use(authHandler.apiKeyViewerMiddleware())
	keyViewerProtected.Use(authHandler.activeAPIKeyViewerMiddleware())
	keyViewerProtected.Use(costReadMiddleware(costReadGate, basePath))
	registerKeyOverviewRoute(keyViewerProtected, usageProvider)
	registerKeyActivityRoute(keyViewerProtected, usageProvider)
	registerKeyUsageAnalysisRoute(keyViewerProtected, usageProvider)
	registerKeyRequestEventsRoute(keyViewerProtected, usageProvider, usageIdentityProvider, requestLogProvider, statusConfig.CPARequestLogAccessEnabled)
	// Community ranking routes for API key viewers are disabled.
	// The code is kept intact but not wired up - only local ranking is enabled.
	// if rankingProvider != nil {
	// 	rankinghttpapi.RegisterKeyViewerRoutes(keyViewerProtected, rankingProvider)
	// }
	// Local ranking is now always enabled for API key viewers when available.
	// The APIKeyViewerLocalRankingEnabled config flag is deprecated and ignored here.
	if localRankingProvider != nil {
		rankinghttpapi.RegisterKeyViewerLocalRoutes(keyViewerProtected, localRankingProvider)
	}
	modelrankinghttpapi.RegisterKeyViewerRoutes(keyViewerProtected, modelRankingProvider, func(c *gin.Context) (modelrankinghttpapi.ViewerScope, bool) {
		session, key, ok := activeAPIKeyViewerContext(c)
		if !ok {
			return modelrankinghttpapi.ViewerScope{}, false
		}
		scope, err := repository.ModelRankingScopeForAPIKeyID(session.CPAAPIKeyID, key.APIKey)
		if err != nil {
			return modelrankinghttpapi.ViewerScope{}, false
		}
		return modelrankinghttpapi.ViewerScope{ScopeKey: scope}, true
	})
	// Total Token Model viewer route: instance-wide totals, gated by an
	// authenticated API-key viewer session.
	modeltokenshttpapi.RegisterKeyViewerRoutes(keyViewerProtected, modelTokensProvider, func(c *gin.Context) bool {
		_, _, ok := activeAPIKeyViewerContext(c)
		return ok
	})
	if access, ok := cpaAPIKeyProvider.(service.CredentialAccessProvider); ok && usageIdentityProvider != nil {
		credentials := keyViewerProtected.Group("/key-credentials")
		registerKeyCredentials(credentials, access, usageIdentityProvider, quotaProvider)
		registerKeyCredentialDetails(credentials, usageIdentityProvider, quotaProvider, usageProvider, errorEventProvider, cpaAPIKeyProvider)
	}

	registerStaticRoutes(router, appGroup, staticFS, authConfig.FrameAncestorOrigins, basePath, nil)

	return router
}

func debugAPIRoutesEnabled() bool {
	return version.Version == "dev" || os.Getenv("GIN_MODE") == gin.DebugMode
}

func registerPingRoutes(router gin.IRoutes) {
	router.GET("/ping", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"message": "ok"})
	})
}

func setHTMLCacheHeaders(c *gin.Context, frameAncestorOrigins []string) {
	setNoStoreHeaders(c)
	setFrameAncestorsCSP(c, frameAncestorOrigins)
}

func setNoStoreHeaders(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Pragma", "no-cache")
	c.Header("Expires", "0")
}

func setStaticAssetCacheHeaders(c *gin.Context) {
	c.Header("Cache-Control", "public, max-age=31536000, immutable")
}

func setFrameAncestorsCSP(c *gin.Context, origins []string) {
	values := []string{"frame-ancestors", "'self'"}
	seen := map[string]struct{}{"'self'": {}}
	for _, origin := range origins {
		trimmed := strings.TrimSpace(origin)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		values = append(values, trimmed)
	}
	c.Header("Content-Security-Policy", strings.Join(values, " "))
}

func renderIndexHTML(staticFS fs.FS, basePath string) ([]byte, error) {
	indexFile, err := staticFS.Open("index.html")
	if err != nil {
		return nil, err
	}
	defer indexFile.Close()
	indexHTML, err := io.ReadAll(indexFile)
	if err != nil {
		return nil, err
	}

	indexHTML = bytes.ReplaceAll(
		indexHTML,
		[]byte(strconv.Quote(appBasePathPlaceholder)),
		[]byte(strconv.Quote(basePath)),
	)
	assetBasePath := strings.TrimSuffix(basePath, "/") + "/assets/"
	return bytes.ReplaceAll(indexHTML, []byte("./assets/"), []byte(assetBasePath)), nil
}

func cleanURLPath(requestPath string) string {
	cleaned := path.Clean(requestPath)
	if cleaned == "." {
		return "/"
	}
	if !strings.HasPrefix(cleaned, "/") {
		return "/" + cleaned
	}
	return cleaned
}

func staticAssetPath(requestPath string) (string, bool) {
	cleaned := cleanURLPath(requestPath)
	if strings.Contains(cleaned, "\\") {
		return "", false
	}
	relPath := strings.TrimPrefix(cleaned, "/")
	if relPath == "" {
		return "", false
	}
	return relPath, true
}

func stripBasePath(basePath, requestPath string) (string, bool) {
	cleaned := cleanURLPath(requestPath)
	if basePath == "" {
		return cleaned, true
	}
	if cleaned == basePath {
		return "/", true
	}
	if !strings.HasPrefix(cleaned, basePath+"/") {
		return "", false
	}
	trimmed := strings.TrimPrefix(cleaned, basePath)
	if trimmed == "" {
		return "/", true
	}
	return trimmed, true
}

type statusResponse struct {
	RankingEnabled             bool   `json:"ranking_enabled"`
	Running                    bool   `json:"running"`
	SyncRunning                bool   `json:"sync_running"`
	Timezone                   string `json:"timezone"`
	CPAPublicURL               string `json:"cpa_public_url,omitempty"`
	CPARequestLogAccessEnabled bool   `json:"cpa_request_log_access_enabled"`
	LastError                  string `json:"last_error,omitempty"`
	LastWarning                string `json:"last_warning,omitempty"`
	LastStatus                 string `json:"last_status,omitempty"`
}

type versionResponse struct {
	Version            string `json:"version"`
	UpdateCheckEnabled bool   `json:"updateCheckEnabled"`
}

func registerVersionRoutes(router gin.IRoutes) {
	router.GET("/version", func(c *gin.Context) {
		setNoStoreHeaders(c)
		c.JSON(http.StatusOK, buildVersionResponse())
	})
}

func buildVersionResponse() versionResponse {
	return versionResponse{
		Version:            version.Version,
		UpdateCheckEnabled: updatecheck.IsStableVersion(version.Version),
	}
}

func registerStatusRoutes(router gin.IRoutes, statusProvider StatusProvider, config StatusRouteConfig) {
	router.GET("/status", func(c *gin.Context) {
		if statusProvider == nil {
			c.JSON(http.StatusOK, buildStatusResponse(poller.Status{}, config))
			return
		}

		c.JSON(http.StatusOK, buildStatusResponse(statusProvider.Status(), config))
	})
}

func buildStatusResponse(status poller.Status, config StatusRouteConfig) statusResponse {
	response := statusResponse{
		RankingEnabled:             config.RankingEnabled,
		Running:                    status.Running,
		SyncRunning:                status.SyncRunning,
		Timezone:                   time.Local.String(),
		CPAPublicURL:               config.CPAPublicURL,
		CPARequestLogAccessEnabled: config.CPARequestLogAccessEnabled,
		LastError:                  status.LastError,
		LastWarning:                status.LastWarning,
		LastStatus:                 status.LastStatus,
	}
	return response
}
