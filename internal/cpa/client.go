package cpa

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"cpa-usage-keeper/internal/cpa/dto/apicall"
	"cpa-usage-keeper/internal/cpa/dto/providerconfig"
	"cpa-usage-keeper/internal/cpa/dto/response"
	"github.com/gorilla/websocket"
)

type Client struct {
	baseURL             string
	managementKey       string
	httpClient          *http.Client
	streamHTTPClient    *http.Client
	modelTestHTTPClient *http.Client
	streamIdleTimeout   time.Duration
	liveFlowAPIKey      string
	tlsSkipVerify       bool

	versionMu         sync.RWMutex
	observedVersion   string
	onVersionObserved func(string)
}

type RequestLogResult struct {
	StatusCode    int
	Body          []byte
	Filename      string
	ContentType   string
	ContentLength int64
	BodyTruncated bool
}

type RequestLogStream struct {
	StatusCode    int
	Body          io.ReadCloser
	Filename      string
	ContentType   string
	ContentLength int64
}

type credentialStatusRequest struct {
	Name string `json:"name"`
	// AuthIndex 只在单条凭证开关时携带；CPA 用它校验同名文件确实指向目标账号，批量接口保持原样。
	AuthIndex string `json:"auth_index,omitempty"`
	Disabled  bool   `json:"disabled"`
}

type credentialsDeleteRequest struct {
	Names []string `json:"names"`
}

type httpStatusError struct {
	kind       string
	statusCode int
	cpaVersion string
}

func (e *httpStatusError) Error() string {
	return fmt.Sprintf("%s request returned status %d", e.kind, e.statusCode)
}

func (c *Client) doJSONRequest(ctx context.Context, path string, target any, kind string, configure func(*http.Request)) (int, []byte, error) {
	statusCode, body, _, err := c.doJSONRequestWithBody(ctx, http.MethodGet, path, nil, target, kind, configure)
	return statusCode, body, err
}

func (c *Client) doJSONRequestWithBody(ctx context.Context, method string, path string, body []byte, target any, kind string, configure func(*http.Request)) (int, []byte, http.Header, error) {
	if c == nil {
		return 0, nil, nil, fmt.Errorf("cpa client is nil")
	}
	if c.baseURL == "" {
		return 0, nil, nil, fmt.Errorf("cpa base url is required")
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, fmt.Errorf("build %s request: %w", kind, err)
	}
	if configure != nil {
		configure(req)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return 0, nil, nil, fmt.Errorf("request %s: %w", kind, err)
	}
	defer resp.Body.Close()
	c.observeCPAVersionHeader(resp.Header)

	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, nil, resp.Header, fmt.Errorf("read %s response: %w", kind, err)
	}

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return resp.StatusCode, responseBody, resp.Header, &httpStatusError{
			kind: kind, statusCode: resp.StatusCode, cpaVersion: resp.Header.Get("X-CPA-VERSION"),
		}
	}
	if target == nil || isBlankJSONResponseBody(responseBody) {
		return resp.StatusCode, responseBody, resp.Header, nil
	}
	if err := json.Unmarshal(responseBody, target); err != nil {
		return resp.StatusCode, responseBody, resp.Header, fmt.Errorf("decode %s json: %w", kind, err)
	}
	return resp.StatusCode, responseBody, resp.Header, nil
}

func isBlankJSONResponseBody(body []byte) bool {
	return len(bytes.TrimSpace(body)) == 0
}

func (c *Client) doManagementJSONRequest(ctx context.Context, path string, target any, kind string) (int, []byte, error) {
	statusCode, body, _, err := c.doManagementJSONRequestWithHeaders(ctx, http.MethodGet, path, nil, target, kind, nil)
	return statusCode, body, err
}

func (c *Client) doManagementJSONPostRequest(ctx context.Context, path string, requestBody any, target any, kind string) (int, []byte, error) {
	return c.doManagementJSONRequestWithBody(ctx, http.MethodPost, path, requestBody, target, kind)
}

