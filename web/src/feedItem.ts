import type { ActiveDownload, FeedItem } from './types';

type FeedItemDownloadRow = Pick<FeedItem, 'download_url' | 'download_status'>;

export function canDownloadFeedItem(row: FeedItemDownloadRow): boolean {
  return Boolean(row.download_url?.trim()) && row.download_status !== 'submitting';
}

export function feedItemDownloadButtonLabel(status: string): string {
  if (status === 'preview' || status === 'pending') return '下载';
  if (status === 'failed') return '重试';
  return '重新下载';
}

const STATUS_LABELS: Record<string, string> = {
  preview: '待下载',
  pending: '待下载',
  submitting: '提交中',
  submitted: '已处理',
  completed: '已完成',
  failed: '失败',
  lost: '丢失',
  cancelled: '已取消'
};

export function feedItemStatusLabel(row: FeedItemDownloadRow): string {
  if (!row.download_url?.trim()) return '无下载地址';
  return STATUS_LABELS[row.download_status] ?? row.download_status;
}

const EPISODE_PATTERNS = [
  /\bS\d{1,2}\s?E(\d{1,4})\b/i,
  /第\s*(\d{1,4})\s*[集话話回]/,
  /\bEP?\.?\s?(\d{1,4})(?:v\d)?\b/i,
  // 字幕组常见写法：「标题 - 05 [1080p]」「[05]」「【05】」「[05v2]」「[12 END]」
  /\s[-–]\s(\d{1,4})(?:v\d)?(?=\s|\[|\(|【|$)/i,
  /[[【](\d{1,3})(?:v\d)?(?:\s?(?:END|完))?[\]】]/i
];

/** 从条目标题中识别集数；识别不出（电影、合集等）时返回 null */
export function parseEpisode(title: string): number | null {
  for (const pattern of EPISODE_PATTERNS) {
    const match = pattern.exec(title);
    if (match) return Number(match[1]);
  }
  return null;
}

/** Prowlarr 手动下载挂在内部订阅下，其名称不是片名 */
export function isProwlarrDownload(row: Pick<ActiveDownload, 'subscription_name'>): boolean {
  return row.subscription_name.startsWith('Prowlarr ');
}

/** 下载任务的展示名：订阅任务为「片名 第 N 集」，手动搜索的任务为资源标题 */
export function downloadHeading(row: Pick<ActiveDownload, 'subscription_name' | 'title' | 'url'>): {
  name: string;
  episode: string;
} {
  const title = row.title || row.url || '（无标题）';
  if (isProwlarrDownload(row) || !row.subscription_name) {
    return { name: title, episode: '' };
  }
  const episode = parseEpisode(title);
  return { name: row.subscription_name, episode: episode == null ? '' : `第 ${episode} 集` };
}

export function activeDownloadPercent(row: ActiveDownload): number | null {
  if (row.status_error) return null;
  if (row.progress_percent != null && Number.isFinite(row.progress_percent)) {
    return Math.min(100, Math.max(0, row.progress_percent));
  }
  if (row.total_length > 0) {
    return Math.min(100, Math.max(0, (row.completed_length / row.total_length) * 100));
  }
  return null;
}

export function aria2StatusLabel(status: string): string {
  switch (status) {
    case 'active':
      return '下载中';
    case 'waiting':
      return '等待中';
    case 'paused':
      return '已暂停';
    case 'complete':
      return '已完成';
    case 'error':
      return '失败';
    default:
      return status || '未知';
  }
}
