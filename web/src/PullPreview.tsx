import { useCallback, useState } from 'react';
import { FetchPreviewModal } from './FetchPreviewModal';
import { useToast } from './Toast';
import { api } from './api';
import { messageOf } from './format';
import type { PolledFeedItem, Subscription } from './types';

/** 拉取单个订阅并弹出条目预览；片库与订阅详情共用 */
export function usePullPreview({ onPulled, onGoActive }: { onPulled: () => Promise<void> | void; onGoActive: () => void }) {
  const { showToast } = useToast();
  const [pullingId, setPullingId] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ name: string; items: PolledFeedItem[] } | null>(null);

  const pull = useCallback(
    async (sub: Subscription) => {
      setPullingId(sub.id);
      try {
        const { items } = await api.refreshSubscription(sub.id);
        setPreview({ name: sub.name, items });
        showToast('拉取完成');
      } catch (err) {
        showToast(messageOf(err), 'error');
      } finally {
        setPullingId(null);
        // 失败时后端会记下 last_error，同样需要刷新
        await onPulled();
      }
    },
    [onPulled, showToast]
  );

  const previewModal = preview && (
    <FetchPreviewModal
      subscriptionName={preview.name}
      initialItems={preview.items}
      onClose={() => {
        setPreview(null);
        // 弹窗里可能提交过下载或改过状态
        void onPulled();
      }}
      onGoActive={() => {
        setPreview(null);
        onGoActive();
      }}
    />
  );

  return { pullingId, pull, previewModal };
}
