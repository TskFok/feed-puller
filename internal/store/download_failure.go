package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
)

// downloadRetryDelays 为下载失败后各次自动重试的等待时间；用尽后不再自动重试。
var downloadRetryDelays = []time.Duration{
	5 * time.Minute,
	30 * time.Minute,
	2 * time.Hour,
}

// MaxDownloadAutoRetries 是单个条目下载失败后的最大自动重试次数。
func MaxDownloadAutoRetries() int {
	return len(downloadRetryDelays)
}

// DownloadFailure 描述一次下载失败落库后的结果。
type DownloadFailure struct {
	// Applied 为 false 表示任务已被其他流程处理，或条目已有更新的下载任务，本次失败不影响条目。
	Applied bool
	// NextRetryAt 为 nil 表示自动重试已用尽。
	NextRetryAt *time.Time
}

// Exhausted 表示本次失败后不会再自动重试。
func (f DownloadFailure) Exhausted() bool {
	return f.Applied && f.NextRetryAt == nil
}

// nextDownloadRetryAt 返回第 failures 次失败后的下一次自动重试时间。
func nextDownloadRetryAt(failedAt time.Time, failures int) *time.Time {
	if failures < 1 || failures > len(downloadRetryDelays) {
		return nil
	}
	next := failedAt.Add(downloadRetryDelays[failures-1])
	return &next
}

// markItemFailed 累加条目失败次数并安排下一次自动重试。
func markItemFailed(ctx context.Context, tx *sql.Tx, itemID int64) (DownloadFailure, error) {
	var failures int
	if err := tx.QueryRowContext(ctx, `
		SELECT download_failures FROM feed_items WHERE id = ? FOR UPDATE
	`, itemID).Scan(&failures); err != nil {
		return DownloadFailure{}, fmt.Errorf("读取条目失败次数失败: %w", err)
	}
	failures++
	next := nextDownloadRetryAt(nowUTC(), failures)
	if _, err := tx.ExecContext(ctx, `
		UPDATE feed_items SET download_status = 'failed', download_failures = ?, next_retry_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
	`, failures, nullableTime(next), itemID); err != nil {
		return DownloadFailure{}, fmt.Errorf("更新条目下载状态失败: %w", err)
	}
	return DownloadFailure{Applied: true, NextRetryAt: next}, nil
}

// isLatestItemTask 判断任务是否为条目最新的下载任务，避免旧任务的结果覆盖重新提交后的状态。
func isLatestItemTask(ctx context.Context, tx *sql.Tx, taskID, itemID int64) (bool, error) {
	var latest int64
	if err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(id), 0) FROM download_tasks WHERE item_id = ?
	`, itemID).Scan(&latest); err != nil {
		return false, fmt.Errorf("查询条目最新下载任务失败: %w", err)
	}
	return latest == taskID, nil
}

// closeSubmittedTask 将仍在进行中的任务置为终态；任务已被其他流程处理时返回 false。
func closeSubmittedTask(ctx context.Context, tx *sql.Tx, taskID int64, status, reason string) (bool, error) {
	res, err := tx.ExecContext(ctx, `
		UPDATE download_tasks SET status = ?, error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'
	`, status, reason, taskID)
	if err != nil {
		return false, fmt.Errorf("更新下载任务状态失败: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// RecordDownloadFailure 记录一次提交 aria2 失败，并安排自动重试。
func (s *Store) RecordDownloadFailure(ctx context.Context, pending PendingDownload, errText string) (DownloadFailure, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return DownloadFailure{}, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO download_tasks (item_id, subscription_id, url, dir, status, aria2_gid, error)
		VALUES (?, ?, ?, ?, 'failed', NULL, ?)
	`, pending.ItemID, pending.SubscriptionID, pending.URL, pending.Dir, nullableString(errText)); err != nil {
		return DownloadFailure{}, err
	}
	failure, err := markItemFailed(ctx, tx, pending.ItemID)
	if err != nil {
		return DownloadFailure{}, err
	}
	return failure, tx.Commit()
}

