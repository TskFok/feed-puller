package app

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"feed-puller/internal/downloader"
	"feed-puller/internal/opensubtitles"
	"feed-puller/internal/paths"
	"feed-puller/internal/rss"
	"feed-puller/internal/store"
	"feed-puller/internal/tmdb"
)

const proxySettingKey = "proxy_url"

type Service struct {
	dependencyMu           sync.RWMutex
	store                  *store.Store
	aria2                  *downloader.Aria2Client
	log                    *slog.Logger
	pathMap                paths.Mapper
	prowlarrTorrentFetcher prowlarrTorrentFetcher
	feishuBot              feishuNotifySender
	feishuBatchMu          sync.Mutex
	feishuBatchComplete    []feishuNotifyPayload
	feishuBatchFail        []feishuNotifyPayload
	feishuBatchTimer       *time.Timer
	finalizing             sync.Map // 正在收尾的下载任务 ID
	collectionRenameMu     sync.Mutex
	opensubtitlesMu        sync.Mutex
	opensubtitlesClient    *opensubtitles.Client
	opensubtitlesUser      string
	opensubtitlesPass      string
	opensubtitlesKey       string
	posterSlots            chan struct{} // 限制同时向 TMDB 取海报的数量
	posterMu               sync.Mutex
	posterRetryAt          time.Time // TMDB 出错后，在此之前不再请求
	posterFailedAccess     tmdbAccess
	newPosterClient        func(tmdbAccess) (*tmdb.Client, error)
}

// SetAria2Client 替换后续操作使用的 Aria2 客户端。
func (s *Service) SetAria2Client(client *downloader.Aria2Client) {
	s.dependencyMu.Lock()
	s.aria2 = client
	s.dependencyMu.Unlock()
}

// Aria2Client 返回当前 Aria2 客户端的调用快照。
func (s *Service) Aria2Client() *downloader.Aria2Client {
	s.dependencyMu.RLock()
	defer s.dependencyMu.RUnlock()
	return s.aria2
}

func NewService(store *store.Store, aria2 *downloader.Aria2Client, log *slog.Logger, pathMap ...paths.Mapper) *Service {
	s := &Service{
		store:           store,
		aria2:           aria2,
		log:             log,
		posterSlots:     make(chan struct{}, posterConcurrency),
		newPosterClient: newPosterClient,
	}
	if len(pathMap) > 0 {
		s.pathMap = pathMap[0]
	}
	return s
}

func (s *Service) mapDownloadPath(path string) string {
	return s.pathMap.Map(path)
}

// PollOptions 控制订阅拉取行为。
type PollOptions struct {
	// PreviewOnly 为 true 时新条目标记为 preview，本次拉取不立即提交下载；调度器后续会处理 preview 条目。
	PreviewOnly bool
}

func (s *Service) PollSubscription(ctx context.Context, sub store.Subscription, opts ...PollOptions) ([]store.Item, error) {
	previewOnly := false
	if len(opts) > 0 && opts[0].PreviewOnly {
		previewOnly = true
	}
	proxyURL, err := s.store.GetSetting(ctx, proxySettingKey)
	if err != nil {
		return nil, err
	}
	fetcher, err := rss.NewFetcher(proxyURL)
	if err != nil {
		return nil, err
	}
	feed, err := fetcher.Fetch(ctx, sub.FeedURL, sub.UseProxy, sub.RSSParser)
	if err != nil {
		_ = s.store.MarkSubscriptionFetched(ctx, sub.ID, err.Error())
		return nil, err
	}
	items, err := rss.FilterFeedItems(feed.Items, sub.IncludeKeywords, sub.ExcludeKeywords)
	if err != nil {
		_ = s.store.MarkSubscriptionFetched(ctx, sub.ID, err.Error())
		return nil, err
	}
	saved, err := s.store.SaveFeedItems(ctx, sub.ID, items, previewOnly)
	if err != nil {
		_ = s.store.MarkSubscriptionFetched(ctx, sub.ID, err.Error())
		return nil, err
	}
	if err := s.store.MarkSubscriptionFetched(ctx, sub.ID, ""); err != nil {
		return nil, err
	}
	s.log.Info("订阅拉取完成", "subscription_id", sub.ID, "items", len(feed.Items), "after_filter", len(items), "persisted", len(saved))
	return saved, nil
}

