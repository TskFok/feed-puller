package app

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"feed-puller/internal/downloader"
	"feed-puller/internal/downloads"
	"feed-puller/internal/store"
)

const (
	lostTaskMessage      = "aria2 中已无该任务，且未能确认文件已下载完成"
	cancelledTaskMessage = "任务已在 aria2 中被移除"
)

// beginFinalize 独占任务的收尾处理（重命名、写库、通知）。
// 调度器、页面刷新与 aria2 钩子可能同时发现同一任务完成，只有第一个能继续；
// 认领后会重新读取任务，避免使用已过期的列表数据。ok 为 true 时调用方必须执行 release。
func (s *Service) beginFinalize(ctx context.Context, taskID int64) (task store.DownloadTask, release func(), ok bool) {
	if _, busy := s.finalizing.LoadOrStore(taskID, struct{}{}); busy {
		return store.DownloadTask{}, nil, false
	}
	release = func() { s.finalizing.Delete(taskID) }
	task, err := s.store.GetDownloadTask(ctx, taskID)
	if err != nil {
		s.log.Warn("读取下载任务失败，稍后重试", "task_id", taskID, "error", err)
		release()
		return store.DownloadTask{}, nil, false
	}
	switch downloads.DownloadStatus(task.Status) {
	case downloads.StatusSubmitted, downloads.StatusLost:
		return task, release, true
	default:
		release()
		return store.DownloadTask{}, nil, false
	}
}

// completeTask 对已下载的文件执行可选重命名、写库并通知；filePath 为空时仅写库。
func (s *Service) completeTask(ctx context.Context, task store.DownloadTask, filePath string) error {
	// aria2 钩子约 10 秒后会断开请求，收尾不能因此中断在重命名途中。
	ctx = context.WithoutCancel(ctx)
	sub, subErr := s.store.GetSubscription(ctx, task.SubscriptionID)
	item := store.Item{Title: ""}
	if fetched, itemErr := s.store.GetItem(ctx, task.ItemID); itemErr == nil {
		item = fetched
	}
	finalPath := strings.TrimSpace(s.mapDownloadPath(filePath))
	if subErr != nil {
		s.log.Warn("读取订阅失败，跳过重命名", "subscription_id", task.SubscriptionID, "error", subErr)
	} else if finalPath != "" {
		finalPath = s.resolveDownloadFinalPath(ctx, sub, item, finalPath, task)
	}
	if err := s.store.CompleteDownloadTask(ctx, task.ID, task.ItemID, finalPath); err != nil {
		return fmt.Errorf("记录下载完成失败: %w", err)
	}
	s.log.Info("下载已完成", "task_id", task.ID, "item_id", task.ItemID, "gid", task.Aria2GID, "file_path", finalPath)
	if subErr == nil {
		s.notifyDownloadComplete(ctx, sub, item, finalPath)
	}
	return nil
}

// failTask 记录 aria2 报告的失败；仅在自动重试用尽后通知，避免同一条目反复打扰。
func (s *Service) failTask(ctx context.Context, task store.DownloadTask, errMsg string) error {
	failure, err := s.store.FailDownloadTaskFromAria2(ctx, task.ID, task.ItemID, errMsg)
	if err != nil {
		return fmt.Errorf("记录下载失败状态失败: %w", err)
	}
	s.log.Info("下载失败", "task_id", task.ID, "item_id", task.ItemID, "gid", task.Aria2GID,
		"error", errMsg, "next_retry_at", failure.NextRetryAt)
	if failure.Exhausted() {
		s.notifyDownloadFailAfterSync(ctx, task, exhaustedDownloadMessage(errMsg))
	}
	return nil
}

func exhaustedDownloadMessage(errMsg string) string {
	return fmt.Sprintf("%s（已自动重试 %d 次，不再重试）", strings.TrimSpace(errMsg), store.MaxDownloadAutoRetries())
}

// resolveMissingTask 处理 aria2 已无记录的任务：能核实文件完整则按完成处理，否则标记为丢失等待人工重新提交。
func (s *Service) resolveMissingTask(ctx context.Context, taskID int64) {
	task, release, ok := s.beginFinalize(ctx, taskID)
	if !ok {
		return
	}
	defer release()
	if s.isRecordedFileComplete(ctx, task) {
		if err := s.completeTask(ctx, task, task.FinalPath); err != nil {
			s.log.Warn("记录下载完成失败", "task_id", task.ID, "error", err)
		}
		return
	}
	applied, err := s.store.MarkDownloadTaskLost(ctx, task.ID, task.ItemID, lostTaskMessage)
	if err != nil {
		s.log.Warn("标记下载任务丢失失败", "task_id", task.ID, "error", err)
		return
	}
	s.log.Warn("aria2 已无任务记录且无法核实文件", "task_id", task.ID, "item_id", task.ItemID, "gid", task.Aria2GID)
	if applied {
		s.notifyDownloadFailAfterSync(ctx, task, lostTaskMessage)
	}
}

// isRecordedFileComplete 核实下载过程中记录的主文件：存在、大小一致，且没有 aria2 的未完成控制文件。
func (s *Service) isRecordedFileComplete(ctx context.Context, task store.DownloadTask) bool {
	path := strings.TrimSpace(s.mapDownloadPath(task.FinalPath))
	if path == "" {
		return false
	}
	expected, err := s.store.DownloadTaskExpectedSize(ctx, task.ID)
	if err != nil {
		s.log.Warn("读取下载文件大小失败", "task_id", task.ID, "error", err)
		return false
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || expected <= 0 || info.Size() != expected {
		return false
	}
	return !hasAria2ControlFile(path, s.mapDownloadPath(task.Dir))
}

// hasAria2ControlFile 检查文件本身及其在下载目录内的各级父目录是否存在 .aria2 控制文件。
// 多文件 BT 的控制文件与种子的顶层目录同级，而不在文件旁边。
func hasAria2ControlFile(path, root string) bool {
	root = filepath.Clean(strings.TrimSpace(root))
	for current := filepath.Clean(path); ; current = filepath.Dir(current) {
		if _, err := os.Stat(current + ".aria2"); err == nil {
			return true
		}
		rel, err := filepath.Rel(root, filepath.Dir(current))
		if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return false
		}
	}
}

// recordTaskFile 记录进行中任务的主文件，文件信息未变化时不写库。
func (s *Service) recordTaskFile(ctx context.Context, task store.DownloadTask, status map[string]any) {
	path, size, ok := downloader.Aria2PrimaryFile(status)
	if !ok || path == strings.TrimSpace(task.FinalPath) {
		return
	}
	if err := s.store.RecordDownloadTaskFile(ctx, task.ID, path, size); err != nil {
		s.log.Warn("记录下载文件信息失败", "task_id", task.ID, "error", err)
	}
}
