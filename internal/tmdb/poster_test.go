package tmdb

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func posterTestClient(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	client := NewClient("secret")
	client.baseURL = server.URL + "/3"
	client.imageBaseURL = server.URL + "/t/p"
	return client
}

func TestFindPosterPath(t *testing.T) {
	t.Parallel()
	responses := map[string]string{
		"/3/tv/9":              `{"name":"Show","poster_path":"/tv9.jpg"}`,
		"/3/find/tt0133093":    `{"movie_results":[{"poster_path":"/matrix.jpg"}]}`,
		"/3/find/77":           `{"movie_results":[{"poster_path":"/wrong.jpg"}],"tv_results":[{"poster_path":"/tvdb.jpg"}]}`,
		"/3/search/multi?芙莉莲":  `{"results":[{"media_type":"person","name":"芙莉莲"},{"media_type":"movie","title":"芙莉莲剧场版","poster_path":"/m.jpg"},{"media_type":"tv","name":"葬送的芙莉莲","poster_path":"/tv.jpg"}]}`,
		"/3/search/multi?你的名字": `{"results":[{"media_type":"tv","name":"你的名字是玫瑰","poster_path":"/tv.jpg"},{"media_type":"movie","title":"你的名字。","poster_path":"/exact.jpg"}]}`,
		"/3/search/multi?无图":   `{"results":[{"media_type":"tv","name":"无图","poster_path":null}]}`,
		"/3/search/movie?沙丘":   `{"results":[{"title":"沙丘","poster_path":"/dune.jpg"}]}`,
	}
	client := posterTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		key := r.URL.Path
		if query := r.URL.Query().Get("query"); query != "" {
			key += "?" + query
		}
		if key == "/3/search/movie?沙丘" && r.URL.Query().Get("year") != "2021" {
			t.Errorf("电影搜索应带年份，got %q", r.URL.RawQuery)
		}
		body, ok := responses[key]
		if !ok {
			http.Error(w, `{"status_code":34}`, http.StatusNotFound)
			return
		}
		_, _ = w.Write([]byte(body))
	})
	cases := []struct {
		name  string
		query PosterQuery
		want  string
	}{
		{"按 TMDB ID", PosterQuery{MediaType: MediaTV, TmdbID: 9}, "/tv9.jpg"},
		{"IMDb 编号补零", PosterQuery{MediaType: MediaMovie, ImdbID: 133093}, "/matrix.jpg"},
		{"TVDB 只取剧集", PosterQuery{MediaType: MediaTV, TvdbID: 77}, "/tvdb.jpg"},
		{"ID 不存在时按标题搜", PosterQuery{MediaType: MediaMovie, TmdbID: 404, Titles: []string{"沙丘"}, Year: 2021}, "/dune.jpg"},
		{"模糊匹配优先剧集", PosterQuery{Titles: []string{"芙莉莲"}}, "/tv.jpg"},
		{"同名优先于剧集", PosterQuery{Titles: []string{"你的名字"}}, "/exact.jpg"},
		{"依次尝试标题", PosterQuery{Titles: []string{"查不到", "芙莉莲"}}, "/tv.jpg"},
		{"影片没有海报", PosterQuery{Titles: []string{"无图"}}, ""},
		{"没有可用条件", PosterQuery{}, ""},
	}
	for _, tc := range cases {
		got, err := client.FindPosterPath(context.Background(), tc.query)
		if err != nil || got != tc.want {
			t.Errorf("%s: got %q, %v；want %q", tc.name, got, err, tc.want)
		}
	}
}

func TestFindPosterPath_UnavailableIsError(t *testing.T) {
	t.Parallel()
	for _, status := range []int{http.StatusUnauthorized, http.StatusTooManyRequests, http.StatusBadGateway} {
		client := posterTestClient(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) })
		if _, err := client.FindPosterPath(context.Background(), PosterQuery{Titles: []string{"x"}}); err == nil {
			t.Errorf("HTTP %d 应返回错误，不能当作没有海报", status)
		}
	}
}

func TestRequestErrorHidesAPIKey(t *testing.T) {
	t.Parallel()
	client := NewClient("top-secret")
	client.baseURL = "http://127.0.0.1:1/3"
	_, err := client.FindPosterPath(context.Background(), PosterQuery{Titles: []string{"x"}})
	if err == nil || strings.Contains(err.Error(), "top-secret") {
		t.Fatalf("错误信息不应包含 API Key: %v", err)
	}
}

func TestFetchPoster(t *testing.T) {
	t.Parallel()
	client := posterTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/t/p/w500/a.jpg" {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<html>"))
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("jpg"))
	})
	image, contentType, err := client.FetchPoster(context.Background(), "/a.jpg")
	if err != nil || string(image) != "jpg" || contentType != "image/jpeg" {
		t.Fatalf("got %q, %q, %v", image, contentType, err)
	}
	if _, _, err := client.FetchPoster(context.Background(), "/b.jpg"); err == nil {
		t.Fatal("非图片内容应报错")
	}
}

func TestNewClientWithProxy(t *testing.T) {
	t.Parallel()
	var proxied string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxied = r.URL.Host
		_, _ = w.Write([]byte(`{"results":[{"media_type":"tv","name":"x","poster_path":"/p.jpg"}]}`))
	}))
	defer proxy.Close()
	client, err := NewClientWithProxy("k", proxy.URL)
	if err != nil {
		t.Fatal(err)
	}
	client.baseURL = "http://tmdb.invalid/3"
	path, err := client.FindPosterPath(context.Background(), PosterQuery{Titles: []string{"x"}})
	if err != nil || path != "/p.jpg" || proxied != "tmdb.invalid" {
		t.Fatalf("path = %q, err = %v, proxied host = %q", path, err, proxied)
	}
}
