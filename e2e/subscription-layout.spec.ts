import { expect, test } from '@playwright/test';
import { mockLoggedIn, resetClientState } from './helpers/mock-api';

test('封面墙在窄屏排两列，卡片操作不超出卡片', async ({ page }) => {
  await resetClientState(page);
  await mockLoggedIn(page);
  await page.unroute('**/api/subscriptions**');
  await page.route('**/api/subscriptions**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 1,
            name: '订阅名称',
            feed_url: 'https://example.test/feed.xml',
            enabled: true,
            poll_interval_minutes: 30,
            poll_cron: '',
            poll_cron_timezone: 'UTC',
            download_dir: '/data',
            include_keywords: '',
            exclude_keywords: '',
            use_proxy: false
          }
        ],
        total: 1,
        page: 1,
        page_size: 20
      })
    })
  );

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '我的订阅' })).toBeVisible();

  const layout = await page.getByRole('article', { name: '订阅名称' }).evaluate((card) => {
    const cardRect = card.getBoundingClientRect();
    const buttonRect = card.querySelector('button')!.getBoundingClientRect();
    return {
      columns: getComputedStyle(card.parentElement!).gridTemplateColumns.split(' ').length,
      buttonInside: buttonRect.right <= cardRect.right + 0.5 && buttonRect.bottom <= cardRect.bottom + 0.5,
      buttonSize: Math.min(buttonRect.width, buttonRect.height)
    };
  });

  expect(layout.columns).toBe(2);
  expect(layout.buttonInside).toBe(true);
  expect(layout.buttonSize).toBeGreaterThanOrEqual(44);
});

test('订阅弹窗勾选项不会由行内留白切换', async ({ page }) => {
  await resetClientState(page);
  await mockLoggedIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: '新增订阅' }).click();

  const checkbox = page.getByRole('checkbox', { name: '启用此订阅' });
  const option = checkbox.locator('xpath=..');
  await expect(option).toHaveClass(/modal-check-option/);
  await expect(checkbox).toBeChecked();

  await option.scrollIntoViewIfNeeded();
  const box = await option.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width + 24, box!.y + box!.height / 2);
  await expect(checkbox).toBeChecked();

  await page.getByText('启用此订阅', { exact: true }).click();
  await expect(checkbox).not.toBeChecked();
});
