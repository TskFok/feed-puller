import { activeDownloadPercent, aria2StatusLabel } from './feedItem';
import { formatBytes, formatEta } from './format';
import type { ActiveDownload } from './types';

export function DownloadProgressBar({ row }: { row: ActiveDownload }) {
  const percent = activeDownloadPercent(row);
  return (
    <div
      className="download-progress-bar"
      role="progressbar"
      aria-valuenow={percent ?? undefined}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={percent != null ? `下载进度 ${percent.toFixed(1)}%` : '下载进度未知'}
    >
      <div className="download-progress-fill" style={{ width: `${percent ?? 0}%` }} />
    </div>
  );
}

/** 「剩余约 3 分钟」；没有速度时退回任务状态 */
export function remainingLabel(row: ActiveDownload): string {
  if (row.status_error) return '下载出错';
  const eta = formatEta(row.total_length - row.completed_length, row.download_speed);
  return eta ? `剩余${eta}` : aria2StatusLabel(row.aria2_status);
}

export function downloadedLabel(row: ActiveDownload): string {
  return row.total_length > 0
    ? `${formatBytes(row.completed_length)} / ${formatBytes(row.total_length)}`
    : formatBytes(row.completed_length);
}
