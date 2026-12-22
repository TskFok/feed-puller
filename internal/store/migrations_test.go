package store

import (
	"regexp"
	"strings"
	"testing"
)

func TestMigrationsHaveNoForeignKeys(t *testing.T) {
	t.Parallel()
	for i, stmt := range migrations {
		upper := strings.ToUpper(stmt)
		if strings.Contains(upper, "FOREIGN KEY") || strings.Contains(upper, "REFERENCES ") {
			t.Fatalf("migration %d must not define FOREIGN KEY or REFERENCES: found in\n%s", i, stmt)
		}
	}
}

// 迁移每次启动都会全部重跑：若某条 MODIFY ENUM 少列了取值，已有数据会被截断并导致启动失败。
func TestStatusEnumMigrationsListEveryValue(t *testing.T) {
	t.Parallel()
	required := map[string][]string{
		"feed_items":     {"pending", "submitting", "submitted", "failed", "skipped", "completed", "preview", "lost", "cancelled"},
		"download_tasks": {"pending", "submitting", "submitted", "failed", "skipped", "completed", "lost", "cancelled"},
	}
	pattern := regexp.MustCompile(`(?s)ALTER TABLE (\w+)\s+MODIFY COLUMN \w*status ENUM\(([^)]*)\)`)
	seen := map[string]bool{}
	for _, stmt := range migrations {
		match := pattern.FindStringSubmatch(stmt)
		if match == nil {
			continue
		}
		seen[match[1]] = true
		for _, value := range required[match[1]] {
			if !strings.Contains(match[2], "'"+value+"'") {
				t.Errorf("%s 的 MODIFY ENUM 缺少 %q", match[1], value)
			}
		}
	}
	for table := range required {
		if !seen[table] {
			t.Errorf("未找到 %s 的状态枚举迁移", table)
		}
	}
}