func (c *Client) doManagementJSONRequestWithBody(ctx context.Context, method string, path string, requestBody any, target any, kind string) (int, []byte, error) {
	statusCode, body, _, err := c.doManagementJSONRequestWithHeaders(ctx, method, path, requestBody, target, kind, nil)
	return statusCode, body, err
}

// doManagementJSONRequestWithHeaders 将请求头和响应头限定在本次调用，避免并发请求串用 ETag。
func (c *Client) doManagementJSONRequestWithHeaders(ctx context.Context, method string, path string, requestBody any, target any, kind string, headers http.Header) (int, []byte, http.Header, error) {
	if c == nil {
		return 0, nil, nil, fmt.Errorf("cpa client is nil")
	}
	if c.managementKey == "" {
		return 0, nil, nil, fmt.Errorf("cpa management key is required")
	}
	var body []byte
	if method != http.MethodGet {
		var err error
		body, err = json.Marshal(requestBody)
		if err != nil {
			return 0, nil, nil, fmt.Errorf("encode management %s json: %w", kind, err)
		}
	}
	return c.doJSONRequestWithBody(ctx, method, path, body, target, "management "+kind, func(req *http.Request) {
		req.Header.Set("Authorization", "Bearer "+c.managementKey)
		if method != http.MethodGet {
			req.Header.Set("Content-Type", "application/json")
		}
		for name, values := range headers {
			req.Header[name] = values
		}
	})
}

const (
	defaultRequestLogStreamIdleTimeout = 30 * time.Second
	// 同时覆盖八路 metadata 和默认十个 quota worker（部分每个发两次请求）的空闲连接复用。
	defaultMaxIdleConnsPerHost = 32
)

func NewClient(baseURL, managementKey string, timeout time.Duration, tlsSkipVerify bool) *Client {
	transport := cloneDefaultHTTPTransport()
	transport.MaxIdleConnsPerHost = max(transport.MaxIdleConnsPerHost, defaultMaxIdleConnsPerHost)
	if tlsSkipVerify {
		transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}
	}
	httpClient := &http.Client{
		Timeout:   timeout,
		Transport: transport,
	}
	streamTransport := transport.Clone()
	if timeout > 0 {
		streamTransport.ResponseHeaderTimeout = timeout
	}
	// Model tests use the validated Admin Settings timeout instead of the
	// application-wide REQUEST_TIMEOUT, so this client carries no total or
	// header deadline of its own.
	modelTestTransport := transport.Clone()
	modelTestTransport.ResponseHeaderTimeout = 0
	return &Client{
		baseURL:             strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		managementKey:       strings.TrimSpace(managementKey),
		httpClient:          httpClient,
		streamHTTPClient:    &http.Client{Transport: streamTransport},
		modelTestHTTPClient: &http.Client{Transport: modelTestTransport},
		streamIdleTimeout:   requestLogStreamIdleTimeout(timeout),
		tlsSkipVerify:       tlsSkipVerify,
	}
}

// SetLiveFlowAPIKey configures the optional CPA client key used for a protected
// Live Flow WebSocket. The value remains inside Keeper and is never serialized.
func (c *Client) SetLiveFlowAPIKey(apiKey string) {
	if c == nil {
		return
	}
	c.liveFlowAPIKey = strings.TrimSpace(apiKey)
}

// DialLiveFlow opens CPA's metadata-only Live Flow stream. The upstream server
// owns event production; Keeper only relays frames to its authenticated UI.
func (c *Client) DialLiveFlow(ctx context.Context) (*websocket.Conn, *http.Response, error) {
	if c == nil || c.baseURL == "" {
		return nil, nil, fmt.Errorf("cpa base url is required")
	}
	endpoint, err := url.Parse(c.baseURL)
	if err != nil {
		return nil, nil, fmt.Errorf("parse cpa base url: %w", err)
	}
	switch endpoint.Scheme {
	case "http":
		endpoint.Scheme = "ws"
	case "https":
		endpoint.Scheme = "wss"
	default:
		return nil, nil, fmt.Errorf("cpa base url must use http or https")
	}
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/live-flow/ws"
	endpoint.RawQuery = ""
	endpoint.Fragment = ""

	headers := http.Header{}
	if c.liveFlowAPIKey != "" {
		headers.Set("Authorization", "Bearer "+c.liveFlowAPIKey)
	}
	dialer := websocket.Dialer{
		Proxy:           http.ProxyFromEnvironment,
		TLSClientConfig: &tls.Config{InsecureSkipVerify: c.tlsSkipVerify},
	}
	return dialer.DialContext(ctx, endpoint.String(), headers)
}

