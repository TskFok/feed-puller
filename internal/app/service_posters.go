package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"feed-puller/internal/store"
	"feed-puller/internal/tmdb"
)

const (
	posterConcurrency = 4
	// posterTimeout 需要够短：浏览器对同一站点的连接数有限，海报请求挂起会拖住页面的其他请求
	posterTimeout = 10 * time.Second
	// posterRetryDelay 为 TMDB 不可用（网络、鉴权、限流）后暂停请求的时长
	posterRetryDelay = 10 * time.Minute
	// posterMissingTTL 为「没有海报」结论的有效期；新番的海报常在开播后才上传
	posterMissingTTL = 7 * 24 * time.Hour
)

// ErrPosterNotFound 表示当前没有可用的海报，前端应显示生成封面。
var ErrPosterNotFound = errors.New("没有海报")

// tmdbAccess 为访问 TMDB 所需的设置；任一项改变后立即重试，不受 posterRetryDelay 限制。
type tmdbAccess struct {
	apiKey   string
	proxyURL string
}

func newPosterClient(access tmdbAccess) (*tmdb.Client, error) {
	return tmdb.NewClientWithProxy(access.apiKey, access.proxyURL)
}

// posterSubject 为一次海报查找。path 指向取图接口，key 为缓存键：查询条件变化（如订阅改名）后自动换新。
type posterSubject struct {
	path  string
	key   string
	query tmdb.PosterQuery
}

func (p posterSubject) url() string {
	return p.path + "?v=" + p.key[:12]
}

func newPosterSubject(path string, query tmdb.PosterQuery) posterSubject {
	identity := query
	if query.TmdbID > 0 || query.ImdbID > 0 || query.TvdbID > 0 {
		// 有 ID 时同一影片的各集共用一张海报，不受标题差异影响
		identity.Titles, identity.Year = nil, 0
	}
	raw, _ := json.Marshal(identity)
	sum := sha256.Sum256(raw)
	return posterSubject{path: path, key: hex.EncodeToString(sum[:]), query: query}
}

func subscriptionPosterSubject(id int64, name string) posterSubject {
	titles, year := tmdb.ParseTitle(name)
	return newPosterSubject(fmt.Sprintf("/api/subscriptions/%d/poster", id), tmdb.PosterQuery{Titles: titles, Year: year})
}

// itemPosterSubject 为手动搜索的条目按影片 ID 或标题查找；RSS 条目使用所属订阅的海报。
func itemPosterSubject(itemID int64, title, link string, subscriptionID int64, subscriptionName string) posterSubject {
	meta, ok := store.ParseProwlarrItemMeta(link)
	if !ok {
		return subscriptionPosterSubject(subscriptionID, subscriptionName)
	}
	mediaType := tmdb.MediaMovie
	if meta.MediaType == store.ProwlarrMediaTV {
		mediaType = tmdb.MediaTV
	}
	titles, year := tmdb.ParseTitle(title)
	return newPosterSubject(fmt.Sprintf("/api/items/%d/poster", itemID), tmdb.PosterQuery{
		MediaType: mediaType,
		TmdbID:    meta.TmdbID,
		ImdbID:    meta.ImdbID,
		TvdbID:    meta.TvdbID,
		Titles:    titles,
		Year:      year,
	})
}

// FillSubscriptionPosters 填充订阅的海报地址；没有海报的留空。
func (s *Service) FillSubscriptionPosters(ctx context.Context, subs []store.Subscription) {
	subjects := make([]posterSubject, len(subs))
	for i, sub := range subs {
		subjects[i] = subscriptionPosterSubject(sub.ID, sub.Name)
	}
	for i, url := range s.posterURLs(ctx, subjects) {
		subs[i].PosterURL = url
	}
}

// FillProblemDownloadPosters 填充下载异常条目的海报地址。
func (s *Service) FillProblemDownloadPosters(ctx context.Context, rows []store.ProblemDownload) {
	subjects := make([]posterSubject, len(rows))
	for i, row := range rows {
		subjects[i] = itemPosterSubject(row.ItemID, row.Title, row.ItemLink, row.SubscriptionID, row.SubscriptionName)
	}
	for i, url := range s.posterURLs(ctx, subjects) {
		rows[i].PosterURL = url
	}
}

func (s *Service) activeDownloadPosters(ctx context.Context, rows []store.ActiveDownload) []string {
	subjects := make([]posterSubject, len(rows))
	for i, row := range rows {
		subjects[i] = itemPosterSubject(row.ItemID, row.Title, row.ItemLink, row.SubscriptionID, row.SubscriptionName)
	}
	return s.posterURLs(ctx, subjects)
}

// posterURLs 返回与 subjects 等长的海报地址。已有海报或尚未查过的给出地址，后者在浏览器取图时才查 TMDB；
// 确认没有海报、或当前无法访问 TMDB 的返回空串。海报只是装饰，出错时不影响列表本身。
func (s *Service) posterURLs(ctx context.Context, subjects []posterSubject) []string {
	urls := make([]string, len(subjects))
	if len(subjects) == 0 {
		return urls
	}
	keys := make([]string, 0, len(subjects))
	seen := make(map[string]bool, len(subjects))
	for _, subject := range subjects {
		if !seen[subject.key] {
			seen[subject.key] = true
			keys = append(keys, subject.key)
		}
	}
	states, err := s.store.PosterStates(ctx, keys)
	if err != nil {
		s.log.Warn("读取海报缓存失败", "error", err)
		return urls
	}
	var canFetch, checked bool
	for i, subject := range subjects {
		state, ok := states[subject.key]
		if ok && !state.Found && posterMissingFresh(state) {
			continue
		}
		if !state.Found {
			if !checked {
				_, canFetch = s.posterAccess(ctx)
				checked = true
			}
			if !canFetch {
				continue
			}
		}
		urls[i] = subject.url()
	}
	return urls
}

