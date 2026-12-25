package tmdb

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode"
)

const (
	imageBaseURL   = "https://image.tmdb.org/t/p"
	posterSize     = "w500"
	maxPosterBytes = 4 << 20
)

const (
	MediaMovie = "movie"
	MediaTV    = "tv"
)

// PosterQuery 描述要查找海报的影片：优先按 ID 查，查不到再依次按 Titles 搜索。
type PosterQuery struct {
	MediaType string   `json:"media_type,omitempty"` // MediaMovie、MediaTV；为空时两者都搜
	TmdbID    int64    `json:"tmdb_id,omitempty"`
	ImdbID    int64    `json:"imdb_id,omitempty"`
	TvdbID    int64    `json:"tvdb_id,omitempty"`
	Titles    []string `json:"titles,omitempty"`
	Year      int      `json:"year,omitempty"`
}

type posterResult struct {
	MediaType     string `json:"media_type"`
	Title         string `json:"title"`
	OriginalTitle string `json:"original_title"`
	Name          string `json:"name"`
	OriginalName  string `json:"original_name"`
	PosterPath    string `json:"poster_path"`
}

// NewClientWithProxy 创建经指定代理访问 TMDB 的客户端；proxyURL 为空时等同 NewClient。
func NewClientWithProxy(apiKey, proxyURL string) (*Client, error) {
	client := NewClient(apiKey)
	if proxyURL = strings.TrimSpace(proxyURL); proxyURL == "" {
		return client, nil
	}
	proxy, err := url.Parse(proxyURL)
	if err != nil {
		return nil, fmt.Errorf("代理地址无效: %w", err)
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = http.ProxyURL(proxy)
	client.httpClient.Transport = transport
	return client, nil
}

// Rejected 表示请求本身不被接受（如编号不存在），重试无意义；鉴权失败与限流不算。
func (e *StatusError) Rejected() bool {
	switch e.Code {
	case http.StatusUnauthorized, http.StatusForbidden, http.StatusRequestTimeout, http.StatusTooManyRequests:
		return false
	}
	return e.Code >= 400 && e.Code < 500
}

// IsRejected 判断 err 是否为 Rejected 的 StatusError。
func IsRejected(err error) bool {
	var status *StatusError
	return errors.As(err, &status) && status.Rejected()
}

// FindPosterPath 返回海报路径；没有匹配的影片或影片没有海报时返回空串。
func (c *Client) FindPosterPath(ctx context.Context, q PosterQuery) (string, error) {
	if !c.Enabled() {
		return "", fmt.Errorf("TMDB API Key 未配置")
	}
	lookups := []func() (string, error){
		func() (string, error) { return c.posterByTMDBID(ctx, q) },
		func() (string, error) { return c.posterByExternalID(ctx, q) },
	}
	for _, title := range q.Titles {
		lookups = append(lookups, func() (string, error) { return c.posterByTitle(ctx, q, title) })
	}
	for _, lookup := range lookups {
		path, err := lookup()
		if err != nil && !IsRejected(err) {
			return "", err
		}
		if err == nil && path != "" {
			return path, nil
		}
	}
	return "", nil
}

func (c *Client) posterByTMDBID(ctx context.Context, q PosterQuery) (string, error) {
	if q.TmdbID <= 0 || q.MediaType == "" {
		return "", nil
	}
	var result posterResult
	err := c.getJSON(ctx, c.endpoint(fmt.Sprintf("/%s/%d", q.MediaType, q.TmdbID), nil), &result)
	return result.PosterPath, err
}

func (c *Client) posterByExternalID(ctx context.Context, q PosterQuery) (string, error) {
	var id, source string
	switch {
	case q.MediaType == MediaTV && q.TvdbID > 0:
		id, source = strconv.FormatInt(q.TvdbID, 10), "tvdb_id"
	case q.ImdbID > 0:
		id, source = FormatIMDbID(q.ImdbID), "imdb_id"
	default:
		return "", nil
	}
	var payload struct {
		MovieResults []posterResult `json:"movie_results"`
		TVResults    []posterResult `json:"tv_results"`
	}
	if err := c.getJSON(ctx, c.endpoint("/find/"+id, url.Values{"external_source": {source}}), &payload); err != nil {
		return "", err
	}
	results := payload.MovieResults
	if q.MediaType == MediaTV {
		results = payload.TVResults
	}
	return firstPoster(results), nil
}

func (c *Client) posterByTitle(ctx context.Context, q PosterQuery, title string) (string, error) {
	kind := q.MediaType
	if kind == "" {
		kind = "multi"
	}
	params := url.Values{"query": {title}}
	if kind == MediaMovie && q.Year > 0 {
		params.Set("year", strconv.Itoa(q.Year))
	}
	var payload struct {
		Results []posterResult `json:"results"`
	}
	if err := c.getJSON(ctx, c.endpoint("/search/"+kind, params), &payload); err != nil {
		return "", err
	}
	return pickPoster(payload.Results, title), nil
}

// pickPoster 依次选取：同名影片、剧集、电影。订阅多为剧集，因此模糊匹配时剧集优先。
func pickPoster(results []posterResult, title string) string {
	want := normalizeTitle(title)
	var exact, tv, rest []posterResult
	for _, r := range results {
		if r.MediaType == "person" {
			continue
		}
		matched := false
		for _, name := range []string{r.Title, r.OriginalTitle, r.Name, r.OriginalName} {
			matched = matched || (name != "" && normalizeTitle(name) == want)
		}
		switch {
		case matched:
			exact = append(exact, r)
		case r.MediaType == MediaTV:
			tv = append(tv, r)
		default:
			rest = append(rest, r)
		}
	}
	return firstPoster(append(append(exact, tv...), rest...))
}

func firstPoster(results []posterResult) string {
	for _, r := range results {
		if r.PosterPath != "" {
			return r.PosterPath
		}
	}
	return ""
}

// normalizeTitle 只保留字母与数字，忽略大小写、空格与标点差异。
func normalizeTitle(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, s)
}

// FetchPoster 下载海报图片，返回内容与 Content-Type。
func (c *Client) FetchPoster(ctx context.Context, posterPath string) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.imageBaseURL+"/"+posterSize+posterPath, nil)
	if err != nil {
		return nil, "", fmt.Errorf("创建海报请求失败: %w", err)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, "", requestError(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", &StatusError{Code: resp.StatusCode}
	}
	contentType := resp.Header.Get("Content-Type")
	if !strings.HasPrefix(contentType, "image/") {
		return nil, "", fmt.Errorf("海报内容类型异常: %q", contentType)
	}
	image, err := io.ReadAll(io.LimitReader(resp.Body, maxPosterBytes+1))
	if err != nil {
		return nil, "", fmt.Errorf("读取海报失败: %w", err)
	}
	if len(image) == 0 || len(image) > maxPosterBytes {
		return nil, "", fmt.Errorf("海报大小异常: %d 字节", len(image))
	}
	return image, contentType, nil
}

func (c *Client) endpoint(path string, params url.Values) string {
	if params == nil {
		params = url.Values{}
	}
	params.Set("api_key", c.apiKey)
	params.Set("language", "zh-CN")
	return c.baseURL + path + "?" + params.Encode()
}
