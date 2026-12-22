import { useId, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { PaginationBar } from './ListPagination';
import { useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import { api } from './api';
import { canDownloadFeedItem, feedItemDownloadButtonLabel } from './feedItem';
import { formatBytes, formatTime, messageOf } from './format';
import type { FeedItem, PolledFeedItem } from './types';
import { fetchPreviewAction, isFetchPreviewSelectionLocked, useActionLoading } from './useActionLoading';
import { usePagination } from './usePagination';

function canSelectFeedItem(row: PolledFeedItem): boolean {
  return row.download_status !== 'submitting';
}

type FetchPreviewStatusFilter = 'all' | 'preview' | 'pending' | 'submitted' | 'failed' | 'lost' | 'cancelled' | 'submitting' | 'completed' | 'no-download';

const FETCH_PREVIEW_STATUS_FILTER_OPTIONS: { value: FetchPreviewStatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'preview', label: '预览' },
  { value: 'pending', label: '未处理' },
  { value: 'submitted', label: '已处理' },
  { value: 'failed', label: '失败' },
  { value: 'lost', label: '丢失' },
  { value: 'cancelled', label: '已取消' },
  { value: 'submitting', label: '提交中' },
  { value: 'completed', label: '已完成' },
  { value: 'no-download', label: '无可下载' }
];

function fetchPreviewStatusKey(row: PolledFeedItem): Exclude<FetchPreviewStatusFilter, 'all'> {
  const url = row.download_url?.trim();
  if (!url) return 'no-download';
  if (row.download_status === 'preview') return 'preview';
  if (row.download_status === 'pending') return 'pending';
  if (row.download_status === 'failed') return 'failed';
  if (row.download_status === 'lost') return 'lost';
  if (row.download_status === 'cancelled') return 'cancelled';
  if (row.download_status === 'submitting') return 'submitting';
  if (row.download_status === 'completed') return 'completed';
  return 'submitted';
}

function fetchPreviewStatus(row: PolledFeedItem): string {
  const key = fetchPreviewStatusKey(row);
  return FETCH_PREVIEW_STATUS_FILTER_OPTIONS.find((option) => option.value === key)?.label ?? '已处理';
}

function matchesFetchPreviewStatusFilter(row: PolledFeedItem, filter: FetchPreviewStatusFilter): boolean {
  return filter === 'all' || fetchPreviewStatusKey(row) === filter;
}

export function FetchPreviewModal({
  subscriptionName,
  initialItems,
  onClose,
  onGoActive
}: {
  subscriptionName: string;
  initialItems: PolledFeedItem[];
  onClose: () => void;
  onGoActive?: () => void;
}) {
  const titleId = useId();
  const selectAllId = useId();
  const statusFilterId = useId();
  const [rows, setRows] = useState<PolledFeedItem[]>(initialItems);
  const [statusFilter, setStatusFilter] = useState<FetchPreviewStatusFilter>('all');
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const action = useActionLoading();
  const { showToast } = useToast();
  const selectionLocked = isFetchPreviewSelectionLocked(action.active);

  function showDownloadSubmittedToast(message: string) {
    showToast(message, 'success', onGoActive ? { action: { label: '查看进度', onClick: onGoActive } } : undefined);
  }

  const filteredRows = useMemo(
    () => rows.filter((row) => matchesFetchPreviewStatusFilter(row, statusFilter)),
    [rows, statusFilter]
  );
  const pagination = usePagination(filteredRows.length, [statusFilter]);
  const pagedFilteredRows = useMemo(
    () => pagination.slice(filteredRows),
    [filteredRows, pagination.slice]
  );
  const selectableRows = useMemo(() => filteredRows.filter((row) => canSelectFeedItem(row)), [filteredRows]);
  const selectableIds = useMemo(() => selectableRows.map((row) => row.id), [selectableRows]);
  const downloadableRows = useMemo(() => filteredRows.filter((row) => canDownloadFeedItem(row)), [filteredRows]);
  const downloadableIds = useMemo(() => downloadableRows.map((row) => row.id), [downloadableRows]);
  const selectedCount = useMemo(() => selectableIds.filter((id) => selected.has(id)).length, [selectableIds, selected]);
  const selectedDownloadableCount = useMemo(
    () => downloadableIds.filter((id) => selected.has(id)).length,
    [downloadableIds, selected]
  );
  const allSelectableSelected = selectableIds.length > 0 && selectedCount === selectableIds.length;

  function applyUpdatedItems(updates: FeedItem[]) {
    if (updates.length === 0) return;
    const byId = new Map(updates.map((item) => [item.id, item]));
    setRows((prev) =>
      prev.map((row) => {
        const updated = byId.get(row.id);
        return updated ? { ...row, ...updated, content_length: row.content_length } : row;
      })
    );
  }

  function toggleRowSelected(id: number, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelectableSelected) {
        for (const id of selectableIds) next.delete(id);
      } else {
        for (const id of selectableIds) next.add(id);
      }
      return next;
    });
  }

  async function downloadRow(row: PolledFeedItem) {
    try {
      await action.run(fetchPreviewAction.downloadRow(row.id), async () => {
        const updated = await api.downloadFeedItem(row.id);
        applyUpdatedItems([updated]);
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(row.id);
          return next;
        });
        showDownloadSubmittedToast('已提交下载');
      });
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function downloadSelected() {
    const ids = downloadableIds.filter((id) => selected.has(id));
    if (ids.length === 0) return;
    try {
      await action.run(fetchPreviewAction.batchDownload, async () => {
        const result = await api.batchDownloadFeedItems(ids);
        applyUpdatedItems(result.items);
        setSelected((prev) => {
          const next = new Set(prev);
          for (const item of result.items) next.delete(item.id);
          return next;
        });
        const ok = result.items.length;
        const failed = result.failures?.length ?? 0;
        if (ok > 0) {
          showDownloadSubmittedToast(`已提交 ${ok} 条下载任务`);
        }
        if (failed > 0) {
          const detail = result.failures!.map((f) => `#${f.item_id}: ${f.error}`).join('；');
          showToast(`有 ${failed} 条未成功：${detail}`, 'error');
        }
      });
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function updateSelectedStatus(downloadStatus: 'pending' | 'submitted') {
    const ids = selectableIds.filter((id) => selected.has(id));
    if (ids.length === 0) return;
    const actionKey =
      downloadStatus === 'pending' ? fetchPreviewAction.statusPending : fetchPreviewAction.statusSubmitted;
    try {
      await action.run(actionKey, async () => {
        const result = await api.batchUpdateFeedItemStatus(ids, downloadStatus);
        applyUpdatedItems(result.items);
        const label = downloadStatus === 'pending' ? '未处理' : '已处理';
        showToast(`已将 ${result.items.length} 条标记为${label}`);
      });
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  return (
    <AnimatedModal onClose={onClose} ariaLabelledBy={titleId} panelClassName="fetch-preview-modal">
        <div className="modal-header-row">
          <div>
            <h2 id={titleId} className="modal-title">
              拉取结果 · {subscriptionName}
            </h2>
            <p className="muted modal-subtitle">
              勾选条目后可批量下载或批量修改状态；单条亦可点击操作列。已处理条目可重新下载，提交中的条目无法勾选。
            </p>
          </div>
          <button type="button" className="modal-close ghost" aria-label="关闭拉取结果" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {rows.length > 0 && (
          <div className="fetch-preview-filters">
            <label className="fetch-preview-status-filter" htmlFor={statusFilterId}>
              <span>状态筛选</span>
              <select
                id={statusFilterId}
                className="form-select"
                value={statusFilter}
                disabled={selectionLocked}
                onChange={(event) => setStatusFilter(event.target.value as FetchPreviewStatusFilter)}
              >
                {FETCH_PREVIEW_STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted fetch-preview-filter-count">
              显示 {filteredRows.length} / {rows.length} 条
            </span>
          </div>
        )}
        {selectableIds.length > 0 && (
          <div className="fetch-preview-toolbar">
            <label className="check fetch-preview-select-all">
              <input
                id={selectAllId}
                type="checkbox"
                checked={allSelectableSelected}
                disabled={selectionLocked}
                onChange={toggleSelectAll}
              />
              全选（{selectableIds.length}）
            </label>
            <div className="fetch-preview-toolbar-actions">
              <button
                type="button"
                className="ghost"
                disabled={action.isActive(fetchPreviewAction.statusSubmitted) || selectedCount === 0}
                onClick={() => updateSelectedStatus('submitted')}
              >
                {action.isActive(fetchPreviewAction.statusSubmitted)
                  ? '更新中…'
                  : `标记已处理（${selectedCount}）`}
              </button>
              <button
                type="button"
                className="ghost"
                disabled={action.isActive(fetchPreviewAction.statusPending) || selectedCount === 0}
                onClick={() => updateSelectedStatus('pending')}
              >
                {action.isActive(fetchPreviewAction.statusPending)
                  ? '更新中…'
                  : `标记未处理（${selectedCount}）`}
              </button>
              {downloadableIds.length > 0 && (
                <button
                  type="button"
                  className="primary"
                  disabled={action.isActive(fetchPreviewAction.batchDownload) || selectedDownloadableCount === 0}
                  onClick={downloadSelected}
                >
                  <Download size={16} aria-hidden="true" />
                  {action.isActive(fetchPreviewAction.batchDownload)
                    ? '提交中…'
                    : `批量下载（${selectedDownloadableCount}）`}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="table-wrap fetch-preview-table-wrap">
          <table>
            <thead>
              <tr>
                <th className="fetch-preview-col-check" scope="col">
                  <span className="sr-only">选择</span>
                </th>
                <th>名称</th>
                <th>文件大小</th>
                <th>状态</th>
                <th>时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedFilteredRows.map((row) => (
                <tr key={row.id}>
                  <td className="fetch-preview-col-check">
                    {canSelectFeedItem(row) ? (
                      <input
                        type="checkbox"
                        aria-label={`选择 ${row.title || row.link || '条目'}`}
                        checked={selected.has(row.id)}
                        disabled={
                          selectionLocked || action.isActive(fetchPreviewAction.downloadRow(row.id))
                        }
                        onChange={(event) => toggleRowSelected(row.id, event.target.checked)}
                      />
                    ) : (
                      <span className="muted" aria-hidden="true">
                        —
                      </span>
                    )}
                  </td>
                  <td><TruncatedText>{row.title || row.link || row.download_url || '（无标题）'}</TruncatedText></td>
                  <td>{formatBytes(row.content_length ?? undefined)}</td>
                  <td>{fetchPreviewStatus(row)}</td>
                  <td>{formatTime(row.published_at) || formatTime(row.created_at)}</td>
                  <td className="actions">
                    {canDownloadFeedItem(row) ? (
                      <button
                        type="button"
                        className="icon-text"
                        disabled={
                          action.isActive(fetchPreviewAction.batchDownload) ||
                          action.isActive(fetchPreviewAction.downloadRow(row.id))
                        }
                        onClick={() => downloadRow(row)}
                      >
                        <Download size={16} aria-hidden="true" />
                        {action.isActive(fetchPreviewAction.downloadRow(row.id))
                          ? '提交中…'
                          : feedItemDownloadButtonLabel(row.download_status)}
                      </button>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    本次拉取没有新条目（可能已全部存在或被过滤）
                  </td>
                </tr>
              )}
              {rows.length > 0 && filteredRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    没有符合当前状态筛选的条目
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
    </AnimatedModal>
  );
}
