import { useCallback, useEffect, useRef, useState } from 'react';
import { Cover, downloadCoverSeed } from './CoverArt';
import { DownloadProgressBar, downloadedLabel, remainingLabel } from './DownloadProgress';
import { PaginationBar } from './ListPagination';
import { RenameFilePickerModal } from './RenameFilePickerModal';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { activeDownloadPercent, downloadHeading, isProwlarrDownload } from './feedItem';
import { formatSpeed, formatTime, messageOf } from './format';
import type { PageSizeOption } from './listPaging';
import type { ActiveDownload, CompletedDownload, MediaFile, PaginatedResult } from './types';
import { useServerPagination } from './useServerPagination';

export function ActiveDownloadsView({ onTotalChange }: { onTotalChange?: (total: number) => void }) {
  const { showToast } = useToast();
  const loadErrorToastedRef = useRef(false);
  const listEmptyRef = useRef(true);
  const loadActive = useCallback(
    async (page: number, pageSize: PageSizeOption): Promise<PaginatedResult<ActiveDownload>> => {
      const result = await api.activeDownloads(page, pageSize);
      onTotalChange?.(result.total);
      return result;
    },
    [onTotalChange]
  );
  const pagination = useServerPagination<ActiveDownload>(loadActive, {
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
    }, 5000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return (
    <section className="view">
      <h1 className="sr-only">进行中</h1>
      {rows.length === 0 ? (
        <p className="empty">{loading ? '正在加载…' : '当前没有进行中的下载'}</p>
      ) : (
        <>
          <ul className="download-list">
            {rows.map((row) => (
              <ActiveDownloadCard key={row.id} row={row} />
            ))}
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

function ActiveDownloadCard({ row }: { row: ActiveDownload }) {
  const heading = downloadHeading(row);
  const manual = isProwlarrDownload(row);
  const percent = activeDownloadPercent(row);
  const title = row.title || row.url;
  return (
    <li className="download-card">
      <span className="cover">
        <Cover seed={downloadCoverSeed(row, manual)} poster={row.poster_url} />
      </span>
      <div className="download-card-copy">
        <h2>
          <TruncatedText>{`${heading.name} ${heading.episode}`.trim()}</TruncatedText>
        </h2>
        {/* 手动搜索的任务标题已是资源名，这里改显示来源，避免重复 */}
        <TruncatedText className="muted">{manual || title === heading.name ? row.subscription_name || row.dir : title}</TruncatedText>
        <DownloadProgressBar row={row} />
        {row.status_error ? (
          <TruncatedText className="inline-error">{row.status_error}</TruncatedText>
        ) : (
          <p className="download-card-stats muted">
            <span>{downloadedLabel(row)}</span>
            <span>{formatSpeed(row.download_speed)}</span>
          </p>
        )}
      </div>
      <div className="download-card-percent">
        <strong>{percent == null ? '—' : `${percent.toFixed(1)}%`}</strong>
        <span className="muted">{remainingLabel(row)}</span>
      </div>
    </li>
  );
}

export function CompletedDownloadsView() {
  const { showToast } = useToast();
  const [renameBusyId, setRenameBusyId] = useState<number | null>(null);
  const [renameHint, setRenameHint] = useState('');
  const [picker, setPicker] = useState<{ row: CompletedDownload; files: MediaFile[] } | null>(null);
  const loadErrorToastedRef = useRef(false);
  const listEmptyRef = useRef(true);
  const loadCompleted = useCallback(
    (page: number, pageSize: PageSizeOption): Promise<PaginatedResult<CompletedDownload>> =>
      api.completedDownloads(page, pageSize),
    []
  );
  const pagination = useServerPagination<CompletedDownload>(loadCompleted, {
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

  async function retryRename(row: CompletedDownload, filePath?: string) {
    setRenameBusyId(row.id);
    setRenameHint('');
    try {
      const result = await api.retryCompletedDownloadRename(row.id, filePath);
      if (result.candidates?.length) {
        setPicker({ row, files: result.candidates });
        return;
      }
      setPicker(null);
      setRenameHint(result.message || (result.skipped ? '无需重命名' : '重命名成功'));
      void reload();
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setRenameBusyId(null);
    }
  }

  return (
    <section className="view">
      <h1 className="sr-only">已完成</h1>
      {renameHint && <p className="muted">{renameHint}</p>}
      {picker && (
        <RenameFilePickerModal
          title={picker.row.title || picker.row.url}
          files={picker.files}
          saving={renameBusyId === picker.row.id}
          onClose={() => setPicker(null)}
          onConfirm={(path) => void retryRename(picker.row, path)}
        />
      )}
      {loading && rows.length === 0 ? (
        <p className="muted">正在加载…</p>
      ) : (
        <>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>订阅</th>
                <th>标题</th>
                <th>保存目录</th>
                <th>文件路径</th>
                <th>完成时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><TruncatedText>{row.subscription_name}</TruncatedText></td>
                  <td><TruncatedText>{row.title || row.url || '（无标题）'}</TruncatedText></td>
                  <td className="muted"><TruncatedText>{row.dir}</TruncatedText></td>
                  <td className="muted"><TruncatedText>{row.final_path?.trim() || '—'}</TruncatedText></td>
                  <td>{formatTime(row.completed_at) || '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="ghost"
                      disabled={renameBusyId === row.id}
                      onClick={() => void retryRename(row)}
                    >
                      {renameBusyId === row.id ? '重命名中…' : '重命名'}
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !loading && <EmptyRow columns={6} text="暂无已完成的下载" />}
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