// SubmitItemDownload 将单条条目提交给 aria2（原为批量队列中的一条）。
func (s *Service) SubmitItemDownload(ctx context.Context, itemID int64) error {
	item, err := s.store.GetItem(ctx, itemID)
	if err != nil {
		return err
	}
	sub, err := s.store.GetSubscription(ctx, item.SubscriptionID)
	if err != nil {
		return err
	}
	if strings.TrimSpace(item.DownloadURL) == "" {
		return fmt.Errorf("条目没有下载地址")
	}
	downloadURL := strings.TrimSpace(item.DownloadURL)
	if rss.NormalizeParser(sub.RSSParser) == rss.ParserMikan {
		proxyURL, err := s.store.GetSetting(ctx, proxySettingKey)
		if err != nil {
			return err
		}
		resolver, err := rss.NewFetcher(proxyURL)
		if err != nil {
			return err
		}
		resolved, err := rss.ResolveMikanDownloadURL(ctx, resolver, downloadURL, sub.UseProxy)
		if err != nil {
			return fmt.Errorf("解析 Mikan 下载地址失败: %w", err)
		}
		downloadURL = resolved
	}
	if !CanSubmitItemDownload(item.DownloadStatus) {
		if item.DownloadStatus == "submitting" {
			return fmt.Errorf("条目正在提交下载，请稍候")
		}
		return fmt.Errorf("条目当前不可下载")
	}
	pending := store.PendingDownload{
		ItemID:         item.ID,
		SubscriptionID: item.SubscriptionID,
		URL:            downloadURL,
		Dir:            sub.DownloadDir,
		Status:         item.DownloadStatus,
	}
	if strings.TrimSpace(pending.Dir) == "" {
		_, _ = s.store.RecordDownloadFailure(ctx, pending, "下载目录不能为空")
		return fmt.Errorf("下载目录不能为空")
	}
	claimed, err := s.store.ClaimItemForManualDownload(ctx, item.ID)
	if err != nil {
		return err
	}
	if !claimed {
		return fmt.Errorf("条目正在提交下载，请稍候")
	}
	_, err = s.submitClaimedDownload(ctx, pending)
	return err
}

// submitClaimedDownload 把已认领（submitting）的条目提交给 aria2 并记录结果。
// 认领后不再响应调用方取消（如浏览器断开），否则条目会停留在 submitting。
func (s *Service) submitClaimedDownload(ctx context.Context, pending store.PendingDownload) (store.DownloadFailure, error) {
	ctx = context.WithoutCancel(ctx)
	gid, err := s.Aria2Client().AddURI(ctx, pending.URL, pending.Dir)
	if err != nil {
		if downloader.IsAria2Unavailable(err) {
			if releaseErr := s.store.ReleaseDownloadClaim(ctx, pending.ItemID, pending.Status); releaseErr != nil {
				s.log.Warn("恢复条目状态失败", "item_id", pending.ItemID, "error", releaseErr)
			}
			return store.DownloadFailure{}, err
		}
		failure, recordErr := s.store.RecordDownloadFailure(ctx, pending, err.Error())
		if recordErr != nil {
			s.log.Warn("记录下载失败状态失败", "item_id", pending.ItemID, "error", recordErr)
		}
		return failure, err
	}
	if err := s.store.RecordDownloadSubmitted(ctx, pending, gid); err != nil {
		return store.DownloadFailure{}, fmt.Errorf("记录下载任务失败: %w", err)
	}
	s.log.Info("下载任务已提交", "item_id", pending.ItemID, "gid", gid)
	return store.DownloadFailure{}, nil
}

