import type { ReactNode } from 'react';

/** 内容层的统一对象卡：左边图/徽标，右边名称、ID、标签和引用数。 */
export function ObjectGrid({ children }: { children: ReactNode }) {
  return <div className="obj-grid">{children}</div>;
}

export function ObjectCard({
  active, onClick, art, badge, title, sub, tags, refs, actions, tone,
}: {
  active?: boolean;
  onClick?: () => void;
  art?: ReactNode;
  badge?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  tags?: ReactNode;
  refs?: number;
  actions?: ReactNode;
  tone?: 'npc' | 'monster' | 'quest' | 'object' | 'portal';
}) {
  return (
    <div
      className={`obj-card${active ? ' active' : ''}${tone ? ` tone-${tone}` : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={e => { if (onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } }}
    >
      <div className="obj-card-art">
        {art}
        {badge ? <span className="obj-card-badge">{badge}</span> : null}
        {refs !== undefined ? <span className="obj-card-refs">{refs ? `${refs} 引用` : '未引用'}</span> : null}
      </div>
      <div className="obj-card-body">
        <div className="obj-card-name">{title}</div>
        {sub ? <div className="obj-card-sub">{sub}</div> : null}
        {tags ? <div className="obj-card-tags">{tags}</div> : null}
      </div>
      {actions ? <div className="obj-card-actions" onClick={e => e.stopPropagation()}>{actions}</div> : null}
    </div>
  );
}
