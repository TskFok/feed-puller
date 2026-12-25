package app

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"feed-puller/internal/aiclient"
	"feed-puller/internal/downloader"
	"feed-puller/internal/rename"
	"feed-puller/internal/store"
)

// maxHistoryTextBytes 限制写入重命名历史的提示词与响应长度，避免超出 TEXT 列上限。
const maxHistoryTextBytes = 16 << 10

// renameSubscriptionFiles 对订阅任务的文件重命名：文件位于任务自己的目录中时处理整个目录，否则只处理该文件。
func (s *Service) renameSubscriptionFiles(ctx context.Context, sub store.Subscription, item store.Item, task store.DownloadTask, filePath string) (RenameDownloadResult, error) {
	filePath = strings.TrimSpace(s.mapDownloadPath(filePath))
	if root, ok := rename.CollectionRoot(s.mapDownloadPath(task.Dir), filePath); ok {
		return s.renameCollection(ctx, sub, item.Title, task, root)
	}
	from, to, skipped, err := s.renameDownloadFileAt(ctx, sub, item.Title, filePath)
	if err != nil {
		return RenameDownloadResult{FromPath: from}, err
	}
	return RenameDownloadResult{FromPath: from, ToPath: to, Skipped: skipped}, nil
}

// renameCollection 整批重命名目录中的视频与同名字幕，特典保留原名。
// 识别或核对不通过时不改动任何文件；中途失败时已改名的文件保留，重试会继续处理其余文件。
func (s *Service) renameCollection(ctx context.Context, sub store.Subscription, title string, task store.DownloadTask, root string) (result RenameDownloadResult, err error) {
	// 自动重试与手动操作可能同时处理同一目录。
	s.collectionRenameMu.Lock()
	defer s.collectionRenameMu.Unlock()

	result.FromPath = root
	history := store.RenameHistory{
		SubscriptionID:   sub.ID,
		OriginalFilename: filepath.Base(root),
		OriginalPath:     root,
	}
	defer func() {
		if err != nil || result.Skipped {
			s.recordRenameHistory(ctx, history, root, "", result.Skipped, err)
		}
	}()

	videos, subtitles, err := s.collectionFiles(ctx, task, root)
	if err != nil {
		return result, err
	}
	if len(videos) == 0 {
		return result, fmt.Errorf("目录中没有该任务的视频文件: %s", root)
	}
	if len(videos) > rename.MaxCollectionVideos {
		return result, fmt.Errorf("目录中有 %d 个视频，超过自动处理上限 %d", len(videos), rename.MaxCollectionVideos)
	}

	configs, err := s.store.ListAIConfigs(ctx)
	if err != nil {
		return result, err
	}
	if len(configs) == 0 {
		return result, errNoAIConfig
	}
	cfg := configs[0]

	regular, extras := rename.SplitExtras(root, videos)
	names := make([]string, len(regular))
	for i, video := range regular {
		names[i] = video.Origin
		if rel, relErr := filepath.Rel(root, video.Origin); relErr == nil {
			names[i] = filepath.ToSlash(rel)
		}
	}
	extract, aiErr := aiclient.ExtractCollection(ctx, cfg.BaseURL, cfg.APIKey, cfg.Model, cfg.RequestOptions, names, title)
	if extract != nil {
		history.AIPrompt = truncateHistoryText(extract.Prompt)
		history.AIResponse = truncateHistoryText(extract.RawResponse)
	}
	if aiErr != nil {
		return result, fmt.Errorf("识别合集信息失败: %w", aiErr)
	}

	episodes := make([]rename.CollectionEpisode, 0, len(videos))
	extraCount := len(extras)
	for i, video := range regular {
		episode := extract.Episodes[i]
		if episode > 0 {
			if episode, err = rename.FinalEpisode(episode, sub.AIRenameEpOffset); err != nil {
				return result, err
			}
		} else {
			extraCount++
		}
		episodes = append(episodes, rename.CollectionEpisode{CollectionVideo: video, Episode: episode})
	}
	for _, video := range extras {
		episodes = append(episodes, rename.CollectionEpisode{CollectionVideo: video})
	}
	moves, err := rename.PlanCollection(extract.AnimeName, sub.AIRenameSeason, episodes, subtitles)
	if err != nil {
		return result, err
	}

	// 只有一个视频的目录仍记录文件路径，合集记录目录路径。
	result.ToPath = root
	if len(videos) == 1 {
		result.ToPath = videos[0].Path
	}
	videoCount, subtitleCount := 0, 0
	for _, move := range moves {
		if err := rename.RenameFile(move.From, move.To); err != nil {
			return result, fmt.Errorf("合集重命名中断（已完成 %d 个文件）: %w", videoCount+subtitleCount, err)
		}
		if move.Subtitle {
			subtitleCount++
			continue
		}
		videoCount++
		if len(videos) == 1 {
			result.ToPath = move.To
		}
		row := history
		row.OriginalFilename, row.OriginalPath = filepath.Base(move.From), move.From
		s.recordRenameHistory(ctx, row, move.From, move.To, false, nil)
	}

	result.Skipped = len(moves) == 0
	if result.Skipped {
		result.Message = "目录中的文件名已符合刮削格式，无需重命名"
	} else {
		result.Message = fmt.Sprintf("已重命名 %d 个视频、%d 个字幕", videoCount, subtitleCount)
	}
	if extraCount > 0 {
		result.Message += fmt.Sprintf("，%d 个特典保留原名", extraCount)
	}
	s.log.Info("合集重命名完成", "task_id", task.ID, "subscription_id", sub.ID, "dir", root,
		"videos", videoCount, "subtitles", subtitleCount, "extras", extraCount)
	return result, nil
}