// FailDownloadTaskFromAria2 将 aria2 侧失败同步到下载任务与 feed 条目，并安排自动重试。
func (s *Store) FailDownloadTaskFromAria2(ctx context.Context, taskID, itemID int64, errText string) (DownloadFailure, error) {
	errText = strings.TrimSpace(errText)
	if errText == "" {
		errText = "aria2 下载失败"
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return DownloadFailure{}, err
	}
	defer tx.Rollback()
	closed, err := closeSubmittedTask(ctx, tx, taskID, "failed", errText)
	if err != nil || !closed {
		return DownloadFailure{}, err
	}
	latest, err := isLatestItemTask(ctx, tx, taskID, itemID)
	if err != nil {
		return DownloadFailure{}, err
	}
	if !latest {
		return DownloadFailure{}, tx.Commit()
	}
	failure, err := markItemFailed(ctx, tx, itemID)
	if err != nil {
		return DownloadFailure{}, err
	}
	return failure, tx.Commit()
}

// MarkDownloadTaskLost 标记 aria2 已无记录且无法确认下载完成的任务。返回是否影响了条目。
func (s *Store) MarkDownloadTaskLost(ctx context.Context, taskID, itemID int64, reason string) (bool, error) {
	return s.closeTaskWithoutRetry(ctx, taskID, itemID, "lost", reason)
}

// MarkDownloadTaskCancelled 标记在 aria2 中被移除的任务。返回是否影响了条目。
func (s *Store) MarkDownloadTaskCancelled(ctx context.Context, taskID, itemID int64, reason string) (bool, error) {
	return s.closeTaskWithoutRetry(ctx, taskID, itemID, "cancelled", reason)
}

func (s *Store) closeTaskWithoutRetry(ctx context.Context, taskID, itemID int64, status, reason string) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	closed, err := closeSubmittedTask(ctx, tx, taskID, status, reason)
	if err != nil || !closed {
		return false, err
	}
	latest, err := isLatestItemTask(ctx, tx, taskID, itemID)
	if err != nil {
		return false, err
	}
	if latest {
		if _, err := tx.ExecContext(ctx, `
			UPDATE feed_items SET download_status = ?, next_retry_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?
		`, status, itemID); err != nil {
			return false, fmt.Errorf("更新条目下载状态失败: %w", err)
		}
	}
	return latest, tx.Commit()
}

// ClaimPendingDownload 供调度器认领条目；条目状态已变化时返回 false。
func (s *Store) ClaimPendingDownload(ctx context.Context, pending PendingDownload) (bool, error) {
	return s.claimItem(ctx, `
		UPDATE feed_items SET download_status = 'submitting', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND download_status = ?
	`, pending.ItemID, pending.Status)
}

// ClaimItemForManualDownload 供手动下载认领条目，同时清空失败计数；条目正在提交时返回 false。
func (s *Store) ClaimItemForManualDownload(ctx context.Context, itemID int64) (bool, error) {
	return s.claimItem(ctx, `
		UPDATE feed_items SET download_status = 'submitting', download_failures = 0, next_retry_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND download_status <> 'submitting'
	`, itemID)
}

