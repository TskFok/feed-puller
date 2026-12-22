// 项目未直接依赖 Node 类型；Vitest 运行时仍提供该内置模块。
// @ts-expect-error 缺少 @types/node 是测试编译配置的既有限制。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blendRgb, contrastRatio, parseHexColor, readThemeTokens } from './themeContrast';

declare const process: { cwd(): string };

const root = process.cwd().endsWith('/web') ? process.cwd() : `${process.cwd()}/web`;
const styles: string = readFileSync(`${root}/src/styles.css`, 'utf8');

const TEXT_PAIRS = [
  ['ink', 'bg'],
  ['ink', 'panel'],
  ['ink', 'hover'],
  ['mute', 'bg'],
  ['mute', 'panel'],
  ['mute', 'hover'],
  ['bad', 'bg'],
  ['bad', 'panel'],
  ['ok', 'panel'],
  ['warn', 'panel'],
  ['on-acc', 'acc']
] as const;

describe.each(['dark', 'light'] as const)('%s 主题对比度', (theme) => {
  const tokens = readThemeTokens(styles, theme);
  const color = (name: string) => parseHexColor(tokens[name]);

  it.each(TEXT_PAIRS)('文字 %s × %s ≥ 4.5:1', (text, surface) => {
    expect(contrastRatio(color(text), color(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['ok', 0.1],
    ['bad', 0.14]
  ] as const)('%s 色标签叠在自身浅底上 ≥ 4.5:1', (name, alpha) => {
    expect(contrastRatio(color(name), blendRgb(color(name), alpha, color('panel')))).toBeGreaterThanOrEqual(4.5);
  });

  it('焦点环与进度条的强调色 ≥ 3:1', () => {
    expect(contrastRatio(color('acc'), color('bg'))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(color('acc'), color('panel'))).toBeGreaterThanOrEqual(3);
  });
});

describe('themeContrast', () => {
  it('黑白对比为 21:1，非法颜色报错', () => {
    expect(contrastRatio(parseHexColor('#000000'), parseHexColor('#ffffff'))).toBeCloseTo(21);
    expect(() => parseHexColor('red')).toThrow(/Invalid hex color/);
  });
});
