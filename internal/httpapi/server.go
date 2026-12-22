package httpapi

import (
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"feed-puller/internal/app"
	"feed-puller/internal/config"
	"feed-puller/internal/downloader"
	"feed-puller/internal/feishu"
	"feed-puller/internal/store"
)

type Server struct {
	runtimeMu sync.RWMutex
	cfg       config.Config
	store     *store.Store
	service   *app.Service
	log       *slog.Logger
	handler   http.Handler
}

func New(cfg config.Config, store *store.Store, service *app.Service, log *slog.Logger) *Server {
	server := &Server{cfg: cfg, store: store, service: service, log: log}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/auth/options", server.handleAuthOptions)
	mux.HandleFunc("/api/auth/login", server.handleLogin)
	mux.HandleFunc("/api/auth/logout", server.handleLogout)
	mux.HandleFunc("/api/auth/me", server.handleMe)
	mux.HandleFunc("/api/auth/feishu/login-url", server.handleFeishuLoginURL)
	mux.HandleFunc("/api/auth/feishu/login", server.handleFeishuLoginRedirect)
	mux.HandleFunc("/api/auth/feishu/start", server.handleFeishuStart)
	mux.HandleFunc("/api/auth/feishu/callback", server.handleFeishuCallback)
	mux.HandleFunc("/api/subscriptions/preview-next-poll", server.requireAuth(server.handleSubscriptionNextPollPreview))
	mux.HandleFunc("/api/subscriptions/reorder", server.requireAuth(server.handleSubscriptionReorder))
	mux.HandleFunc("/api/subscriptions/ids", server.requireAuth(server.handleSubscriptionIDs))
	mux.HandleFunc("/api/subscriptions", server.requireAuth(server.handleSubscriptions))
	mux.HandleFunc("/api/subscriptions/", server.requireAuth(server.handleSubscriptionByID))
	mux.HandleFunc("/api/items/batch-download", server.requireAuth(server.handleItemsBatchDownload))
	mux.HandleFunc("/api/items/batch-status", server.requireAuth(server.handleItemsBatchStatus))
	mux.HandleFunc("/api/items/", server.requireAuth(server.handleItemSubroutes))
	mux.HandleFunc("/api/items", server.requireAuth(server.handleItemsList))
	mux.HandleFunc("/api/downloads/active", server.requireAuth(server.handleActiveDownloads))
	mux.HandleFunc("/api/downloads/completed", server.requireAuth(server.handleCompletedDownloads))
	mux.HandleFunc("/api/downloads/problems", server.requireAuth(server.handleProblemDownloads))
	mux.HandleFunc("/api/downloads/aria2-hook", server.handleAria2Hook)
	mux.HandleFunc("/api/downloads", server.requireAuth(server.handleDownloads))
	mux.HandleFunc("/api/downloads/", server.requireAuth(server.handleDownloadByID))
	mux.HandleFunc("/api/ai-configs/models", server.requireAuth(server.handleAIConfigModels))
	mux.HandleFunc("/api/ai-configs", server.requireAuth(server.handleAIConfigs))
	mux.HandleFunc("/api/ai-configs/", server.requireAuth(server.handleAIConfigByID))
	mux.HandleFunc("/api/settings/proxy", server.requireAuth(server.handleProxySetting))
	mux.HandleFunc("/api/settings/runtime-config", server.requireAuth(server.handleRuntimeServiceConfig))
	mux.HandleFunc("/api/settings/prowlarr", server.requireAuth(server.handleProwlarrSetting))
	mux.HandleFunc("/api/settings/prowlarr/test", server.requireAuth(server.handleProwlarrSettingTest))
	mux.HandleFunc("/api/settings/opensubtitles", server.requireAuth(server.handleOpenSubtitlesSetting))
	mux.HandleFunc("/api/subtitles/search", server.requireAuth(server.handleSubtitlesSearch))
	mux.HandleFunc("/api/subtitles/download", server.requireAuth(server.handleSubtitlesDownload))
	mux.HandleFunc("/api/prowlarr/indexers", server.requireAuth(server.handleProwlarrIndexers))
	mux.HandleFunc("/api/prowlarr/search", server.requireAuth(server.handleProwlarrSearch))
	mux.HandleFunc("/api/prowlarr/search-history", server.requireAuth(server.handleProwlarrSearchHistory))
	mux.HandleFunc("/api/prowlarr/search-history/", server.requireAuth(server.handleProwlarrSearchHistoryByID))
	mux.HandleFunc("/api/prowlarr/download/batch", server.requireAuth(server.handleProwlarrDownloadBatch))
	mux.HandleFunc("/api/prowlarr/submitted-guids", server.requireAuth(server.handleProwlarrSubmittedGuids))
	mux.HandleFunc("/api/prowlarr/download", server.requireAuth(server.handleProwlarrDownload))
	mux.HandleFunc("/api/settings/feishu-binding", server.requireAuth(server.handleFeishuBinding))
	mux.HandleFunc("/api/settings/feishu-bind-url", server.requireAuth(server.handleFeishuBindURL))
	mux.HandleFunc("/api/settings/feishu-notify", server.requireAuth(server.handleFeishuNotifySetting))
	mux.HandleFunc("/api/settings/feishu-notify/test", server.requireAuth(server.handleFeishuNotifyTest))
	mux.HandleFunc("/api/feishu-notify/history", server.requireAuth(server.handleFeishuNotifyHistory))
	mux.HandleFunc("/api/rename-history", server.requireAuth(server.handleRenameHistory))
	mux.HandleFunc("/", server.handleStatic)
	server.handler = server.withOptionalUser(mux)
	return server
}

