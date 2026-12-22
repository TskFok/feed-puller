package rename

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestListMediaFiles(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	base := time.Now().Add(-time.Hour)
	write := func(rel string, age time.Duration) {
		t.Helper()
		path := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, base.Add(-age), base.Add(-age)); err != nil {
			t.Fatal(err)
		}
	}
	write("old.mp4", time.Hour)
	write("合集/new.mkv", 0)
	write("[METADATA]x.mp4", 0)
	write(".hidden.mp4", 0)
	write("readme.txt", 0)
	write("a/b/c/too-deep.mp4", 0)

	got, err := ListMediaFiles(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Name != "new.mkv" || got[1].Name != "old.mp4" {
		t.Fatalf("got %+v, want new.mkv then old.mp4", got)
	}
}
