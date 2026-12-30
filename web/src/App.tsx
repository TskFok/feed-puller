import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Download,
  Eye,
  EyeOff,
  Film,
  List,
  Loader2,
  LogOut,
  Plus,
  Rss,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Trash2,
  X
} from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { CoverArt } from './CoverArt';
import { ActiveDownloadsView, CompletedDownloadsView } from './DownloadsView';
import { FeishuLoginSetupGuide, FeishuSetupBanner, feishuSetupIncomplete } from './FeishuLoginSetupGuide';
import { NotifyHistoryView, RenameHistoryView } from './HistoryViews';
import { LibraryView } from './LibraryView';
import { PaginationBar } from './ListPagination';
import { NumberInput } from './NumberInput';
import { ProblemDownloadsView } from './ProblemDownloadsView';
import { ProwlarrSearchView } from './ProwlarrSearchView';
import { SubscriptionDetailView } from './SubscriptionDetailView';
import { SubtitlesView } from './SubtitlesView';
import { ThemePicker } from './ThemePicker';
import { ToastProvider, useToast } from './Toast';
import { TruncatedText } from './TruncatedText';
import {
  AI_PROVIDER_PRESETS,
  applyAIProviderPreset,
  findAIProviderPreset,
  inferAIProviderId,
  isAIConfigApiKeyRequired,
  type AIConfigDraft,
  type AIProviderPreset
} from './ai-provider-presets';
import { api } from './api';
import { useFeishuQR } from './feishu-qr';
import { messageOf } from './format';
import type { PageSizeOption } from './listPaging';
import { useRoute, type Tab } from './route';
import type { AIConfig, AuthOptions, PaginatedResult, RuntimeServiceConfig, User } from './types';
import { useDownloadOverview } from './useDownloadOverview';
import { usePullAll } from './usePullAll';
import { useServerPagination } from './useServerPagination';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  return (
    <ToastProvider>
      {loading ? (
        <div className="boot">正在加载 feed-puller</div>
      ) : !user ? (
        <LoginView onLogin={setUser} />
      ) : (
        <Shell user={user} setUser={setUser} />
      )}
    </ToastProvider>
  );
}

const LOGIN_COVERS = Array.from({ length: 12 }, (_, index) => index);

function LoginView({ onLogin }: { onLogin: (user: User) => void }) {
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authOptions, setAuthOptions] = useState<AuthOptions | null>(null);
  const [mode, setMode] = useState<'password' | 'feishu'>('password');
  const [feishuGoto, setFeishuGoto] = useState<string | null>(null);

  useEffect(() => {
    api
      .authOptions()
      .then((options) => {
        setAuthOptions(options);
        if (!options.password_login_enabled && options.feishu_login_enabled) {
          setMode('feishu');
        }
      })
      .catch(() => showToast('加载登录选项失败', 'error'));
  }, [showToast]);

  useEffect(() => {
    if (mode === 'feishu') {
      api
        .getFeishuLoginUrl()
        .then((data) => setFeishuGoto(data.goto ?? null))
        .catch(() => showToast('获取飞书登录地址失败', 'error'));
    } else {
      setFeishuGoto(null);
    }
  }, [mode, showToast]);

  const handleFeishuLoginSuccess = useCallback(
    (user: unknown) => {
      onLogin(user as User);
    },
    [onLogin]
  );

  useFeishuQR({
    authUrl: feishuGoto,
    mode: 'login',
    qrContainerId: 'feishuLoginQRContainer',
    iframeContainerId: 'feishuLoginIframeContainer',
    onLoginSuccess: handleFeishuLoginSuccess,
    onError: (message) => showToast(message, 'error')
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      onLogin(await api.login(email, password));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '登录失败', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const passwordLoginEnabled = authOptions?.password_login_enabled ?? true;
  const feishuLoginEnabled = authOptions?.feishu_login_enabled ?? true;
  const showLoginTabs = passwordLoginEnabled && feishuLoginEnabled;
  const showLoginMigrationHint = authOptions != null && passwordLoginEnabled && feishuLoginEnabled;

  return (
    <main className="login-screen">
      <div className="login-art" aria-hidden="true">
        {LOGIN_COVERS.map((seed) => (
          <span key={seed} className="cover">
            <CoverArt seed={seed} />
          </span>
        ))}
      </div>
      <section className="login-panel" aria-labelledby="login-title">
        <div>
          <h1 id="login-title">feed-puller</h1>
          <p className="muted">登录后回到你的片库。</p>
          {showLoginMigrationHint && (
            <p className="login-migration-hint">
              首次使用？请先用账号密码登录，在「设置 → 飞书登录迁移向导」中绑定飞书后再关闭密码登录。
            </p>
          )}
        </div>
        {authOptions == null ? (
          <p className="muted">正在加载登录选项...</p>
        ) : (
          <>
            {showLoginTabs && (
              <div className="login-tabs">
                {passwordLoginEnabled && (
                  <button type="button" className={mode === 'password' ? 'active' : ''} onClick={() => setMode('password')}>
                    账号密码登录
                  </button>
                )}
                {feishuLoginEnabled && (
                  <button type="button" className={mode === 'feishu' ? 'active' : ''} onClick={() => setMode('feishu')}>
                    飞书登录
                  </button>
                )}
              </div>
            )}
            {mode === 'password' && passwordLoginEnabled ? (
              <form onSubmit={submit} className="form">
                <label>
                  邮箱
                  <input value={email} type="email" autoComplete="email" onChange={(event) => setEmail(event.target.value)} required />
                </label>
                <label>
                  密码
                  <input value={password} type="password" autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} required />
                </label>
                <button className="primary" disabled={submitting}>
                  {submitting ? '登录中' : '登录'}
                </button>
              </form>
            ) : feishuLoginEnabled ? (
              <div className="form auth-form-feishu">
                {feishuGoto == null && <p className="feishu-qr-hint">正在加载飞书扫码...</p>}
                {feishuGoto != null && (
                  <>
                    <div id="feishuLoginIframeContainer" className="feishu-iframe-host" aria-hidden />
                    <div id="feishuLoginQRContainer" className="feishu-qr-inline" />
                    <p className="feishu-qr-hint">使用飞书 App 扫码即可登录</p>
                  </>
                )}
              </div>
            ) : (
              <p className="muted">当前未启用任何登录方式，请联系管理员。</p>
            )}
          </>
        )}
        <ThemePicker variant="compact" />
      </section>
    </main>
  );
}




