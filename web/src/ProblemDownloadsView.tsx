import { useCallback, useEffect, useRef, useState } from 'react';
import { Cover, downloadCoverSeed } from './CoverArt';
import { PaginationBar } from './ListPagination';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { downloadHeading, isProwlarrDownload } from './feedItem';
import { formatTime, messageOf } from './format';
import type { PageSizeOption } from './listPaging';
import type { ProblemDownload } from './types';
import { useServerPagination } from './useServerPagination';

const STATUS_LABELS: Record<ProblemDownload['status'], string> = {
  failed: '失败',
  lost: '丢失',
  cancelled: '已取消'
};

function autoRetryLabel(row: ProblemDownload): string {
  return row.status === 'failed' && row.next_retry_at ? `${formatTime(row.next_retry_at)} 自动重试` : '不再自动重试';
}

export function ProblemDownloadsView({ onTotalChange }: { onTotalChange?: (total: number) => void }) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<number | null>(null);
  const errorToastedRef = useRef(false);
  const load = useCallback(
    async (page: number, pageSize: PageSizeOption) => {
      const result = await api.problemDownloads(page, pageSize);
      onTotalChange?.(result.total);
      return result;
    },
    [onTotalChange]
  );
  const pagination = useServerPagination<ProblemDownload>(load, {
    onError: (err) => {
      if (!errorToastedRef.current) {
        showToast(messageOf(err), 'error');
        errorToastedRef.current = true;
      }
    }
  });
  const { items: rows, loading, reload } = pagination;

  useEffect(() => {
    const timer = window.setInterval(() => void reload(), 30000);
    return () => window.clearInterval(timer);
  }, [reload]);

  async function run(row: ProblemDownload, action: () => Promise<unknown>, done: string) {
    setBusyId(row.item_id);
    try {
      await action();
      showToast(done);
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setBusyId(null);
      void reload();
    }
  }

  return (
    <section className="view">
      <h1 className="sr-only">需要处理</h1>
      {rows.length === 0 ? (
        <p className="empty">{loading ? '正在加载…' : '没有需要处理的下载。失败的任务会先自动重试 3 次。'}</p>
      ) : (
        <>
          <p className="muted view-note">失败的任务会自动重试 3 次；丢失或已取消的任务需手动重新提交。</p>
          <ul className="download-list">
            {rows.map((row) => {
              const heading = downloadHeading({ ...row, url: '' });
              const name = `${heading.name} ${heading.episode}`.trim();
              return (
                <li key={row.item_id} className="download-card download-card--problem">
                  <span className="cover">
                    <Cover seed={downloadCoverSeed(row, isProwlarrDownload(row))} poster={row.poster_url} />
                  </span>
                  <div className="download-card-copy">
                    <h2>
                      <TruncatedText>{name}</TruncatedText>
                    </h2>
                    {row.title && row.title !== name && <TruncatedText className="muted">{row.title}</TruncatedText>}
                    <p className="download-card-reason">
                      <span className="status status-bad">{STATUS_LABELS[row.status] ?? row.status}</span>
                      <span>{row.error || '没有记录原因'}</span>
                    </p>
                    <p className="download-card-stats muted">
                      <span>{autoRetryLabel(row)}</span>
                      <span>发生于 {formatTime(row.occurred_at) || '—'}</span>
                    </p>
                  </div>
                  <div className="horizontal-actions">
                    <button
                      type="button"
                      className="primary"
                      disabled={busyId !== null}
                      onClick={() => void run(row, () => api.downloadFeedItem(row.item_id), '已重新提交下载')}
                    >
                      {busyId === row.item_id ? '处理中…' : '重新提交'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={busyId !== null}
                      title="标为已处理，不再显示也不再重试"
                      onClick={() => void run(row, () => api.batchUpdateFeedItemStatus([row.item_id], 'submitted'), '已忽略')}
                    >
                      忽略
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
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
        </>
      )}
    </section>
  );
}