func posterMissingFresh(poster store.Poster) bool {
	return time.Since(poster.CheckedAt) < posterMissingTTL
}

// posterAccess 读取 TMDB 设置；未配置 API Key 或处于出错后的暂停期时 ok 为 false。
func (s *Service) posterAccess(ctx context.Context) (access tmdbAccess, ok bool) {
	apiKey, err := s.store.GetTMDBAPIKey(ctx)
	if err != nil || apiKey == "" {
		return tmdbAccess{}, false
	}
	proxyURL, err := s.store.GetSetting(ctx, proxySettingKey)
	if err != nil {
		return tmdbAccess{}, false
	}
	access = tmdbAccess{apiKey: apiKey, proxyURL: strings.TrimSpace(proxyURL)}
	s.posterMu.Lock()
	defer s.posterMu.Unlock()
	return access, access != s.posterFailedAccess || time.Now().After(s.posterRetryAt)
}

// SubscriptionPoster 返回订阅的海报，必要时向 TMDB 查找并缓存。
func (s *Service) SubscriptionPoster(ctx context.Context, id int64) (store.Poster, error) {
	sub, err := s.store.GetSubscription(ctx, id)
	if err != nil {
		return store.Poster{}, err
	}
	return s.poster(ctx, subscriptionPosterSubject(sub.ID, sub.Name))
}

// ItemPoster 返回条目的海报，必要时向 TMDB 查找并缓存。
func (s *Service) ItemPoster(ctx context.Context, id int64) (store.Poster, error) {
	item, err := s.store.GetItem(ctx, id)
	if err != nil {
		return store.Poster{}, err
	}
	sub, err := s.store.GetSubscription(ctx, item.SubscriptionID)
	if err != nil {
		return store.Poster{}, err
	}
	return s.poster(ctx, itemPosterSubject(item.ID, item.Title, item.Link, sub.ID, sub.Name))
}

func (s *Service) poster(ctx context.Context, subject posterSubject) (store.Poster, error) {
	if poster, done, err := s.cachedPoster(ctx, subject.key); done {
		return poster, err
	}
	select {
	case s.posterSlots <- struct{}{}:
		defer func() { <-s.posterSlots }()
	case <-ctx.Done():
		return store.Poster{}, ctx.Err()
	}
	// 排队期间可能已有其他请求取回同一张
	if poster, done, err := s.cachedPoster(ctx, subject.key); done {
		return poster, err
	}
	access, ok := s.posterAccess(ctx)
	if !ok {
		return store.Poster{}, ErrPosterNotFound
	}
	// 用户离开页面不应中断查找，否则会被误判为 TMDB 不可用
	fetchCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), posterTimeout)
	defer cancel()
	poster, err := s.fetchPoster(fetchCtx, access, subject.query)
	if err != nil {
		s.posterMu.Lock()
		s.posterFailedAccess, s.posterRetryAt = access, time.Now().Add(posterRetryDelay)
		s.posterMu.Unlock()
		s.log.Warn("获取 TMDB 海报失败，稍后重试", "titles", subject.query.Titles, "retry_after", posterRetryDelay, "error", err)
		return store.Poster{}, err
	}
	if err := s.store.SavePoster(context.WithoutCancel(ctx), subject.key, poster.Image, poster.ContentType); err != nil {
		return store.Poster{}, err
	}
	if !poster.Found {
		return store.Poster{}, ErrPosterNotFound
	}
	return poster, nil
}

// cachedPoster 查缓存；done 为 true 表示已有结论（含「没有海报」与查询出错），无需访问 TMDB。
func (s *Service) cachedPoster(ctx context.Context, key string) (poster store.Poster, done bool, err error) {
	poster, ok, err := s.store.GetPoster(ctx, key)
	switch {
	case err != nil:
		return store.Poster{}, true, err
	case ok && poster.Found:
		return poster, true, nil
	case ok && posterMissingFresh(poster):
		return store.Poster{}, true, ErrPosterNotFound
	}
	return store.Poster{}, false, nil
}

// fetchPoster 向 TMDB 查找并下载海报；没有海报时返回 Found 为 false 的结果，err 仅表示 TMDB 不可用。
func (s *Service) fetchPoster(ctx context.Context, access tmdbAccess, query tmdb.PosterQuery) (store.Poster, error) {
	client, err := s.newPosterClient(access)
	if err != nil {
		return store.Poster{}, err
	}
	path, err := client.FindPosterPath(ctx, query)
	if err != nil || path == "" {
		return store.Poster{}, err
	}
	image, contentType, err := client.FetchPoster(ctx, path)
	if tmdb.IsRejected(err) {
		return store.Poster{}, nil
	}
	if err != nil {
		return store.Poster{}, err
	}
	return store.Poster{Found: true, Image: image, ContentType: contentType}, nil
}
