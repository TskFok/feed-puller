import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useToast } from './Toast';
import { api } from './api';
import { formatTime, messageOf } from './format';
import type { PollSchedulePreviewInput, Subscription } from './types';

const IANA_TIMEZONE_GROUPS = [
  {
    label: '常用',
    options: [{ value: 'UTC', label: 'UTC（协调世界时）' }]
  },
  {
    label: '中国',
    options: [{ value: 'Asia/Shanghai', label: '上海 (UTC+8)' }]
  },
  {
    label: '日本',
    options: [{ value: 'Asia/Tokyo', label: '东京 (UTC+9)' }]
  },
  {
    label: '美国',
    options: [
      { value: 'America/New_York', label: '东部 · 纽约' },
      { value: 'America/Chicago', label: '中部 · 芝加哥' },
      { value: 'America/Denver', label: '山地 · 丹佛' },
      { value: 'America/Los_Angeles', label: '太平洋 · 洛杉矶' }
    ]
  }
] as const;

const KNOWN_IANA_TIMEZONES = new Set<string>(
  IANA_TIMEZONE_GROUPS.flatMap((group) => group.options.map((opt) => opt.value))
);

const emptySubscription: Omit<Subscription, 'id'> = {
  name: '',
  feed_url: '',
  enabled: true,
  poll_interval_minutes: 30,
  poll_cron: '',
  poll_cron_timezone: 'UTC',
  download_dir: '',
  include_keywords: '',
  exclude_keywords: '',
  use_proxy: false,
  rss_parser: 'generic',
  ai_rename_enabled: false,
  ai_rename_season: 1,
  ai_rename_episode_offset: 0
};

export const RSS_PARSER_OPTIONS = [
  { value: 'generic', label: '通用 (RSS/Atom)' },
  { value: 'mikan', label: '蜜柑计划 (Mikan)' }
] as const;

type PollScheduleDisplay = Pick<Subscription, 'enabled' | 'next_poll_at'>;

export function formatLastFetchedLabel(at?: string): string {
  if (!at) return '尚未拉取';
  const label = formatTime(at);
  return label || '—';
}

export function formatNextPollLabel(source: PollScheduleDisplay): string {
  if (!source.enabled) {
    return '已禁用';
  }
  const at = source.next_poll_at;
  if (!at) {
    return '—';
  }
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) {
    return '—';
  }
  if (when.getTime() <= Date.now()) {
    return '已到预计时间';
  }
  return formatTime(at);
}

function schedulePayloadFromDraft(
  draft: Omit<Subscription, 'id'>,
  scheduleKind: 'interval' | 'cron',
  anchors: { last_fetched_at?: string; created_at?: string }
): PollSchedulePreviewInput {
  return {
    enabled: draft.enabled,
    poll_interval_minutes: draft.poll_interval_minutes > 0 ? draft.poll_interval_minutes : 30,
    poll_cron: scheduleKind === 'cron' ? draft.poll_cron.trim() : '',
    poll_cron_timezone: scheduleKind === 'cron' ? draft.poll_cron_timezone.trim() || 'UTC' : 'UTC',
    last_fetched_at: anchors.last_fetched_at,
    created_at: anchors.created_at
  };
}

function SubscriptionPollMeta({
  enabled,
  lastFetchedAt,
  nextPollAt,
  previewError,
  previewLoading
}: {
  enabled: boolean;
  lastFetchedAt?: string;
  nextPollAt?: string;
  previewError?: string;
  previewLoading?: boolean;
}) {
  const nextLabel = previewError
    ? previewError
    : previewLoading
      ? '推算中…'
      : formatNextPollLabel({ enabled, next_poll_at: nextPollAt });
  return (
    <div className="subscription-poll-meta" aria-live="polite">
      <p>
        上次拉取：<strong>{formatLastFetchedLabel(lastFetchedAt)}</strong>
      </p>
      <p>
        下次预计拉取：<strong>{nextLabel}</strong>
      </p>
    </div>
  );
}

