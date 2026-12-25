package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Poster 为一条海报缓存；Found 为 false 表示查过但没有海报。
type Poster struct {
	Found       bool
	Image       []byte
	ContentType string
	CheckedAt   time.Time
}

// GetTMDBAPIKey 返回 Prowlarr 设置中保存的 TMDB API Key。
func (s *Store) GetTMDBAPIKey(ctx context.Context) (string, error) {
	value, err := s.GetSetting(ctx, settingProwlarrTMDBAPIKey)
	return strings.TrimSpace(value), err
}

// PosterStates 批量查询海报缓存状态，不读取图片内容；未查过的 key 不在结果中。
func (s *Store) PosterStates(ctx context.Context, keys []string) (map[string]Poster, error) {
	states := make(map[string]Poster, len(keys))
	if len(keys) == 0 {
		return states, nil
	}
	args := make([]any, len(keys))
	for i, key := range keys {
		args[i] = key
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT lookup_key, image IS NOT NULL, checked_at
		FROM posters WHERE lookup_key IN (?`+strings.Repeat(", ?", len(keys)-1)+`)
	`, args...)
	if err != nil {
		return nil, fmt.Errorf("查询海报缓存失败: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var poster Poster
		if err := rows.Scan(&key, &poster.Found, &poster.CheckedAt); err != nil {
			return nil, fmt.Errorf("读取海报缓存失败: %w", err)
		}
		states[key] = poster
	}
	return states, rows.Err()
}

// GetPoster 返回海报缓存；未查过时 ok 为 false。
func (s *Store) GetPoster(ctx context.Context, key string) (poster Poster, ok bool, err error) {
	err = s.db.QueryRowContext(ctx, `
		SELECT image, content_type, checked_at FROM posters WHERE lookup_key = ?
	`, key).Scan(&poster.Image, &poster.ContentType, &poster.CheckedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Poster{}, false, nil
	}
	if err != nil {
		return Poster{}, false, fmt.Errorf("查询海报缓存失败: %w", err)
	}
	poster.Found = poster.Image != nil
	return poster, true, nil
}

// SavePoster 写入海报缓存；image 为 nil 表示没有海报。
func (s *Store) SavePoster(ctx context.Context, key string, image []byte, contentType string) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO posters (lookup_key, image, content_type, checked_at) VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE image = VALUES(image), content_type = VALUES(content_type), checked_at = VALUES(checked_at)
	`, key, image, contentType, nowUTC())
	if err != nil {
		return fmt.Errorf("保存海报缓存失败: %w", err)
	}
	return nil
}
