import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { ActiveDownload, PaginatedResult } from './types';

const LIVE_INTERVAL_MS = 5_000;
const IDLE_INTERVAL_MS = 30_000;

/** 按间隔轮询；上一次请求未返回或页面不可见时跳过。intervalMs 为 null 时暂停 */
function usePolling(load: () => Promise<void>, intervalMs: number | null) {
  useEffect(() => {
    if (intervalMs == null) return undefined;
    let pending = false;
    const tick = async () => {
      if (pending || document.hidden) return;
      pending = true;
      // 角标属于辅助信息：失败时保留上一次的值，错误由对应页面自己提示
      await load().catch(() => undefined);
      pending = false;
    };
    void tick();
    const timer = window.setInterval(() => void tick(), intervalMs);
    const onVisible = () => void tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, intervalMs]);
}

export type DownloadOverview = {
  active: ActiveDownload[];
  activeTotal: number;
  problemTotal: number;
  setActiveTotal: (total: number) => void;
  setProblemTotal: (total: number) => void;
};

/**
 * 导航角标与片库首屏共用的下载概况。
 * live：页面展示实时进度，加快刷新；下载页自己在拉同一列表，由它回写总数，这里暂停。
 */
export function useDownloadOverview(options: {
  live: boolean;
  pauseActive: boolean;
  pauseProblems: boolean;
}): DownloadOverview {
  const [active, setActive] = useState<ActiveDownload[]>([]);
  const [activeTotal, setActiveTotal] = useState(0);
  const [problemTotal, setProblemTotal] = useState(0);

  const loadActive = useCallback(async () => {
    const page: PaginatedResult<ActiveDownload> = await api.activeDownloads();
    setActive(page.items);
    setActiveTotal(page.total);
  }, []);
  const loadProblems = useCallback(async () => {
    setProblemTotal((await api.problemDownloads(1, 10)).total);
  }, []);

  usePolling(loadActive, options.pauseActive ? null : options.live ? LIVE_INTERVAL_MS : IDLE_INTERVAL_MS);
  usePolling(loadProblems, options.pauseProblems ? null : IDLE_INTERVAL_MS);

  return { active, activeTotal, problemTotal, setActiveTotal, setProblemTotal };
}
