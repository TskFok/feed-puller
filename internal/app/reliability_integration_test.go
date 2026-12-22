package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	_ "github.com/go-sql-driver/mysql"

	"feed-puller/internal/downloader"
	"feed-puller/internal/store"
)

// fakeAria2 按 aria2 的真实行为应答：RPC 错误使用 HTTP 400。
type fakeAria2 struct {
	statuses map[string]map[string]any
	addError string
	addGID   string
	adds     int
}

func (f *fakeAria2) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Method string `json:"method"`
		Params []any  `json:"params"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	fail := func(message string) {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"id": "1", "error": map[string]any{"code": 1, "message": message}})
	}
	switch req.Method {
	case "aria2.addUri":
		f.adds++
		if f.addError != "" {
			fail(f.addError)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": "1", "result": f.addGID})
	case "aria2.tellStatus":
		gid, _ := req.Params[0].(string)
		status, ok := f.statuses[gid]
		if !ok {
			fail("No such download for GID#" + gid)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": "1", "result": status})
	}
}

// TestDownloadReliability 在真实数据库上验证重试、丢失、取消与恢复流程。
// 需要一个可清空的 MariaDB：TEST_MYSQL_DSN='root:pw@tcp(127.0.0.1:3306)/feed_puller?parseTime=true&loc=UTC'
func TestDownloadReliability(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("未设置 TEST_MYSQL_DSN")
	}
	ctx := context.Background()
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	repo := store.New(db)
	if err := repo.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	type fixture struct {
		svc   *Service
		aria2 *fakeAria2
		item  int64
	}
	setup := func(t *testing.T, status string) fixture {
		t.Helper()
		for _, table := range []string{"subscriptions", "feed_items", "download_tasks"} {
			exec("DELETE FROM " + table)
		}
		sub, err := repo.CreateSubscription(ctx, store.Subscription{Name: "s", FeedURL: "https://example.test/rss", PollIntervalMinutes: 30, DownloadDir: dir})
		if err != nil {
			t.Fatal(err)
		}
		res, err := db.Exec(`INSERT INTO feed_items (subscription_id, title, download_url, dedupe_key, download_status) VALUES (?, 't', 'magnet:?x', 'k', ?)`, sub.ID, status)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		aria2 := &fakeAria2{statuses: map[string]map[string]any{}, addGID: "g1"}
		server := httptest.NewServer(aria2)
		t.Cleanup(server.Close)
		return fixture{NewService(repo, downloader.NewAria2Client(server.URL, ""), slog.New(slog.NewTextHandler(os.Stderr, nil))), aria2, id}
	}
	expectStatus := func(t *testing.T, item int64, want string) {
		t.Helper()
		got, err := repo.GetItem(ctx, item)
		if err != nil || got.DownloadStatus != want {
			t.Fatalf("status = %q (%v), want %q", got.DownloadStatus, err, want)
		}
	}
	submit := func(t *testing.T, f fixture) {
		t.Helper()
		if err := f.svc.SubmitPendingDownloads(ctx); err != nil {
			t.Fatal(err)
		}
	}
	sync := func(t *testing.T, f fixture) {
		t.Helper()
		if err := f.svc.SyncAria2DownloadStatus(ctx); err != nil {
			t.Fatal(err)
		}
	}

	t.Run("失败重试有上限且手动提交会重新计数", func(t *testing.T) {
		f := setup(t, "pending")
		f.aria2.addError = "bad uri"
		for i := 0; i < 8; i++ {
			submit(t, f)
			submit(t, f) // 未到重试时间，不应再次提交
			exec(`UPDATE feed_items SET next_retry_at = '2020-01-01' WHERE next_retry_at IS NOT NULL`)
		}
		if f.aria2.adds != 4 {
			t.Fatalf("adds = %d, want 1 次提交 + 3 次重试", f.aria2.adds)
		}
		rows, total, err := repo.ListProblemDownloadsPage(ctx, 1, 20)
		if err != nil || total != 1 || rows[0].Status != "failed" || rows[0].NextRetryAt != nil || rows[0].Error == "" {
			t.Fatalf("problems = %+v total=%d err=%v", rows, total, err)
		}
		f.aria2.addError = ""
		if err := f.svc.SubmitItemDownload(ctx, f.item); err != nil {
			t.Fatal(err)
		}
		expectStatus(t, f.item, "submitted")
	})

	t.Run("aria2 密钥错误不计入失败", func(t *testing.T) {
		f := setup(t, "preview")
		f.aria2.addError = "Unauthorized"
		for i := 0; i < 6; i++ {
			if err := f.svc.SubmitPendingDownloads(ctx); err == nil {
				t.Fatal("应返回 aria2 不可用错误")
			}
		}
		expectStatus(t, f.item, "preview")
	})

	t.Run("aria2 移除的任务标记为取消", func(t *testing.T) {
		f := setup(t, "pending")
		submit(t, f)
		f.aria2.statuses["g1"] = map[string]any{"status": "removed"}
		sync(t, f)
		expectStatus(t, f.item, "cancelled")
	})

	active := func(path string) map[string]any {
		return map[string]any{"status": "active", "files": []any{map[string]any{"path": path, "length": "5", "completedLength": "1"}}}
	}
	t.Run("GID 丢失时核实文件", func(t *testing.T) {
		for _, tc := range []struct {
			name, content string
			control       bool
			want          string
		}{
			{"完整文件", "12345", false, "completed"},
			{"大小不符", "123", false, "lost"},
			{"仍有控制文件", "12345", true, "lost"},
		} {
			t.Run(tc.name, func(t *testing.T) {
				f := setup(t, "pending")
				submit(t, f)
				torrent := filepath.Join(dir, tc.name)
				path := filepath.Join(torrent, "a.mkv")
				f.aria2.statuses["g1"] = active(path)
				sync(t, f)
				if err := os.MkdirAll(torrent, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(tc.content), 0o644); err != nil {
					t.Fatal(err)
				}
				if tc.control {
					if err := os.WriteFile(torrent+".aria2", nil, 0o644); err != nil {
						t.Fatal(err)
					}
				}
				delete(f.aria2.statuses, "g1")
				sync(t, f)
				expectStatus(t, f.item, tc.want)
				submit(t, f)
				expectStatus(t, f.item, tc.want) // 丢失的任务不自动重新提交
			})
		}
	})

	t.Run("旧任务被取消不影响重新提交的任务", func(t *testing.T) {
		f := setup(t, "pending")
		submit(t, f)
		f.aria2.addGID = "g2"
		if err := f.svc.SubmitItemDownload(ctx, f.item); err != nil {
			t.Fatal(err)
		}
		f.aria2.statuses["g1"] = map[string]any{"status": "removed"}
		f.aria2.statuses["g2"] = active(filepath.Join(dir, "b.mkv"))
		sync(t, f)
		expectStatus(t, f.item, "submitted")
	})

	t.Run("启动时恢复中断的提交且重跑迁移不丢状态", func(t *testing.T) {
		f := setup(t, "submitting")
		if n, err := repo.RecoverInterruptedSubmissions(ctx); err != nil || n != 1 {
			t.Fatalf("recovered = %d, err = %v", n, err)
		}
		expectStatus(t, f.item, "pending")
		for _, status := range []string{"preview", "lost", "cancelled"} {
			exec(`UPDATE feed_items SET download_status = ?`, status)
			if err := repo.Migrate(ctx); err != nil {
				t.Fatal(err)
			}
			expectStatus(t, f.item, status)
		}
	})
}
