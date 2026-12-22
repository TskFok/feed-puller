package downloader

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

// ErrEmptyGID 表示未提供 aria2 GID。
var ErrEmptyGID = errors.New("aria2 gid 不能为空")

// Aria2RPCError 表示 aria2 JSON-RPC 接口返回的结构化错误。
// 暴露错误码与原始消息，便于上层做条件分支（如 GID 已被 aria2 清理）。
type Aria2RPCError struct {
	Code    int
	Message string
}

func (e *Aria2RPCError) Error() string {
	return fmt.Sprintf("aria2 错误 %d: %s", e.Code, e.Message)
}

// IsGIDNotFound 判断错误是否为 aria2「GID 不存在」类型。
// 可能是任务已结束后记录被清理，也可能是 aria2 重启丢失了未完成的任务，调用方需自行核实文件。
func IsGIDNotFound(err error) bool {
	var rpcErr *Aria2RPCError
	if !errors.As(err, &rpcErr) {
		return false
	}
	msg := strings.ToLower(rpcErr.Message)
	if strings.Contains(msg, "is not found") {
		return true
	}
	if strings.Contains(msg, "no such") && strings.Contains(msg, "gid") {
		return true
	}
	return false
}

// IsAria2Unavailable 判断错误是否与具体任务无关（连接失败、响应异常或密钥错误）。
// 这类错误不应计入单个条目的失败次数。
func IsAria2Unavailable(err error) bool {
	if err == nil {
		return false
	}
	var rpcErr *Aria2RPCError
	if !errors.As(err, &rpcErr) {
		return true
	}
	return strings.Contains(strings.ToLower(rpcErr.Message), "unauthorized")
}

type Aria2Client struct {
	endpoint   string
	secret     string
	httpClient *http.Client
	nextID     atomic.Int64
}

type jsonRPCRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      string `json:"id"`
	Method  string `json:"method"`
	Params  []any  `json:"params"`
}

type jsonRPCResponse struct {
	ID     string          `json:"id"`
	Result any             `json:"result,omitempty"`
	Error  *jsonRPCError   `json:"error,omitempty"`
	Raw    json.RawMessage `json:"-"`
}

type jsonRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func NewAria2Client(endpoint, secret string) *Aria2Client {
	return &Aria2Client{
		endpoint: strings.TrimSpace(endpoint),
		secret:   secret,
		httpClient: &http.Client{
			Timeout: 20 * time.Second,
			Transport: &http.Transport{
				Proxy: nil,
			},
		},
	}
}

func (c *Aria2Client) AddURI(ctx context.Context, rawURL, dir string) (string, error) {
	if c.endpoint == "" {
		return "", fmt.Errorf("aria2 RPC 地址未配置")
	}
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return "", fmt.Errorf("下载地址不能为空")
	}
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return "", fmt.Errorf("下载目录不能为空")
	}

	params := []any{[]string{rawURL}, map[string]string{"dir": dir}}
	if c.secret != "" {
		params = append([]any{"token:" + c.secret}, params...)
	}

	var result string
	if err := c.call(ctx, "aria2.addUri", params, &result); err != nil {
		return "", err
	}
	return result, nil
}

func (c *Aria2Client) TellStatus(ctx context.Context, gid string) (map[string]any, error) {
	gid = strings.TrimSpace(gid)
	if gid == "" {
		return nil, fmt.Errorf("aria2 gid 不能为空")
	}
	params := []any{gid}
	if c.secret != "" {
		params = append([]any{"token:" + c.secret}, params...)
	}
	var result map[string]any
	if err := c.call(ctx, "aria2.tellStatus", params, &result); err != nil {
		return nil, err
	}
	return result, nil
}

func (c *Aria2Client) call(ctx context.Context, method string, params []any, result any) error {
	id := fmt.Sprintf("feed-puller-%d", c.nextID.Add(1))
	payload := jsonRPCRequest{
		JSONRPC: "2.0",
		ID:      id,
		Method:  method,
		Params:  params,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("编码 aria2 请求失败: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("创建 aria2 请求失败: %w", err)
	}
	request.Header.Set("Content-Type", "application/json")

	response, err := c.httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("请求 aria2 失败: %w", err)
	}
	defer response.Body.Close()

	var rpcResponse jsonRPCResponse
	decoder := json.NewDecoder(response.Body)
	decoder.UseNumber()
	decodeErr := decoder.Decode(&rpcResponse)
	// aria2 对 RPC 错误返回 HTTP 4xx/5xx，具体原因在响应体中，因此先看响应体再看状态码。
	if decodeErr == nil && rpcResponse.Error != nil {
		return &Aria2RPCError{Code: rpcResponse.Error.Code, Message: rpcResponse.Error.Message}
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("请求 aria2 失败: HTTP %d", response.StatusCode)
	}
	if decodeErr != nil {
		return fmt.Errorf("解析 aria2 响应失败: %w", decodeErr)
	}
	encoded, err := json.Marshal(rpcResponse.Result)
	if err != nil {
		return fmt.Errorf("处理 aria2 响应失败: %w", err)
	}
	if err := json.Unmarshal(encoded, result); err != nil {
		return fmt.Errorf("处理 aria2 响应失败: %w", err)
	}
	return nil
}