func cloneDefaultHTTPTransport() *http.Transport {
	if transport, ok := http.DefaultTransport.(*http.Transport); ok {
		return transport.Clone()
	}
	return (&http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   30 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}).Clone()
}

func requestLogStreamIdleTimeout(timeout time.Duration) time.Duration {
	if timeout > defaultRequestLogStreamIdleTimeout {
		return timeout
	}
	return defaultRequestLogStreamIdleTimeout
}

func (c *Client) FetchRequestLogByID(ctx context.Context, requestID string) (*RequestLogResult, error) {
	return c.fetchRequestLogByID(ctx, requestID, RequestLogPreviewMaxBytes)
}

const RequestLogPreviewMaxBytes int64 = 6 * 1024 * 1024

func (c *Client) fetchRequestLogByID(ctx context.Context, requestID string, maxBodyBytes int64) (*RequestLogResult, error) {
	result := &RequestLogResult{}
	req, err := c.newRequestLogRequest(ctx, requestID)
	if err != nil {
		return result, err
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return result, fmt.Errorf("request management request log: %w", err)
	}
	defer resp.Body.Close()

	result.StatusCode = resp.StatusCode
	result.ContentType = strings.TrimSpace(resp.Header.Get("Content-Type"))
	result.Filename = filenameFromContentDisposition(resp.Header.Get("Content-Disposition"))
	result.ContentLength = resp.ContentLength
	if resp.StatusCode >= http.StatusOK && resp.StatusCode < http.StatusMultipleChoices && maxBodyBytes > 0 && resp.ContentLength > maxBodyBytes {
		result.BodyTruncated = true
		return result, nil
	}

	reader := io.Reader(resp.Body)
	if maxBodyBytes > 0 {
		reader = io.LimitReader(resp.Body, maxBodyBytes+1)
	}
	body, err := io.ReadAll(reader)
	if err != nil {
		return result, fmt.Errorf("read management request log response: %w", err)
	}
	result.Body = body
	if maxBodyBytes > 0 && int64(len(body)) > maxBodyBytes {
		result.BodyTruncated = true
	} else if result.ContentLength < 0 {
		result.ContentLength = int64(len(body))
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return result, fmt.Errorf("management request log request returned status %d", resp.StatusCode)
	}
	return result, nil
}

func (c *Client) OpenRequestLogByID(ctx context.Context, requestID string) (*RequestLogStream, error) {
	result := &RequestLogStream{}
	req, err := c.newRequestLogRequest(ctx, requestID)
	if err != nil {
		return result, err
	}

	httpClient := c.streamHTTPClient
	if httpClient == nil {
		httpClient = c.httpClient
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return result, fmt.Errorf("request management request log: %w", err)
	}
	result.StatusCode = resp.StatusCode
	result.ContentType = strings.TrimSpace(resp.Header.Get("Content-Type"))
	result.Filename = filenameFromContentDisposition(resp.Header.Get("Content-Disposition"))
	result.ContentLength = resp.ContentLength
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_ = resp.Body.Close()
		return result, fmt.Errorf("management request log request returned status %d", resp.StatusCode)
	}
	result.Body = newIdleTimeoutReadCloser(resp.Body, c.streamIdleTimeout)
	return result, nil
}

// SetVersionObserver 注册被动观测 CPA X-CPA-VERSION 响应头的回调，避免启动和运行期额外发探测请求。
func (c *Client) SetVersionObserver(observer func(version string)) {
	if c == nil {
		return
	}
	c.versionMu.Lock()
	c.onVersionObserved = observer
	existing := c.observedVersion
	c.versionMu.Unlock()
	if observer != nil && existing != "" {
		observer(existing)
	}
}

