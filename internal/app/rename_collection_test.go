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
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"

	"feed-puller/internal/downloader"
	"feed-puller/internal/store"
)

func writeCollection(t *testing.T, root string, names ...string) {
	t.Helper()
	for _, name := range names {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(name), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func assertContents(t *testing.T, root string, want map[string]string) {
	t.Helper()
	for name, original := range want {
		if got, err := os.ReadFile(filepath.Join(root, name)); err != nil || string(got) != original {
			t.Fatalf("%s = %q (%v), want 原文件 %q", name, got, err, original)
		}
	}
}

// newCollectionAI 按文件名中的 [NN] 标记返回集数，并统计请求次数。
func newCollectionAI(t *testing.T, calls *int) *httptest.Server {
	t.Helper()
	line := regexp.MustCompile(`(?m)^(\d+)\. .*\[(\d+)\]`)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*calls++
		var req struct {
			Messages []struct{ Content string }
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		episodes := map[string]string{}
		for _, match := range line.FindAllStringSubmatch(req.Messages[1].Content, -1) {
			episodes[match[1]] = match[2]
		}
		content, _ := json.Marshal(map[string]any{"anime_name": "番剧", "episodes": episodes})
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"content": string(content)}}}})
	}))
	t.Cleanup(srv.Close)
	return srv
}

func expectRenamedOriginals(mock sqlmock.Sqlmock) {
	mock.ExpectQuery(regexp.QuoteMeta(`SELECT original_path, renamed_path FROM rename_history`)).
		WillReturnRows(sqlmock.NewRows([]string{"original_path", "renamed_path"}))
}