func (s *Server) runtimeConfig() config.Config {
	s.runtimeMu.RLock()
	defer s.runtimeMu.RUnlock()
	return s.cfg
}

func (s *Server) currentRuntimeServiceConfig() store.RuntimeServiceConfig {
	cfg := s.runtimeConfig()
	return store.RuntimeServiceConfig{
		Aria2RPCURL:     cfg.Aria2RPCURL,
		Aria2RPCSecret:  cfg.Aria2RPCSecret,
		FeishuAppID:     cfg.FeishuAppID,
		FeishuAppSecret: cfg.FeishuAppSecret,
		Aria2HookSecret: cfg.Aria2HookSecret,
	}
}

func (s *Server) replaceRuntimeServiceConfig(runtime store.RuntimeServiceConfig) {
	s.runtimeMu.Lock()
	s.cfg.Aria2RPCURL = runtime.Aria2RPCURL
	s.cfg.Aria2RPCSecret = runtime.Aria2RPCSecret
	s.cfg.FeishuAppID = runtime.FeishuAppID
	s.cfg.FeishuAppSecret = runtime.FeishuAppSecret
	s.cfg.Aria2HookSecret = runtime.Aria2HookSecret
	s.runtimeMu.Unlock()

	s.service.SetAria2Client(downloader.NewAria2Client(runtime.Aria2RPCURL, runtime.Aria2RPCSecret))
	s.service.SetFeishuBot(feishu.NewBotService(feishu.AppConfig{
		AppID:     runtime.FeishuAppID,
		AppSecret: runtime.FeishuAppSecret,
	}))
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		writeError(w, http.StatusNotFound, "接口不存在")
		return
	}
	staticDir := s.cfg.StaticDir
	if _, err := os.Stat(staticDir); err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("feed-puller API 正在运行。请先构建前端或设置 STATIC_DIR。"))
		return
	}
	requestPath := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if requestPath == "." {
		requestPath = "index.html"
	}
	fullPath := filepath.Join(staticDir, requestPath)
	if !strings.HasPrefix(fullPath, filepath.Clean(staticDir)) {
		writeError(w, http.StatusBadRequest, "路径无效")
		return
	}
	if stat, err := os.Stat(fullPath); err != nil || stat.IsDir() {
		http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
		return
	}
	http.ServeFile(w, r, fullPath)
}
