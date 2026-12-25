package aiclient

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

const collectionExtractTimeout = 90 * time.Second

// CollectionExtract 是合集的识别结果；Episodes 与传入的文件一一对应，0 表示特典。
type CollectionExtract struct {
	Prompt      string
	RawResponse string
	AnimeName   string
	Episodes    []int
}

// BuildCollectionExtractPrompt 构建合集识别提示词，文件按 1 开始编号。
func BuildCollectionExtractPrompt(files []string, title string) string {
	var list strings.Builder
	for i, file := range files {
		fmt.Fprintf(&list, "%d. %s\n", i+1, file)
	}
	return fmt.Sprintf(`以下是同一部动漫合集中的全部视频文件，请对比所有文件名，识别番剧名和每个文件的集数。
返回 JSON：anime_name 为番剧名（不含季数、字幕组和分辨率），episodes 以文件编号为键、集数为值，必须包含每一个编号。
正片填写文件名中的整数集数；OP、ED、SP、OVA、PV、菜单、总集篇（如 12.5）等非正片填 0；无法判断则填 null。
只返回 JSON，不要其他内容。格式示例：{"anime_name":"鬼灭之刃","episodes":{"1":1,"2":2,"3":0}}

标题: %s
文件:
%s`, strings.TrimSpace(title), list.String())
}

// ExtractCollection 一次识别整个合集，保证各集番剧名一致。出错时仍返回提示词与原始响应。
func ExtractCollection(ctx context.Context, baseURL, apiKey, model, requestOptions string, files []string, title string) (*CollectionExtract, error) {
	if len(files) == 0 {
		return nil, fmt.Errorf("合集中没有可识别的文件")
	}
	out := &CollectionExtract{Prompt: BuildCollectionExtractPrompt(files, title)}
	content, err := completeFilenamePrompt(ctx, completionRequest{
		BaseURL: baseURL, APIKey: apiKey, Model: model, RequestOptions: requestOptions,
		Prompt: out.Prompt, MaxTokens: 512 + 24*len(files), Timeout: collectionExtractTimeout, MaxResponseBytes: 1 << 20,
	})
	out.RawResponse = content
	if err != nil {
		return out, err
	}
	out.AnimeName, out.Episodes, err = parseCollection(content, len(files))
	return out, err
}

func parseCollection(content string, count int) (string, []int, error) {
	content = strings.TrimSpace(content)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSpace(strings.TrimSuffix(content, "```"))

	var parsed struct {
		AnimeName string         `json:"anime_name"`
		Episodes  map[string]any `json:"episodes"`
	}
	if err := json.Unmarshal([]byte(content), &parsed); err != nil {
		return "", nil, fmt.Errorf("无法解析 AI 返回的合集信息: %w", err)
	}
	name := strings.TrimSpace(parsed.AnimeName)
	if name == "" {
		return "", nil, fmt.Errorf("AI 未能识别番剧名")
	}
	episodes := make([]int, count)
	for i := range episodes {
		episode, ok := collectionEpisode(parsed.Episodes[strconv.Itoa(i+1)])
		if !ok {
			return "", nil, fmt.Errorf("AI 未能识别第 %d 个文件的集数", i+1)
		}
		episodes[i] = episode
	}
	return name, episodes, nil
}

// collectionEpisode 接受数字或数字字符串；带小数的总集篇按特典处理。
func collectionEpisode(value any) (int, bool) {
	var number float64
	switch v := value.(type) {
	case float64:
		number = v
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		if err != nil {
			return 0, false
		}
		number = parsed
	default:
		return 0, false
	}
	if math.IsNaN(number) || number < 0 || number > 9999 {
		return 0, false
	}
	if number != math.Trunc(number) {
		return 0, true
	}
	return int(number), true
}
