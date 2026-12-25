import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, Copy, Download, RefreshCw, SquarePen, Trash2 } from 'lucide-react';
import { Cover } from './CoverArt';
import { DeleteSubscriptionConfirmModal } from './DeleteSubscriptionModal';
import { DownloadProgressBar, remainingLabel } from './DownloadProgress';
import { PaginationBar } from './ListPagination';
import { usePullPreview } from './PullPreview';
import {
  RSS_PARSER_OPTIONS,
  SubscriptionModal,
  formatLastFetchedLabel,
  formatNextPollLabel,
  subscriptionToDraft
} from './SubscriptionModal';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { canDownloadFeedItem, feedItemDownloadButtonLabel, feedItemStatusLabel, parseEpisode } from './feedItem';
import { formatTime, messageOf } from './format';
import type { PageSizeOption } from './listPaging';
import { subscriptionHref } from './route';
import { describeSchedule } from './schedule';
import type { ActiveDownload, FeedItem, Subscription } from './types';
import { useServerPagination } from './useServerPagination';

function keywordSummary(value: string, empty: string): string {
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines.join('、') : empty;
}

function renameSummary(sub: Subscription): string {
  if (!sub.ai_rename_enabled) return '关闭';
  const offset = sub.ai_rename_episode_offset;
  return `第 ${sub.ai_rename_season} 季${offset ? `，集数偏移 ${offset}` : ''}`;
}

