import { useMemo, useRef, useState } from 'react';
import type { LevelCurveEntry } from '@empire/studio-shared';

const W = 900;
const H = 260;
const PAD = 34;

/** 经验曲线：点可上下拖，直接改“升到下一级所需经验”。 */
export function LevelCurveChart({ rows, onChange }: {
  rows: LevelCurveEntry[];
  onChange: (index: number, exp: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [dragLv, setDragLv] = useState<number | null>(null);
  const points = useMemo(() => {
    const sorted = [...rows].sort((a, b) => Number(a.level) - Number(b.level));
    const maxExp = Math.max(1, ...sorted.map(r => Number(r.exp) || 0));
    const minLv = sorted[0]?.level ?? 1;
    const maxLv = sorted[sorted.length - 1]?.level ?? minLv + 1;
    const xOf = (lv: number) => PAD + (maxLv === minLv ? 0.5 : (lv - minLv) / (maxLv - minLv)) * (W - PAD * 2);
    const yOf = (exp: number) => H - PAD - (Math.max(0, exp) / maxExp) * (H - PAD * 2);
    return { sorted, maxExp, xOf, yOf };
  }, [rows]);

  const applyPointer = (clientY: number) => {
    if (dragLv == null || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const y = (clientY - rect.top) * (H / rect.height);
    const ratio = Math.max(0, Math.min(1, (H - PAD - y) / (H - PAD * 2)));
    const index = rows.findIndex(r => Number(r.level) === dragLv);
    if (index >= 0) onChange(index, Math.max(1, Math.round(ratio * points.maxExp)));
  };

  if (!points.sorted.length) {
    return <div className="curve-empty">还没有经验表；点「载入内置表」或「新增等级」。</div>;
  }

  const line = points.sorted.map((r, i) => `${i ? 'L' : 'M'}${points.xOf(Number(r.level)).toFixed(1)},${points.yOf(Number(r.exp)).toFixed(1)}`).join(' ');
  const area = `${line} L${points.xOf(Number(points.sorted[points.sorted.length - 1].level)).toFixed(1)},${H - PAD} L${points.xOf(Number(points.sorted[0].level)).toFixed(1)},${H - PAD} Z`;

  return (
    <div className="curve-wrap">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="curve-chart"
        onPointerMove={e => applyPointer(e.clientY)}
        onPointerUp={() => setDragLv(null)}
        onPointerLeave={() => setDragLv(null)}
      >
        <defs>
          <linearGradient id="curve-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(224,106,53,.34)" />
            <stop offset="100%" stopColor="rgba(224,106,53,.02)" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map(t => {
          const y = PAD + t * (H - PAD * 2);
          return <line key={t} x1={PAD} x2={W - PAD} y1={y} y2={y} stroke="rgba(255,255,255,.06)" />;
        })}
        <path d={area} fill="url(#curve-fill)" />
        <path d={line} fill="none" stroke="#e06a35" strokeWidth="1.8" />
        {points.sorted.map(r => {
          const cx = points.xOf(Number(r.level));
          const cy = points.yOf(Number(r.exp));
          const active = dragLv === Number(r.level);
          return (
            <g key={r.level}>
              <circle
                cx={cx} cy={cy} r={active ? 6 : 4}
                fill={active ? '#ffb07c' : '#1b1410'}
                stroke="#e06a35" strokeWidth="1.6"
                style={{ cursor: 'ns-resize' }}
                onPointerDown={e => { e.preventDefault(); setDragLv(Number(r.level)); }}
              />
              {(Number(r.level) % 5 === 0 || active) && (
                <text x={cx} y={cy - 9} textAnchor="middle" fontSize="9" fill="#c9bfb6">{r.exp}</text>
              )}
            </g>
          );
        })}
        {points.sorted.filter((r, i) => i === 0 || i === points.sorted.length - 1 || Number(r.level) % 10 === 0).map(r => (
          <text key={`x-${r.level}`} x={points.xOf(Number(r.level))} y={H - 10} textAnchor="middle" fontSize="9" fill="#7c736b">Lv{Number(r.level)}</text>
        ))}
        <text x={PAD} y={16} fontSize="10" fill="#7c736b">经验 / 级（拖动圆点调整）</text>
      </svg>
      <div className="curve-hint">拖圆点改经验；下方表格可精确输入。当前最高 Lv{points.sorted[points.sorted.length - 1].level}，最大经验 {points.maxExp.toLocaleString()}。</div>
    </div>
  );
}
