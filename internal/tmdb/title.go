package tmdb

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	bracketGroupRe = regexp.MustCompile(`\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）`)
	bracketCharRe  = regexp.MustCompile(`[\[\]【】()（）]`)
	spacesRe       = regexp.MustCompile(`\s+`)
	yearRe         = regexp.MustCompile(`\b(?:19|20)\d{2}\b`)
	titleSplitRe   = regexp.MustCompile(`[/／|｜]`)
	// 片名之后的季度、集数与画质标记，从第一处起截断
	titleNoiseRe = regexp.MustCompile(`(?i)\bS\d{1,2}(?:\s?E\d{1,4})?\b|\bSeason\s*\d+|\b\d{1,2}(?:st|nd|rd|th)\s+Season\b` +
		`|第\s*[0-9一二三四五六七八九十]+\s*[季期集话話]|最[终終]季|\s-\s*\d{1,4}(?:v\d)?\b` +
		`|\b(?:2160|1080|720|480)[pi]\b|\b4K\b|\b(?:WEB-?DL|WEB-?Rip|Blu-?Ray|BD-?Rip|HDTV|REMUX)\b`)
)

const titleTrimSet = " \t-–—_:：/／|｜"

// ParseTitle 从订阅名或资源标题中提取可用于搜索的片名（按优先级排列）与年份；没有年份时返回 0。
func ParseTitle(raw string) ([]string, int) {
	raw = strings.TrimSpace(raw)
	if !strings.ContainsAny(raw, " \t") {
		// 资源标题常以点或下划线代替空格：Dune.Part.Two.2024.1080p
		raw = strings.NewReplacer(".", " ", "_", " ").Replace(raw)
	}
	// 括号里多为字幕组与画质；但「【我推的孩子】第二季」这类片名本身带括号，因此保留第二种读法
	main, year := cleanTitle(bracketGroupRe.ReplaceAllString(raw, " "))
	full, fullYear := cleanTitle(bracketCharRe.ReplaceAllString(raw, " "))
	if year == 0 {
		year = fullYear
	}

	candidates := []string{main}
	if parts := titleSplitRe.Split(main, -1); len(parts) > 1 {
		candidates = append(candidates, parts...)
	}
	candidates = append(candidates, full)

	titles := make([]string, 0, len(candidates))
	seen := map[string]bool{}
	for _, title := range candidates {
		title = strings.Trim(title, titleTrimSet)
		if title == "" || seen[title] || (len(titles) > 0 && utf8.RuneCountInString(title) < 2) {
			continue
		}
		seen[title] = true
		titles = append(titles, title)
	}
	return titles, year
}

func cleanTitle(s string) (string, int) {
	for {
		loc := titleNoiseRe.FindStringIndex(s)
		if loc == nil {
			break
		}
		if strings.Trim(s[:loc[0]], titleTrimSet) != "" {
			s = s[:loc[0]]
			break
		}
		s = s[loc[1]:]
	}
	year := 0
	matches := yearRe.FindAllStringIndex(s, -1)
	if len(matches) > 0 {
		// 片名可能本身是年份（《1917》《2012》），只认片名之后的最后一个
		last := matches[len(matches)-1]
		value, _ := strconv.Atoi(s[last[0]:last[1]])
		if strings.Trim(s[:last[0]], titleTrimSet) != "" && value <= time.Now().Year()+1 {
			year = value
			s = s[:last[0]]
		}
	}
	return strings.Trim(spacesRe.ReplaceAllString(s, " "), titleTrimSet), year
}
