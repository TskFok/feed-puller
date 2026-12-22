import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const sub = (id: number, name: string, extra: object = {}) => ({
  id,
  name,
  feed_url: 'https://example.test/feed.xml',
  enabled: true,
  poll_interval_minutes: 30,
  poll_cron: '',
  poll_cron_timezone: 'UTC',
  download_dir: '/data',
  include_keywords: '',
  exclude_keywords: '',
  use_proxy: false,
  rss_parser: 'generic',
  ...extra
});

const item = (id: number, title: string, status: string) => ({
  id,
  subscription_id: 1,
  title,
  link: '',
  download_url: 'magnet:?x',
  download_status: status,
  created_at: '2026-05-19T10:00:00Z'
});

const activeRow = {
  id: 5,
  item_id: 101,
  subscription_id: 1,
  subscription_name: '芙莉莲',
  title: 'Frieren - 05 [1080p]',
  url: '',
  dir: '/data',
  aria2_gid: 'g',
  submitted_at: '2026-05-19T10:00:00Z',
  aria2_status: 'active',
  completed_length: 500,
  total_length: 1000,
  download_speed: 1024,
  progress_percent: 50
};

let routes: Record<string, unknown>;
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, page_size: 30 });
const calls = () => vi.mocked(fetch).mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url).split('?')[0]}`);

describe('片库与订阅详情', () => {
  beforeEach(() => {
    routes = {
      'GET /api/auth/me': { id: 1, email: 'u@test.dev', feishu_bound: true },
      'GET /api/subscriptions': page([
        sub(1, '芙莉莲', { item_stats: { total: 12, waiting: 2, problem: 1 } }),
        sub(2, '药屋', { last_error: '502', item_stats: { total: 3, waiting: 1, problem: 0 } }),
        sub(3, '停更', { enabled: false, last_error: '502' })
      ]),
      'GET /api/subscriptions/ids': { ids: [1, 2, 3] },
      'GET /api/subscriptions/1': sub(1, '芙莉莲'),
      'GET /api/items': page([item(101, 'Frieren - 05 [1080p]', 'submitted'), item(102, 'Frieren - 04 [1080p]', 'pending')]),
      'GET /api/downloads/active': page([activeRow]),
      'GET /api/downloads/problems': { ...page([]), total: 3 }
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = routes[`${init?.method ?? 'GET'} ${String(input).split('?')[0]}`] ?? page([]);
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
  });

  it('首屏展示正在下载的一集，并链接到需要处理的下载', async () => {
    render(<App />);
    const hero = await screen.findByRole('region', { name: '正在下载' });
    expect(within(hero).getByRole('heading', { name: '芙莉莲' })).toBeInTheDocument();
    expect(within(hero).getByText('第 5 集正在下载')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /3 个下载需要处理/ })).toHaveAttribute('href', '#problems');
    expect(screen.getByLabelText('1 个进行中')).toBeInTheDocument();
  });

  it('封面角标只显示最需要关注的一项', async () => {
    render(<App />);
    expect(within(await screen.findByRole('article', { name: '芙莉莲' })).getByText('2 集待下载')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: '药屋' })).getByText('拉取失败')).toBeInTheDocument();
    const disabled = screen.getByRole('article', { name: '停更' });
    expect(within(disabled).getByText('已停用')).toBeInTheDocument();
    expect(within(disabled).queryByText('拉取失败')).not.toBeInTheDocument();
  });

  it('全部拉取只请求已启用的订阅', async () => {
    render(<App />);
    await screen.findByRole('article', { name: '芙莉莲' });
    fireEvent.click(screen.getByRole('button', { name: '全部拉取' }));
    await waitFor(() => {
      expect(calls()).toContain('POST /api/subscriptions/1/refresh');
      expect(calls()).toContain('POST /api/subscriptions/2/refresh');
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '全部拉取' })).toBeEnabled());
    expect(calls()).not.toContain('POST /api/subscriptions/3/refresh');
  });

  it('详情页列出剧集，下载中的一集显示进度，其余可直接下载', async () => {
    routes['POST /api/items/102/download'] = item(102, 'Frieren - 04 [1080p]', 'submitted');
    window.location.hash = '#subscriptions/1';
    render(<App />);
    expect(await screen.findByRole('heading', { name: '芙莉莲' })).toBeInTheDocument();
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下载 Frieren - 04 [1080p]' }));
    expect(await screen.findByText('已提交下载')).toBeInTheDocument();
    expect(calls()).toContain('POST /api/items/102/download');
  });

  it('停用时保留其他配置', async () => {
    routes['PUT /api/subscriptions/1'] = sub(1, '芙莉莲', { enabled: false });
    window.location.hash = '#subscriptions/1';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '停用' }));
    expect(await screen.findByRole('button', { name: '启用' })).toBeInTheDocument();
    const put = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({ name: '芙莉莲', download_dir: '/data', enabled: false });
  });

  it('#ai-config 打开设置页并包含 AI 配置', async () => {
    window.location.hash = '#ai-config';
    render(<App />);
    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AI 配置' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute('aria-current', 'page');
  });
});