// CanSubmitItemDownload 判断条目是否可（再次）提交 aria2 下载。
func CanSubmitItemDownload(status string) bool {
	return status != "submitting"
}

// ItemDownloadFailure 单条批量下载失败原因。
type ItemDownloadFailure struct {
	ItemID int64
	Error  string
}

const maxBatchItemDownloads = 50

// SubmitItemDownloads 批量提交条目下载；单条失败不影响其余条目。
func (s *Service) SubmitItemDownloads(ctx context.Context, itemIDs []int64) ([]store.Item, []ItemDownloadFailure) {
	if len(itemIDs) == 0 {
		return nil, nil
	}
	if len(itemIDs) > maxBatchItemDownloads {
		return nil, []ItemDownloadFailure{{ItemID: 0, Error: fmt.Sprintf("单次最多提交 %d 条", maxBatchItemDownloads)}}
	}
	seen := make(map[int64]struct{}, len(itemIDs))
	items := make([]store.Item, 0, len(itemIDs))
	var failures []ItemDownloadFailure
	for _, id := range itemIDs {
		if id <= 0 {
			failures = append(failures, ItemDownloadFailure{ItemID: id, Error: "无效的条目 ID"})
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		if err := s.SubmitItemDownload(ctx, id); err != nil {
			failures = append(failures, ItemDownloadFailure{ItemID: id, Error: err.Error()})
			continue
		}
		item, err := s.store.GetItem(ctx, id)
		if err != nil {
			failures = append(failures, ItemDownloadFailure{ItemID: id, Error: err.Error()})
			continue
		}
		items = append(items, item)
	}
	return items, failures
}

// SubmitPendingDownloads 提交新条目与到期重试的失败条目。
// aria2 不可用时停止本轮且不计入失败次数，待其恢复后继续。
func (s *Service) SubmitPendingDownloads(ctx context.Context) error {
	pending, err := s.store.PendingDownloads(ctx, 50)
	if err != nil {
		return err
	}
	for _, item := range pending {
		if strings.TrimSpace(item.Dir) == "" {
			const reason = "下载目录不能为空"
			failure, recordErr := s.store.RecordDownloadFailure(ctx, item, reason)
			if recordErr != nil {
				return recordErr
			}
			s.notifySubmitExhausted(ctx, item, failure, reason)
			continue
		}
		claimed, err := s.store.ClaimPendingDownload(ctx, item)
		if err != nil {
			return err
		}
		if !claimed {
			continue
		}
		downloadURL := item.URL
		sub, subErr := s.store.GetSubscription(ctx, item.SubscriptionID)
		if subErr == nil && rss.NormalizeParser(sub.RSSParser) == rss.ParserMikan {
			proxyURL, err := s.store.GetSetting(ctx, proxySettingKey)
			if err == nil {
				if resolver, err := rss.NewFetcher(proxyURL); err == nil {
					if resolved, err := rss.ResolveMikanDownloadURL(ctx, resolver, downloadURL, sub.UseProxy); err == nil && resolved != "" {
						downloadURL = resolved
					}
				}
			}
		}
		item.URL = downloadURL
		failure, err := s.submitClaimedDownload(ctx, item)
		if err == nil {
			continue
		}
		var rpcErr *downloader.Aria2RPCError
		if !errors.As(err, &rpcErr) || downloader.IsAria2Unavailable(err) {
			return err
		}
		s.log.Warn("提交 aria2 失败", "item_id", item.ItemID, "error", err, "next_retry_at", failure.NextRetryAt)
		s.notifySubmitExhausted(ctx, item, failure, err.Error())
	}
	return nil
}

func (s *Service) notifySubmitExhausted(ctx context.Context, item store.PendingDownload, failure store.DownloadFailure, reason string) {
	if !failure.Exhausted() {
		return
	}
	task := store.DownloadTask{ItemID: item.ItemID, SubscriptionID: item.SubscriptionID}
	s.notifyDownloadFailAfterSync(ctx, task, exhaustedDownloadMessage(reason))
}

func ProxySettingKey() string {
	return proxySettingKey
}