// ObservedCPAVersion 返回客户端最近一次在 CPA 响应头中观察到的 X-CPA-VERSION。
func (c *Client) ObservedCPAVersion() string {
	if c == nil {
		return ""
	}
	c.versionMu.RLock()
	defer c.versionMu.RUnlock()
	return c.observedVersion
}

func (c *Client) observeCPAVersionHeader(headers http.Header) {
	if c == nil || headers == nil {
		return
	}
	version := strings.TrimSpace(headers.Get("X-CPA-VERSION"))
	if version == "" {
		return
	}
	c.versionMu.Lock()
	changed := c.observedVersion != version
	c.observedVersion = version
	observer := c.onVersionObserved
	c.versionMu.Unlock()
	if changed && observer != nil {
		observer(version)
	}
}

var streamIdleAfterFunc = time.AfterFunc

type idleTimeoutReadCloser struct {
	body    io.ReadCloser
	timeout time.Duration

	mu       sync.Mutex
	timer    *time.Timer
	timerGen uint64
	inRead   bool
	timedOut bool
	closed   bool
}

func newIdleTimeoutReadCloser(body io.ReadCloser, timeout time.Duration) io.ReadCloser {
	if body == nil || timeout <= 0 {
		return body
	}
	return &idleTimeoutReadCloser{body: body, timeout: timeout}
}

func (r *idleTimeoutReadCloser) Read(p []byte) (int, error) {
	if r == nil {
		return 0, io.EOF
	}
	r.mu.Lock()
	if r.timedOut {
		r.mu.Unlock()
		return 0, fmt.Errorf("read management request log stream body: %w", context.DeadlineExceeded)
	}
	body := r.body
	timeout := r.timeout
	if body == nil {
		r.mu.Unlock()
		return 0, io.ErrClosedPipe
	}
	if timeout <= 0 {
		r.mu.Unlock()
		return body.Read(p)
	}
	// 复用单一定时器监控单次 Read 空闲超时，避免每个字节块都起 goroutine + channel + timer。
	r.inRead = true
	if r.timer == nil {
		r.timerGen++
		gen := r.timerGen
		r.timer = streamIdleAfterFunc(timeout, func() { r.onIdleTimeout(gen) })
	} else {
		r.timer.Reset(timeout)
	}
	r.mu.Unlock()

	n, err := body.Read(p)

	r.mu.Lock()
	r.inRead = false
	if r.timer != nil && !r.timer.Stop() {
		// 回调可能已触发并在等待锁，递增代际并丢弃旧 timer，避免误关后续健康读取。
		r.timer = nil
		r.timerGen++
	}
	timedOut := r.timedOut
	r.mu.Unlock()

	if timedOut && err != nil {
		return n, fmt.Errorf("read management request log stream body: %w", context.DeadlineExceeded)
	}
	return n, err
}

func (r *idleTimeoutReadCloser) onIdleTimeout(gen uint64) {
	r.mu.Lock()
	if r.closed || !r.inRead || gen != r.timerGen {
		r.mu.Unlock()
		return
	}
	r.timedOut = true
	body := r.body
	r.mu.Unlock()
	if body != nil {
		_ = body.Close()
	}
}

func (r *idleTimeoutReadCloser) Close() error {
	if r == nil {
		return nil
	}
	r.mu.Lock()
	r.closed = true
	r.inRead = false
	r.timerGen++
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	body := r.body
	r.mu.Unlock()
	if body == nil {
		return nil
	}
	return body.Close()
}

