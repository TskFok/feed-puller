import { expect, test } from '@playwright/test';
import { mockLoggedIn, resetClientState } from './helpers/mock-api';

test('订阅弹窗的数字字段清空后保持空白，可直接键入新值', async ({ page }) => {
  await resetClientState(page);
  await mockLoggedIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: '新增订阅' }).click();
  await page.getByRole('checkbox', { name: '启用 AI 重命名' }).check();

  for (const [label, typed] of [
    ['间隔（分钟）', '15'],
    ['季度', '2'],
    ['集数偏移', '-12']
  ]) {
    const field = page.getByRole('spinbutton', { name: label });
    await field.click();
    await field.press('End');
    await field.press('Backspace');
    await field.press('Backspace');
    await expect(field).toHaveValue('');
    await field.pressSequentially(typed);
    await expect(field).toHaveValue(typed);
  }

  const season = page.getByRole('spinbutton', { name: '季度' });
  await season.fill('');
  await season.blur();
  await expect(season).toHaveValue('');
  expect(await season.evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
});
