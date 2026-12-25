package aiclient

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestParseCollection(t *testing.T) {
	t.Parallel()
	name, episodes, err := parseCollection("```json\n{\"anime_name\":\"番剧\",\"episodes\":{\"1\":1,\"2\":\"02\",\"3\":0,\"4\":12.5}}\n```", 4)
	if err != nil || name != "番剧" || !reflect.DeepEqual(episodes, []int{1, 2, 0, 0}) {
		t.Fatalf("got %q %v %v", name, episodes, err)
	}
	for _, content := range []string{
		`{"anime_name":"番剧","episodes":{"1":1}}`,
		`{"anime_name":"番剧","episodes":{"1":1,"2":null}}`,
		`{"anime_name":"番剧","episodes":{"1":1,"2":-3}}`,
		`{"anime_name":"","episodes":{"1":1,"2":2}}`,
		`{"anime_name":"番剧","episodes":{"1":1,`,
	} {
		if _, _, err := parseCollection(content, 2); err == nil {
			t.Fatalf("应拒绝不完整的结果: %s", content)
		}
	}
}

// 长合集的响应会超过单文件识别的 4 KB 上限。
func TestExtractCollection_LongResponse(t *testing.T) {
	t.Parallel()
	var request string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		request = string(body)
		content := `{"anime_name":"番剧","episodes":{"1":1,"2":2}}` + strings.Repeat(" ", 8192)
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"content": content}}}})
	}))
	defer srv.Close()
	got, err := ExtractCollection(context.Background(), srv.URL+"/v1", "k", "m", "", []string{"a 01.mkv", "a 02.mkv"}, "合集")
	if err != nil || !reflect.DeepEqual(got.Episodes, []int{1, 2}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if !strings.Contains(request, "a 02.mkv") {
		t.Fatalf("request = %s", request)
	}
}