function SubscriptionConfig({ sub }: { sub: Subscription }) {
  const parser = RSS_PARSER_OPTIONS.find((option) => option.value === sub.rss_parser)?.label ?? sub.rss_parser;
  const rows: [string, string][] = [
    ['计划', describeSchedule(sub)],
    ['订阅地址', sub.feed_url],
    ['解析器', parser],
    ['保存到', sub.download_dir],
    ['只要', keywordSummary(sub.include_keywords, '不过滤')],
    ['排除', keywordSummary(sub.exclude_keywords, '无')],
    ['AI 重命名', renameSummary(sub)],
    ['代理', sub.use_proxy ? '使用' : '不使用']
  ];
  return (
    <dl className="detail-config">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EpisodeCard({
  item,
  download,
  busy,
  disabled,
  onDownload
}: {
  item: FeedItem;
  download?: ActiveDownload;
  busy: boolean;
  disabled: boolean;
  onDownload: () => void;
}) {
  const episode = parseEpisode(item.title);
  const title = item.title || item.link || '（无标题）';
  const action = feedItemDownloadButtonLabel(item.download_status);
  const problem = ['failed', 'lost', 'cancelled'].includes(item.download_status);
  return (
    <li className="episode-card">
      <b className={episode == null ? 'episode-number episode-number--none' : 'episode-number'} aria-hidden="true">
        {episode == null ? '—' : String(episode).padStart(2, '0')}
      </b>
      <div className="episode-copy">
        <TruncatedText>{title}</TruncatedText>
        {download ? (
          <>
            <span className="muted">{remainingLabel(download)}</span>
            <DownloadProgressBar row={download} />
          </>
        ) : (
          <span className={problem ? 'inline-error' : 'muted'}>
            {feedItemStatusLabel(item)}
            <span className="muted"> · {formatTime(item.published_at) || formatTime(item.created_at)}</span>
          </span>
        )}
      </div>
      {!download && canDownloadFeedItem(item) && (
        <button
          type="button"
          className="icon-button"
          aria-label={`${action} ${title}`}
          title={action}
          disabled={disabled}
          onClick={onDownload}
        >
          {busy || action !== '下载' ? (
            <RefreshCw size={18} className={busy ? 'icon-spinning' : undefined} aria-hidden="true" />
          ) : (
            <Download size={18} aria-hidden="true" />
          )}
        </button>
      )}
    </li>
  );
}

type Dialog = 'edit' | 'copy' | 'delete';

export function SubscriptionDetailView({
  id,
  activeDownloads,
  go
}: {
  id: number;
  activeDownloads: ActiveDownload[];
  go: (href: string) => void;
}) {
  const { showToast } = useToast();
  const [sub, setSub] = useState<Subscription | null>(null);
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const loadSubscription = useCallback(async () => {
    try {
      setSub(await api.subscription(id));
      setLoadError('');
    } catch (err) {
      setLoadError(messageOf(err));
    }
  }, [id]);
  useEffect(() => {
    void loadSubscription();
  }, [loadSubscription]);

  const loadItems = useCallback((page: number, pageSize: PageSizeOption) => api.items(id, page, pageSize), [id]);
  const pagination = useServerPagination<FeedItem>(loadItems, {
    onError: (err) => showToast(messageOf(err), 'error')
  });
  const { items, setItems, loading, reload: reloadItems } = pagination;

  const refreshAll = useCallback(async () => {
    await Promise.all([loadSubscription(), reloadItems()]);
  }, [loadSubscription, reloadItems]);
  const { pullingId, pull, previewModal } = usePullPreview({ onPulled: refreshAll, onGoActive: () => go('#active') });

  const back = (
    <a className="back-link" href="#subscriptions">
      <ChevronLeft size={18} aria-hidden="true" />
      片库
    </a>
  );

  if (!sub) {
    return (
      <section className="view">
        {back}
        {loadError ? <p role="alert">{loadError}</p> : <p className="muted">正在加载…</p>}
      </section>
    );
  }

  async function toggleEnabled(current: Subscription) {
    setSaving(true);
    try {
      const saved = await api.updateSubscription(current.id, { ...subscriptionToDraft(current), enabled: !current.enabled });
      setSub(saved);
      showToast(saved.enabled ? '订阅已启用' : '订阅已停用');
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setSaving(true);
    try {
      await api.deleteSubscription(id);
      showToast('订阅已删除');
      go('#subscriptions');
    } catch (err) {
      showToast(messageOf(err), 'error');
      setSaving(false);
    }
  }

  async function downloadItem(item: FeedItem) {
    setDownloadingId(item.id);
    try {
      const updated = await api.downloadFeedItem(item.id);
      setItems((rows) => rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
      showToast('已提交下载', 'success', { action: { label: '查看进度', onClick: () => go('#active') } });
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setDownloadingId(null);
    }
  }

  const busy = saving || pullingId !== null;
  const downloadsByItem = new Map(activeDownloads.map((row) => [row.item_id, row]));

  return (
    <section className="view">
      {back}
      {previewModal}
      {(dialog === 'edit' || dialog === 'copy') && (
        <SubscriptionModal
          target={dialog === 'edit' ? { mode: 'edit', subscriptionId: sub.id } : { mode: 'create', copyFromId: sub.id }}
          subscriptions={[sub]}
          onClose={() => setDialog(null)}
          onSuccess={async (saved) => {
            if (dialog === 'copy') {
              showToast('订阅已创建，请使用「拉取」或等待定时调度');
              go(subscriptionHref(saved.id));
              return;
            }
            await loadSubscription();
            showToast('订阅已更新');
          }}
        />
      )}
      {dialog === 'delete' && (
        <DeleteSubscriptionConfirmModal
          subscription={sub}
          saving={saving}
          onClose={() => {
            if (!saving) setDialog(null);
          }}
          onConfirm={() => void confirmDelete()}
        />
      )}
      <div className="detail">
        <aside className="detail-side">
          <span className={sub.enabled ? 'cover' : 'cover cover--disabled'}>
            <Cover seed={sub.id} poster={sub.poster_url} />
          </span>
          <SubscriptionConfig sub={sub} />
        </aside>
        <div className="detail-main">
          <h1>{sub.name}</h1>
          <p className="detail-schedule">
            <span>
              下次拉取 <strong>{formatNextPollLabel(sub)}</strong>
            </span>
            <span>
              上次拉取 <strong>{formatLastFetchedLabel(sub.last_fetched_at)}</strong>
            </span>
          </p>
          {sub.last_error && <p className="inline-error">上次拉取失败：{sub.last_error}</p>}
          <div className="horizontal-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void pull(sub)}>
              <RefreshCw size={16} className={pullingId === sub.id ? 'icon-spinning' : undefined} aria-hidden="true" />
              立即拉取
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setDialog('edit')}>
              <SquarePen size={16} aria-hidden="true" />
              编辑
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setDialog('copy')}>
              <Copy size={16} aria-hidden="true" />
              复制
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={() => void toggleEnabled(sub)}>
              {sub.enabled ? '停用' : '启用'}
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => setDialog('delete')}>
              <Trash2 size={16} aria-hidden="true" />
              删除
            </button>
          </div>
          <h2>剧集</h2>
          {items.length === 0 ? (
            <p className="muted">{loading ? '正在加载…' : '还没有剧集，点「立即拉取」获取最新条目。'}</p>
          ) : (
            <ul className="episode-grid">
              {items.map((item) => (
                <EpisodeCard
                  key={item.id}
                  item={item}
                  download={downloadsByItem.get(item.id)}
                  busy={downloadingId === item.id}
                  disabled={downloadingId !== null}
                  onDownload={() => void downloadItem(item)}
                />
              ))}
            </ul>
          )}
          {(pagination.totalPages > 1 || pagination.page > 1) && (
            <PaginationBar
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalPages={pagination.totalPages}
              totalItems={pagination.total}
              rangeStart={pagination.rangeStart}
              rangeEnd={pagination.rangeEnd}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          )}
        </div>
      </div>
    </section>
  );
}