func TestResolveDownloadFinalPath_RenamesWholeCollection(t *testing.T) {
	dir := t.TempDir()
	root := filepath.Join(dir, "合集")
	writeCollection(t, root, "Fonts/readme.txt", "Show [01].mkv", "Show [01].sc.ass", "Show [02].mkv", "Show [NCOP].mkv")
	writeCollection(t, dir, "其他任务 [03].mkv")
	calls := 0
	ai := newCollectionAI(t, &calls)
	svc, mock := newRenameTestService(t)
	expectRenamedOriginals(mock)
	expectAIConfigQueries(mock, ai.URL, time.Now())
	expectRenameHistoryInsert(mock)
	expectRenameHistoryInsert(mock)

	sub := store.Subscription{ID: 2, AIRenameEnabled: true, AIRenameSeason: 1}
	// aria2 上报的首个文件可能不是视频。
	got := svc.resolveDownloadFinalPath(context.Background(), sub, store.Item{Title: "合集"}, filepath.Join(root, "Fonts/readme.txt"), store.DownloadTask{ID: 1, Dir: dir})
	if got != root || calls != 1 {
		t.Fatalf("final path = %q, AI 调用 %d 次", got, calls)
	}
	assertContents(t, root, map[string]string{
		"番剧 S01E01.mkv": "Show [01].mkv", "番剧 S01E01.sc.ass": "Show [01].sc.ass", "番剧 S01E02.mkv": "Show [02].mkv",
		"Show [NCOP].mkv": "Show [NCOP].mkv", "Fonts/readme.txt": "Fonts/readme.txt",
	})
	assertContents(t, dir, map[string]string{"其他任务 [03].mkv": "其他任务 [03].mkv"})
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestResolveDownloadFinalPath_CollectionConflictChangesNothing(t *testing.T) {
	dir := t.TempDir()
	root := filepath.Join(dir, "合集")
	writeCollection(t, root, "S1/Show [01].mkv", "S1/Show [02].mkv", "S2/Show [01].mkv")
	calls := 0
	ai := newCollectionAI(t, &calls)
	svc, mock := newRenameTestService(t)
	expectRenamedOriginals(mock)
	expectAIConfigQueries(mock, ai.URL, time.Now())
	expectRenameHistoryInsert(mock)
	mock.ExpectExec(regexp.QuoteMeta(`INSERT IGNORE INTO rename_retries`)).
		WithArgs(int64(1), root, 0, sqlmock.AnyArg(), sqlmock.AnyArg(), sqlmock.AnyArg(), store.RenameRetryStatusPending).
		WillReturnResult(sqlmock.NewResult(1, 1))

	sub := store.Subscription{ID: 2, AIRenameEnabled: true, AIRenameSeason: 1}
	if got := svc.resolveDownloadFinalPath(context.Background(), sub, store.Item{}, filepath.Join(root, "S1/Show [01].mkv"), store.DownloadTask{ID: 1, Dir: dir}); got != root {
		t.Fatalf("final path = %q", got)
	}
	assertContents(t, root, map[string]string{
		"S1/Show [01].mkv": "S1/Show [01].mkv", "S1/Show [02].mkv": "S1/Show [02].mkv", "S2/Show [01].mkv": "S2/Show [01].mkv",
	})
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

// 没有 aria2 记录时只能扫描目录，此时不能动仍在下载的文件。
func TestRenameCollection_RefusesUnfinishedDirectory(t *testing.T) {
	dir := t.TempDir()
	root := filepath.Join(dir, "合集")
	writeCollection(t, root, "Show [01].mkv")
	writeCollection(t, dir, "合集.aria2")
	svc, mock := newRenameTestService(t)
	expectRenamedOriginals(mock)
	expectRenameHistoryInsert(mock)
	_, err := svc.renameCollection(context.Background(), store.Subscription{ID: 2}, "", store.DownloadTask{ID: 1, Dir: dir}, root)
	if err == nil || !strings.Contains(err.Error(), "未完成") {
		t.Fatalf("err = %v", err)
	}
	assertContents(t, root, map[string]string{"Show [01].mkv": "Show [01].mkv"})
}

// TestCollectionRenameEndToEnd 在真实数据库上验证完成、重跑与调整偏移，需要 TEST_MYSQL_DSN（见 TestDownloadReliability）。
func TestCollectionRenameEndToEnd(t *testing.T) {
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
	for _, table := range []string{"subscriptions", "feed_items", "download_tasks", "rename_history", "rename_retries", "ai_configs"} {
		exec("DELETE FROM " + table)
	}
	dir := t.TempDir()
	root := filepath.Join(dir, "100%_合集")
	writeCollection(t, root, "Show [01].mkv", "Show [01].ass", "Show [02].mkv", "SPs/Show [03].mkv", "其他任务 [09].mkv")
	calls := 0
	ai := newCollectionAI(t, &calls)
	exec(`INSERT INTO ai_configs (name, base_url, model, api_key) VALUES ('t', ?, 'm', 'k')`, ai.URL+"/v1")
	sub, err := repo.CreateSubscription(ctx, store.Subscription{Name: "s", FeedURL: "https://example.test/rss", PollIntervalMinutes: 30, DownloadDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE subscriptions SET ai_rename_enabled = TRUE, ai_rename_season = 2 WHERE id = ?`, sub.ID)
	exec(`INSERT INTO feed_items (id, subscription_id, title, download_url, dedupe_key, download_status) VALUES (1, ?, '合集', 'magnet:?x', 'k', 'submitted')`, sub.ID)
	exec(`INSERT INTO download_tasks (id, item_id, subscription_id, url, dir, status, aria2_gid) VALUES (1, 1, ?, 'magnet:?x', ?, 'submitted', 'g1')`, sub.ID, dir)

	var files []any
	for _, name := range []string{"Show [01].mkv", "Show [01].ass", "Show [02].mkv", "SPs/Show [03].mkv"} {
		files = append(files, map[string]any{"path": filepath.Join(root, name), "length": "10", "completedLength": "10", "selected": "true"})
	}
	aria2 := &fakeAria2{statuses: map[string]map[string]any{"g1": {"status": "complete", "files": files}}}
	server := httptest.NewServer(aria2)
	defer server.Close()
	svc := NewService(repo, downloader.NewAria2Client(server.URL, ""), slog.New(slog.NewTextHandler(os.Stderr, nil)))

	if err := svc.SyncAria2DownloadStatus(ctx); err != nil {
		t.Fatal(err)
	}
	task, err := repo.GetDownloadTask(ctx, 1)
	if err != nil || task.Status != "completed" || task.FinalPath != root {
		t.Fatalf("task = %+v, %v", task, err)
	}
	assertContents(t, root, map[string]string{
		"番剧 S02E01.mkv": "Show [01].mkv", "番剧 S02E01.ass": "Show [01].ass", "番剧 S02E02.mkv": "Show [02].mkv",
		"SPs/Show [03].mkv": "SPs/Show [03].mkv", "其他任务 [09].mkv": "其他任务 [09].mkv",
	})

	result, err := svc.RetryCompletedDownloadRename(ctx, 1, "")
	if err != nil || !result.Skipped {
		t.Fatalf("重跑应无改动: %+v, %v", result, err)
	}
	// 偏移始终基于最初的文件名计算，重复执行不会叠加。
	exec(`UPDATE subscriptions SET ai_rename_episode_offset = 1 WHERE id = ?`, sub.ID)
	for i := 0; i < 2; i++ {
		result, err = svc.RetryCompletedDownloadRename(ctx, 1, "")
		if err != nil || result.Skipped != (i == 1) {
			t.Fatalf("第 %d 次: %+v, %v", i+1, result, err)
		}
	}
	assertContents(t, root, map[string]string{
		"番剧 S02E02.mkv": "Show [01].mkv", "番剧 S02E02.ass": "Show [01].ass", "番剧 S02E03.mkv": "Show [02].mkv",
		"其他任务 [09].mkv": "其他任务 [09].mkv",
	})
}