func (s *Store) claimItem(ctx context.Context, query string, args ...any) (bool, error) {
	res, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return false, fmt.Errorf("标记条目提交中失败: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// ReleaseDownloadClaim 在未能联系上 aria2 时把条目恢复为认领前的状态，不计入失败次数。
func (s *Store) ReleaseDownloadClaim(ctx context.Context, itemID int64, previousStatus string) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE feed_items SET download_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND download_status = 'submitting'
	`, previousStatus, itemID)
	return err
}

// RecoverInterruptedSubmissions 将上次进程退出时停留在提交中的条目恢复为待下载，仅应在启动时调用。
func (s *Store) RecoverInterruptedSubmissions(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `
		UPDATE feed_items SET download_status = 'pending', updated_at = CURRENT_TIMESTAMP WHERE download_status = 'submitting'
	`)
	if err != nil {
		return 0, fmt.Errorf("恢复中断的提交失败: %w", err)
	}
	return res.RowsAffected()
}

// RecordDownloadTaskFile 记录进行中任务的主文件路径与大小，供 aria2 丢失记录后核实文件。
// 保留 updated_at，避免影响「下载中」列表的提交时间与排序。
func (s *Store) RecordDownloadTaskFile(ctx context.Context, taskID int64, path string, size int64) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE download_tasks SET final_path = ?, expected_size = ?, updated_at = updated_at WHERE id = ? AND status = 'submitted'
	`, path, size, taskID)
	if err != nil {
		return fmt.Errorf("记录下载文件信息失败: %w", err)
	}
	return nil
}

// DownloadTaskExpectedSize 返回下载过程中记录的主文件大小，未知时为 0。
func (s *Store) DownloadTaskExpectedSize(ctx context.Context, taskID int64) (int64, error) {
	var size int64
	if err := s.db.QueryRowContext(ctx, `
		SELECT expected_size FROM download_tasks WHERE id = ?
	`, taskID).Scan(&size); err != nil {
		return 0, fmt.Errorf("读取下载文件大小失败: %w", err)
	}
	return size, nil
}

// ProblemDownload 表示一条下载异常（失败、丢失或已取消）的条目。
type ProblemDownload struct {
	ItemID           int64      `json:"item_id"`
	SubscriptionID   int64      `json:"subscription_id"`
	SubscriptionName string     `json:"subscription_name"`
	Title            string     `json:"title"`
	Status           string     `json:"status"`
	Error            string     `json:"error,omitempty"`
	NextRetryAt      *time.Time `json:"next_retry_at,omitempty"`
	OccurredAt       time.Time  `json:"occurred_at"`
	PosterURL        string     `json:"poster_url,omitempty"` // 由 Service.FillProblemDownloadPosters 填充
	ItemLink         string     `json:"-"`
}

// ListProblemDownloadsPage 分页返回下载异常的条目及其最近一次任务的错误。
func (s *Store) ListProblemDownloadsPage(ctx context.Context, page, pageSize int) ([]ProblemDownload, int, error) {
	page, pageSize, offset := NormalizePage(page, pageSize)
	var total int
	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM feed_items i
		JOIN subscriptions sub ON sub.id = i.subscription_id
		WHERE i.download_status IN ('failed', 'lost', 'cancelled')
	`).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("统计下载异常数量失败: %w", err)
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT i.id, i.subscription_id, sub.name, i.title, i.download_status, COALESCE(dt.error, ''), i.next_retry_at, COALESCE(dt.updated_at, i.updated_at), COALESCE(i.link, '')
		FROM feed_items i
		JOIN subscriptions sub ON sub.id = i.subscription_id
		LEFT JOIN download_tasks dt ON dt.id = (SELECT MAX(t.id) FROM download_tasks t WHERE t.item_id = i.id)
		WHERE i.download_status IN ('failed', 'lost', 'cancelled')
		ORDER BY COALESCE(dt.updated_at, i.updated_at) DESC, i.id DESC
		LIMIT ? OFFSET ?
	`, pageSize, offset)
	if err != nil {
		return nil, 0, fmt.Errorf("查询下载异常失败: %w", err)
	}
	defer rows.Close()
	out := make([]ProblemDownload, 0)
	for rows.Next() {
		var row ProblemDownload
		var next sql.NullTime
		if err := rows.Scan(&row.ItemID, &row.SubscriptionID, &row.SubscriptionName, &row.Title, &row.Status, &row.Error, &next, &row.OccurredAt, &row.ItemLink); err != nil {
			return nil, 0, err
		}
		if next.Valid {
			row.NextRetryAt = &next.Time
		}
		out = append(out, row)
	}
	return out, total, rows.Err()
}
