import { useCallback, useEffect, useRef, useState } from 'react';
import { PaginationBar } from './ListPagination';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { GLASS_OFFSCREEN_MIN_ITEMS } from './glassConstants';
import type { PageSizeOption } from './listPaging';
import type { ProblemDownload } from './types';
import { useOffscreenGlassSurface } from './useOffscreenGlassSurface';
import { useServerPagination } from './useServerPagination';

const STATUS_LABELS: Record<ProblemDownload['status'], string> = {
  failed: '失败',
  lost: '丢失',
  cancelled: '已取消'
};

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false });
}

function autoRetryLabel(row: ProblemDownload): string {
  return row.status === 'failed' && row.next_retry_at ? `${formatTime(row.next_retry_at)} 自动重试` : '不再自动重试';
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : '请求失败';
}

export function ProblemDownloadsView() {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<number | null>(null);
  const errorToastedRef = useRef(false);
  const load = useCallback((page: number, pageSize: PageSizeOption) => api.problemDownloads(page, pageSize), []);
  const pagination = useServerPagination<ProblemDownload>(load, {
    onError: (err) => {
      if (!errorToastedRef.current) {
        showToast(errorMessage(err), 'error');
        errorToastedRef.current = true;
      }
    }
  });
  const { items: rows, loading, reload } = pagination;
  const tableRef = useRef<HTMLDivElement>(null);
  useOffscreenGlassSurface(tableRef, rows.length >= GLASS_OFFSCREEN_MIN_ITEMS, [rows.length]);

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
      showToast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
      void reload();
    }
  }

  return (
    <section className="view">
      <header className="view-header">
        <h1>下载异常</h1>
        <p>失败的任务会自动重试 3 次；丢失或已取消的任务需手动重新提交。</p>
      </header>
      {loading && rows.length === 0 ? (
        <p className="muted">正在加载…</p>
      ) : (
        <>
          <div ref={tableRef} className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="problem-col-subscription">订阅</th>
                  <th>标题</th>
                  <th className="problem-col-status">状态</th>
                  <th>原因</th>
                  <th className="problem-col-time">发生时间</th>
                  <th className="problem-col-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.item_id}>
                    <td><TruncatedText>{row.subscription_name}</TruncatedText></td>
                    <td><TruncatedText>{row.title || '（无标题）'}</TruncatedText></td>
                    <td>
                      {STATUS_LABELS[row.status] ?? row.status}
                      <div className="muted problem-retry">{autoRetryLabel(row)}</div>
                    </td>
                    <td><TruncatedText className="inline-error">{row.error || '—'}</TruncatedText></td>
                    <td>{formatTime(row.occurred_at)}</td>
                    <td>
                      <div className="problem-actions">
                        <button
                          type="button"
                          className="ghost"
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
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={6} className="empty">没有下载异常</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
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
