import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { NumberInput } from './NumberInput';

function Harness({ initial, emptyValue, onValue }: { initial: number; emptyValue: number; onValue?: (value: number) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <NumberInput
        aria-label="数值"
        value={value}
        emptyValue={emptyValue}
        onValueChange={(next) => {
          setValue(next);
          onValue?.(next);
        }}
      />
      <button type="button" onClick={() => setValue(45)}>
        外部更新
      </button>
    </>
  );
}

function input() {
  return screen.getByLabelText<HTMLInputElement>('数值');
}

describe('NumberInput', () => {
  it.each([0, 1, 30])('清空后保持空白，并上报留空值 %i', (emptyValue) => {
    const onValue = vi.fn();
    render(<Harness initial={12} emptyValue={emptyValue} onValue={onValue} />);
    expect(input().value).toBe('12');

    fireEvent.change(input(), { target: { value: '' } });
    expect(input().value).toBe('');
    expect(onValue).toHaveBeenLastCalledWith(emptyValue);
  });

  it('清空后可直接输入新数值，包括负数', () => {
    const onValue = vi.fn();
    render(<Harness initial={0} emptyValue={0} onValue={onValue} />);

    fireEvent.change(input(), { target: { value: '' } });
    fireEvent.change(input(), { target: { value: '-12' } });
    expect(input().value).toBe('-12');
    expect(onValue).toHaveBeenLastCalledWith(-12);
  });

  it('外部值更新后显示新值', () => {
    render(<Harness initial={12} emptyValue={0} />);
    fireEvent.change(input(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '外部更新' }));
    expect(input().value).toBe('45');
  });
});
