import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import type { MediaFile } from './types';

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function RenameFilePickerModal({
  title,
  files,
  saving,
  onClose,
  onConfirm
}: {
  title: string;
  files: MediaFile[];
  saving: boolean;
  onClose: () => void;
  onConfirm: (path: string) => void;
}) {
  const titleId = useId();
  const groupName = useId();
  const [selected, setSelected] = useState('');

  return (
    <AnimatedModal onClose={onClose} ariaLabelledBy={titleId} panelClassName="rename-picker-modal">
      <div className="modal-header-row">
        <div>
          <h2 id={titleId} className="modal-title">
            选择要重命名的文件
          </h2>
          <p className="muted modal-subtitle">未找到「{title}」的下载文件，请从下载目录中选择。</p>
        </div>
        <button type="button" className="modal-close ghost" aria-label="关闭选择文件" disabled={saving} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="rename-picker-list" role="radiogroup" aria-labelledby={titleId}>
        {files.map((file) => (
          <label key={file.path} className="rename-picker-option" title={file.path}>
            <input
              type="radio"
              name={groupName}
              value={file.path}
              checked={selected === file.path}
              disabled={saving}
              onChange={() => setSelected(file.path)}
            />
            <span className="rename-picker-name">{file.name}</span>
            <span className="muted rename-picker-meta">
              {formatSize(file.size)} · {new Date(file.modified_at).toLocaleString('zh-CN', { hour12: false })}
            </span>
          </label>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="ghost" disabled={saving} onClick={onClose}>
          取消
        </button>
        <button type="button" disabled={saving || !selected} onClick={() => onConfirm(selected)}>
          {saving ? '重命名中…' : '重命名'}
        </button>
      </div>
    </AnimatedModal>
  );
}
