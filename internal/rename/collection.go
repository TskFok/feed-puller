package rename

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// MaxCollectionVideos 限制单个合集的视频数量，超出时不自动处理。
const MaxCollectionVideos = 200

var subtitleExtensions = map[string]struct{}{
	".ass": {}, ".ssa": {}, ".srt": {}, ".vtt": {}, ".sub": {}, ".idx": {}, ".sup": {},
}

var (
	extraDirPattern      = regexp.MustCompile(`(?i)^(?:sps?|specials?|extras?|bonus|menus?|nc|ncop.*|nced.*|ovas?|oads?|pvs?|cms?|trailers?|previews?|samples?)$|特典`)
	extraFilePattern     = regexp.MustCompile(`(?i)(?:^|[^a-z0-9])(?:NCOP|NCED|SP|OVA|OAD|PV|CM|Menu)(?:\d{1,3}[a-z]?)?(?:[^a-z0-9]|$)|(?:^|[^a-z0-9])S00E\d+|特典`)
	regularSeasonPattern = regexp.MustCompile(`(?i)(?:^|[^a-z0-9])S0*[1-9]\d*E\d+`)
)

// CollectionVideo 是合集中的一个视频；Origin 为首次重命名前的路径，未改过名时与 Path 相同。
type CollectionVideo struct {
	Path   string
	Origin string
}

// CollectionEpisode 是视频及其最终集数，Episode 为 0 表示特典，保留原名。
type CollectionEpisode struct {
	CollectionVideo
	Episode int
}

// CollectionMove 是一次待执行的改名。
type CollectionMove struct {
	From     string
	To       string
	Subtitle bool
}

// CollectionRoot 返回任务在下载目录中的顶层目录；文件直接位于下载目录时 ok 为 false。
// 下载目录由多个任务共用，因此绝不会返回下载目录本身。
func CollectionRoot(downloadDir, filePath string) (root string, ok bool) {
	downloadDir, filePath = strings.TrimSpace(downloadDir), strings.TrimSpace(filePath)
	if downloadDir == "" || filePath == "" {
		return "", false
	}
	downloadDir = filepath.Clean(downloadDir)
	rel, err := filepath.Rel(downloadDir, filepath.Clean(filePath))
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", false
	}
	first, _, _ := strings.Cut(rel, string(filepath.Separator))
	root = filepath.Join(downloadDir, first)
	info, err := os.Stat(root)
	return root, err == nil && info.IsDir()
}

// ScanCollection 列出目录中的全部视频与字幕，按路径排序，跳过隐藏文件。
func ScanCollection(root string) (videos, subtitles []string, err error) {
	err = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if path != root && strings.HasPrefix(entry.Name(), ".") {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		ext := strings.ToLower(filepath.Ext(path))
		if _, ok := mediaExtensions[ext]; ok {
			videos = append(videos, path)
		} else if _, ok := subtitleExtensions[ext]; ok {
			subtitles = append(subtitles, path)
		}
		return nil
	})
	if err != nil {
		return nil, nil, fmt.Errorf("读取合集目录失败: %w", err)
	}
	return videos, subtitles, nil
}

// SplitExtras 按目录名与文件名分出 NCOP、SP 等特典。
// 若所有视频都带有特典标记（例如番剧名本身含 SP），标记没有区分意义，全部按正片返回。
func SplitExtras(root string, videos []CollectionVideo) (episodes, extras []CollectionVideo) {
	for _, video := range videos {
		if isExtra(root, video.Origin) {
			extras = append(extras, video)
		} else {
			episodes = append(episodes, video)
		}
	}
	if len(episodes) == 0 {
		return extras, nil
	}
	return episodes, extras
}

func isExtra(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		rel = filepath.Base(path)
	}
	parts := strings.Split(rel, string(filepath.Separator))
	for _, dir := range parts[:len(parts)-1] {
		if extraDirPattern.MatchString(dir) {
			return true
		}
	}
	stem := fileStem(parts[len(parts)-1])
	return extraFilePattern.MatchString(stem) && !regularSeasonPattern.MatchString(stem)
}

