package aiclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const animeExtractTimeout = 30 * time.Second

// AnimeInfo AI 识别的番剧信息（季数由订阅配置决定，不在此识别）。
type AnimeInfo struct {
	AnimeName string `json:"anime_name"`
	Episode   int    `json:"episode"`
}

// AnimeExtractDetails 包含 AI 调用元数据，便于记录重命名历史。
type AnimeExtractDetails struct {
	Prompt      string
	RawResponse string
	Info        *AnimeInfo
}

var jsonAnimeNamePattern = regexp.MustCompile(`"anime_name"\s*:\s*"([^"]*)"`)

// BuildAnimeExtractPrompt 构建番剧识别提示词。
func BuildAnimeExtractPrompt(filename, title string) string {
	filename = strings.TrimSpace(filename)
	title = strings.TrimSpace(title)
	return fmt.Sprintf(`从以下动漫资源信息中提取番剧信息，返回 JSON，仅包含 anime_name（番剧名）、episode（集数）。
只返回 JSON，不要其他内容。若无法识别集数则 episode 为 0。格式示例：{"anime_name":"鬼灭之刃","episode":1}

文件名: %s
标题: %s`, filename, title)
}

// ExtractAnimeInfoDetailed 调用 OpenAI 兼容接口，返回提示词、原始响应与解析结果。
func ExtractAnimeInfoDetailed(ctx context.Context, baseURL, apiKey, model, requestOptions, filename, title string) (*AnimeExtractDetails, error) {
	filename = strings.TrimSpace(filename)
	title = strings.TrimSpace(title)
	if filename == "" && title == "" {
		return nil, fmt.Errorf("文件名与标题不能同时为空")
	}
	prompt := BuildAnimeExtractPrompt(filename, title)
	content, err := completeFilenamePrompt(ctx, completionRequest{
		BaseURL: baseURL, APIKey: apiKey, Model: model, RequestOptions: requestOptions,
		Prompt: prompt, MaxTokens: 128, Timeout: animeExtractTimeout, MaxResponseBytes: 4096,
	})
	details := &AnimeExtractDetails{Prompt: prompt, RawResponse: content}
	if err != nil {
		return details, err
	}
	info, err := parseAnimeInfo(content)
	details.Info = info
	return details, err
}

type completionRequest struct {
	BaseURL, APIKey, Model, RequestOptions string
	Prompt                                 string
	MaxTokens                              int
	Timeout                                time.Duration
	MaxResponseBytes                       int64
}

// completeFilenamePrompt 发送文件名解析提示词并返回模型输出；HTTP 出错时返回响应体，便于写入历史。
func completeFilenamePrompt(ctx context.Context, in completionRequest) (string, error) {
	endpoint, err := chatCompletionsURL(in.BaseURL)
	if err != nil {
		return "", err
	}
	body, err := buildChatCompletionBody(
		in.Model,
		[]map[string]string{
			{"role": "system", "content": "你是文件名解析助手，只输出 JSON。"},
			{"role": "user", "content": in.Prompt},
		},
		in.MaxTokens,
		in.RequestOptions,
	)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("创建请求失败: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	setBearerAuth(req, in.APIKey)

	client := &http.Client{Timeout: in.Timeout}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("请求 AI 失败: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, in.MaxResponseBytes))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(raw))
		if msg == "" {
			return "", fmt.Errorf("AI 返回 HTTP %d", resp.StatusCode)
		}
		return msg, fmt.Errorf("AI 返回 HTTP %d：%s", resp.StatusCode, msg)
	}
	return parseChatCompletionContent(raw)
}

// ExtractAnimeInfo 调用 OpenAI 兼容接口，从文件名与标题中识别番剧名与集数。
func ExtractAnimeInfo(ctx context.Context, baseURL, apiKey, model, requestOptions, filename, title string) (*AnimeInfo, error) {
	details, err := ExtractAnimeInfoDetailed(ctx, baseURL, apiKey, model, requestOptions, filename, title)
	if err != nil {
		return nil, err
	}
	return details.Info, nil
}

func parseAnimeInfo(content string) (*AnimeInfo, error) {
	content = strings.TrimSpace(content)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")
	content = strings.TrimSpace(content)

	var parsed AnimeInfo
	if err := json.Unmarshal([]byte(content), &parsed); err == nil {
		if parsed.Episode <= 0 {
			return nil, fmt.Errorf("AI 未能识别集数")
		}
		parsed.AnimeName = strings.TrimSpace(parsed.AnimeName)
		return &parsed, nil
	}

	info := &AnimeInfo{}
	if m := jsonEpisodePattern.FindStringSubmatch(content); len(m) == 2 {
		n, err := strconv.Atoi(m[1])
		if err != nil || n <= 0 {
			return nil, fmt.Errorf("AI 未能识别集数")
		}
		info.Episode = n
	} else {
		return nil, fmt.Errorf("AI 未能识别集数")
	}
	if m := jsonAnimeNamePattern.FindStringSubmatch(content); len(m) == 2 {
		info.AnimeName = strings.TrimSpace(m[1])
	}
	return info, nil
}
