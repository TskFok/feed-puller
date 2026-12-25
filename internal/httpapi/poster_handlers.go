package httpapi

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"feed-puller/internal/app"
	"feed-puller/internal/store"
)

func (s *Server) handleSubscriptionPoster(w http.ResponseWriter, r *http.Request, id int64) {
	s.writePoster(w, r, id, s.service.SubscriptionPoster)
}

func (s *Server) handleItemPoster(w http.ResponseWriter, r *http.Request, id int64) {
	s.writePoster(w, r, id, s.service.ItemPoster)
}

func (s *Server) writePoster(w http.ResponseWriter, r *http.Request, id int64, load func(context.Context, int64) (store.Poster, error)) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	poster, err := load(r.Context(), id)
	if err != nil {
		w.Header().Set("Cache-Control", "no-store")
		if errors.Is(err, app.ErrPosterNotFound) || errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, app.ErrPosterNotFound.Error())
			return
		}
		writeError(w, http.StatusBadGateway, "获取海报失败")
		return
	}
	// 地址中的 v 随查询条件变化，图片本身可长期缓存
	w.Header().Set("Cache-Control", "private, max-age=2592000, immutable")
	w.Header().Set("Content-Type", poster.ContentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(poster.Image)
}
