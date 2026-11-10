package prowlarr

import (
	"sort"
	"strings"
	"time"
)

type SortBy string

const (
	SortBySeeders  SortBy = "seeders"
	SortBySize     SortBy = "size"
	SortByDate     SortBy = "date"
	SortByLeechers SortBy = "leechers"
)

type SortDir string

const (
	SortDirAsc  SortDir = "asc"
	SortDirDesc SortDir = "desc"
)

func NormalizeSortBy(raw string) SortBy {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case string(SortBySize):
		return SortBySize
	case string(SortByDate):
		return SortByDate
	case string(SortByLeechers):
		return SortByLeechers
	default:
		return SortBySeeders
	}
}

func NormalizeSortDir(raw string) SortDir {
	if strings.EqualFold(strings.TrimSpace(raw), string(SortDirAsc)) {
		return SortDirAsc
	}
	return SortDirDesc
}

func SortReleases(releases []Release, sortBy SortBy, sortDir SortDir) {
	desc := sortDir != SortDirAsc
	sort.SliceStable(releases, func(i, j int) bool {
		return releaseBefore(releases[i], releases[j], sortBy, desc)
	})
}

func releaseBefore(left, right Release, sortBy SortBy, desc bool) bool {
	switch sortBy {
	case SortBySize:
		return orderedInt64(left.Size, right.Size, desc)
	case SortByLeechers:
		return orderedInt(left.Leechers, right.Leechers, desc)
	case SortByDate:
		return orderedTime(releaseTime(left), releaseTime(right), desc)
	default:
		if left.Seeders != right.Seeders {
			return orderedInt(left.Seeders, right.Seeders, desc)
		}
		return orderedInt64(left.Size, right.Size, desc)
	}
}

func orderedInt(left, right int, desc bool) bool {
	if left == right {
		return false
	}
	if desc {
		return left > right
	}
	return left < right
}

func orderedInt64(left, right int64, desc bool) bool {
	if left == right {
		return false
	}
	if desc {
		return left > right
	}
	return left < right
}

func orderedTime(left, right time.Time, desc bool) bool {
	leftZero, rightZero := left.IsZero(), right.IsZero()
	if leftZero || rightZero {
		if leftZero && rightZero {
			return false
		}
		return rightZero
	}
	if desc {
		return left.After(right)
	}
	return left.Before(right)
}

func releaseTime(release Release) time.Time {
	if release.PublishDate.IsZero() {
		return time.Time{}
	}
	return release.PublishDate
}