// PlanCollection 生成整批改名计划，返回顺序可直接执行。
// 集数重复或目标已被占用时返回错误，此时不应改动任何文件。
func PlanCollection(animeName string, season int, videos []CollectionEpisode, subtitles []string) ([]CollectionMove, error) {
	if SanitizeFilenamePart(animeName) == "" {
		return nil, fmt.Errorf("无法确定番剧名")
	}
	seen := make(map[int]string)
	targets := make(map[string]string)
	var moves []CollectionMove
	for _, video := range videos {
		if video.Episode < 1 {
			continue
		}
		if other, dup := seen[video.Episode]; dup {
			return nil, fmt.Errorf("第 %d 集对应多个文件：%s、%s，可能包含多季或多个版本", video.Episode, filepath.Base(other), filepath.Base(video.Path))
		}
		seen[video.Episode] = video.Path
		target := BuildScrapeTargetPath(video.Path, animeName, season, video.Episode)
		targets[video.Path] = target
		moves = append(moves, CollectionMove{From: video.Path, To: target})
	}
	if len(seen) == 0 {
		return nil, fmt.Errorf("未能识别到任何正片集数")
	}
	for _, subtitle := range subtitles {
		video, suffix, ok := matchSubtitle(subtitle, videos)
		if !ok {
			continue
		}
		target, ok := targets[video.Path]
		if !ok {
			continue // 特典的字幕随特典保留原名
		}
		moves = append(moves, CollectionMove{
			From:     subtitle,
			To:       filepath.Join(filepath.Dir(subtitle), fileStem(target)+suffix),
			Subtitle: true,
		})
	}
	return orderMoves(moves)
}

// matchSubtitle 按主文件名匹配字幕所属的视频，suffix 保留语言标记，如 .sc.ass。
// 取最长匹配；一样长时优先同目录，仍不唯一则不匹配。
func matchSubtitle(subtitle string, videos []CollectionEpisode) (match CollectionEpisode, suffix string, ok bool) {
	name := filepath.Base(subtitle)
	best := -1
	for _, video := range videos {
		score := -1
		rest := ""
		for _, stem := range []string{fileStem(video.Path), fileStem(video.Origin)} {
			after, found := strings.CutPrefix(name, stem)
			if !found || !strings.HasPrefix(after, ".") || len(stem)*2 <= score {
				continue
			}
			score, rest = len(stem)*2, after
		}
		if score < 0 {
			continue
		}
		if filepath.Dir(subtitle) == filepath.Dir(video.Path) {
			score++
		}
		switch {
		case score > best:
			best, match, suffix, ok = score, video, rest, true
		case score == best:
			ok = false
		}
	}
	return match, suffix, ok
}

// orderMoves 去掉无需改名的项、检查冲突，并保证目标被批内其他文件占用时，先移走占用者。
func orderMoves(moves []CollectionMove) ([]CollectionMove, error) {
	sources := make(map[string]bool)
	claimed := make(map[string]string)
	var pending []CollectionMove
	for _, move := range moves {
		if other, dup := claimed[move.To]; dup {
			return nil, fmt.Errorf("%s 与 %s 的目标文件名相同: %s", filepath.Base(other), filepath.Base(move.From), move.To)
		}
		claimed[move.To] = move.From
		if move.From == move.To {
			continue
		}
		sources[move.From] = true
		pending = append(pending, move)
	}
	for _, move := range pending {
		if _, err := os.Lstat(move.To); err == nil && !sources[move.To] {
			return nil, fmt.Errorf("目标文件已存在: %s", move.To)
		}
	}
	sort.SliceStable(pending, func(i, j int) bool { return pending[i].From < pending[j].From })
	ordered := make([]CollectionMove, 0, len(pending))
	for len(pending) > 0 {
		var blocked []CollectionMove
		for _, move := range pending {
			if sources[move.To] {
				blocked = append(blocked, move)
				continue
			}
			delete(sources, move.From)
			ordered = append(ordered, move)
		}
		if len(blocked) == len(pending) {
			return nil, fmt.Errorf("文件之间需要互换名称，无法自动处理: %s", filepath.Base(blocked[0].From))
		}
		pending = blocked
	}
	return ordered, nil
}

func fileStem(path string) string {
	base := filepath.Base(path)
	return strings.TrimSuffix(base, filepath.Ext(base))
}
