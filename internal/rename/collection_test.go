package rename

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeFiles(t *testing.T, root string, names ...string) {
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

func episode(root, name string, number int) CollectionEpisode {
	path := filepath.Join(root, name)
	return CollectionEpisode{CollectionVideo: CollectionVideo{Path: path, Origin: path}, Episode: number}
}

func TestCollectionRoot(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeFiles(t, dir, "single.mkv", "合集/SPs/a.mkv")
	cases := []struct {
		downloadDir, path, want string
	}{
		{dir, filepath.Join(dir, "合集/SPs/a.mkv"), filepath.Join(dir, "合集")},
		{dir, filepath.Join(dir, "合集"), filepath.Join(dir, "合集")},
		{dir, filepath.Join(dir, "single.mkv"), ""},
		{dir, dir, ""},
		{filepath.Join(dir, "合集"), filepath.Join(dir, "single.mkv"), ""},
		{"", filepath.Join(dir, "合集/SPs/a.mkv"), ""},
	}
	for _, tc := range cases {
		root, ok := CollectionRoot(tc.downloadDir, tc.path)
		if ok != (tc.want != "") || (ok && root != tc.want) {
			t.Fatalf("CollectionRoot(%q, %q) = %q, %v", tc.downloadDir, tc.path, root, ok)
		}
	}
}

func TestSplitExtras(t *testing.T) {
	t.Parallel()
	video := func(name string) CollectionVideo {
		return CollectionVideo{Path: "/d/合集/" + name, Origin: "/d/合集/" + name}
	}
	names := func(videos []CollectionVideo) string {
		var out []string
		for _, v := range videos {
			out = append(out, strings.TrimPrefix(v.Path, "/d/合集/"))
		}
		return strings.Join(out, "|")
	}
	episodes, extras := SplitExtras("/d/合集", []CollectionVideo{
		video("[G] Show [01].mkv"), video("Show S01E02 Special Menu.mkv"),
		video("[G] Show [NCOP1].mkv"), video("[G] Show [SP02].mkv"), video("SPs/[G] Show [03].mkv"), video("Show S00E01.mkv"),
	})
	if got := names(episodes); got != "[G] Show [01].mkv|Show S01E02 Special Menu.mkv" {
		t.Fatalf("episodes = %s", got)
	}
	if len(extras) != 4 {
		t.Fatalf("extras = %s", names(extras))
	}
	// 番剧名不应被误认成特典；全部带标记时交给 AI 判断。
	if _, extras := SplitExtras("/d/合集", []CollectionVideo{video("SPY 01.mkv"), video("Show SP 01.mkv")}); len(extras) != 1 {
		t.Fatalf("extras = %s", names(extras))
	}
	if episodes, extras := SplitExtras("/d/合集", []CollectionVideo{video("Show OVA 01.mkv"), video("Show OVA 02.mkv")}); len(episodes) != 2 || len(extras) != 0 {
		t.Fatalf("episodes = %s", names(episodes))
	}
}

func TestPlanCollection_RenamesSubtitlesAndKeepsExtras(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	subtitles := []string{
		filepath.Join(root, "Show 01.sc.ass"), filepath.Join(root, "Show 01.ass"), filepath.Join(root, "Subs", "Show 02.srt"),
		filepath.Join(root, "Show 01.5.ass"), filepath.Join(root, "无关.ass"),
	}
	moves, err := PlanCollection("番剧", 2, []CollectionEpisode{
		episode(root, "Show 01.mkv", 1), episode(root, "Show 02.mkv", 2), episode(root, "Show 01.5.mkv", 0),
	}, subtitles)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, move := range moves {
		from, _ := filepath.Rel(root, move.From)
		to, _ := filepath.Rel(root, move.To)
		got[from] = to
	}
	want := map[string]string{
		"Show 01.mkv": "番剧 S02E01.mkv", "Show 02.mkv": "番剧 S02E02.mkv",
		"Show 01.sc.ass": "番剧 S02E01.sc.ass", "Show 01.ass": "番剧 S02E01.ass", "Subs/Show 02.srt": "Subs/番剧 S02E02.srt",
	}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for from, to := range want {
		if got[from] != to {
			t.Fatalf("%s -> %q, want %q", from, got[from], to)
		}
	}
}

func TestPlanCollection_Conflicts(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	writeFiles(t, root, "番剧 S01E03.mkv")
	cases := map[string][]CollectionEpisode{
		"第 1 集对应多个文件": {episode(root, "S1/01.mkv", 1), episode(root, "S2/01.mkv", 1)},
		"目标文件已存在":     {episode(root, "03.mkv", 3)},
		"未能识别到任何正片集数": {episode(root, "NCOP.mkv", 0)},
		"互换名称":        {episode(root, "番剧 S01E01.mkv", 2), episode(root, "番剧 S01E02.mkv", 1)},
	}
	for want, videos := range cases {
		if _, err := PlanCollection("番剧", 1, videos, nil); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("err = %v, want %q", err, want)
		}
	}
}

// 调整集数偏移后重跑时，目标往往正被下一集占用，需按顺序逐个让位。
func TestPlanCollection_ShiftedEpisodesRunInOrder(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	names := []string{"番剧 S01E01.mkv", "番剧 S01E02.mkv", "番剧 S01E03.mkv"}
	writeFiles(t, root, names...)
	var videos []CollectionEpisode
	for i, name := range names {
		videos = append(videos, episode(root, name, i+2))
	}
	moves, err := PlanCollection("番剧", 1, videos, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, move := range moves {
		if err := RenameFile(move.From, move.To); err != nil {
			t.Fatal(err)
		}
	}
	content, err := os.ReadFile(filepath.Join(root, "番剧 S01E04.mkv"))
	if err != nil || string(content) != names[2] {
		t.Fatalf("E04 = %q, %v", content, err)
	}
}
