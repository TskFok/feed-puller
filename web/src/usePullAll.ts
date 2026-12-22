import { useCallback, useRef, useState } from 'react';
import { useToast } from './Toast';
import { api } from './api';
import { messageOf } from './format';
import type { Subscription } from './types';

/** 每次拉取还会探测条目文件大小，限制并发避免同时打满订阅源 */
const PULL_CONCURRENCY = 3;

async function loadEnabledSubscriptions(): Promise<Subscription[]> {
  const all: Subscription[] = [];
  for (let page = 1; ; page += 1) {
    const result = await api.subscriptions(page, 100);
    all.push(...result.items);
    if (result.items.length === 0 || all.length >= result.total) break;
  }
  return all.filter((sub) => sub.enabled);
}

export type PullAll = {
  /** 进行中时为已完成数与总数，否则为 null */
  progress: { done: number; total: number } | null;
  /** 每完成一轮加一，供列表据此刷新 */
  round: number;
  start: () => void;
};

/** 逐个拉取所有启用的订阅。状态放在 Shell，切换页面不会中断 */
export function usePullAll(): PullAll {
  const { showToast } = useToast();
  const [progress, setProgress] = useState<PullAll['progress']>(null);
  const [round, setRound] = useState(0);
  const runningRef = useRef(false);

  const start = useCallback(() => {
    if (runningRef.current) return;
    runningRef.current = true;
    void (async () => {
      try {
        const queue = await loadEnabledSubscriptions();
        if (queue.length === 0) {
          showToast('没有启用中的订阅', 'error');
          return;
        }
        const total = queue.length;
        const failed: string[] = [];
        let done = 0;
        setProgress({ done, total });
        const worker = async () => {
          for (let sub = queue.shift(); sub; sub = queue.shift()) {
            await api.refreshSubscription(sub.id).catch(() => failed.push(sub!.name));
            done += 1;
            setProgress({ done, total });
          }
        };
        await Promise.all(Array.from({ length: PULL_CONCURRENCY }, worker));
        if (total > failed.length) showToast(`已拉取 ${total - failed.length} 个订阅`);
        if (failed.length > 0) showToast(`${failed.length} 个订阅拉取失败：${failed.join('、')}`, 'error');
        setRound((value) => value + 1);
      } catch (err) {
        showToast(messageOf(err), 'error');
      } finally {
        runningRef.current = false;
        setProgress(null);
      }
    })();
  }, [showToast]);

  return { progress, round, start };
}