type Section = { label: string; href: string; icon: typeof Film; tabs: { tab: Tab; label: string }[] };

const SECTIONS: Section[] = [
  { label: '片库', href: '#subscriptions', icon: Film, tabs: [{ tab: 'subscriptions', label: '片库' }] },
  {
    label: '找片',
    href: '#prowlarr',
    icon: Search,
    tabs: [
      { tab: 'prowlarr', label: '资源' },
      { tab: 'subtitles', label: '字幕' }
    ]
  },
  {
    label: '下载',
    href: '#active',
    icon: Download,
    tabs: [
      { tab: 'active', label: '进行中' },
      { tab: 'problems', label: '需要处理' },
      { tab: 'completed', label: '已完成' }
    ]
  },
  {
    label: '记录',
    href: '#rename-history',
    icon: List,
    tabs: [
      { tab: 'rename-history', label: '重命名' },
      { tab: 'notify-history', label: '通知' }
    ]
  },
  // AI 配置是设置页中的一块，#ai-config 只负责定位过去
  { label: '设置', href: '#settings', icon: Settings, tabs: [{ tab: 'settings', label: '设置' }] }
];

function sectionOf(tab: Tab): Section {
  const target = tab === 'ai-config' ? 'settings' : tab;
  return SECTIONS.find((section) => section.tabs.some((item) => item.tab === target)) ?? SECTIONS[0];
}

