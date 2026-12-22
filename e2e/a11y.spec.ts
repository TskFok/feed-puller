import { test, expect } from '@playwright/test';
import { contrastRatio, type Rgb } from '../web/src/themeContrast';
import { mockLoggedIn, mockLoggedOut, resetClientState } from './helpers/mock-api';
import {
  mockProwlarrBatchDownload,
  mockProwlarrConfigured,
  mockProwlarrSearchResults,
  scrollAppWorkspace,
  virtualProwlarrRowsOverlap
} from './helpers/prowlarr';

test.describe('无障碍（未登录）', () => {
  test.beforeEach(async ({ page }) => {
    await resetClientState(page);
    await mockLoggedOut(page);
  });

  test('浅色主题登录页次要文字对比度 ≥4.5:1', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'feed-puller' })).toBeVisible();
    await page.getByRole('button', { name: '浅色' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const colors = await page.evaluate(() => ({
      text: getComputedStyle(document.querySelector('.login-panel .muted')!).color,
      background: getComputedStyle(document.body).backgroundColor
    }));
    const rgb = (value: string) => value.match(/\d+/g)!.slice(0, 3).map(Number) as Rgb;

    expect(contrastRatio(rgb(colors.text), rgb(colors.background))).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('无障碍与性能（已登录）', () => {
  test.beforeEach(async ({ page }) => {
    await resetClientState(page);
    await mockLoggedIn(page);
    await page.route('**/api/downloads/active**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 })
      })
    );
    await page.route('**/api/downloads/completed**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 })
      })
    );
  });

  test('prefers-reduced-motion 下模态无入场动画', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#subscriptions');
    await page.getByRole('button', { name: '新增订阅' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    const overlayAnimation = await page.locator('.modal-overlay').evaluate((el) => getComputedStyle(el).animationName);
    const panelAnimation = await page.locator('.modal-panel').evaluate((el) => getComputedStyle(el).animationName);
    expect(overlayAnimation).toBe('none');
    expect(panelAnimation).toBe('none');
  });

  test('Prowlarr 大量结果启用虚拟网格', async ({ page }) => {
    await mockProwlarrConfigured(page);
    await mockProwlarrSearchResults(page, 55);
    await page.goto('/#prowlarr');
    await page.getByLabel('关键词').fill('test');
    await page.getByRole('button', { name: '搜索', exact: true }).click();

    await expect(page.locator('.prowlarr-results-grid--virtual')).toBeVisible();
    const renderedCards = await page.locator('.prowlarr-release-card:not(.prowlarr-release-card--skeleton)').count();
    expect(renderedCards).toBeLessThan(55);
    expect(renderedCards).toBeGreaterThan(0);
  });

  test('Prowlarr 虚拟网格相邻行不重叠', async ({ page }) => {
    await mockProwlarrConfigured(page);
    await mockProwlarrSearchResults(page, 55);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/#prowlarr');
    await page.getByLabel('关键词').fill('test');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page.locator('.prowlarr-results-grid--virtual')).toBeVisible();

    expect(await virtualProwlarrRowsOverlap(page)).toBe(false);
  });

  test('Prowlarr 展开批量失败摘要后虚拟行仍不重叠', async ({ page }) => {
    await mockProwlarrConfigured(page);
    await mockProwlarrSearchResults(page, 55);
    await mockProwlarrBatchDownload(page, {
      successCount: 1,
      failures: [{ guid: 'guid-1', error: '该资源正在下载中' }]
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/#prowlarr');
    await page.getByLabel('关键词').fill('test');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page.locator('.prowlarr-results-grid--virtual')).toBeVisible();

    await page.getByRole('checkbox', { name: /全选/ }).check();
    await page.getByRole('button', { name: '批量下载' }).click();
    await expect(page.getByText(/本次提交：成功 1 条，失败 1 条/)).toBeVisible();
    await expect(page.locator('.prowlarr-batch-failures-list')).toBeVisible();

    await scrollAppWorkspace(page, 'bottom');
    await page.waitForTimeout(200);
    expect(await virtualProwlarrRowsOverlap(page)).toBe(false);
  });

  test('Prowlarr 超过动态阈值时启用虚拟网格', async ({ page }) => {
    await mockProwlarrConfigured(page);
    await mockProwlarrSearchResults(page, 35);
    await page.goto('/#prowlarr');
    await page.getByLabel('关键词').fill('test');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page.locator('.prowlarr-results-grid--virtual')).toBeVisible();
  });
});
