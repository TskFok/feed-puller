import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { Cover, downloadCoverSeed } from './CoverArt';
import { DownloadProgressBar, downloadedLabel, remainingLabel } from './DownloadProgress';
import { PaginationBar } from './ListPagination';
import { usePullPreview } from './PullPreview';
import { SubscriptionModal } from './SubscriptionModal';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { activeDownloadPercent, downloadHeading, isProwlarrDownload } from './feedItem';
import { formatRelative, formatSpeed, messageOf } from './format';
import { pageOffset, type PageSizeOption } from './listPaging';
import { subscriptionHref } from './route';
import type { ActiveDownload, Subscription } from './types';
import type { DownloadOverview } from './useDownloadOverview';
import type { PullAll } from './usePullAll';
import { useServerPagination } from './useServerPagination';

const QUEUE_SIZE = 4;

function moveListItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list;
  }
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** 首屏主图：正在下载且进度最靠前的任务；都没开始时取第一条 */
function pickLead(rows: ActiveDownload[]): ActiveDownload | undefined {
  let lead = rows[0];
  for (const row of rows) {
    if ((activeDownloadPercent(row) ?? -1) > (activeDownloadPercent(lead) ?? -1)) lead = row;
  }
  return lead;
}

function downloadHref(row: ActiveDownload): string {
  return isProwlarrDownload(row) ? '#active' : subscriptionHref(row.subscription_id);
}

function NowDownloading({ overview }: { overview: DownloadOverview }) {
  const { active, problemTotal } = overview;
  const lead = pickLead(active);
  if (!lead) {
    return problemTotal > 0 ? <ProblemLink count={problemTotal} /> : null;
  }
  const heading = downloadHeading(lead);
  const queue = active.filter((row) => row !== lead).slice(0, QUEUE_SIZE);
  const speed = active.reduce((sum, row) => sum + row.download_speed, 0);

  return (
    <section className="hero" aria-label="正在下载">
      <div className="hero-lead">
        <Cover seed={downloadCoverSeed(lead, isProwlarrDownload(lead))} poster={lead.poster_url} />
        <div className="hero-copy">
          <h2 title={heading.name}>{heading.name}</h2>
          <p>{heading.episode ? `${heading.episode}正在下载` : '正在下载'}</p>
          <DownloadProgressBar row={lead} />
          <p className="hero-stats">
            <span>{downloadedLabel(lead)}</span>
            <span>{formatSpeed(lead.download_speed)}</span>
            <span>{remainingLabel(lead)}</span>
          </p>
        </div>
      </div>
      <div className="hero-queue">
        <h2>
          同时进行
          <span>{formatSpeed(speed)}</span>
        </h2>
        {queue.length === 0 && <p className="muted">没有其他任务</p>}
        {queue.map((row) => {
          const item = downloadHeading(row);
          return (
            <a key={row.id} className="queue-item" href={downloadHref(row)}>
              <span className="cover">
                <Cover seed={downloadCoverSeed(row, isProwlarrDownload(row))} poster={row.poster_url} />
              </span>
              <TruncatedText>{`${item.name} ${item.episode}`.trim()}</TruncatedText>
              <span className="muted">{remainingLabel(row)}</span>
              <DownloadProgressBar row={row} />
            </a>
          );
        })}
        {problemTotal > 0 && <ProblemLink count={problemTotal} />}
      </div>
    </section>
  );
}