function Shell({ user, setUser }: { user: User; setUser: (user: User | null) => void }) {
  const { route, go } = useRoute();
  const { tab, subscriptionId } = route;
  const [authOptions, setAuthOptions] = useState<AuthOptions | null>(null);
  const { showToast } = useToast();
  const workspaceRef = useRef<HTMLElement>(null);
  const pullAll = usePullAll();
  const overview = useDownloadOverview({
    live: tab === 'subscriptions',
    pauseActive: tab === 'active',
    pauseProblems: tab === 'problems'
  });
  const counts: Partial<Record<Tab, number>> = { active: overview.activeTotal, problems: overview.problemTotal };
  const section = sectionOf(tab);

  useEffect(() => {
    api
      .authOptions()
      .then(setAuthOptions)
      .catch(() => setAuthOptions(null));
  }, []);

  useEffect(() => {
    if (tab !== 'ai-config' && workspaceRef.current) workspaceRef.current.scrollTop = 0;
  }, [tab, subscriptionId]);

  async function logout() {
    await api.logout().catch(() => null);
    setUser(null);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#subscriptions">
          <Rss size={20} aria-hidden="true" />
          feed-puller
        </a>
        <nav className="main-nav" aria-label="主导航">
          {SECTIONS.map(({ label, href, icon: Icon }) => (
            <a key={href} href={href} aria-current={section.href === href ? 'page' : undefined}>
              <Icon size={20} aria-hidden="true" />
              {label}
              {href === '#active' && overview.activeTotal > 0 && (
                <b className="nav-count" aria-label={`${overview.activeTotal} 个进行中`}>
                  {overview.activeTotal}
                </b>
              )}
            </a>
          ))}
        </nav>
        <button type="button" className="icon-button" aria-label="退出" title={`退出 ${user.email}`} onClick={logout}>
          <LogOut size={18} aria-hidden="true" />
        </button>
      </header>
      <main ref={workspaceRef} className="workspace">
        <div className="page">
          {feishuSetupIncomplete(authOptions, user) && <FeishuSetupBanner onGoSettings={() => go('#settings')} />}
          {section.tabs.length > 1 && (
            <nav className="section-tabs" aria-label={section.label}>
              {section.tabs.map((item) => (
                <a key={item.tab} href={`#${item.tab}`} aria-current={item.tab === tab ? 'page' : undefined}>
                  {item.label}
                  {(counts[item.tab] ?? 0) > 0 && <b>{counts[item.tab]}</b>}
                </a>
              ))}
            </nav>
          )}
          <div key={section.href === '#settings' ? 'settings' : `${tab}/${subscriptionId ?? ''}`} className="view-transition">
            {tab === 'subscriptions' && subscriptionId == null && <LibraryView overview={overview} pullAll={pullAll} go={go} />}
            {tab === 'subscriptions' && subscriptionId != null && (
              <SubscriptionDetailView id={subscriptionId} activeDownloads={overview.active} go={go} />
            )}
            {tab === 'prowlarr' && (
              <ProwlarrSearchView onGoSettings={() => go('#settings')} onGoActive={() => go('#active')} />
            )}
            {tab === 'subtitles' && <SubtitlesView onGoSettings={() => go('#settings')} />}
            {tab === 'active' && <ActiveDownloadsView onTotalChange={overview.setActiveTotal} />}
            {tab === 'problems' && <ProblemDownloadsView onTotalChange={overview.setProblemTotal} />}
            {tab === 'completed' && <CompletedDownloadsView />}
            {tab === 'notify-history' && <NotifyHistoryView />}
            {tab === 'rename-history' && <RenameHistoryView />}
            {section.href === '#settings' && (
              <SettingsView
                user={user}
                setUser={setUser}
                authOptions={authOptions}
                focusAIConfig={tab === 'ai-config'}
                onCopyEnv={() => showToast('已复制环境变量配置')}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

const emptyAIConfig: AIConfigDraft = {
  name: '',
  url: '',
  model: '',
  api_key: '',
  request_options: ''
};

function createAIConfigDraft(): AIConfigDraft {
  const openai = findAIProviderPreset('openai');
  return openai ? applyAIProviderPreset({ ...emptyAIConfig }, openai) : { ...emptyAIConfig };
}

function editAIConfigDraft(existing: AIConfig): AIConfigDraft {
  return {
    name: existing.name,
    url: existing.url,
    model: existing.model,
    api_key: existing.api_key,
    request_options: existing.request_options ?? ''
  };
}

function validateAIRequestOptions(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

type AIConfigModalTarget = { mode: 'create' } | { mode: 'edit'; configId: number };

function AIConfigModal({
  target,
  configs,
  onClose,
  onSuccess
}: {
  target: AIConfigModalTarget;
  configs: AIConfig[];
  onClose: () => void;
  onSuccess: (saved: AIConfig) => void | Promise<void>;
}) {
  const isCreate = target.mode === 'create';
  const existing = target.mode === 'edit' ? configs.find((c) => c.id === target.configId) : undefined;
  const titleId = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<AIConfigDraft>(() => {
    if (isCreate || !existing) return createAIConfigDraft();
    return editAIConfigDraft(existing);
  });
  const [providerId, setProviderId] = useState(() => {
    if (isCreate || !existing) return 'openai';
    return inferAIProviderId(editAIConfigDraft(existing));
  });
  const [saving, setSaving] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [manualModelInput, setManualModelInput] = useState(false);
  const { showToast } = useToast();
  const activePreset = findAIProviderPreset(providerId);
  const apiKeyRequired = isAIConfigApiKeyRequired(providerId);
  const canFetchModels =
    draft.url.trim().length > 0 && (draft.api_key.trim().length > 0 || !apiKeyRequired);
  const showModelSelect = availableModels.length > 0 && !manualModelInput;

  function applyLoadedModels(models: string[]) {
    setAvailableModels(models);
    if (models.length === 0) {
      setManualModelInput(true);
      return;
    }
    setManualModelInput(false);
    setDraft((current) => ({
      ...current,
      model: models.includes(current.model) ? current.model : models[0]!
    }));
  }

  function handleSelectPreset(preset: AIProviderPreset) {
    setProviderId(preset.id);
    setDraft((current) => applyAIProviderPreset(current, preset));
    setAvailableModels([]);
    setManualModelInput(false);
  }

  function markCustomProvider() {
    setProviderId('custom');
  }

  async function handleFetchModels() {
    if (fetchingModels || !canFetchModels) {
      return;
    }
    setFetchingModels(true);
    try {
      const result = await api.fetchAIConfigModels({
        url: draft.url.trim(),
        api_key: draft.api_key.trim()
      });
      applyLoadedModels(result.models);
      showToast(
        result.models.length > 0 ? `已加载 ${result.models.length} 个模型` : '未获取到模型列表',
        'success'
      );
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setFetchingModels(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!validateAIRequestOptions(draft.request_options)) {
      showToast('高级请求参数必须是 JSON 对象', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...draft, request_options: draft.request_options.trim() };
      const saved =
        target.mode === 'create'
          ? await api.createAIConfig(payload)
          : await api.updateAIConfig(target.configId, payload);
      await onSuccess(saved);
      onClose();
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!isCreate && !existing) {
    return null;
  }

  return (
    <AnimatedModal
      onClose={onClose}
      ariaLabelledBy={titleId}
      initialFocusRef={firstFieldRef}
      panelClassName="ai-config-form-modal"
    >
        <div className="modal-header-row">
          <div>
            <h2 id={titleId} className="modal-title">
              {isCreate ? '新增 AI 配置' : '编辑 AI 配置'}
            </h2>
            <p className="muted modal-subtitle">选择 Provider 预设或自定义 OpenAI 兼容接口，按需填写高级请求参数与 API Key。</p>
          </div>
          <button type="button" className="modal-close ghost" aria-label="关闭" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <form className="ai-config-edit-form" onSubmit={submit}>
          <div className="ai-config-form-scroll">
          <fieldset className="modal-fieldset modal-full">
            <legend>
              <span className="modal-section-title">Provider 预设</span>
            </legend>
            <div className="ai-provider-preset-grid">
              {AI_PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`ai-provider-preset${providerId === preset.id ? ' is-active' : ''}`}
                  aria-label={preset.label}
                  aria-pressed={providerId === preset.id}
                  onClick={() => handleSelectPreset(preset)}
                >
                  <span className="ai-provider-preset-label">{preset.label}</span>
                  <span className="ai-provider-preset-desc">{preset.description}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <label className="modal-full">
            模型名称
            <input
              ref={firstFieldRef}
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="例如：DeepSeek 主账号"
              required
            />
          </label>
          <label className="modal-full">
            API 地址
            <input
              value={draft.url}
              onChange={(event) => {
                markCustomProvider();
                setAvailableModels([]);
                setDraft({ ...draft, url: event.target.value });
              }}
              placeholder="https://api.openai.com/v1"
              required
              spellCheck={false}
            />
          </label>
          <div className="modal-full modal-model-field">
            <div className="modal-model-field-header">
              <span className="modal-model-field-label">模型</span>
              <div className="modal-model-field-actions">
                {showModelSelect ? (
                  <button
                    type="button"
                    className="ghost modal-model-action"
                    onClick={(event) => {
                      event.preventDefault();
                      setManualModelInput(true);
                    }}
                  >
                    手动输入
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ghost modal-model-action"
                  disabled={!canFetchModels || fetchingModels || saving}
                  onClick={(event) => {
                    event.preventDefault();
                    void handleFetchModels();
                  }}
                >
                  {fetchingModels ? (
                    <>
                      <Loader2 size={14} className="icon-spinning" aria-hidden="true" />
                      加载中
                    </>
                  ) : (
                    '刷新模型'
                  )}
                </button>
              </div>
            </div>
            {showModelSelect ? (
              <select
                className="form-select modal-model-select"
                aria-label="模型"
                value={draft.model}
                onChange={(event) => {
                  markCustomProvider();
                  setDraft({ ...draft, model: event.target.value });
                }}
                required
              >
                {availableModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="模型"
                value={draft.model}
                onChange={(event) => {
                  markCustomProvider();
                  setDraft({ ...draft, model: event.target.value });
                }}
                placeholder="gpt-4o-mini"
                required
                spellCheck={false}
              />
            )}
            <p className="modal-hint modal-model-hint">
              {availableModels.length > 0
                ? `已从 /v1/models 加载 ${availableModels.length} 个模型。`
                : '填写 API 地址与 Key 后，可点击「刷新模型」从服务端拉取列表。'}
            </p>
          </div>
          <label className="modal-full">
            高级请求参数（JSON，可选）
            <textarea
              aria-label="高级请求参数（JSON，可选）"
              value={draft.request_options}
              onChange={(event) => setDraft({ ...draft, request_options: event.target.value })}
              placeholder='例如：{"thinking":{"type":"disabled"}}'
              rows={5}
              spellCheck={false}
            />
            <span className="modal-hint">留空则只发送模型、消息与默认 max_tokens；填写的 JSON 对象会合并进请求体。</span>
          </label>
          <label className="modal-full">
            API Key{apiKeyRequired ? '' : '（可选）'}
            <input
              value={draft.api_key}
              onChange={(event) => setDraft({ ...draft, api_key: event.target.value })}
              type="password"
              autoComplete="off"
              placeholder={activePreset?.apiKeyPlaceholder ?? 'sk-...'}
              required={apiKeyRequired}
            />
          </label>
          </div>
          <div className="modal-actions ai-config-form-actions">
            <button type="button" className="ghost" onClick={onClose}>
              取消
            </button>
            <button className="primary" disabled={saving}>
              {saving ? '保存中' : '保存'}
            </button>
          </div>
        </form>
    </AnimatedModal>
  );
}

function AIConfigPanel({ focused }: { focused: boolean }) {
  const [modal, setModal] = useState<AIConfigModalTarget | null>(null);
  const { showToast } = useToast();
  const [testingId, setTestingId] = useState<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const loadAIConfigs = useCallback(
    (page: number, pageSize: PageSizeOption): Promise<PaginatedResult<AIConfig>> =>
      api.aiConfigs(page, pageSize),
    []
  );
  const pagination = useServerPagination<AIConfig>(loadAIConfigs, {
    onError: (err) => showToast(messageOf(err), 'error')
  });
  const { items: configs, loading, reload } = pagination;

  useEffect(() => {
    if (focused) panelRef.current?.scrollIntoView?.({ block: 'start' });
  }, [focused, loading]);

  async function testConfig(cfg: AIConfig) {
    setTestingId(cfg.id);
    try {
      const result = await api.testAIConfig(cfg.id);
      if (result.ok) {
        showToast(result.message || `「${cfg.name}」API 连通正常`);
      } else {
        showToast(result.error || 'API 连通检查失败', 'error');
      }
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setTestingId(null);
    }
  }

  async function deleteConfig(cfg: AIConfig) {
    try {
      await api.deleteAIConfig(cfg.id);
      showToast('AI 配置已删除');
      await reload();
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  const rowBusy = testingId !== null;

  return (
    <section ref={panelRef} className="settings-panel" aria-labelledby="ai-config-title">
      <div className="settings-panel-header">
        <h2 id="ai-config-title">
          <Bot size={20} aria-hidden="true" />
          AI 配置
        </h2>
        <button type="button" className="ghost" onClick={() => setModal({ mode: 'create' })}>
          <Plus size={16} aria-hidden="true" />
          新增配置
        </button>
      </div>
      <p className="muted">OpenAI 兼容的模型接入，用于下载完成后的重命名。</p>
      {modal && (
        <AIConfigModal
          key={modal.mode === 'edit' ? modal.configId : 'create'}
          target={modal}
          configs={configs}
          onClose={() => setModal(null)}
          onSuccess={async () => {
            await reload();
            showToast(modal.mode === 'create' ? 'AI 配置已创建' : 'AI 配置已更新');
          }}
        />
      )}
      {configs.length === 0 ? (
        <p className="muted">{loading ? '正在加载…' : '暂无 AI 配置'}</p>
      ) : (
        <ul className="ai-config-list">
          {configs.map((cfg) => (
            <li key={cfg.id}>
              <div>
                <TruncatedText className="ai-config-name">{cfg.name}</TruncatedText>
                <span className="muted">
                  {cfg.model}
                  {cfg.request_options?.trim() ? ' · 已设高级参数' : ''}
                </span>
              </div>
              <button type="button" className="ghost" disabled={rowBusy} onClick={() => void testConfig(cfg)}>
                <ShieldCheck size={16} className={testingId === cfg.id ? 'icon-spinning' : undefined} aria-hidden="true" />
                检查连通
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`编辑 ${cfg.name}`}
                title="编辑"
                disabled={rowBusy}
                onClick={() => setModal({ mode: 'edit', configId: cfg.id })}
              >
                <SquarePen size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button icon-button--danger"
                aria-label={`删除 ${cfg.name}`}
                title="删除"
                disabled={rowBusy}
                onClick={() => void deleteConfig(cfg)}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(pagination.totalPages > 1 || pagination.page > 1) && (
        <PaginationBar
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalPages={pagination.totalPages}
          totalItems={pagination.total}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      )}
    </section>
  );
}

function AppearancePanel() {
  return (
    <div className="settings-panel">
      <ThemePicker variant="panel" />
    </div>
  );
}

function SettingsView({
  user,
  setUser,
  authOptions,
  focusAIConfig,
  onCopyEnv
}: {
  user: User;
  setUser: (user: User | null) => void;
  authOptions: AuthOptions | null;
  focusAIConfig: boolean;
  onCopyEnv: () => void;
}) {
  const [proxyURL, setProxyURL] = useState('');
  const [runtimeServiceConfig, setRuntimeServiceConfig] = useState<RuntimeServiceConfig>({
    aria2_rpc_url: '',
    aria2_rpc_secret: '',
    feishu_app_id: '',
    feishu_app_secret: '',
    aria2_hook_secret: ''
  });
  const [prowlarrURL, setProwlarrURL] = useState('');
  const [prowlarrAPIKey, setProwlarrAPIKey] = useState('');
  const [prowlarrDownloadDir, setProwlarrDownloadDir] = useState('');
  const [prowlarrTVDownloadDir, setProwlarrTVDownloadDir] = useState('');
  const [prowlarrMovieRename, setProwlarrMovieRename] = useState(false);
  const [prowlarrTMDBKey, setProwlarrTMDBKey] = useState('');
  const [prowlarrIndexerIDs, setProwlarrIndexerIDs] = useState<number[]>([]);
  const [prowlarrTesting, setProwlarrTesting] = useState(false);
  const [openSubtitlesUsername, setOpenSubtitlesUsername] = useState('');
  const [openSubtitlesPassword, setOpenSubtitlesPassword] = useState('');
  const [openSubtitlesApiKey, setOpenSubtitlesApiKey] = useState('');
  const [openSubtitlesDownloadDir, setOpenSubtitlesDownloadDir] = useState('');
  const [openSubtitlesShowPassword, setOpenSubtitlesShowPassword] = useState(false);
  const [openSubtitlesError, setOpenSubtitlesError] = useState('');
  const [feishuNotifyType, setFeishuNotifyType] = useState<'' | 'webhook' | 'api'>('');
  const [feishuWebhook, setFeishuWebhook] = useState('');
  const [feishuReceiveOpenID, setFeishuReceiveOpenID] = useState('');
  const [feishuReceiveTargets, setFeishuReceiveTargets] = useState('');
  const [feishuCompleteTitle, setFeishuCompleteTitle] = useState('[Feed Puller 下载完成]');
  const [feishuFailTitle, setFeishuFailTitle] = useState('[Feed Puller 下载失败]');
  const [feishuProwlarrCompleteTitle, setFeishuProwlarrCompleteTitle] = useState('[Feed Puller Prowlarr 下载完成]');
  const [feishuProwlarrFailTitle, setFeishuProwlarrFailTitle] = useState('[Feed Puller Prowlarr 下载失败]');
  const [feishuProwlarrCompleteBody, setFeishuProwlarrCompleteBody] = useState('**类型**: {{media_type}}\n**标题**: {{title}}\n**路径**: {{path}}');
  const [feishuProwlarrFailBody, setFeishuProwlarrFailBody] = useState('**类型**: {{media_type}}\n**标题**: {{title}}\n**错误**: {{error}}');
  const [feishuIncludeSubscription, setFeishuIncludeSubscription] = useState(true);
  const [feishuIncludeTitle, setFeishuIncludeTitle] = useState(true);
  const [feishuIncludePath, setFeishuIncludePath] = useState(true);
  const [feishuNotifyOnFail, setFeishuNotifyOnFail] = useState(true);
  const [feishuUseCard, setFeishuUseCard] = useState(true);
  const [feishuBatchWindow, setFeishuBatchWindow] = useState(30);
  const [feishuNotifySaving, setFeishuNotifySaving] = useState(false);
  const [feishuNotifyTesting, setFeishuNotifyTesting] = useState(false);
  const { showToast } = useToast();
  const [bindFeishuAuthUrl, setBindFeishuAuthUrl] = useState<string | null>(null);
  const [bindModalOpen, setBindModalOpen] = useState(false);
  const feishuLabel = useMemo(() => (user.feishu_bound ? user.feishu_name || user.feishu_open_id || '已绑定' : '未绑定'), [user]);

  useEffect(() => {
    api.proxy().then((data) => setProxyURL(data.proxy_url)).catch((err) => showToast(messageOf(err), 'error'));
    api.runtimeServiceConfig()
      .then((data) =>
        setRuntimeServiceConfig({
          aria2_rpc_url: data.aria2_rpc_url ?? '',
          aria2_rpc_secret: data.aria2_rpc_secret ?? '',
          feishu_app_id: data.feishu_app_id ?? '',
          feishu_app_secret: data.feishu_app_secret ?? '',
          aria2_hook_secret: data.aria2_hook_secret ?? ''
        })
      )
      .catch((err) => showToast(messageOf(err), 'error'));
    api.prowlarrConfig()
      .then((data) => {
        setProwlarrURL(data.url);
        setProwlarrAPIKey(data.api_key);
        setProwlarrDownloadDir(data.download_dir);
        setProwlarrTVDownloadDir(data.tv_download_dir);
        setProwlarrMovieRename(data.movie_rename_enabled);
        setProwlarrTMDBKey(data.tmdb_api_key);
        setProwlarrIndexerIDs(data.indexer_ids ?? []);
      })
      .catch((err) => showToast(messageOf(err), 'error'));
    api.openSubtitlesConfig()
      .then((data) => {
        setOpenSubtitlesUsername(data.username ?? '');
        setOpenSubtitlesPassword(data.password ?? '');
        setOpenSubtitlesApiKey(data.api_key ?? '');
        setOpenSubtitlesDownloadDir(data.download_dir ?? '');
      })
      .catch((err) => showToast(messageOf(err), 'error'));
    api.feishuNotifyConfig()
      .then((data) => {
        let notifyType: '' | 'webhook' | 'api' = data.feishu_notify_type || '';
        if (!notifyType && data.feishu_bot_webhook) notifyType = 'webhook';
        setFeishuNotifyType(notifyType);
        setFeishuWebhook(data.feishu_bot_webhook || '');
        setFeishuReceiveOpenID(data.feishu_receive_open_id || '');
        setFeishuReceiveTargets(data.feishu_receive_targets || '');
        setFeishuCompleteTitle(data.feishu_complete_title || '[Feed Puller 下载完成]');
        setFeishuFailTitle(data.feishu_fail_title || '[Feed Puller 下载失败]');
        setFeishuProwlarrCompleteTitle(data.feishu_prowlarr_complete_title || '[Feed Puller Prowlarr 下载完成]');
        setFeishuProwlarrFailTitle(data.feishu_prowlarr_fail_title || '[Feed Puller Prowlarr 下载失败]');
        setFeishuProwlarrCompleteBody(
          data.feishu_prowlarr_complete_body || '**类型**: {{media_type}}\n**标题**: {{title}}\n**路径**: {{path}}'
        );
        setFeishuProwlarrFailBody(
          data.feishu_prowlarr_fail_body || '**类型**: {{media_type}}\n**标题**: {{title}}\n**错误**: {{error}}'
        );
        setFeishuIncludeSubscription(data.feishu_include_subscription ?? true);
        setFeishuIncludeTitle(data.feishu_include_title ?? true);
        setFeishuIncludePath(data.feishu_include_path ?? true);
        setFeishuNotifyOnFail(data.feishu_notify_on_fail ?? true);
        setFeishuUseCard(data.feishu_use_interactive_card ?? true);
        setFeishuBatchWindow(data.feishu_batch_window_seconds ?? 30);
      })
      .catch((err) => showToast(messageOf(err), 'error'));
  }, [showToast]);

  const closeBindModal = useCallback(() => {
    setBindModalOpen(false);
    setBindFeishuAuthUrl(null);
  }, []);

  const handleBindSuccess = useCallback(async () => {
    closeBindModal();
    try {
      const fresh = await api.me();
      setUser(fresh);
      showToast('飞书账号绑定成功');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }, [closeBindModal, setUser, showToast]);

  useFeishuQR({
    authUrl: bindModalOpen ? bindFeishuAuthUrl : null,
    mode: 'bind',
    qrContainerId: 'feishuBindQRContainer',
    iframeContainerId: 'feishuBindIframeContainer',
    onBindSuccess: handleBindSuccess,
    onError: (message) => {
      closeBindModal();
      showToast(message, 'error');
    }
  });

  async function saveProxy(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api.saveProxy(proxyURL);
      setProxyURL(saved.proxy_url);
      showToast('代理设置已保存');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function saveRuntimeServiceConfig(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api.saveRuntimeServiceConfig(runtimeServiceConfig);
      setRuntimeServiceConfig(saved);
      showToast('运行时服务配置已保存并立即生效');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function saveProwlarr(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api.saveProwlarrConfig({
        url: prowlarrURL,
        api_key: prowlarrAPIKey,
        download_dir: prowlarrDownloadDir,
        tv_download_dir: prowlarrTVDownloadDir,
        movie_rename_enabled: prowlarrMovieRename,
        tmdb_api_key: prowlarrTMDBKey,
        indexer_ids: prowlarrIndexerIDs
      });
      setProwlarrURL(saved.url);
      setProwlarrAPIKey(saved.api_key);
      setProwlarrDownloadDir(saved.download_dir);
      setProwlarrTVDownloadDir(saved.tv_download_dir);
      setProwlarrMovieRename(saved.movie_rename_enabled);
      setProwlarrTMDBKey(saved.tmdb_api_key);
      setProwlarrIndexerIDs(saved.indexer_ids ?? []);
      showToast('Prowlarr 设置已保存');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function saveOpenSubtitles(event: FormEvent) {
    event.preventDefault();
    setOpenSubtitlesError('');
    try {
      const saved = await api.saveOpenSubtitlesConfig({
        username: openSubtitlesUsername,
        password: openSubtitlesPassword,
        api_key: openSubtitlesApiKey,
        download_dir: openSubtitlesDownloadDir
      });
      setOpenSubtitlesUsername(saved.username ?? '');
      setOpenSubtitlesPassword(saved.password ?? '');
      setOpenSubtitlesApiKey(saved.api_key ?? '');
      setOpenSubtitlesDownloadDir(saved.download_dir ?? '');
      showToast('OpenSubtitles 设置已保存');
    } catch (err) {
      setOpenSubtitlesError(messageOf(err));
    }
  }

  async function testProwlarrConnection() {
    setProwlarrTesting(true);
    try {
      const result = await api.testProwlarr({ url: prowlarrURL, api_key: prowlarrAPIKey });
      if (result.ok) {
        showToast(result.message || 'Prowlarr 连通正常');
      } else {
        showToast(result.error || '连接失败', 'error');
      }
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setProwlarrTesting(false);
    }
  }

  async function saveFeishuNotify(event: FormEvent) {
    event.preventDefault();
    setFeishuNotifySaving(true);
    try {
      const saved = await api.saveFeishuNotifyConfig({
        feishu_notify_type: feishuNotifyType,
        feishu_bot_webhook: feishuWebhook,
        feishu_receive_open_id: feishuReceiveOpenID,
        feishu_receive_targets: feishuReceiveTargets,
        feishu_complete_title: feishuCompleteTitle,
        feishu_fail_title: feishuFailTitle,
        feishu_prowlarr_complete_title: feishuProwlarrCompleteTitle,
        feishu_prowlarr_fail_title: feishuProwlarrFailTitle,
        feishu_prowlarr_complete_body: feishuProwlarrCompleteBody,
        feishu_prowlarr_fail_body: feishuProwlarrFailBody,
        feishu_include_subscription: feishuIncludeSubscription,
        feishu_include_title: feishuIncludeTitle,
        feishu_include_path: feishuIncludePath,
        feishu_notify_on_fail: feishuNotifyOnFail,
        feishu_use_interactive_card: feishuUseCard,
        feishu_batch_window_seconds: feishuBatchWindow
      });
      let notifyType: '' | 'webhook' | 'api' = saved.feishu_notify_type || '';
      if (!notifyType && saved.feishu_bot_webhook) notifyType = 'webhook';
      setFeishuNotifyType(notifyType);
      setFeishuWebhook(saved.feishu_bot_webhook || '');
      setFeishuReceiveOpenID(saved.feishu_receive_open_id || '');
      setFeishuReceiveTargets(saved.feishu_receive_targets || '');
      setFeishuCompleteTitle(saved.feishu_complete_title || '[Feed Puller 下载完成]');
      setFeishuFailTitle(saved.feishu_fail_title || '[Feed Puller 下载失败]');
      setFeishuProwlarrCompleteTitle(saved.feishu_prowlarr_complete_title || '[Feed Puller Prowlarr 下载完成]');
      setFeishuProwlarrFailTitle(saved.feishu_prowlarr_fail_title || '[Feed Puller Prowlarr 下载失败]');
      setFeishuProwlarrCompleteBody(
        saved.feishu_prowlarr_complete_body || '**类型**: {{media_type}}\n**标题**: {{title}}\n**路径**: {{path}}'
      );
      setFeishuProwlarrFailBody(
        saved.feishu_prowlarr_fail_body || '**类型**: {{media_type}}\n**标题**: {{title}}\n**错误**: {{error}}'
      );
      setFeishuIncludeSubscription(saved.feishu_include_subscription ?? true);
      setFeishuIncludeTitle(saved.feishu_include_title ?? true);
      setFeishuIncludePath(saved.feishu_include_path ?? true);
      setFeishuNotifyOnFail(saved.feishu_notify_on_fail ?? true);
      setFeishuUseCard(saved.feishu_use_interactive_card ?? true);
      setFeishuBatchWindow(saved.feishu_batch_window_seconds ?? 30);
      showToast('飞书通知设置已保存');
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setFeishuNotifySaving(false);
    }
  }

  async function testFeishuNotify() {
    setFeishuNotifyTesting(true);
    try {
      const result = await api.testFeishuNotify();
      showToast(result.message || '测试消息已发送');
    } catch (err) {
      showToast(messageOf(err), 'error');
    } finally {
      setFeishuNotifyTesting(false);
    }
  }

  async function startBind() {
    try {
      const data = await api.getFeishuBindUrl();
      setBindFeishuAuthUrl(data.goto ?? null);
      setBindModalOpen(true);
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  async function unbind() {
    try {
      await api.unbindFeishu();
      const fresh = await api.me();
      setUser(fresh);
      showToast('飞书账号已解绑');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  }

  const bindFeishuModal =
    bindModalOpen && bindFeishuAuthUrl ? (
      <AnimatedModal onClose={closeBindModal} ariaLabelledBy="bind-feishu-title" panelClassName="bind-feishu-modal">
        <h3 id="bind-feishu-title" className="bind-feishu-title">
          <span className="bind-feishu-icon" aria-hidden>
            <Sparkles size={16} />
          </span>
          绑定飞书
        </h3>
        <p className="bind-feishu-desc">使用飞书 App 扫码，可将飞书账号绑定到当前用户</p>
        <div id="feishuBindIframeContainer" className="feishu-iframe-host" aria-hidden />
        <div id="feishuBindQRContainer" className="feishu-qr-inline bind-feishu-qr-sdk" />
        <button type="button" className="bind-feishu-close" onClick={closeBindModal}>
          关闭
        </button>
      </AnimatedModal>
    ) : null;

  return (
    <section className="view">
      <header className="view-header">
        <h1>设置</h1>
      </header>
      <div className="settings-grid">
        {authOptions != null && (
          <FeishuLoginSetupGuide user={user} authOptions={authOptions} onBind={startBind} onCopyEnv={() => onCopyEnv()} />
        )}
        <AppearancePanel />
        <AIConfigPanel focused={focusAIConfig} />
        <form className="settings-panel" onSubmit={saveProxy}>
          <h2>全局代理</h2>
          <p className="muted">只用于拉取 RSS，不参与 aria2 RPC 或实际下载。</p>
          <label>
            HTTP/HTTPS 代理地址
            <input value={proxyURL} onChange={(event) => setProxyURL(event.target.value)} placeholder="http://user:pass@127.0.0.1:7890" />
          </label>
          <button className="primary">保存代理</button>
        </form>
        <form className="settings-panel" onSubmit={saveRuntimeServiceConfig}>
          <h2>运行时服务配置</h2>
          <label>
            ARIA2_RPC_URL
            <input
              value={runtimeServiceConfig.aria2_rpc_url}
              onChange={(event) => setRuntimeServiceConfig({ ...runtimeServiceConfig, aria2_rpc_url: event.target.value })}
              placeholder="http://127.0.0.1:6800/jsonrpc"
            />
          </label>
          <label>
            ARIA2_RPC_SECRET
            <input
              value={runtimeServiceConfig.aria2_rpc_secret}
              onChange={(event) => setRuntimeServiceConfig({ ...runtimeServiceConfig, aria2_rpc_secret: event.target.value })}
            />
          </label>
          <label>
            FEISHU_APP_ID
            <input
              value={runtimeServiceConfig.feishu_app_id}
              onChange={(event) => setRuntimeServiceConfig({ ...runtimeServiceConfig, feishu_app_id: event.target.value })}
            />
          </label>
          <label>
            FEISHU_APP_SECRET
            <input
              value={runtimeServiceConfig.feishu_app_secret}
              onChange={(event) => setRuntimeServiceConfig({ ...runtimeServiceConfig, feishu_app_secret: event.target.value })}
            />
          </label>
          <label>
            ARIA2_HOOK_SECRET
            <input
              value={runtimeServiceConfig.aria2_hook_secret}
              onChange={(event) => setRuntimeServiceConfig({ ...runtimeServiceConfig, aria2_hook_secret: event.target.value })}
            />
          </label>
          <button className="primary">保存运行时服务配置</button>
        </form>
        <form className="settings-panel" onSubmit={saveProwlarr}>
          <h2>Prowlarr 搜索</h2>
          <label>
            Prowlarr 地址
            <input value={prowlarrURL} onChange={(event) => setProwlarrURL(event.target.value)} placeholder="http://127.0.0.1:9696" />
          </label>
          <label>
            API Key
            <input value={prowlarrAPIKey} onChange={(event) => setProwlarrAPIKey(event.target.value)} placeholder="在 Prowlarr 设置中获取" />
          </label>
          <label>
            电影保存目录
            <input
              value={prowlarrDownloadDir}
              onChange={(event) => setProwlarrDownloadDir(event.target.value)}
              placeholder="/data/movies"
            />
          </label>
          <label>
            剧集保存目录
            <input
              value={prowlarrTVDownloadDir}
              onChange={(event) => setProwlarrTVDownloadDir(event.target.value)}
              placeholder="留空则与电影目录相同"
            />
          </label>
          <label>
            TMDB API Key（用于封面海报与电影/剧集重命名）
            <input value={prowlarrTMDBKey} onChange={(event) => setProwlarrTMDBKey(event.target.value)} placeholder="可选，建议填写" />
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={prowlarrMovieRename}
              onChange={(event) => setProwlarrMovieRename(event.target.checked)}
            />
            电影下载完成后重命名为「标题 (年份).ext」
          </label>
          <div className="horizontal-actions">
            <button type="button" className="ghost" disabled={prowlarrTesting} onClick={testProwlarrConnection}>
              {prowlarrTesting ? '测试中…' : '测试连接'}
            </button>
            <button className="primary">保存 Prowlarr</button>
          </div>
        </form>
        <form className="settings-panel" onSubmit={saveOpenSubtitles}>
          <h2>OpenSubtitles</h2>
          {openSubtitlesError ? <p role="alert" className="inline-error">{openSubtitlesError}</p> : null}
          <label>
            用户名
            <input
              value={openSubtitlesUsername}
              onChange={(event) => setOpenSubtitlesUsername(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label>
            密码
            <div className="horizontal-actions">
              <input
                value={openSubtitlesPassword}
                type={openSubtitlesShowPassword ? 'text' : 'password'}
                autoComplete="off"
                onChange={(event) => setOpenSubtitlesPassword(event.target.value)}
              />
              <button
                type="button"
                className="ghost"
                aria-label={openSubtitlesShowPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setOpenSubtitlesShowPassword((show) => !show)}
              >
                {openSubtitlesShowPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          <label>
            API Key
            <input
              value={openSubtitlesApiKey}
              onChange={(event) => setOpenSubtitlesApiKey(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label>
            字幕下载目录
            <input
              value={openSubtitlesDownloadDir}
              onChange={(event) => setOpenSubtitlesDownloadDir(event.target.value)}
              placeholder="/data/subtitles"
            />
          </label>
          <button className="primary">保存 OpenSubtitles</button>
        </form>
        <div className="settings-panel">
          <h2>飞书备用登录</h2>
          <p className="muted">当前状态：{feishuLabel}</p>
          <div className="horizontal-actions">
            <button type="button" className="primary-link" onClick={startBind}>
              <ShieldCheck size={16} />
              绑定飞书
            </button>
            {user.feishu_bound && (
              <button className="ghost" onClick={unbind}>
                解绑
              </button>
            )}
          </div>
        </div>
        <form className="settings-panel" onSubmit={saveFeishuNotify}>
          <h2>飞书下载通知</h2>
          <p className="muted">下载完成或失败时发送通知。支持 Webhook 或服务端 API，可配置模板、批量合并与 interactive 卡片。</p>
          <label>
            通知方式
            <select className="form-select" value={feishuNotifyType} onChange={(event) => setFeishuNotifyType((event.target.value || '') as '' | 'webhook' | 'api')}>
              <option value="">关闭</option>
              <option value="webhook">Webhook（自定义机器人）</option>
              <option value="api">服务端 API（飞书开放平台）</option>
            </select>
          </label>
          {feishuNotifyType === 'webhook' && (
            <>
              <label>
                Webhook URL
                <input
                  value={feishuWebhook}
                  onChange={(event) => setFeishuWebhook(event.target.value)}
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                />
              </label>
              <p className="muted">在飞书群中添加「自定义机器人」，选择 Webhook 方式即可获取地址。</p>
            </>
          )}
          {feishuNotifyType === 'api' && (
            <>
              <p className="muted">
                使用环境变量中的飞书应用（FEISHU_APP_ID / FEISHU_APP_SECRET）。支持多个接收者（每行一个）。
              </p>
              <label>
                主接收者 open_id（可选）
                <input
                  value={feishuReceiveOpenID}
                  onChange={(event) => setFeishuReceiveOpenID(event.target.value)}
                  placeholder={user.feishu_open_id || 'ou_xxxxxxxx'}
                />
              </label>
              <label>
                额外接收者（每行一个）
                <textarea
                  value={feishuReceiveTargets}
                  onChange={(event) => setFeishuReceiveTargets(event.target.value)}
                  placeholder={'open_id:ou_xxx\nchat_id:oc_xxx'}
                  rows={3}
                />
              </label>
            </>
          )}
          <label>
            完成通知标题模板
            <input value={feishuCompleteTitle} onChange={(event) => setFeishuCompleteTitle(event.target.value)} placeholder="[Feed Puller 下载完成]" />
          </label>
          <label>
            失败通知标题模板
            <input value={feishuFailTitle} onChange={(event) => setFeishuFailTitle(event.target.value)} placeholder="[Feed Puller 下载失败]" />
          </label>
          <h3>Prowlarr 独立模板</h3>
          <p className="muted">Prowlarr 搜索下载完成/失败时使用以下标题与正文模板；RSS 订阅仍使用上方字段开关组装正文。</p>
          <label>
            Prowlarr 完成标题模板
            <input
              value={feishuProwlarrCompleteTitle}
              onChange={(event) => setFeishuProwlarrCompleteTitle(event.target.value)}
              placeholder="[Feed Puller Prowlarr 下载完成]"
            />
          </label>
          <label>
            Prowlarr 失败标题模板
            <input
              value={feishuProwlarrFailTitle}
              onChange={(event) => setFeishuProwlarrFailTitle(event.target.value)}
              placeholder="[Feed Puller Prowlarr 下载失败]"
            />
          </label>
          <label>
            Prowlarr 完成正文模板
            <textarea
              value={feishuProwlarrCompleteBody}
              onChange={(event) => setFeishuProwlarrCompleteBody(event.target.value)}
              placeholder={'**类型**: {{media_type}}\n**标题**: {{title}}\n**路径**: {{path}}'}
              rows={3}
            />
          </label>
          <label>
            Prowlarr 失败正文模板
            <textarea
              value={feishuProwlarrFailBody}
              onChange={(event) => setFeishuProwlarrFailBody(event.target.value)}
              placeholder={'**类型**: {{media_type}}\n**标题**: {{title}}\n**错误**: {{error}}'}
              rows={3}
            />
          </label>
          <p className="muted">模板变量：{'{{subscription}}'}、{'{{title}}'}、{'{{path}}'}、{'{{error}}'}、{'{{count}}'}、{'{{media_type}}'}</p>
          <div className="checkbox-grid">
            <label className="checkbox-row">
              <input type="checkbox" checked={feishuIncludeSubscription} onChange={(event) => setFeishuIncludeSubscription(event.target.checked)} />
              包含订阅名
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={feishuIncludeTitle} onChange={(event) => setFeishuIncludeTitle(event.target.checked)} />
              包含条目标题
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={feishuIncludePath} onChange={(event) => setFeishuIncludePath(event.target.checked)} />
              包含文件路径
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={feishuNotifyOnFail} onChange={(event) => setFeishuNotifyOnFail(event.target.checked)} />
              下载失败时也通知
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={feishuUseCard} onChange={(event) => setFeishuUseCard(event.target.checked)} />
              使用 interactive 卡片
            </label>
          </div>
          <label>
            批量合并窗口（秒，0 表示立即发送）
            <NumberInput
              min={0}
              max={300}
              value={feishuBatchWindow}
              emptyValue={0}
              onValueChange={setFeishuBatchWindow}
              placeholder="立即发送"
            />
          </label>
          <div className="horizontal-actions">
            <button
              type="button"
              className="ghost"
              disabled={
                feishuNotifyTesting ||
                !feishuNotifyType ||
                (feishuNotifyType === 'webhook' && !feishuWebhook.trim()) ||
                (feishuNotifyType === 'api' &&
                  !feishuReceiveOpenID.trim() &&
                  !feishuReceiveTargets.trim() &&
                  !user.feishu_bound)
              }
              onClick={testFeishuNotify}
            >
              {feishuNotifyTesting ? '发送中…' : '测试发送'}
            </button>
            <button className="primary" disabled={feishuNotifySaving}>
              {feishuNotifySaving ? '保存中…' : '保存通知设置'}
            </button>
          </div>
        </form>
      </div>
      {bindFeishuModal}
    </section>
  );
}
