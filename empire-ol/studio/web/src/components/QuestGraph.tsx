import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QuestDef } from '@empire/studio-shared';
import { QUEST_NODE_H, QUEST_NODE_W, questGraphEdges, questGraphLayout } from '@empire/studio-shared';

interface Pos { x: number; y: number }
interface Props {
  quests: QuestDef[];
  selectedId: number | null;
  givers: (id: number) => number;
  onSelect: (id: number) => void;
  onMove: (id: number, x: number, y: number) => void;
  onLink: (from: number, to: number) => void;
}

const NODE_W = QUEST_NODE_W;
const NODE_H = QUEST_NODE_H;

/** 任务链图谱：节点可拖，右侧端口拖到另一个节点 = 设置 chainNextId。 */
export function QuestGraph({ quests, selectedId, givers, onSelect, onMove, onLink }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: number; dx: number; dy: number } | null>(null);
  const [override, setOverride] = useState<Record<number, Pos>>({});
  const [link, setLink] = useState<{ from: number; x: number; y: number } | null>(null);

  const base = useMemo(() => questGraphLayout(quests), [quests]);
  const posOf = useCallback((q: QuestDef): Pos => {
    const p = (q.graphPos as Pos | undefined);
    return override[q.id] ?? (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : base[q.id] ?? { x: 20, y: 20 });
  }, [base, override]);

  const edges = useMemo(() => questGraphEdges(quests), [quests]);

  const toLocal = (clientX: number, clientY: number): Pos => {
    const r = wrapRef.current?.getBoundingClientRect();
    return { x: clientX - (r?.left ?? 0) + (wrapRef.current?.scrollLeft ?? 0), y: clientY - (r?.top ?? 0) + (wrapRef.current?.scrollTop ?? 0) };
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const p = toLocal(e.clientX, e.clientY);
      setOverride(v => ({ ...v, [drag.id]: { x: Math.max(8, p.x - drag.dx), y: Math.max(8, p.y - drag.dy) } }));
    };
    const up = () => {
      const p = override[drag.id];
      if (p) onMove(drag.id, p.x, p.y);
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag, override, onMove]);

  useEffect(() => {
    if (!link) return;
    const move = (e: PointerEvent) => setLink(v => v ? { ...v, ...toLocal(e.clientX, e.clientY) } : v);
    const up = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-quest-id]');
      const to = Number(el?.dataset.questId ?? 0);
      if (to && to !== link.from) onLink(link.from, to);
      setLink(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [link, onLink]);

  const allPos = [...Object.values(base), ...Object.values(override)];
  const width = Math.max(720, ...allPos.map(p => p.x + NODE_W + 80));
  const height = Math.max(340, ...allPos.map(p => p.y + NODE_H + 60));

  return (
    <div className="quest-graph" ref={wrapRef}>
      <div className="quest-graph-inner" style={{ width, height }}>
        <svg className="quest-graph-edges" width={width} height={height}>
          <defs>
            <marker id="q-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" fill="rgba(224,106,53,.8)" />
            </marker>
          </defs>
          {edges.map((e, i) => {
            const a = quests.find(q => Number(q.id) === e.from);
            const b = quests.find(q => Number(q.id) === e.to);
            if (!a || !b) return null;
            const p1 = posOf(a); const p2 = posOf(b);
            const x1 = p1.x + NODE_W; const y1 = p1.y + NODE_H / 2;
            const x2 = p2.x; const y2 = p2.y + NODE_H / 2;
            const mx = (x1 + x2) / 2;
            return (
              <path
                key={`${e.kind}-${e.from}-${e.to}-${i}`}
                d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                fill="none"
                stroke={e.kind === 'chain' ? 'rgba(224,106,53,.75)' : 'rgba(120,160,220,.45)'}
                strokeWidth={e.kind === 'chain' ? 1.8 : 1.2}
                strokeDasharray={e.kind === 'pre' ? '4 4' : undefined}
                markerEnd={e.kind === 'chain' ? 'url(#q-arrow)' : undefined}
              />
            );
          })}
          {link ? (() => {
            const a = quests.find(q => Number(q.id) === link.from);
            if (!a) return null;
            const p = posOf(a);
            const x1 = p.x + NODE_W; const y1 = p.y + NODE_H / 2;
            return <path d={`M${x1},${y1} L${link.x},${link.y}`} stroke="rgba(224,106,53,.9)" strokeDasharray="4 3" fill="none" />;
          })() : null}
        </svg>

        {quests.map(q => {
          const p = posOf(q);
          const active = Number(q.id) === selectedId;
          return (
            <div
              key={q.id}
              data-quest-id={q.id}
              className={`qnode${active ? ' active' : ''}`}
              style={{ left: p.x, top: p.y, width: NODE_W, minHeight: NODE_H }}
              onPointerDown={e => {
                if ((e.target as HTMLElement).classList.contains('qnode-port')) return;
                const local = toLocal(e.clientX, e.clientY);
                setDrag({ id: Number(q.id), dx: local.x - p.x, dy: local.y - p.y });
                onSelect(Number(q.id));
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              }}
              onClick={() => onSelect(Number(q.id))}
            >
              <div className="qnode-head"><b>#{q.id}</b><span>{q.type ?? 'kill'}</span></div>
              <div className="qnode-name">{q.name}</div>
              <div className="qnode-meta">目标 {q.count ?? 1} · 给任务 {givers(Number(q.id))} · 前置 {q.prerequisites?.length ?? 0}</div>
              <button
                type="button"
                className="qnode-port"
                title="拖到另一个任务 = 设为链下一条"
                onPointerDown={e => {
                  e.stopPropagation();
                  const p2 = toLocal(e.clientX, e.clientY);
                  setLink({ from: Number(q.id), x: p2.x, y: p2.y });
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="quest-graph-hint">拖动节点排版；从右侧小圆点拖到另一个任务 = 设置「链下一条」。虚线 = 前置，实线箭头 = 链。</div>
    </div>
  );
}

