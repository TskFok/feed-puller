import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = process.cwd().endsWith('/web') ? process.cwd() : `${process.cwd()}/web`;
const styles = readFileSync(`${root}/src/styles.css`, 'utf8');

describe('modal surface styles', () => {
  it('弹窗与 Toast 使用不透明的主题底色，避免透出后方内容', () => {
    expect(styles).toMatch(/\.modal-panel \{[^}]*background: var\(--panel\);/);
    expect(styles).toMatch(/\.toast \{[^}]*background: var\(--ink\);/);
    expect(styles).not.toContain('backdrop-filter');
  });

  it('弹窗遮罩使用专用背景以压低后方内容', () => {
    expect(styles).toMatch(/\.modal-overlay \{[^}]*background: var\(--overlay\);/);
  });
});