function ProblemLink({ count }: { count: number }) {
  return (
    <a className="problem-link" href="#problems">
      <AlertTriangle size={18} aria-hidden="true" />
      {count} 个下载需要处理
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}

function cardPin(sub: Subscription): { text: string; bad?: boolean } | null {
  if (!sub.enabled) return { text: '已停用' };
  if (sub.last_error) return { text: '拉取失败', bad: true };
  const waiting = sub.item_stats?.waiting ?? 0;
  if (waiting > 0) return { text: `${waiting} 集待下载` };
  const problem = sub.item_stats?.problem ?? 0;
  return problem > 0 ? { text: `${problem} 集异常`, bad: true } : null;
}

function cardSubtitle(sub: Subscription): string {
  const total = sub.item_stats?.total ?? 0;
  const count = total > 0 ? `${total} 集` : sub.last_fetched_at ? '暂无剧集' : '尚未拉取';
  if (!sub.enabled || !sub.next_poll_at) return count;
  const due = new Date(sub.next_poll_at).getTime() <= Date.now();
  return `${count}，${due ? '等待拉取' : `${formatRelative(sub.next_poll_at)}拉取`}`;
}

export function LibraryView({
  overview,
  pullAll,
  go
}: {
  overview: DownloadOverview;
  pullAll: PullAll;
  go: (href: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [reorderSaving, setReorderSaving] = useState(false);
  const { showToast } = useToast();
  const loadSubscriptions = useCallback(
    (page: number, pageSize: PageSizeOption) => api.subscriptions(page, pageSize),
    []
  );
  const pagination = useServerPagination<Subscription>(loadSubscriptions, {
    onError: (err) => showToast(messageOf(err), 'error')
  });
  const { items: subscriptions, loading, reload } = pagination;
  const { pullingId, pull, previewModal } = usePullPreview({ onPulled: reload, onGoActive: () => go('#active') });

  const seenRound = useRef(pullAll.round);
  useEffect(() => {
    if (seenRound.current !== pullAll.round) {
      seenRound.current = pullAll.round;
      void reload();
    }
  }, [pullAll.round, reload]);

  async function commitReorder(from: number, to: number) {
    if (from === to) return;
    setReorderSaving(true);
    try {
      const { ids } = await api.subscriptionIds();
      await api.reorderSubscriptions(moveListItem(ids, from, to));
      showToast('订阅顺序已保存');
      await reload();
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setReorderSaving(false);
    }
  }

  const pulling = pullingId !== null || pullAll.progress !== null;
  const canDrag = !reorderSaving && !pulling;
  const offset = pageOffset(pagination.page, pagination.pageSize);

  return (
    <section className="view">
      <NowDownloading overview={overview} />
      <header className="view-header">
        <div>
          <h1>我的订阅</h1>
          {subscriptions.length > 1 && <p className="drag-hint">拖动封面可调整顺序。</p>}
        </div>
        <div className="view-header-actions">
          <button type="button" className="ghost" disabled={pulling || pagination.total === 0} onClick={pullAll.start}>
            <RefreshCw size={18} className={pullAll.progress ? 'icon-spinning' : undefined} aria-hidden="true" />
            {pullAll.progress ? `拉取中 ${pullAll.progress.done}/${pullAll.progress.total}` : '全部拉取'}
          </button>
          <button type="button" className="primary subscription-create-trigger" onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden="true" />
            新增订阅
          </button>
        </div>
      </header>

      {previewModal}
      {creating && (
        <SubscriptionModal
          target={{ mode: 'create' }}
          subscriptions={subscriptions}
          onClose={() => setCreating(false)}
          onSuccess={async () => {
            await reload();
            showToast('订阅已创建，请使用「拉取」或等待定时调度');
          }}
        />
      )}

      {loading && subscriptions.length === 0 ? (
        <p className="muted">正在加载…</p>
      ) : (
        <>
          {subscriptions.length === 0 && <p className="muted">暂无订阅</p>}
          <div className="cover-wall">
            {subscriptions.map((sub, pageIndex) => {
              const index = offset + pageIndex;
              const pin = cardPin(sub);
              const isDropTarget = dragIndex !== null && dragIndex !== index && dragOverIndex === index;
              return (
                <article
                  key={sub.id}
                  className={[
                    'cover-card',
                    sub.enabled ? '' : 'cover-card--disabled',
                    dragIndex === index ? 'cover-card--dragging' : '',
                    isDropTarget ? 'cover-card--drop' : ''
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={sub.name}
                  draggable={canDrag}
                  onDragStart={(event) => {
                    setDragIndex(index);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragOver={(event) => {
                    if (dragIndex === null) return;
                    event.preventDefault();
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragIndex !== null) void commitReorder(dragIndex, index);
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                >
                  <a className="cover-card-link" href={subscriptionHref(sub.id)} draggable={false} aria-label={`查看 ${sub.name}`}>
                    <span className="cover">
                      <Cover seed={sub.id} poster={sub.poster_url} />
                    </span>
                  </a>
                  {pin && <span className={pin.bad ? 'cover-pin cover-pin--bad' : 'cover-pin'}>{pin.text}</span>}
                  <div className="cover-card-meta">
                    <div>
                      <TruncatedText className="cover-card-name">{sub.name}</TruncatedText>
                      <span className="muted">{cardSubtitle(sub)}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`拉取 ${sub.name}`}
                      title="拉取"
                      disabled={pulling}
                      onClick={() => void pull(sub)}
                    >
                      <RefreshCw size={18} className={pullingId === sub.id ? 'icon-spinning' : undefined} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
            <button type="button" className="cover-add" onClick={() => setCreating(true)}>
              <Plus size={28} aria-hidden="true" />
              添加订阅
            </button>
          </div>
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
        </>
      )}
    </section>
  );
}
