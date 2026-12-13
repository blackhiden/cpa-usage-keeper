package httpapi

import (
	"context"
	"errors"
	"net/http"

	"cpa-usage-keeper/internal/modeltokens"

	"github.com/gin-gonic/gin"
)

// Provider is the read-only model token service the routes depend on.
type Provider interface {
	Usage(context.Context, modeltokens.Period) (modeltokens.Response, error)
}

// ViewerResolver confirms an authenticated API-key viewer session. The token
// totals are instance-wide, so the resolver only gates access.
type ViewerResolver func(*gin.Context) bool

// RegisterRoutes mounts the admin-only per-model token totals route.
func RegisterRoutes(router gin.IRoutes, provider Provider) {
	router.GET("/model-tokens", func(c *gin.Context) {
		setNoStoreHeaders(c)
		if provider == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "model_tokens_unavailable"})
			return
		}
		period, ok := parsePeriodQuery(c)
		if !ok {
			return
		}
		response, err := provider.Usage(c.Request.Context(), period)
		if err != nil {
			if errors.Is(err, modeltokens.ErrInvalidSelection) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "invalid_model_token_selection"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "model_tokens_failed"})
			return
		}
		c.JSON(http.StatusOK, response)
	})
}

// RegisterKeyViewerRoutes mounts the API-key viewer route. The totals are
// instance-wide, so the route only requires an authenticated viewer session.
func RegisterKeyViewerRoutes(router gin.IRoutes, provider Provider, resolve ViewerResolver) {
	router.GET("/key-model-tokens", func(c *gin.Context) {
		setNoStoreHeaders(c)
		if provider == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "model_tokens_unavailable"})
			return
		}
		if resolve == nil || !resolve(c) {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
			return
		}
		period, ok := parsePeriodQuery(c)
		if !ok {
			return
		}
		response, err := provider.Usage(c.Request.Context(), period)
		if err != nil {
			if errors.Is(err, modeltokens.ErrInvalidSelection) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "invalid_model_token_selection"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "model_tokens_failed"})
			return
		}
		c.JSON(http.StatusOK, response)
	})
}

func parsePeriodQuery(c *gin.Context) (modeltokens.Period, bool) {
	query := c.Request.URL.Query()
	for key := range query {
		if key != "period" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid_model_token_selection"})
			return "", false
		}
	}
	if len(query["period"]) != 1 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid_model_token_selection"})
		return "", false
	}
	period, err := modeltokens.ParsePeriod(query.Get("period"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid_model_token_selection"})
		return "", false
	}
	return period, true
}

func setNoStoreHeaders(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Pragma", "no-cache")
	c.Header("Expires", "0")
}
