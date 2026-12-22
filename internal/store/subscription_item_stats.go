package store

import (
	"context"
	"fmt"
	"strings"
)

// SubscriptionItemStats 为单个订阅的条目数量汇总，供片库封面展示。
type SubscriptionItemStats struct {
	Total   int `json:"total"`
	Waiting int `json:"waiting"` // 已入库、尚未提交下载
	Problem int `json:"problem"` // 失败、丢失或已取消，与下载异常列表口径一致
}

// FillSubscriptionItemStats 为 subs 填充条目数量；没有条目的订阅得到全零统计。
func (s *Store) FillSubscriptionItemStats(ctx context.Context, subs []Subscription) error {
	if len(subs) == 0 {
		return nil
	}
	args := make([]any, len(subs))
	for i := range subs {
		args[i] = subs[i].ID
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT subscription_id, COUNT(*),
			COUNT(CASE WHEN download_status IN ('pending', 'preview') THEN 1 END),
			COUNT(CASE WHEN download_status IN ('failed', 'lost', 'cancelled') THEN 1 END)
		FROM feed_items
		WHERE subscription_id IN (?`+strings.Repeat(", ?", len(subs)-1)+`)
		GROUP BY subscription_id
	`, args...)
	if err != nil {
		return fmt.Errorf("统计订阅条目失败: %w", err)
	}
	defer rows.Close()
	byID := make(map[int64]SubscriptionItemStats, len(subs))
	for rows.Next() {
		var id int64
		var stats SubscriptionItemStats
		if err := rows.Scan(&id, &stats.Total, &stats.Waiting, &stats.Problem); err != nil {
			return fmt.Errorf("读取订阅条目统计失败: %w", err)
		}
		byID[id] = stats
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("读取订阅条目统计失败: %w", err)
	}
	for i := range subs {
		stats := byID[subs[i].ID]
		subs[i].ItemStats = &stats
	}
	return nil
}