func (c *Client) newRequestLogRequest(ctx context.Context, requestID string) (*http.Request, error) {
	if c == nil {
		return nil, fmt.Errorf("cpa client is nil")
	}
	if c.baseURL == "" {
		return nil, fmt.Errorf("cpa base url is required")
	}
	if c.managementKey == "" {
		return nil, fmt.Errorf("cpa management key is required")
	}
	requestID = strings.TrimSpace(requestID)
	if requestID == "" {
		return nil, fmt.Errorf("request id is required")
	}
	if strings.ContainsAny(requestID, "/\\") {
		return nil, fmt.Errorf("request id is invalid")
	}

	path := cpaManagementRequestLogByIDEndpoint + "/" + url.PathEscape(requestID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return nil, fmt.Errorf("build management request log request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+c.managementKey)
	return req, nil
}

func filenameFromContentDisposition(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	_, params, err := mime.ParseMediaType(value)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(params["filename"])
}

func (c *Client) FetchManagementAPIKeys(ctx context.Context) (*response.ManagementAPIKeysResult, error) {
	result := &response.ManagementAPIKeysResult{}
	statusCode, body, err := c.doManagementJSONRequest(ctx, cpaManagementAPIKeysEndpoint, &result.Payload, "api keys")
	result.StatusCode = statusCode
	result.Body = body
	if err != nil {
		return result, err
	}
	return result, nil
}

// FetchAuthAPIKeys 获取包含 name 的 API Keys 清单（CPA /v0/management/auth-api-keys）。
func (c *Client) FetchAuthAPIKeys(ctx context.Context) (*response.AuthAPIKeysResult, error) {
	result := &response.AuthAPIKeysResult{}
	statusCode, body, err := c.doManagementJSONRequest(ctx, cpaManagementAuthAPIKeysEndpoint, &result.Payload, "auth api keys")
	result.StatusCode = statusCode
	result.Body = body
	if err != nil {
		return result, err
	}
	return result, nil
}

// FetchUsageQueue 直接从 HTTP 响应流逐元素解码 JSON 数组，避免 ReadAll 整段拷贝占满大块连续内存；
// 保留 null/原始 JSON 项，确保上层批量计数与过滤语义不变。
func (c *Client) FetchUsageQueue(ctx context.Context, count int) (*response.UsageQueueResult, error) {
	result := &response.UsageQueueResult{}
	if count <= 0 {
		return result, fmt.Errorf("usage queue count must be positive")
	}
	if c == nil {
		return result, fmt.Errorf("cpa client is nil")
	}
	if c.baseURL == "" {
		return result, fmt.Errorf("cpa base url is required")
	}
	if c.managementKey == "" {
		return result, fmt.Errorf("cpa management key is required")
	}

	queryPath := cpaManagementUsageQueueEndpoint + "?count=" + url.QueryEscape(strconv.Itoa(count))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+queryPath, nil)
	if err != nil {
		return result, fmt.Errorf("build management usage queue request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+c.managementKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return result, fmt.Errorf("request management usage queue: %w", err)
	}
	defer resp.Body.Close()
	c.observeCPAVersionHeader(resp.Header)
	result.StatusCode = resp.StatusCode

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
		_, _ = io.Copy(io.Discard, resp.Body)
		if readErr != nil {
			return result, fmt.Errorf("read management usage queue response: %w", readErr)
		}
		result.Body = body
		return result, &httpStatusError{
			kind: "management usage queue", statusCode: resp.StatusCode, cpaVersion: resp.Header.Get("X-CPA-VERSION"),
		}
	}

	payload, err := decodeUsageQueueStream(resp.Body)
	if err != nil {
		_, _ = io.Copy(io.Discard, resp.Body)
		return result, fmt.Errorf("decode management usage queue json: %w", err)
	}
	result.Payload = payload
	return result, nil
}

func decodeUsageQueueStream(body io.Reader) ([]json.RawMessage, error) {
	decoder := json.NewDecoder(body)
	tok, err := decoder.Token()
	if err != nil {
		if errors.Is(err, io.EOF) {
			return nil, nil
		}
		return nil, err
	}
	delim, ok := tok.(json.Delim)
	if !ok || delim != '[' {
		if tok == nil {
			return nil, nil
		}
		return nil, fmt.Errorf("expected JSON array")
	}
	var items []json.RawMessage
	for decoder.More() {
		var item json.RawMessage
		if err := decoder.Decode(&item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	endTok, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	if endDelim, ok := endTok.(json.Delim); !ok || endDelim != ']' {
		return nil, fmt.Errorf("expected closing JSON array delimiter")
	}
	// 消费尾部空白/确认 EOF，保证 HTTP/1.1 keep-alive 连接可安全复用。
	if extraTok, err := decoder.Token(); err != io.EOF {
		if err != nil {
			return nil, err
		}
		return nil, fmt.Errorf("unexpected trailing JSON token %v", extraTok)
	}
	return items, nil
}

func (c *Client) FetchModels(ctx context.Context) (*response.ModelsResult, error) {
	apiKeys, err := c.FetchManagementAPIKeys(ctx)
	if err != nil {
		return &response.ModelsResult{}, err
	}
	apiKey := firstNonEmptyString(apiKeys.Payload.APIKeys)
	if apiKey == "" {
		return &response.ModelsResult{}, fmt.Errorf("cpa api keys are required")
	}

	result := &response.ModelsResult{}
	statusCode, body, err := c.doJSONRequest(ctx, cpaModelsEndpoint, &result.Payload, "models", func(req *http.Request) {
		req.Header.Set("Authorization", "Bearer "+apiKey)
	})
	result.StatusCode = statusCode
	result.Body = body
	if err != nil {
		return result, err
	}
	return result, nil
}

const (
	modelTestMaxResponseBytes = 64 * 1024
	modelTestPrompt           = "Reply with a short health check."
)

type ModelTestMode string

const (
	ModelTestModeRegular   ModelTestMode = "regular"
	ModelTestModeStreaming ModelTestMode = "streaming"
)

func (c *Client) TestModel(ctx context.Context, apiKey, model string, mode ModelTestMode, timeout time.Duration) (int, error) {
	if c == nil || c.baseURL == "" {
		return 0, fmt.Errorf("cpa base url is required")
	}
	apiKey = strings.TrimSpace(apiKey)
	model = strings.TrimSpace(model)
	if apiKey == "" {
		return 0, fmt.Errorf("model test api key is required")
	}
	if model == "" || len(model) > 512 || strings.ContainsAny(model, "\r\n") {
		return 0, fmt.Errorf("model is invalid")
	}
	if mode != ModelTestModeRegular && mode != ModelTestModeStreaming {
		return 0, fmt.Errorf("model test mode is invalid")
	}
	if timeout <= 0 {
		return 0, fmt.Errorf("model test timeout must be positive")
	}
	requestContext, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	payload := struct {
		Model    string `json:"model"`
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		MaxTokens int  `json:"max_tokens"`
		Stream    bool `json:"stream"`
	}{
		Model: model,
		Messages: []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		}{{Role: "user", Content: modelTestPrompt}},
		MaxTokens: 16,
		Stream:    mode == ModelTestModeStreaming,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, fmt.Errorf("encode model test request: %w", err)
	}
	req, err := http.NewRequestWithContext(requestContext, http.MethodPost, c.baseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		return 0, fmt.Errorf("build model test request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")
	// The per-test context deadline is the only bound; the shared client must
	// not inherit the shorter application-wide REQUEST_TIMEOUT.
	client := c.modelTestHTTPClient
	if client == nil {
		transport := cloneDefaultHTTPTransport()
		if c.tlsSkipVerify {
			transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}
		}
		client = &http.Client{Transport: transport}
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, fmt.Errorf("model test request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, readErr := io.CopyN(io.Discard, resp.Body, modelTestMaxResponseBytes+1)
		if readErr != nil && !errors.Is(readErr, io.EOF) {
			return resp.StatusCode, fmt.Errorf("read model test error response: %w", readErr)
		}
		return resp.StatusCode, fmt.Errorf("model test upstream returned status %d", resp.StatusCode)
	}
	if mode == ModelTestModeStreaming {
		return resp.StatusCode, readModelTestStream(resp.Body)
	}
	return resp.StatusCode, readModelTestResponse(resp.Body)
}

func readModelTestResponse(body io.Reader) error {
	data, err := io.ReadAll(io.LimitReader(body, modelTestMaxResponseBytes+1))
	if err != nil {
		return fmt.Errorf("read model test response: %w", err)
	}
	if len(data) > modelTestMaxResponseBytes {
		return fmt.Errorf("model test response exceeded limit")
	}
	var payload struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
			Text string `json:"text"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return fmt.Errorf("model test response was malformed")
	}
	if len(payload.Choices) == 0 || (strings.TrimSpace(payload.Choices[0].Message.Content) == "" && strings.TrimSpace(payload.Choices[0].Text) == "") {
		return fmt.Errorf("model test response was empty")
	}
	return nil
}

func readModelTestStream(body io.Reader) error {
	scanner := bufio.NewScanner(io.LimitReader(body, modelTestMaxResponseBytes+1))
	scanner.Buffer(make([]byte, 1024), modelTestMaxResponseBytes+1)
	seenContent := false
	seenDone := false
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			seenDone = true
			break
		}
		var payload struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
				FinishReason *string `json:"finish_reason"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &payload); err != nil {
			return fmt.Errorf("model test stream was malformed")
		}
		if len(payload.Choices) > 0 && (strings.TrimSpace(payload.Choices[0].Delta.Content) != "" || payload.Choices[0].FinishReason != nil) {
			seenContent = true
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read model test stream: %w", err)
	}
	if !seenDone || !seenContent {
		return fmt.Errorf("model test stream did not complete")
	}
	return nil
}

func (c *Client) FetchCredentials(ctx context.Context) (*response.CredentialsResult, error) {
	result := &response.CredentialsResult{}
	statusCode, body, err := c.doManagementJSONRequest(ctx, cpaManagementCredentialsEndpoint, &result.Payload, "credentials")
	result.StatusCode = statusCode
	result.Body = body
	if err != nil {
		return result, err
	}
	return result, nil
}

// UpdateCredentialStatus 切换凭证启用状态；authIndex 为空时退化为 CPA 原有的按文件名定位。
func (c *Client) UpdateCredentialStatus(ctx context.Context, name string, authIndex string, disabled bool) (int, error) {
	statusCode, _, err := c.doManagementJSONRequestWithBody(ctx, http.MethodPatch, cpaManagementCredentialsStatusEndpoint, credentialStatusRequest{
		Name:      name,
		AuthIndex: authIndex,
		Disabled:  disabled,
	}, nil, "credential status")
	return statusCode, err
}

func (c *Client) DeleteCredentials(ctx context.Context, names []string) error {
	_, _, err := c.doManagementJSONRequestWithBody(ctx, http.MethodDelete, cpaManagementCredentialsEndpoint, credentialsDeleteRequest{Names: names}, nil, "credentials delete")
	return err
}

func (c *Client) CallManagementAPI(ctx context.Context, request apicall.Request) (*apicall.Response, error) {
	result := &apicall.Response{}
	_, _, err := c.doManagementJSONPostRequest(ctx, cpaManagementAPICallEndpoint, request, result, "api call")
	if err != nil {
		return result, err
	}
	return result, nil
}

func (c *Client) ResetQuota(ctx context.Context, authIndex string) error {
	_, _, err := c.doManagementJSONPostRequest(ctx, cpaManagementResetQuotaEndpoint, struct {
		AuthIndex string `json:"auth_index"`
	}{AuthIndex: authIndex}, nil, "quota recovery")
	return err
}

func (c *Client) FetchGeminiAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementGeminiAPIKeyEndpoint, "gemini api keys")
}

