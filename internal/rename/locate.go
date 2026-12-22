package rename

import (
	"fmt"
	"io/fs"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	maxMediaFileDepth = 3
	maxMediaFiles     = 200
)

var mediaExtensions = map[string]struct{}{
	".mp4": {}, ".mkv": {}, ".avi": {}, ".wmv": {}, ".flv": {},
	".mov": {}, ".m4v": {}, ".ts": {}, ".webm": {},
}

// MediaFile 表示下载目录中的一个媒体文件。
type MediaFile struct {
	Path       string    `json:"path"`
	Name       string    `json:"name"`
	Size       int64     `json:"size"`
	ModifiedAt time.Time `json:"modified_at"`
}

// ListMediaFiles 列出目录及浅层子目录中的媒体文件，最近修改的在前（跳过 [METADATA] 与隐藏文件）。
func ListMediaFiles(dir string) ([]MediaFile, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return nil, fmt.Errorf("下载目录为空")
	}
	dir = filepath.Clean(dir)
	files := make([]MediaFile, 0)
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			if path == dir {
				return err
			}
			// 无权限的子目录不影响其余文件。
			return nil
		}
		if path == dir {
			return nil
		}
		name := entry.Name()
		if entry.IsDir() {
			rel, relErr := filepath.Rel(dir, path)
			if relErr != nil || strings.HasPrefix(name, ".") || strings.Count(rel, string(filepath.Separator))+1 >= maxMediaFileDepth {
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() || strings.HasPrefix(name, ".") || strings.HasPrefix(name, "[METADATA]") {
			return nil
		}
		if _, ok := mediaExtensions[strings.ToLower(filepath.Ext(name))]; !ok {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return nil
		}
		files = append(files, MediaFile{Path: path, Name: name, Size: info.Size(), ModifiedAt: info.ModTime().UTC()})
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("读取下载目录失败: %w", err)
	}
	sort.Slice(files, func(i, j int) bool { return files[i].ModifiedAt.After(files[j].ModifiedAt) })
	if len(files) > maxMediaFiles {
		files = files[:maxMediaFiles]
	}
	return files, nil
}
