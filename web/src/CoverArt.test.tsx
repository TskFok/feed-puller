import { fireEvent, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Cover, CoverArt } from './CoverArt';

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

it('有海报时显示海报，加载失败后改用生成封面，换了地址会重新加载', () => {
  const { container, rerender } = render(<Cover seed={1} poster="/a" />);
  const image = () => container.querySelector('img');
  expect(image()).toHaveAttribute('src', '/a');
  expect(container.querySelector('svg')).toBeNull();

  fireEvent.error(image()!);
  expect(image()).toBeNull();
  expect(container.querySelector('svg')).toBeInTheDocument();

  rerender(<Cover seed={1} poster="/b" />);
  expect(image()).toHaveAttribute('src', '/b');
  rerender(<Cover seed={1} />);
  expect(container.querySelector('svg')).toBeInTheDocument();
});
