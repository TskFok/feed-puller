/** 主题颜色对比度计算；配色取自 styles.css，由 themeContrast.test.ts 校验。CI：`npm run check:contrast` */

export type Rgb = [number, number, number];

export function parseHexColor(hex: string): Rgb {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) throw new Error(`Invalid hex color: ${hex}`);
  return [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)];
}

export function blendRgb(foreground: Rgb, alpha: number, background: Rgb): Rgb {
  return foreground.map((channel, i) => Math.round(alpha * channel + (1 - alpha) * background[i])) as Rgb;
}

export function relativeLuminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [darker, lighter] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => x - y);
  return (lighter + 0.05) / (darker + 0.05);
}

/** 读取 styles.css 中某个主题块声明的十六进制颜色令牌 */
export function readThemeTokens(styles: string, theme: 'dark' | 'light'): Record<string, string> {
  const start = styles.indexOf(`html[data-theme='${theme}']`);
  const block = start < 0 ? '' : styles.slice(styles.indexOf('{', start), styles.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
}
