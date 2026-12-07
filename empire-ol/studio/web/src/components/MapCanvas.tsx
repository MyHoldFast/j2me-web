import { useEffect, useRef } from 'react';
import type { ContentCatalog, GameMapV2, PlaceKind } from '@empire/studio-shared';
import type { Selection } from '@/store/worldStore';
import { TILE_KIND_COLORS, tokens } from '@/theme/tokens';

const CELL = tokens.layout.canvasCell;

export type MapTool = 'select' | 'terrain' | 'place';

interface MapCanvasProps {
  map: GameMapV2;
  catalog: ContentCatalog;
  zoom?: number;
  tool: MapTool;
  place: PlaceKind | null;
  selected?: Selection | null;
  mini?: boolean;
  onPaint?: (x: number, y: number) => void;
  onPlace?: (x: number, y: number, keep: boolean) => void;
  onSelect?: (selection: Selection | null) => void;
  onMove?: (selection: Selection, x: number, y: number) => void;
}

function tileColor(map: GameMapV2, index: number): string {
  let base = 0;
  for (const t of map.tiles ?? []) {
    const count = Math.max(1, (t.cols || 1) * (t.rows || 1));
    if (index >= base && index < base + count) {
      const baseColor = TILE_KIND_COLORS[t.kind ?? ''] ?? '#6b7d5a';
      const delta = ((index - base) % 7 - 3) * 7;
      return shade(baseColor, delta);
    }
    base += count;
  }
  return '#333';
}

function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

/** 当前格最上层的可选中摆放（传送门 > 物件 > 怪物 > 装饰）。 */
function pickAt(map: GameMapV2, x: number, y: number): Selection | null {
  const portalIndex = map.placements.portals.findIndex(p => p.x === x && p.y === y);
  if (portalIndex >= 0) return { kind: 'portal', index: portalIndex };
  const objectIndex = map.placements.objects.findIndex(o => o.x === x && o.y === y);
  if (objectIndex >= 0) return { kind: 'object', index: objectIndex };
  const mobIndex = map.placements.mobs.findIndex(o => o.x === x && o.y === y);
  if (mobIndex >= 0) return { kind: 'mob', index: mobIndex };
  const propIndex = map.placements.props.findIndex(p => p.gx === x && p.gy === y);
  if (propIndex >= 0) return { kind: 'prop', index: propIndex };
  return null;
}

