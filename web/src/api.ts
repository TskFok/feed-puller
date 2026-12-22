import { DEFAULT_PAGE_SIZE } from './listPaging';
import type {
  ActiveDownload,
  AIConfig,
  AIConfigModelsResult,
  AIConfigTestResult,
  CompletedDownload,
  ProblemDownload,
  RenameDownloadResult,
  DownloadTask,
  FeedItem,
  PaginatedResult,
  PolledFeedItem,
  BatchDownloadResult,
  BatchStatusResult,
  PollSchedulePreviewInput,
  PollSchedulePreviewResult,
  ProwlarrConfig,
  ProwlarrDownloadInput,
  ProwlarrRelease,
  ProwlarrBatchDownloadResult,
  ProwlarrSearchHistory,
  ProwlarrSearchHistoryDetail,
  ProwlarrSearchResult,
  ProwlarrIndexerList,
  ProwlarrSearchType,
  ProwlarrSortBy,
  ProwlarrSortDir,
  ProwlarrSubmittedGuidsResult,
  ProwlarrTestResult,
  OpenSubtitlesConfig,
  SubtitleSearchResult,
  FeishuNotifyConfig,
  FeishuNotifyHistory,
  RenameHistory,
  Subscription,
  User,
  AuthOptions,
  RuntimeServiceConfig
} from './types';
import type { PageSizeOption } from './listPaging';

type RequestOptions = RequestInit & { json?: unknown };

function asArray<T>(data: unknown): T[] {
  return Array.isArray(data) ? data : [];
}

function pageQuery(page: number, pageSize: number) {
  return `page=${page}&page_size=${pageSize}`;
}

function normalizePaginated<T>(data: unknown, page: number, pageSize: number): PaginatedResult<T> {
  if (data == null) {
    return { items: [], total: 0, page, page_size: pageSize };
  }
  if (Array.isArray(data)) {
    return { items: data as T[], total: data.length, page: 1, page_size: pageSize };
  }
  const body = data as PaginatedResult<T>;
  return {
    items: asArray<T>(body.items),
    total: body.total ?? 0,
    page: body.page ?? page,
    page_size: body.page_size ?? pageSize
  };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  let body = options.body;
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.json);
  }
  const response = await fetch(path, {
    ...options,
    body,
    headers,
    credentials: 'include'
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || `请求失败：${response.status}`);
  }
  return data as T;
}

