import { useId, useRef } from 'react';
import { Trash2, X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import type { Subscription } from './types';

export function DeleteSubscriptionConfirmModal({
  subscription,
  saving,
  onClose,
  onConfirm
}: {
  subscription: Subscription;
  saving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AnimatedModal onClose={onClose} ariaLabelledBy={titleId} panelClassName="delete-confirm-modal" initialFocusRef={cancelRef}>
      <div className="modal-header-row">
        <div>
          <h2 id={titleId} className="modal-title">
            删除订阅
          </h2>
          <p className="muted modal-subtitle">删除前请确认目标订阅。</p>
        </div>
        <button type="button" className="modal-close ghost" aria-label="关闭删除确认" disabled={saving} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="delete-confirm-body">
        <p>
          确定要删除订阅「<strong>{subscription.name}</strong>」吗？
        </p>
        <p className="muted">删除后该订阅将从列表移除，后续不会再按该配置拉取 RSS。</p>
      </div>
      <div className="modal-actions">
        <button type="button" className="ghost" ref={cancelRef} disabled={saving} onClick={onClose}>
          取消
        </button>
        <button type="button" className="danger" disabled={saving} onClick={onConfirm}>
          <Trash2 size={16} aria-hidden="true" />
          {saving ? '删除中…' : '确认删除'}
        </button>
      </div>
    </AnimatedModal>
  );
}
