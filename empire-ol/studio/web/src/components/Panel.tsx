import type { ReactNode } from 'react';
import { Card } from 'antd';
import { tokens } from '@/theme/tokens';

interface PanelProps {
  title: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  size?: 'default' | 'small';
  bodyStyle?: React.CSSProperties;
  style?: React.CSSProperties;
}

/** 统一的内容面板：标题、额外操作、内边距保持一致。 */
export function Panel({ title, extra, children, size = 'small', bodyStyle, style }: PanelProps) {
  return (
    <Card
      size={size}
      title={title}
      extra={extra}
      style={style}
      styles={{ body: { padding: tokens.space.md, ...bodyStyle } }}
    >
      {children}
    </Card>
  );
}
