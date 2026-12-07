import type { ReactNode } from 'react';
import { Checkbox, Input, InputNumber, Select, Tooltip } from 'antd';
import { tokens } from '@/theme/tokens';

interface NumCellProps {
  value: number | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  width?: number;
  title?: string;
}

export function NumCell({ value, onChange, min, max, width = 78, title }: NumCellProps) {
  const input = (
    <InputNumber
      size="small"
      value={value}
      min={min}
      max={max}
      style={{ width }}
      onChange={v => onChange(Number(v ?? 0))}
    />
  );
  return title ? <Tooltip title={title}>{input}</Tooltip> : input;
}

export function StrCell({
  value, onChange, width = 140, placeholder,
}: { value: string | undefined; onChange: (v: string) => void; width?: number; placeholder?: string }) {
  return (
    <Input
      size="small"
      value={value ?? ''}
      placeholder={placeholder}
      style={{ width }}
      onChange={e => onChange(e.target.value)}
    />
  );
}

export function BoolCell({ value, onChange }: { value: boolean | undefined; onChange: (v: boolean) => void }) {
  return <Checkbox checked={value !== false} onChange={e => onChange(e.target.checked)} />;
}

export function SelectCell<T extends string | number>({
  value, options, onChange, width = 120,
}: {
  value: T;
  options: Array<{ label: ReactNode; value: T }>;
  onChange: (v: T) => void;
  width?: number;
}) {
  return (
    <Select
      size="small"
      value={value}
      options={options}
      style={{ width }}
      onChange={v => onChange(v as T)}
    />
  );
}

export function InlineHint({ children }: { children: ReactNode }) {
  return <div style={{ color: tokens.color.textMuted, fontSize: 12 }}>{children}</div>;
}
