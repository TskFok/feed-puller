package prowlarr

import (
	"testing"
	"time"
)

func TestNormalizeSearchQuery_IMDb(t *testing.T) {
	t.Parallel()
	got := NormalizeSearchQuery("tt1375666", SearchTypeMovie)
	if got != "{ImdbId:tt1375666}" {
		t.Fatalf("got %q", got)
	}
}

func TestNormalizeSearchQuery_TVDB(t *testing.T) {
	t.Parallel()
	got := NormalizeSearchQuery("80348", SearchTypeTV)
	if got != "{TvdbId:80348}" {
		t.Fatalf("got %q", got)
	}
}

func TestSortReleases_BySize(t *testing.T) {
	t.Parallel()
	releases := []Release{
		{GUID: "a", Size: 100},
		{GUID: "b", Size: 300},
		{GUID: "c", Size: 200},
	}
	SortReleases(releases, SortBySize, SortDirDesc)
	if releases[0].GUID != "b" || releases[2].GUID != "a" {
		t.Fatalf("unexpected order: %+v", releases)
	}
}

func TestSortReleases_ByDate(t *testing.T) {
	t.Parallel()
	now := time.Now()
	releases := []Release{
		{GUID: "old", PublishDate: now.Add(-2 * time.Hour)},
		{GUID: "new", PublishDate: now},
	}
	SortReleases(releases, SortByDate, SortDirDesc)
	if releases[0].GUID != "new" {
		t.Fatalf("expected newest first")
	}
}

func TestNormalizeSortBy_Leechers(t *testing.T) {
	t.Parallel()
	if got := NormalizeSortBy("leechers"); got != SortByLeechers {
		t.Fatalf("got %q", got)
	}
	if got := NormalizeSortBy(" LEECHERS "); got != SortByLeechers {
		t.Fatalf("got %q", got)
	}
}

func TestSortReleases_ByLeechers(t *testing.T) {
	t.Parallel()
	releases := []Release{
		{GUID: "a", Leechers: 1},
		{GUID: "b", Leechers: 9},
		{GUID: "c", Leechers: 4},
	}
	SortReleases(releases, SortByLeechers, SortDirDesc)
	if releases[0].GUID != "b" || releases[1].GUID != "c" || releases[2].GUID != "a" {
		t.Fatalf("unexpected order: %+v", releases)
	}
}

func TestNormalizeSortDir(t *testing.T) {
	t.Parallel()
	if got := NormalizeSortDir("asc"); got != SortDirAsc {
		t.Fatalf("got %q", got)
	}
	if got := NormalizeSortDir(" ASC "); got != SortDirAsc {
		t.Fatalf("got %q", got)
	}
	if got := NormalizeSortDir("desc"); got != SortDirDesc {
		t.Fatalf("got %q", got)
	}
	if got := NormalizeSortDir(""); got != SortDirDesc {
		t.Fatalf("got %q", got)
	}
}

func TestSortReleases_AscendingSizeAndDate(t *testing.T) {
	t.Parallel()
	releases := []Release{
		{GUID: "a", Size: 100},
		{GUID: "b", Size: 300},
		{GUID: "c", Size: 200},
	}
	SortReleases(releases, SortBySize, SortDirAsc)
	if releases[0].GUID != "a" || releases[1].GUID != "c" || releases[2].GUID != "b" {
		t.Fatalf("unexpected size order: %+v", releases)
	}

	now := time.Now()
	dated := []Release{
		{GUID: "missing"},
		{GUID: "old", PublishDate: now.Add(-2 * time.Hour)},
		{GUID: "new", PublishDate: now},
	}
	SortReleases(dated, SortByDate, SortDirAsc)
	if dated[0].GUID != "old" || dated[1].GUID != "new" || dated[2].GUID != "missing" {
		t.Fatalf("unexpected date order: %+v", dated)
	}
}