func (c *Client) FetchInteractionsAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementInteractionsAPIKeyEndpoint, "interactions api keys")
}

func (c *Client) FetchClaudeAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementClaudeAPIKeyEndpoint, "claude api keys")
}

func (c *Client) FetchCodexAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementCodexAPIKeyEndpoint, "codex api keys")
}

// FetchMetaAPIKeys 读取独立的 Meta API Key metadata endpoint，不经过 Credential 或通用 quota 路径。
func (c *Client) FetchMetaAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementMetaAPIKeyEndpoint, "meta api keys")
}

// FetchXAIAPIKeys 读取 xAI API Key metadata endpoint，不复用 OAuth Credential 路径。
func (c *Client) FetchXAIAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementXAIAPIKeyEndpoint, "xai api keys")
}

func (c *Client) FetchVertexAPIKeys(ctx context.Context) (*response.ProviderKeyConfigResult, error) {
	return c.fetchProviderKeyConfig(ctx, cpaManagementVertexAPIKeyEndpoint, "vertex api keys")
}

func configurationNotFound(statusCode int, body []byte, requestErr error) bool {
	if statusCode != http.StatusNotFound {
		return false
	}
	var statusErr *httpStatusError
	if !errors.As(requestErr, &statusErr) || strings.TrimSpace(statusErr.cpaVersion) == "" {
		return false
	}
	var payload struct {
		Error string `json:"error"`
	}
	return json.Unmarshal(body, &payload) == nil && payload.Error == "not_found"
}