// collectionFiles 列出目录中属于该任务的视频，以及目录中的全部字幕。
// aria2 仍有任务记录时以其文件列表为准，因为不同任务可能共用同名的顶层目录；否则使用整个目录。
func (s *Service) collectionFiles(ctx context.Context, task store.DownloadTask, root string) ([]rename.CollectionVideo, []string, error) {
	paths, subtitles, err := rename.ScanCollection(root)
	if err != nil {
		return nil, nil, err
	}
	// 重新识别时使用最初的文件名，否则集数偏移会重复叠加。
	originals, err := s.store.ListRenamedOriginals(ctx, root)
	if err != nil {
		return nil, nil, err
	}
	owned := s.aria2TaskPaths(ctx, task)
	videos := make([]rename.CollectionVideo, 0, len(paths))
	for _, path := range paths {
		if owned == nil && hasAria2ControlFile(path, s.mapDownloadPath(task.Dir)) {
			return nil, nil, fmt.Errorf("目录中还有未完成的下载: %s", root)
		}
		origin, ok := originals[path]
		if !ok {
			origin = path
		}
		if owned != nil && !owned[path] && !owned[origin] {
			continue
		}
		videos = append(videos, rename.CollectionVideo{Path: path, Origin: origin})
	}
	return videos, subtitles, nil
}

// aria2TaskPaths 返回 aria2 记录的任务文件；任务记录已不可用时返回 nil。
func (s *Service) aria2TaskPaths(ctx context.Context, task store.DownloadTask) map[string]bool {
	if strings.TrimSpace(task.Aria2GID) == "" {
		return nil
	}
	_, status, err := s.Aria2Client().TellStatusEffective(ctx, task.Aria2GID)
	if err != nil {
		if !downloader.IsGIDNotFound(err) {
			s.log.Warn("查询 aria2 文件列表失败，改用目录扫描", "task_id", task.ID, "gid", task.Aria2GID, "error", err)
		}
		return nil
	}
	var owned map[string]bool
	for _, path := range downloader.Aria2SelectedPaths(status) {
		if owned == nil {
			owned = make(map[string]bool)
		}
		owned[filepath.Clean(s.mapDownloadPath(path))] = true
	}
	return owned
}

func truncateHistoryText(text string) string {
	if len(text) <= maxHistoryTextBytes {
		return text
	}
	cut := maxHistoryTextBytes
	for cut > 0 && !utf8.RuneStart(text[cut]) {
		cut--
	}
	return text[:cut] + "…"
}
