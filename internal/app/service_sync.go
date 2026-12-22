package app

import (
	"context"
	"strings"

	"feed-puller/internal/downloader"
	"feed-puller/internal/store"
)

// SyncAria2DownloadStatus 轮询 aria2 中已提交任务的状态，进入终态时写回数据库。
func (s *Service) SyncAria2DownloadStatus(ctx context.Context) error {
	tasks, err := s.store.ListSubmittedDownloadTasks(ctx, 100)
	if err != nil {
		return err
	}
	for _, task := range tasks {
		if strings.TrimSpace(task.Aria2GID) == "" {
			continue
		}
		s.syncTask(ctx, task)
	}
	return nil
}

func (s *Service) syncTask(ctx context.Context, task store.DownloadTask) {
	_, status, err := s.tellStatusForDownloadTask(ctx, task)
	if err != nil {
		if downloader.IsGIDNotFound(err) {
			s.resolveMissingTask(ctx, task.ID)
			return
		}
		s.log.Warn("查询 aria2 任务状态失败", "task_id", task.ID, "gid", task.Aria2GID, "error", err)
		return
	}
	state, errMsg := downloader.ParseAria2TaskStatus(status)
	switch state {
	case downloader.Aria2TaskComplete:
		if !downloader.IsAria2DownloadReady(status) {
			s.log.Info("aria2 报告 complete 但尚无已完成的实体文件，继续等待",
				"task_id", task.ID, "item_id", task.ItemID, "gid", task.Aria2GID)
			return
		}
		current, release, ok := s.beginFinalize(ctx, task.ID)
		if !ok {
			return
		}
		defer release()
		path, pathErr := downloader.Aria2DownloadPath(status)
		if pathErr != nil {
			path = ""
		}
		if err := s.completeTask(ctx, current, path); err != nil {
			s.log.Warn("记录下载完成失败", "task_id", task.ID, "error", err)
		}
	case downloader.Aria2TaskError:
		if err := s.failTask(ctx, task, errMsg); err != nil {
			s.log.Warn("记录下载失败状态失败", "task_id", task.ID, "error", err)
		}
	case downloader.Aria2TaskRemoved:
		if _, err := s.store.MarkDownloadTaskCancelled(ctx, task.ID, task.ItemID, cancelledTaskMessage); err != nil {
			s.log.Warn("标记下载任务已取消失败", "task_id", task.ID, "error", err)
			return
		}
		s.log.Info("任务已在 aria2 中移除", "task_id", task.ID, "item_id", task.ItemID, "gid", task.Aria2GID)
	default:
		// active / waiting / paused：继续等待。
		s.recordTaskFile(ctx, task, status)
	}
}