export const api = {
  authOptions: () => request<AuthOptions>('/api/auth/options'),
  me: () => request<User>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<User>('/api/auth/login', { method: 'POST', json: { email, password } }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  subscriptions: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<Subscription>> =>
    normalizePaginated<Subscription>(
      await request<PaginatedResult<Subscription>>(`/api/subscriptions?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  subscription: (id: number) => request<Subscription>(`/api/subscriptions/${id}`),
  subscriptionIds: () => request<{ ids: number[] }>('/api/subscriptions/ids'),
  createSubscription: (payload: Omit<Subscription, 'id'>) =>
    request<Subscription>('/api/subscriptions', { method: 'POST', json: payload }),
  updateSubscription: (id: number, payload: Omit<Subscription, 'id'>) =>
    request<Subscription>(`/api/subscriptions/${id}`, { method: 'PUT', json: payload }),
  deleteSubscription: (id: number) => request<{ ok: boolean }>(`/api/subscriptions/${id}`, { method: 'DELETE' }),
  reorderSubscriptions: (subscriptionIds: number[]) =>
    request<{ ok: boolean }>('/api/subscriptions/reorder', { method: 'PUT', json: { subscription_ids: subscriptionIds } }),
  refreshSubscription: (id: number) =>
    request<{ items: PolledFeedItem[] }>(`/api/subscriptions/${id}/refresh`, { method: 'POST' }),
  previewNextPoll: (payload: PollSchedulePreviewInput) =>
    request<PollSchedulePreviewResult>('/api/subscriptions/preview-next-poll', { method: 'POST', json: payload }),
  downloadFeedItem: (id: number) => request<FeedItem>(`/api/items/${id}/download`, { method: 'POST' }),
  batchDownloadFeedItems: (itemIds: number[]) =>
    request<BatchDownloadResult>('/api/items/batch-download', { method: 'POST', json: { item_ids: itemIds } }),
  batchUpdateFeedItemStatus: (itemIds: number[], downloadStatus: 'pending' | 'submitted') =>
    request<BatchStatusResult>('/api/items/batch-status', {
      method: 'POST',
      json: { item_ids: itemIds, download_status: downloadStatus }
    }),
  items: async (subscriptionId?: number, page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE) => {
    const base = subscriptionId ? `/api/items?subscription_id=${subscriptionId}&` : '/api/items?';
    return normalizePaginated<FeedItem>(
      await request<PaginatedResult<FeedItem>>(`${base}${pageQuery(page, pageSize)}`),
      page,
      pageSize
    );
  },
  downloads: async () => asArray<DownloadTask>(await request<DownloadTask[]>('/api/downloads')),
  activeDownloads: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<ActiveDownload>> =>
    normalizePaginated<ActiveDownload>(
      await request<PaginatedResult<ActiveDownload>>(`/api/downloads/active?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  completedDownloads: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<CompletedDownload>> =>
    normalizePaginated<CompletedDownload>(
      await request<PaginatedResult<CompletedDownload>>(`/api/downloads/completed?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  problemDownloads: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<ProblemDownload>> =>
    normalizePaginated<ProblemDownload>(
      await request<PaginatedResult<ProblemDownload>>(`/api/downloads/problems?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  retryCompletedDownloadRename: (taskId: number, filePath?: string) =>
    request<RenameDownloadResult>(`/api/downloads/${taskId}/rename`, {
      method: 'POST',
      ...(filePath ? { json: { file_path: filePath } } : {})
    }),
  proxy: () => request<{ proxy_url: string }>('/api/settings/proxy'),
  saveProxy: (proxy_url: string) =>
    request<{ proxy_url: string }>('/api/settings/proxy', { method: 'PUT', json: { proxy_url } }),
  runtimeServiceConfig: () => request<RuntimeServiceConfig>('/api/settings/runtime-config'),
  saveRuntimeServiceConfig: (payload: RuntimeServiceConfig) =>
    request<RuntimeServiceConfig>('/api/settings/runtime-config', { method: 'PUT', json: payload }),
  feishuBinding: () => request<{ bound: boolean; feishu_name?: string; feishu_open_id?: string }>('/api/settings/feishu-binding'),
  getFeishuLoginUrl: () => request<{ url: string; goto: string }>('/api/auth/feishu/login-url'),
  getFeishuBindUrl: () => request<{ url: string; goto?: string }>('/api/settings/feishu-bind-url'),
  unbindFeishu: () => request<{ ok: boolean }>('/api/settings/feishu-binding', { method: 'DELETE' }),
  feishuNotifyConfig: () => request<FeishuNotifyConfig>('/api/settings/feishu-notify'),
  saveFeishuNotifyConfig: (payload: Omit<FeishuNotifyConfig, 'configured'>) =>
    request<FeishuNotifyConfig>('/api/settings/feishu-notify', { method: 'PUT', json: payload }),
  testFeishuNotify: () => request<{ message: string }>('/api/settings/feishu-notify/test', { method: 'POST' }),
  feishuNotifyHistory: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<FeishuNotifyHistory>> =>
    normalizePaginated<FeishuNotifyHistory>(
      await request<PaginatedResult<FeishuNotifyHistory>>(`/api/feishu-notify/history?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  renameHistory: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<RenameHistory>> =>
    normalizePaginated<RenameHistory>(
      await request<PaginatedResult<RenameHistory>>(`/api/rename-history?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  aiConfigs: async (page = 1, pageSize: PageSizeOption = DEFAULT_PAGE_SIZE): Promise<PaginatedResult<AIConfig>> =>
    normalizePaginated<AIConfig>(
      await request<PaginatedResult<AIConfig>>(`/api/ai-configs?${pageQuery(page, pageSize)}`),
      page,
      pageSize
    ),
  createAIConfig: (payload: Omit<AIConfig, 'id' | 'created_at' | 'updated_at'>) =>
    request<AIConfig>('/api/ai-configs', { method: 'POST', json: payload }),
  updateAIConfig: (id: number, payload: Omit<AIConfig, 'id' | 'created_at' | 'updated_at'>) =>
    request<AIConfig>(`/api/ai-configs/${id}`, { method: 'PUT', json: payload }),
  deleteAIConfig: (id: number) => request<{ ok: boolean }>(`/api/ai-configs/${id}`, { method: 'DELETE' }),
  testAIConfig: (id: number) => request<AIConfigTestResult>(`/api/ai-configs/${id}/test`, { method: 'POST' }),
  fetchAIConfigModels: (payload: Pick<AIConfig, 'url' | 'api_key'>) =>
    request<AIConfigModelsResult>('/api/ai-configs/models', { method: 'POST', json: payload }),
  fetchAIConfigModelsById: (id: number) =>
    request<AIConfigModelsResult>(`/api/ai-configs/${id}/models`, { method: 'POST' }),
  prowlarrConfig: () => request<ProwlarrConfig>('/api/settings/prowlarr'),
  saveProwlarrConfig: (payload: Pick<ProwlarrConfig, 'url' | 'api_key' | 'download_dir' | 'tv_download_dir' | 'movie_rename_enabled' | 'tmdb_api_key' | 'indexer_ids'>) =>
    request<ProwlarrConfig>('/api/settings/prowlarr', { method: 'PUT', json: payload }),
  testProwlarr: (payload?: Pick<ProwlarrConfig, 'url' | 'api_key'>) =>
    request<ProwlarrTestResult>('/api/settings/prowlarr/test', { method: 'POST', json: payload ?? {} }),
  prowlarrIndexers: () => request<ProwlarrIndexerList>('/api/prowlarr/indexers'),
  searchProwlarr: (
    query: string,
    options: {
      type?: ProwlarrSearchType;
      sort?: ProwlarrSortBy;
      order?: ProwlarrSortDir;
      indexerIds?: number[];
      limit?: number;
      offset?: number;
    } = {}
  ) => {
    const params = new URLSearchParams({ query });
    if (options.type) params.set('type', options.type);
    if (options.sort) params.set('sort', options.sort);
    if (options.order) params.set('order', options.order);
    if (options.limit != null) params.set('limit', String(options.limit));
    if (options.offset != null) params.set('offset', String(options.offset));
    if (options.indexerIds !== undefined) {
      if (options.indexerIds.length === 0) {
        params.append('indexer_ids', '');
      }
      for (const id of options.indexerIds) {
        params.append('indexer_ids', String(id));
      }
    }
    return request<ProwlarrSearchResult>(`/api/prowlarr/search?${params.toString()}`);
  },
  downloadProwlarrRelease: (payload: ProwlarrDownloadInput) =>
    request<FeedItem>('/api/prowlarr/download', { method: 'POST', json: payload }),
  batchDownloadProwlarrReleases: (releases: ProwlarrDownloadInput[]) =>
    request<ProwlarrBatchDownloadResult>('/api/prowlarr/download/batch', { method: 'POST', json: { releases } }),
  prowlarrSubmittedGuids: (guids: string[]) =>
    request<ProwlarrSubmittedGuidsResult>('/api/prowlarr/submitted-guids', { method: 'POST', json: { guids } }),
  prowlarrSearchHistory: (limit = 20) =>
    request<{ items: ProwlarrSearchHistory[] }>(`/api/prowlarr/search-history?limit=${limit}`),
  getProwlarrSearchHistory: (id: number) =>
    request<ProwlarrSearchHistoryDetail>(`/api/prowlarr/search-history/${id}`),
  deleteProwlarrSearchHistory: (id: number) =>
    request<{ ok: boolean }>(`/api/prowlarr/search-history/${id}`, { method: 'DELETE' }),
  clearProwlarrSearchHistory: () =>
    request<{ ok: boolean }>('/api/prowlarr/search-history', { method: 'DELETE' }),
  openSubtitlesConfig: () => request<OpenSubtitlesConfig>('/api/settings/opensubtitles'),
  saveOpenSubtitlesConfig: (payload: Pick<OpenSubtitlesConfig, 'username' | 'password' | 'api_key' | 'download_dir'>) =>
    request<OpenSubtitlesConfig>('/api/settings/opensubtitles', { method: 'PUT', json: payload }),
  searchSubtitles: async (query: string, languages: string, page = 1) => {
    const params = new URLSearchParams({ query, languages, page: String(page) });
    const data = await request<Partial<SubtitleSearchResult>>(`/api/subtitles/search?${params.toString()}`);
    return {
      items: Array.isArray(data.items) ? data.items : [],
      page: data.page ?? page,
      total_pages: data.total_pages ?? 0,
      total_count: data.total_count ?? 0
    };
  },
  downloadSubtitle: (payload: { file_id: number; file_name: string }) =>
    request<{ path: string; file_name: string }>('/api/subtitles/download', { method: 'POST', json: payload })
};
