import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProblemDownloadsView } from './ProblemDownloadsView';
import { RenameFilePickerModal } from './RenameFilePickerModal';
import { ToastProvider } from './Toast';

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const base = { subscription_id: 1, subscription_name: '动漫', occurred_at: '2026-01-01T00:00:00Z' };

describe('ProblemDownloadsView', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('展示异常条目并可重新提交或忽略', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).startsWith('/api/downloads/problems')) {
        return json({
          items: [
            { ...base, item_id: 7, title: '第1话', status: 'failed', error: 'tracker timeout', next_retry_at: '2026-01-01T00:05:00Z' },
            { ...base, item_id: 8, title: '第2话', status: 'lost' }
          ],
          total: 2,
          page: 1,
          page_size: 20
        });
      }
      return json({ items: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ToastProvider><ProblemDownloadsView /></ToastProvider>);

    expect(await screen.findByText('tracker timeout')).toBeInTheDocument();
    expect(screen.getByText('丢失')).toBeInTheDocument();
    expect(screen.getAllByText('不再自动重试')).toHaveLength(1);

    fireEvent.click(screen.getAllByRole('button', { name: '重新提交' })[0]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/items/7/download', expect.objectContaining({ method: 'POST' })));

    await waitFor(() => expect(screen.getAllByRole('button', { name: '忽略' })[1]).toBeEnabled());
    fireEvent.click(screen.getAllByRole('button', { name: '忽略' })[1]);
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input) === '/api/items/batch-status');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ item_ids: [8], download_status: 'submitted' });
    });
  });

  it('支持勾选单条或全选后批量忽略', async () => {
    let remaining = [
      { ...base, item_id: 7, title: '第1话', status: 'failed', error: 'tracker timeout', next_retry_at: '2026-01-01T00:05:00Z' },
      { ...base, item_id: 8, title: '第2话', status: 'lost' },
      { ...base, item_id: 9, title: '第3话', status: 'cancelled' }
    ];
    const onTotalChange = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/downloads/problems')) {
        return json({ items: remaining, total: remaining.length, page: 1, page_size: 30 });
      }
      if (String(input) === '/api/items/batch-status' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { item_ids: number[]; download_status: string };
        remaining = remaining.filter((item) => !body.item_ids.includes(item.item_id));
        return json({ items: body.item_ids.map((id) => ({ id, download_status: body.download_status })) });
      }
      return json({ items: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ToastProvider><ProblemDownloadsView onTotalChange={onTotalChange} /></ToastProvider>);

    expect(await screen.findByText('tracker timeout')).toBeInTheDocument();
    const batchButton = screen.getByRole('button', { name: '批量忽略（0）' });
    expect(batchButton).toBeDisabled();

    const selectAll = screen.getByRole('checkbox', { name: '全选（0/3）' }) as HTMLInputElement;
    const itemCheckboxes = screen.getAllByRole('checkbox').slice(1);
    expect(itemCheckboxes).toHaveLength(3);

    fireEvent.click(itemCheckboxes[0]);
    expect(selectAll.indeterminate).toBe(true);
    expect(screen.getByRole('checkbox', { name: '全选（1/3）' })).not.toBeChecked();

    fireEvent.click(itemCheckboxes[2]);
    expect(screen.getByRole('button', { name: '批量忽略（2）' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '批量忽略（2）' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input) === '/api/items/batch-status');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ item_ids: [7, 9], download_status: 'submitted' });
    });
    expect(await screen.findByText('已忽略 2 条')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '全选（0/1）' })).not.toBeChecked());
    expect(onTotalChange).toHaveBeenLastCalledWith(1);

    fireEvent.click(screen.getByRole('checkbox', { name: '全选（0/1）' }));
    expect(screen.getByRole('checkbox', { name: '全选（1/1）' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '批量忽略（1）' }));

    expect(await screen.findByText('没有需要处理的下载。失败的任务会先自动重试 3 次。')).toBeInTheDocument();
    expect(onTotalChange).toHaveBeenLastCalledWith(0);
  });

  it('批量忽略进行中禁用操作，失败时提示错误并保留勾选', async () => {
    let resolveBatch!: (res: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('/api/downloads/problems')) {
        return json({
          items: [
            { ...base, item_id: 7, title: '第1话', status: 'failed', error: 'timeout' },
            { ...base, item_id: 8, title: '第2话', status: 'lost' }
          ],
          total: 2,
          page: 1,
          page_size: 30
        });
      }
      if (String(input) === '/api/items/batch-status' && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          resolveBatch = resolve;
        });
      }
      return json({ items: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ToastProvider><ProblemDownloadsView /></ToastProvider>);

    expect(await screen.findByText('timeout')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '全选（0/2）' }));
    fireEvent.click(screen.getByRole('button', { name: '批量忽略（2）' }));

    expect(screen.getByRole('button', { name: '处理中…' })).toBeDisabled();
    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: '重新提交' })) {
      expect(button).toBeDisabled();
    }

    resolveBatch(new Response(JSON.stringify({ error: '批量更新失败' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));

    expect(await screen.findByText('批量更新失败')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '批量忽略（2）' })).toBeEnabled());
    expect(screen.getByRole('checkbox', { name: '全选（2/2）' })).toBeChecked();
  });
});

describe('RenameFilePickerModal', () => {
  it('选择文件后才能确认', () => {
    const onConfirm = vi.fn();
    render(
      <RenameFilePickerModal
        title="第1话"
        files={[{ path: '/data/a.mkv', name: 'a.mkv', size: 1024 ** 3, modified_at: '2026-01-01T00:00:00Z' }]}
        saving={false}
        onClose={() => {}}
        onConfirm={onConfirm}
      />
    );
    const confirm = screen.getByRole('button', { name: '重命名' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('radio'));
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith('/data/a.mkv');
  });
});