export function MapCanvas({
  map, catalog, zoom = 1, tool, place, selected, mini,
  onPaint, onPlace, onSelect, onMove,
}: MapCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);
  const dragging = useRef<Selection | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const cell = CELL * zoom;
    canvas.width = map.width * cell;
    canvas.height = map.height * cell;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        ctx.fillStyle = tileColor(map, map.grid[y]?.[x] ?? 0);
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

    if (!mini) {
      ctx.strokeStyle = 'rgba(0,0,0,.24)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= map.width; x++) {
        ctx.beginPath(); ctx.moveTo(x * cell + 0.5, 0); ctx.lineTo(x * cell + 0.5, canvas.height); ctx.stroke();
      }
      for (let y = 0; y <= map.height; y++) {
        ctx.beginPath(); ctx.moveTo(0, y * cell + 0.5); ctx.lineTo(canvas.width, y * cell + 0.5); ctx.stroke();
      }
    }

    const dot = (x: number, y: number, color: string, text?: string) => {
      if (mini) {
        ctx.fillStyle = color;
        ctx.fillRect(x * cell + cell * 0.2, y * cell + cell * 0.2, cell * 0.6, cell * 0.6);
        return;
      }
      const w = Math.max(30, Math.min(cell, 58));
      ctx.fillStyle = 'rgba(0,0,0,.62)';
      ctx.fillRect(x * cell + 1, y * cell + 1, w, 13);
      ctx.fillStyle = color;
      ctx.font = '10px sans-serif';
      ctx.fillText((text ?? '').slice(0, 7), x * cell + 3, y * cell + 11);
    };

    for (const o of map.placements.objects ?? []) {
      const def = o.kind === 'npc'
        ? catalog.npcs.find(n => Number(n.id) === Number(o.refId))
        : catalog.objects.find(n => Number(n.id) === Number(o.refId));
      dot(Number(o.x), Number(o.y), TILE_KIND_COLORS.npc, def?.name || (o.kind === 'npc' ? 'NPC' : '物件'));
    }
    for (const m of map.placements.mobs ?? []) {
      const g = catalog.monsterGroups.find(x => Number(x.id) === Number(m.groupId));
      const def = g ? catalog.monsters.find(d => Number(d.id) === Number(g.members?.[0]?.id)) : null;
      dot(Number(m.x), Number(m.y), TILE_KIND_COLORS.monster, def?.name || `组${m.groupId}`);
    }
    for (const p of map.placements.props ?? []) {
      const def = catalog.props.find(x => Number(x.id) === Number(p.propId));
      dot(Number(p.gx), Number(p.gy), TILE_KIND_COLORS.prop, def?.kind === 'gate' ? '门' : '装饰');
    }
    for (const portal of map.placements.portals ?? []) {
      if (!mini) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.strokeRect(portal.x * cell + 2, portal.y * cell + 2, cell - 4, cell - 4);
      }
      dot(portal.x, portal.y, '#ffd166', `门→${portal.targetMapId}`);
    }

    if (selected) {
      const pos = selected.kind === 'object'
        ? map.placements.objects[selected.index]
        : selected.kind === 'mob' ? map.placements.mobs[selected.index]
          : selected.kind === 'prop' ? map.placements.props[selected.index]
            : map.placements.portals[selected.index];
      if (pos) {
        const x = selected.kind === 'prop' ? (pos as { gx: number }).gx : (pos as { x: number }).x;
        const y = selected.kind === 'prop' ? (pos as { gy: number }).gy : (pos as { y: number }).y;
        ctx.strokeStyle = '#6ea8fe';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        ctx.setLineDash([]);
      }
    }

    if (!mini && map.entry) {
      const ex = Math.floor(Number(map.entry.x) / CELL);
      const ey = Math.floor(Number(map.entry.y) / CELL);
      ctx.strokeStyle = tokens.color.success;
      ctx.lineWidth = 2;
      ctx.strokeRect(ex * cell + 1, ey * cell + 1, cell - 2, cell - 2);
    }
  }, [map, catalog, zoom, mini, selected]);

  const cellFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cell = CELL * zoom;
    const x = Math.floor((e.clientX - rect.left) / cell);
    const y = Math.floor((e.clientY - rect.top) / cell);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
    return { x, y };
  };

  const moveTo = (selection: Selection, x: number, y: number) => {
    if (selection.kind === 'prop') {
      const p = map.placements.props[selection.index];
      if (!p || (p.gx === x && p.gy === y)) return;
    } else {
      const list = selection.kind === 'object' ? map.placements.objects
        : selection.kind === 'mob' ? map.placements.mobs : map.placements.portals;
      const p = list[selection.index] as { x: number; y: number } | undefined;
      if (!p || (p.x === x && p.y === y)) return;
    }
    onMove?.(selection, x, y);
  };

  return (
    <canvas
      ref={ref}
      className="map-canvas"
      style={{ cursor: tool === 'select' ? 'pointer' : tool === 'place' ? 'copy' : 'crosshair' }}
      onPointerDown={e => {
        const c = cellFromEvent(e);
        if (!c) return;
        if (tool === 'place' && place) {
          onPlace?.(c.x, c.y, e.shiftKey);
          return;
        }
        if (tool === 'terrain') {
          painting.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onPaint?.(c.x, c.y);
          return;
        }
        const hit = pickAt(map, c.x, c.y);
        onSelect?.(hit);
        if (hit) {
          dragging.current = hit;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={e => {
        const c = cellFromEvent(e);
        if (!c) return;
        if (painting.current && tool === 'terrain') onPaint?.(c.x, c.y);
        else if (dragging.current) moveTo(dragging.current, c.x, c.y);
      }}
      onPointerUp={() => { painting.current = false; dragging.current = null; }}
      onPointerLeave={() => { painting.current = false; dragging.current = null; }}
    />
  );
}
