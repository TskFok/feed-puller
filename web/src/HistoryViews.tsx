import { useCallback, useEffect, useRef } from 'react';
import { PaginationBar } from './ListPagination';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { formatTime, messageOf } from './format';
import type { PageSizeOption } from './listPaging';
import type { FeishuNotifyHistory, PaginatedResult, RenameHistory } from './types';
import { useServerPagination } from './useServerPagination';

function notifyEventLabel(value: FeishuNotifyHistory['event_type']) {
  switch (value) {
    case 'complete':
      return '下载完成';
    case 'fail':
      return '下载失败';
    case 'test':
      return '测试';
    default:
      return value;
  }
}

function notifySourceLabel(value: FeishuNotifyHistory['source']) {
  switch (value) {
    case 'prowlarr':
      return 'Prowlarr';
    case 'test':
      return '测试';
    default:
      return 'RSS';
  }
}

function renameHistoryStatusLabel(value: RenameHistory['status']) {
  switch (value) {
    case 'success':
      return '成功';
    case 'skipped':
      return '已跳过';
    case 'failed':
      return '失败';
    default:
      return value;
  }
}

export function NotifyHistoryView() {
  const { showToast } = useToast();
  const loadErrorToastedRef = useRef(false);
  const listEmptyRef = useRef(true);
  const loadHistory = useCallback(
    (page: number, pageSize: PageSizeOption): Promise<PaginatedResult<FeishuNotifyHistory>> =>
      api.feishuNotifyHistory(page, pageSize),
    []
  );
  const pagination = useServerPagination<FeishuNotifyHistory>(loadHistory, {
    onError: (err) => {
      if (listEmptyRef.current && !loadErrorToastedRef.current) {
        showToast(messageOf(err), 'error');
        loadErrorToastedRef.current = true;
      }
    }
  });
  const { items: rows, loading, reload } = pagination;
  listEmptyRef.current = rows.length === 0;

  useEffect(() => {
    const timer = window.setInterval(() => {
      void reload();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return (
    <section className="view">
      <h1 className="sr-only">通知记录</h1>
      {loading && rows.length === 0 ? (
        <p className="muted">正在加载…</p>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>事件</th>
                  <th>来源</th>
                  <th>方式</th>
                  <th>状态</th>
                  <th>条数</th>
                  <th>标题</th>
                  <th>内容</th>
                  <th>错误</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatTime(row.created_at) || '—'}</td>
                    <td>{notifyEventLabel(row.event_type)}</td>
                    <td>{notifySourceLabel(row.source)}</td>
                    <td>{row.notify_type || '—'}</td>
                    <td>
                      <span className={row.status === 'sent' ? 'status status-ok' : 'status status-bad'}>
                        {row.status === 'sent' ? '已发送' : '失败'}
                      </span>
                    </td>
                    <td>{row.item_count}</td>
                    <td><TruncatedText>{row.title}</TruncatedText></td>
                    <td className="muted"><TruncatedText>{row.content}</TruncatedText></td>
                    <td className="muted"><TruncatedText>{row.error?.trim() || '—'}</TruncatedText></td>
                  </tr>
                ))}
                {rows.length === 0 && !loading && <EmptyRow columns={9} text="暂无通知记录" />}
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

export function RenameHistoryView() {
  const { showToast } = useToast();
  const loadErrorToastedRef = useRef(false);
  const listEmptyRef = useRef(true);
  const loadHistory = useCallback(
    (page: number, pageSize: PageSizeOption): Promise<PaginatedResult<RenameHistory>> => api.renameHistory(page, pageSize),
    []
  );
  const pagination = useServerPagination<RenameHistory>(loadHistory, {
    onError: (err) => {
      if (listEmptyRef.current && !loadErrorToastedRef.current) {
        showToast(messageOf(err), 'error');
        loadErrorToastedRef.current = true;
      }
    }
  });
  const { items: rows, loading, reload } = pagination;
  listEmptyRef.current = rows.length === 0;

  useEffect(() => {
    const timer = window.setInterval(() => {
      void reload();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return (
    <section className="view">
      <h1 className="sr-only">重命名记录</h1>
      {loading && rows.length === 0 ? (
        <p className="muted">正在加载…</p>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>状态</th>
                  <th>原始文件名</th>
                  <th>重命名结果</th>
                  <th>AI 提示词</th>
                  <th>AI 返回值</th>
                  <th>错误</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatTime(row.created_at) || '—'}</td>
                    <td>
                      <span className={`status status-${{ success: 'ok', skipped: 'muted', failed: 'bad' }[row.status] ?? 'muted'}`}>
                        {renameHistoryStatusLabel(row.status)}
                      </span>
                    </td>
                    <td><TruncatedText>{row.original_filename}</TruncatedText></td>
                    <td><TruncatedText>{row.renamed_path?.trim() || '—'}</TruncatedText></td>
                    <td className="muted"><TruncatedText>{row.ai_prompt?.trim() || '—'}</TruncatedText></td>
                    <td className="muted"><TruncatedText>{row.ai_response?.trim() || '—'}</TruncatedText></td>
                    <td className="muted"><TruncatedText>{row.error?.trim() || '—'}</TruncatedText></td>
                  </tr>
                ))}
                {rows.length === 0 && !loading && <EmptyRow columns={7} text="暂无重命名记录" />}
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

function EmptyRow({ columns, text }: { columns: number; text: string }) {
  return (
    <tr>
      <td colSpan={columns} className="empty">{text}</td>
    </tr>
  );
}
