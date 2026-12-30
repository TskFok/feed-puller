import { useState, type InputHTMLAttributes } from 'react';

type NumberInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange'
> & {
  value: number;
  /** 输入框留空时上报的数值；仅影响数据，不会回填到输入框 */
  emptyValue: number;
  onValueChange: (value: number) => void;
};

/** 数字输入框：保留用户键入的原文，清空后保持空白，而不是立刻变回 0 或默认值。 */
export function NumberInput({ value, emptyValue, onValueChange, ...inputProps }: NumberInputProps) {
  const [text, setText] = useState(String(value));
  const parse = (raw: string) => (raw === '' ? emptyValue : Number(raw));
  // 原文与外部值不一致，说明值由外部更新（如接口加载完成），改为显示外部值
  const shown = parse(text) === value ? text : String(value);

  return (
    <input
      {...inputProps}
      type="number"
      value={shown}
      onChange={(event) => {
        setText(event.target.value);
        onValueChange(parse(event.target.value));
      }}
    />
  );
}
