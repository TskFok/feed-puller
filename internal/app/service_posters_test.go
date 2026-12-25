package app

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"

	"feed-puller/internal/downloader"
	"feed-puller/internal/store"
)

var posterStateColumns = []string{"lookup_key", "found", "checked_at"}

func posterTestService(t *testing.T) (*Service, sqlmock.Sqlmock) {
	t.Helper()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		db.Close()
	})
	return NewService(store.New(db), downloader.NewAria2Client("", ""), slog.New(slog.NewTextHandler(os.Stderr, nil))), mock
}

func expectPosterSettings(mock sqlmock.Sqlmock, apiKey, proxyURL string) {
	expect := func(value string) {
		mock.ExpectQuery(regexp.QuoteMeta(`SELECT value FROM settings`)).
			WillReturnRows(sqlmock.NewRows([]string{"value"}).AddRow(value))
	}
	expect(apiKey)
	if apiKey != "" {
		expect(proxyURL)
	}
}

func TestFillSubscriptionPosters(t *testing.T) {
	svc, mock := posterTestService(t)
	subs := []store.Subscription{{ID: 1, Name: "有海报"}, {ID: 2, Name: "没有海报"}, {ID: 3, Name: "很久前没有"}, {ID: 4, Name: "没查过"}}
	key := func(i int) string { return subscriptionPosterSubject(subs[i].ID, subs[i].Name).key }
	mock.ExpectQuery(regexp.QuoteMeta(`FROM posters WHERE lookup_key IN (?, ?, ?, ?)`)).
		WillReturnRows(sqlmock.NewRows(posterStateColumns).
			AddRow(key(0), true, time.Now().Add(-90*24*time.Hour)).
			AddRow(key(1), false, time.Now().Add(-time.Hour)).
			AddRow(key(2), false, time.Now().Add(-8*24*time.Hour)))
	expectPosterSettings(mock, "k", "")

	svc.FillSubscriptionPosters(context.Background(), subs)
	for i, want := range []string{"/api/subscriptions/1/poster?v=" + key(0)[:12], "", "/api/subscriptions/3/poster?v=" + key(2)[:12], "/api/subscriptions/4/poster?v=" + key(3)[:12]} {
		if subs[i].PosterURL != want {
			t.Errorf("%s: got %q, want %q", subs[i].Name, subs[i].PosterURL, want)
		}
	}
}

func TestFillSubscriptionPosters_WithoutAPIKeyKeepsCached(t *testing.T) {
	svc, mock := posterTestService(t)
	subs := []store.Subscription{{ID: 1, Name: "有海报"}, {ID: 2, Name: "没查过"}}
	mock.ExpectQuery(`FROM posters`).WillReturnRows(sqlmock.NewRows(posterStateColumns).
		AddRow(subscriptionPosterSubject(1, "有海报").key, true, time.Now()))
	expectPosterSettings(mock, "", "")

	svc.FillSubscriptionPosters(context.Background(), subs)
	if subs[0].PosterURL == "" || subs[1].PosterURL != "" {
		t.Fatalf("got %q, %q", subs[0].PosterURL, subs[1].PosterURL)
	}
}

func TestItemPosterSubject(t *testing.T) {
	t.Parallel()
	link := func(meta store.ProwlarrItemMeta) string { return store.EncodeProwlarrItemMeta(meta) }
	tv := store.ProwlarrItemMeta{MediaType: store.ProwlarrMediaTV}
	withID := tv
	withID.TvdbID = 77

	rss := itemPosterSubject(10, "[ANi] 芙莉莲 - 05", "https://example.test/5", 1, "芙莉莲")
	if want := subscriptionPosterSubject(1, "芙莉莲"); rss.url() != want.url() {
		t.Errorf("RSS 条目应使用订阅海报，got %q", rss.url())
	}
	for name, meta := range map[string]store.ProwlarrItemMeta{"按标题": tv, "按 ID": withID} {
		first := itemPosterSubject(10, "The.Bear.S03E01.1080p", link(meta), 2, "Prowlarr 剧集")
		second := itemPosterSubject(11, "The.Bear.S03E02.1080p", link(meta), 2, "Prowlarr 剧集")
		if first.path != "/api/items/10/poster" || first.key != second.key {
			t.Errorf("%s: 同一剧集的各集应共用缓存，got %q", name, first.path)
		}
	}
}

func TestPoster_BacksOffWhenTMDBUnavailable(t *testing.T) {
	svc, mock := posterTestService(t)
	var requests int
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests++
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer proxy.Close()
	subject := subscriptionPosterSubject(1, "芙莉莲")
	expectMiss := func() {
		for range 2 {
			mock.ExpectQuery(`FROM posters WHERE lookup_key`).WillReturnRows(sqlmock.NewRows([]string{"image", "content_type", "checked_at"}))
		}
	}

	expectMiss()
	expectPosterSettings(mock, "k", proxy.URL)
	if _, err := svc.poster(context.Background(), subject); err == nil || errors.Is(err, ErrPosterNotFound) {
		t.Fatalf("TMDB 不可用应返回错误且不写缓存，got %v", err)
	}
	made := requests
	expectMiss()
	expectPosterSettings(mock, "k", proxy.URL)
	if _, err := svc.poster(context.Background(), subject); !errors.Is(err, ErrPosterNotFound) {
		t.Fatalf("暂停期内 err = %v", err)
	}
	if requests != made {
		t.Fatal("暂停期内不应再请求 TMDB")
	}
	expectPosterSettings(mock, "new-key", proxy.URL)
	if _, ok := svc.posterAccess(context.Background()); !ok {
		t.Fatal("更换 API Key 后应立即允许重试")
	}
}
