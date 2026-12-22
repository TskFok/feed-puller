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
