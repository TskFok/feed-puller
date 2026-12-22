export function formatBytes(n: number | null | undefined): string {
  if (n == null || n < 0) return '未知';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', { hour12: false });
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : '请求失败';
}

function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时`;
  return `${Math.round(hours / 24)} 天`;
}

/** 相对现在的时间，例如「3 分钟前」「2 小时后」；无法解析时返回空串 */
export function formatRelative(value: string | undefined, now = Date.now()): string {
  if (!value) return '';
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return '';
  const diff = at - now;
  if (Math.abs(diff) < 30_000) return diff > 0 ? '即将' : '刚刚';
  return `${durationText(Math.abs(diff))}${diff > 0 ? '后' : '前'}`;
}

/** 剩余下载时间；速度或总量未知时返回空串 */
export function formatEta(remainingBytes: number, bytesPerSecond: number): string {
  if (remainingBytes <= 0 || bytesPerSecond <= 0) return '';
  const seconds = remainingBytes / bytesPerSecond;
  return seconds < 60 ? '不到 1 分钟' : `约 ${durationText(seconds * 1000)}`;
}
