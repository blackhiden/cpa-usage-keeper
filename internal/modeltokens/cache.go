package modeltokens

import (
	"sync"
	"time"
)

// modelTokenReadCacheTTL absorbs bursty polls and rapid period toggling. Nothing
// is persisted and a restart simply recomputes.
const modelTokenReadCacheTTL = 30 * time.Second

type modelTokenCacheKey struct {
	kind PeriodKind
	key  string
}

type modelTokenCacheEntry struct {
	value     Response
	expiresAt time.Time
}

type modelTokenReadCache struct {
	mu      sync.Mutex
	entries map[modelTokenCacheKey]modelTokenCacheEntry
}

func newModelTokenReadCache() *modelTokenReadCache {
	return &modelTokenReadCache{entries: make(map[modelTokenCacheKey]modelTokenCacheEntry, 7)}
}

func (c *modelTokenReadCache) usage(kind PeriodKind, key string, now time.Time) (Response, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	cacheKey := modelTokenCacheKey{kind: kind, key: key}
	entry, ok := c.entries[cacheKey]
	if !ok || !now.Before(entry.expiresAt) {
		delete(c.entries, cacheKey)
		return Response{}, false
	}
	return entry.value, true
}

func (c *modelTokenReadCache) store(kind PeriodKind, key string, value Response, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries[modelTokenCacheKey{kind: kind, key: key}] = modelTokenCacheEntry{
		value: value, expiresAt: now.Add(modelTokenReadCacheTTL),
	}
}
