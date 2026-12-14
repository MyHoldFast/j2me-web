import { describe, expect, it } from 'vitest';
import type { QuestDef } from '@empire/studio-shared';
import { questGraphEdges, questGraphLayout } from '@empire/studio-shared';

const quests: QuestDef[] = [
  { id: 1, name: '起点', prerequisites: [] },
  { id: 2, name: '前置二', prerequisites: [1] },
  { id: 3, name: '并列', prerequisites: [1] },
  { id: 4, name: '链尾', prerequisites: [2, 3], chainNextId: 5 },
  { id: 5, name: '终点' },
];

describe('任务链图谱纯逻辑', () => {
  it('按前置深度分列，同层不重叠', () => {
    const pos = questGraphLayout(quests);
    expect(pos[1].x).toBeLessThan(pos[2].x);
    expect(pos[2].x).toBe(pos[3].x);
    expect(pos[2].y).not.toBe(pos[3].y);
    expect(pos[4].x).toBeGreaterThan(pos[2].x);
    expect(pos[5].x).toBeGreaterThanOrEqual(pos[4].x); // 5 没有前置，单独一层
  });

  it('前置是虚线边，chainNextId 是链边', () => {
    const edges = questGraphEdges(quests);
    expect(edges).toContainEqual({ from: 1, to: 2, kind: 'pre' });
    expect(edges).toContainEqual({ from: 2, to: 4, kind: 'pre' });
    expect(edges).toContainEqual({ from: 4, to: 5, kind: 'chain' });
    expect(edges.filter(e => e.kind === 'chain')).toHaveLength(1);
  });

  it('悬空引用不会生成边', () => {
    const edges = questGraphEdges([{ id: 9, name: '孤儿', prerequisites: [404], chainNextId: 405 }]);
    expect(edges).toHaveLength(0);
  });
});