func (c *Client) fetchProviderKeyConfig(ctx context.Context, path string, kind string) (*response.ProviderKeyConfigResult, error) {
	result := &response.ProviderKeyConfigResult{}
	statusCode, body, headers, err := c.doManagementJSONRequestWithHeaders(ctx, http.MethodGet, path, nil, nil, kind, nil)
	result.StatusCode, result.Body, result.ETag = statusCode, body, headers.Get("ETag")
	if configurationNotFound(statusCode, body, err) {
		result.Document = &providerconfig.Document{}
		result.Payload = []providerconfig.ProviderKeyConfig{}
		return result, nil
	}
	if err != nil {
		return result, err
	}
	var document providerconfig.Document
	if err := json.Unmarshal(body, &document); err != nil {
		return result, fmt.Errorf("decode management %s json: %w", kind, err)
	}
	defaultBaseURL := ""
	if path == cpaManagementMetaAPIKeyEndpoint {
		defaultBaseURL = "https://api.meta.ai/v1"
	}
	payload, err := document.ProviderKeys(defaultBaseURL)
	if err != nil {
		return result, fmt.Errorf("decode management %s json: %w", kind, err)
	}
	result.Document, result.Payload = &document, payload
	return result, nil
}

// FetchManagementConfig 读取 /v0/management/config，只解析 provider 与模型别名关系，不接触 api-key/base-url 等 secrets。
func (c *Client) FetchManagementConfig(ctx context.Context) (*response.ManagementConfigResult, error) {
	result := &response.ManagementConfigResult{}
	statusCode, body, err := c.doManagementJSONRequest(ctx, cpaManagementConfigV0Endpoint, &result.Payload, "config")
	result.StatusCode = statusCode
	result.Body = body
	if err != nil {
		return result, err
	}
	return result, nil
}

func (c *Client) FetchOpenAICompatibility(ctx context.Context) (*response.OpenAICompatibilityResult, error) {
	result := &response.OpenAICompatibilityResult{}
	statusCode, body, headers, err := c.doManagementJSONRequestWithHeaders(ctx, http.MethodGet, cpaManagementOpenAICompatibilityEndpoint, nil, nil, "openai compatibility", nil)
	result.StatusCode, result.Body, result.ETag = statusCode, body, headers.Get("ETag")
	if configurationNotFound(statusCode, body, err) {
		result.Document = &providerconfig.Document{}
		result.Payload = []providerconfig.OpenAICompatibilityConfig{}
		return result, nil
	}
	if err != nil {
		return result, err
	}
	var document providerconfig.Document
	if err := json.Unmarshal(body, &document); err != nil {
		return result, fmt.Errorf("decode management openai compatibility json: %w", err)
	}
	payload, err := document.OpenAIProviders()
	if err != nil {
		return result, fmt.Errorf("decode management openai compatibility json: %w", err)
	}
	result.Document, result.Payload = &document, payload
	return result, nil
}

func firstNonEmptyString(values []string) string {
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed != "" {
			return trimmed
		}
	}
	return ""
}
