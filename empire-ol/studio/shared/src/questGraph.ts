// 任务链图谱的纯布局/连边逻辑，供编辑器与测试共用。
import type { QuestDef } from './v2';

export interface QuestNodePos { x: number; y: number }
export interface QuestGraphEdge { from: number; to: number; kind: 'pre' | 'chain' }

export const QUEST_NODE_W = 154;
export const QUEST_NODE_H = 66;

/** 没手排位置时按“前置深度”分层；同一层竖向排开。 */
export function questGraphLayout(quests: QuestDef[]): Record<number, QuestNodePos> {
  const byId = new Map(quests.map(q => [Number(q.id), q]));
  const chainPrev = new Map<number, number>();
  for (const q of quests) if (q.chainNextId) chainPrev.set(Number(q.chainNextId), Number(q.id));
  const depthCache = new Map<number, number>();
  const depth = (q: QuestDef, stack: Set<number>): number => {
    const id = Number(q.id);
    if (depthCache.has(id)) return depthCache.get(id)!;
    if (stack.has(id)) return 0;
    const next = new Set(stack).add(id);
    const ancestors = [
      ...(q.prerequisites ?? []),
      ...(chainPrev.has(id) ? [chainPrev.get(id)!] : []),
    ];
    const pres = ancestors.map(n => byId.get(Number(n))).filter(Boolean) as QuestDef[];
    const d = pres.length ? Math.max(...pres.map(p => depth(p, next) + 1)) : 0;
    depthCache.set(id, d);
    return d;
  };
  const columns = new Map<number, number>();
  const out: Record<number, QuestNodePos> = {};
  for (const q of [...quests].sort((a, b) => Number(a.id) - Number(b.id))) {
    const d = depth(q, new Set());
    const row = columns.get(d) ?? 0;
    columns.set(d, row + 1);
    out[Number(q.id)] = { x: 24 + d * (QUEST_NODE_W + 56), y: 24 + row * (QUEST_NODE_H + 34) };
  }
  return out;
}

/** 前置边（虚线）与链下一条边（实线箭头）。 */
export function questGraphEdges(quests: QuestDef[]): QuestGraphEdge[] {
  const ids = new Set(quests.map(q => Number(q.id)));
  const out: QuestGraphEdge[] = [];
  for (const q of quests) {
    for (const pre of q.prerequisites ?? []) {
      if (ids.has(Number(pre))) out.push({ from: Number(pre), to: Number(q.id), kind: 'pre' });
    }
    if (q.chainNextId && ids.has(Number(q.chainNextId))) {
      out.push({ from: Number(q.id), to: Number(q.chainNextId), kind: 'chain' });
    }
  }
  return out;
}
