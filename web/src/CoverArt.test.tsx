import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CoverArt } from './CoverArt';

it('同一 seed 的封面固定，不同 seed 有区别', () => {
  const markup = (seed: number) => {
    const { container, unmount } = render(<CoverArt seed={seed} />);
    // 渐变 id 每次渲染不同，不属于画面内容
    const html = container.innerHTML.replace(/(id="|url\(#)[^")]*/g, '$1');
    unmount();
    return html;
  };
  expect(markup(3)).toBe(markup(3));
  expect(new Set(Array.from({ length: 12 }, (_, seed) => markup(seed))).size).toBeGreaterThan(8);
});
