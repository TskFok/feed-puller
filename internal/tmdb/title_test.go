package tmdb

import (
	"slices"
	"testing"
)

func TestParseTitle(t *testing.T) {
	t.Parallel()
	cases := []struct {
		raw    string
		titles []string
		year   int
	}{
		{"葬送的芙莉莲", []string{"葬送的芙莉莲"}, 0},
		{"药屋少女的呢喃 第二季", []string{"药屋少女的呢喃"}, 0},
		{"进击的巨人 最终季", []string{"进击的巨人"}, 0},
		{"【我推的孩子】 第三季", []string{"我推的孩子"}, 0},
		{"[ANi] 芙莉莲 - 05 [1080P]", []string{"芙莉莲", "ANi 芙莉莲"}, 0},
		{"葬送的芙莉莲 / Sousou no Frieren S2", []string{"葬送的芙莉莲 / Sousou no Frieren", "葬送的芙莉莲", "Sousou no Frieren"}, 0},
		{"沙丘 (2021)", []string{"沙丘"}, 2021},
		{"Dune.Part.Two.2024.2160p.WEB-DL.x265", []string{"Dune Part Two"}, 2024},
		{"The.Bear.S03E01.1080p.WEB.h264", []string{"The Bear"}, 0},
		{"Blade Runner 2049 2017 1080p BluRay", []string{"Blade Runner 2049"}, 2017},
		{"Blade Runner 2049", []string{"Blade Runner 2049"}, 0},
		{"1917.2019.1080p.BluRay", []string{"1917"}, 2019},
		{"1917", []string{"1917"}, 0},
		{"", []string{}, 0},
	}
	for _, tc := range cases {
		titles, year := ParseTitle(tc.raw)
		if !slices.Equal(titles, tc.titles) || year != tc.year {
			t.Errorf("ParseTitle(%q) = %q, %d；want %q, %d", tc.raw, titles, year, tc.titles, tc.year)
		}
	}
}