function useSchedulePreview(
  draft: Omit<Subscription, 'id'>,
  scheduleKind: 'interval' | 'cron',
  anchors: { last_fetched_at?: string; created_at?: string }
) {
  const [nextPollAt, setNextPollAt] = useState<string | undefined>();
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError('');
    const payload = schedulePayloadFromDraft(draft, scheduleKind, anchors);
    const timer = setTimeout(() => {
      api
        .previewNextPoll(payload)
        .then((res) => {
          if (cancelled) return;
          if (res.error) {
            setPreviewError(res.error);
            setNextPollAt(undefined);
          } else {
            setPreviewError('');
            setNextPollAt(res.next_poll_at);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setPreviewError(messageOf(err));
          setNextPollAt(undefined);
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    draft.enabled,
    scheduleKind,
    draft.poll_interval_minutes,
    draft.poll_cron,
    draft.poll_cron_timezone,
    anchors.last_fetched_at,
    anchors.created_at
  ]);

  return { nextPollAt, previewError, previewLoading };
}

export function subscriptionToDraft(sub: Subscription): Omit<Subscription, 'id'> {
  return {
    name: sub.name,
    feed_url: sub.feed_url,
    enabled: sub.enabled,
    poll_interval_minutes: sub.poll_interval_minutes,
    poll_cron: sub.poll_cron ?? '',
    poll_cron_timezone: sub.poll_cron_timezone?.trim() || 'UTC',
    download_dir: sub.download_dir,
    include_keywords: sub.include_keywords ?? '',
    exclude_keywords: sub.exclude_keywords ?? '',
    use_proxy: sub.use_proxy,
    rss_parser: sub.rss_parser?.trim() || 'generic',
    ai_rename_enabled: sub.ai_rename_enabled ?? false,
    ai_rename_season: sub.ai_rename_season ?? 1,
    ai_rename_episode_offset: sub.ai_rename_episode_offset ?? 0
  };
}

function subscriptionToDraftForCopy(sub: Subscription): Omit<Subscription, 'id'> {
  const draft = subscriptionToDraft(sub);
  const suffix = ' (副本)';
  draft.name = draft.name.endsWith(suffix) ? draft.name : `${draft.name}${suffix}`;
  return draft;
}

export type SubscriptionModalTarget =
  | { mode: 'create'; copyFromId?: number }
  | { mode: 'edit'; subscriptionId: number };

export function SubscriptionModal({
  target,
  subscriptions,
  onClose,
  onSuccess
}: {
  target: SubscriptionModalTarget;
  subscriptions: Subscription[];
  onClose: () => void;
  onSuccess: (saved: Subscription) => void | Promise<void>;
}) {
  const isCreate = target.mode === 'create';
  const copyFrom =
    target.mode === 'create' && target.copyFromId != null
      ? subscriptions.find((s) => s.id === target.copyFromId)
      : undefined;
  const subscription =
    target.mode === 'edit' ? subscriptions.find((s) => s.id === target.subscriptionId) : undefined;
  const titleId = useId();
  const intervalScheduleId = useId();
  const cronScheduleId = useId();
  const enabledId = useId();
  const useProxyId = useId();
  const aiRenameEnabledId = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Omit<Subscription, 'id'>>(() => {
    if (copyFrom) return subscriptionToDraftForCopy(copyFrom);
    if (isCreate || !subscription) return { ...emptySubscription };
    return subscriptionToDraft(subscription);
  });
  const [scheduleKind, setScheduleKind] = useState<'interval' | 'cron'>(() => {
    const source = copyFrom ?? (isCreate ? undefined : subscription);
    if (!source) return 'interval';
    return source.poll_cron.trim() !== '' ? 'cron' : 'interval';
  });
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  const previewAnchors = useMemo(
    () => ({
      last_fetched_at: subscription?.last_fetched_at,
      created_at: subscription?.created_at
    }),
    [subscription?.last_fetched_at, subscription?.created_at]
  );
  const { nextPollAt, previewError, previewLoading } = useSchedulePreview(draft, scheduleKind, previewAnchors);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload: Omit<Subscription, 'id'> =
        scheduleKind === 'cron'
          ? {
              ...draft,
              poll_interval_minutes: draft.poll_interval_minutes || 30,
              poll_cron_timezone: draft.poll_cron_timezone.trim() || 'UTC'
            }
          : { ...draft, poll_cron: '', poll_cron_timezone: 'UTC' };
      const saved =
        target.mode === 'create'
          ? await api.createSubscription(payload)
          : await api.updateSubscription(target.subscriptionId, payload);
      await onSuccess(saved);
      onClose();
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!isCreate && !subscription) {
    return null;
  }
  if (isCreate && target.copyFromId != null && !copyFrom) {
    return null;
  }

  return (
    <AnimatedModal
      onClose={onClose}
      ariaLabelledBy={titleId}
      initialFocusRef={firstFieldRef}
      panelClassName="subscription-form-modal"
    >
        <div className="modal-header-row">
          <div>
            <h2 id={titleId} className="modal-title">
              {isCreate ? '新增订阅' : '编辑订阅'}
            </h2>
            <p className="muted modal-subtitle">
              {isCreate
                ? copyFrom
                  ? `已填入「${copyFrom.name}」的配置，保存后将创建新订阅。`
                  : '保存后不会自动拉取；请在片库点「拉取」或按 Crontab/间隔等待调度。'
                : `#${subscription!.id} · ${subscription!.feed_url}`}
            </p>
          </div>
          <button
            type="button"
            className="modal-close ghost"
            aria-label={isCreate ? '关闭新建订阅' : '关闭编辑订阅'}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <form className="subscription-edit-form" onSubmit={submit}>
          <div className="subscription-form-scroll">
          <fieldset className="modal-fieldset">
            <legend>
              <span className="modal-section-title">基本信息</span>
            </legend>
            <label className="modal-full">
              订阅名称
              <input
                ref={firstFieldRef}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                required
              />
            </label>
            <label className="modal-full">
              订阅地址
              <input
                value={draft.feed_url}
                onChange={(event) => setDraft({ ...draft, feed_url: event.target.value })}
                required
                spellCheck={false}
              />
            </label>
            <label className="modal-full">
              RSS 解析器
              <select
                className="form-select"
                value={draft.rss_parser}
                onChange={(event) => setDraft({ ...draft, rss_parser: event.target.value })}
              >
                {RSS_PARSER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            {draft.rss_parser === 'mikan' && (
              <p className="muted modal-hint">
                蜜柑解析器会将 enclosure 中的 .torrent 链接转换为 magnet 后再提交 aria2，与 NaStool 等工具行为更接近。
              </p>
            )}
          </fieldset>

          <fieldset className="modal-fieldset modal-fieldset-schedule">
            <legend>
              <span className="modal-section-title">抓取与选项</span>
            </legend>
            <div className="schedule-mode-row" role="radiogroup" aria-label="拉取调度方式">
              <div className="modal-check-option">
                <input
                  id={intervalScheduleId}
                  type="radio"
                  name="schedule-kind"
                  checked={scheduleKind === 'interval'}
                  onChange={() => {
                    setScheduleKind('interval');
                    setDraft((d) => ({ ...d, poll_cron: '', poll_cron_timezone: 'UTC' }));
                  }}
                />
                <label htmlFor={intervalScheduleId}>固定间隔</label>
              </div>
              <div className="modal-check-option">
                <input
                  id={cronScheduleId}
                  type="radio"
                  name="schedule-kind"
                  checked={scheduleKind === 'cron'}
                  onChange={() => {
                    setScheduleKind('cron');
                  }}
                />
                <label htmlFor={cronScheduleId}>Crontab</label>
              </div>
            </div>
            {scheduleKind === 'interval' ? (
              <label>
                间隔（分钟）
                <input
                  type="number"
                  min={1}
                  value={draft.poll_interval_minutes}
                  onChange={(event) =>
                    setDraft({ ...draft, poll_interval_minutes: Number(event.target.value) })
                  }
                  required
                />
              </label>
            ) : (
              <>
                <label className="modal-full">
                  表达式（分 时 日 月 周）
                  <input
                    aria-label="Crontab 表达式"
                    value={draft.poll_cron}
                    onChange={(event) => setDraft({ ...draft, poll_cron: event.target.value })}
                    placeholder="例如每六小时一次：0 */6 * * *"
                    spellCheck={false}
                    required
                  />
                </label>
                <label className="modal-full">
                  Crontab 时区（IANA）
                  <select
                    className="form-select"
                    aria-label="Crontab 时区（IANA）"
                    value={draft.poll_cron_timezone}
                    onChange={(event) =>
                      setDraft({ ...draft, poll_cron_timezone: event.target.value })
                    }
                  >
                    {!KNOWN_IANA_TIMEZONES.has(draft.poll_cron_timezone.trim() || 'UTC') && (
                      <option value={draft.poll_cron_timezone.trim() || 'UTC'}>
                        {draft.poll_cron_timezone.trim() || 'UTC'}（已保存）
                      </option>
                    )}
                    {IANA_TIMEZONE_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              </>
            )}
            {scheduleKind === 'cron' && (
              <p className="muted modal-schedule-help">
                Crontab 在五字段（分 时 日 月 周）下按所选 IANA 时区解释字段含义。表达式内不要使用
                TZ=/CRON_TZ=。支持 @hourly 等别名。调度器每分钟检查一次。
              </p>
            )}
            <SubscriptionPollMeta
              enabled={draft.enabled}
              lastFetchedAt={subscription?.last_fetched_at}
              nextPollAt={nextPollAt}
              previewError={previewError}
              previewLoading={previewLoading}
            />
            <div className="modal-check-option">
              <input
                id={enabledId}
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
              />
              <label htmlFor={enabledId}>启用此订阅</label>
            </div>
            <div className="modal-check-option">
              <input
                id={useProxyId}
                type="checkbox"
                checked={draft.use_proxy}
                onChange={(event) => setDraft({ ...draft, use_proxy: event.target.checked })}
              />
              <label htmlFor={useProxyId}>使用代理服务器拉取</label>
            </div>
          </fieldset>

          <fieldset className="modal-fieldset">
            <legend>
              <span className="modal-section-title">保存路径</span>
            </legend>
            <label className="modal-full">
              下载目录
              <input
                value={draft.download_dir}
                onChange={(event) => setDraft({ ...draft, download_dir: event.target.value })}
                required
                spellCheck={false}
              />
            </label>
          </fieldset>

          <fieldset className="modal-fieldset">
            <legend>
              <span className="modal-section-title">AI 刮削重命名</span>
            </legend>
            <p className="modal-hint muted">
              下载完成后将文件重命名为 S01E01 格式，便于媒体库刮削。需在「设置 → AI 配置」中至少添加一条可用模型。
            </p>
            <div className="modal-check-option">
              <input
                id={aiRenameEnabledId}
                type="checkbox"
                checked={draft.ai_rename_enabled}
                onChange={(event) => setDraft({ ...draft, ai_rename_enabled: event.target.checked })}
              />
              <label htmlFor={aiRenameEnabledId}>启用 AI 重命名</label>
            </div>
            {draft.ai_rename_enabled && (
              <div className="modal-keyword-grid">
                <label>
                  季度
                  <input
                    type="number"
                    min={1}
                    value={draft.ai_rename_season}
                    onChange={(event) =>
                      setDraft({ ...draft, ai_rename_season: Math.max(1, Number(event.target.value) || 1) })
                    }
                    required
                  />
                </label>
                <label>
                  集数偏移
                  <input
                    type="number"
                    value={draft.ai_rename_episode_offset}
                    onChange={(event) =>
                      setDraft({ ...draft, ai_rename_episode_offset: Number(event.target.value) || 0 })
                    }
                  />
                </label>
              </div>
            )}
            {draft.ai_rename_enabled && (
              <p className="muted modal-hint">
                例如季度 1、偏移 2：识别到「02」时将重命名为 S01E04。
              </p>
            )}
          </fieldset>

          <fieldset className="modal-fieldset">
            <legend>
              <span className="modal-section-title">条目过滤（正则）</span>
            </legend>
            <p className="modal-hint muted">每行一条正则；匹配标题、链接与下载地址。包含留空表示不过滤；排除命中任一则丢弃该条目。</p>
            <div className="modal-keyword-grid">
              <label>
                包含关键字
                <textarea
                  aria-label="包含关键字"
                  value={draft.include_keywords}
                  rows={5}
                  onChange={(event) =>
                    setDraft({ ...draft, include_keywords: event.target.value })
                  }
                  placeholder={'例如：\\.mp4$\n1080p'}
                />
              </label>
              <label>
                排除关键字
                <textarea
                  aria-label="排除关键字"
                  value={draft.exclude_keywords}
                  rows={5}
                  onChange={(event) =>
                    setDraft({ ...draft, exclude_keywords: event.target.value })
                  }
                  placeholder="例如：预告|Preview"
                />
              </label>
            </div>
          </fieldset>

          </div>
          <div className="modal-actions subscription-form-actions">
            <button type="button" className="ghost" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? (isCreate ? '创建中…' : '保存中…') : isCreate ? '创建订阅' : '保存更改'}
            </button>
          </div>
        </form>
    </AnimatedModal>
  );
}
