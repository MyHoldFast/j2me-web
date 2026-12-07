import { useEffect, useRef } from 'react';
import type { ContentCatalog, GameMapV2, PlaceKind } from '@empire/studio-shared';
import { TILE_KIND_COLORS, tokens } from '@/theme/tokens';

const CELL = tokens.layout.canvasCell;

interface MapCanvasProps {
  map: GameMapV2;
  catalog: ContentCatalog;
  zoom?: number;
  place: PlaceKind | null;
  onPaint: (x: number, y: number) => void;
  onPlace: (x: number, y: number, keep: boolean) => void;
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

export function MapCanvas({ map, catalog, zoom = 1, place, onPaint, onPlace }: MapCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);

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

    ctx.strokeStyle = 'rgba(0,0,0,.24)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= map.width; x++) {
      ctx.beginPath(); ctx.moveTo(x * cell + 0.5, 0); ctx.lineTo(x * cell + 0.5, canvas.height); ctx.stroke();
    }
    for (let y = 0; y <= map.height; y++) {
      ctx.beginPath(); ctx.moveTo(0, y * cell + 0.5); ctx.lineTo(canvas.width, y * cell + 0.5); ctx.stroke();
    }

    const label = (x: number, y: number, text: string, color: string) => {
      const w = Math.max(30, Math.min(cell, 58));
      ctx.fillStyle = 'rgba(0,0,0,.62)';
      ctx.fillRect(x * cell + 1, y * cell + 1, w, 13);
      ctx.fillStyle = color;
      ctx.font = '10px sans-serif';
      ctx.fillText(text.slice(0, 7), x * cell + 3, y * cell + 11);
    };

    for (const o of map.placements.objects ?? []) {
      const def = o.kind === 'npc'
        ? catalog.npcs.find(n => Number(n.id) === Number(o.refId))
        : catalog.objects.find(n => Number(n.id) === Number(o.refId));
      label(Number(o.x), Number(o.y), def?.name || (o.kind === 'npc' ? 'NPC' : '物件'), TILE_KIND_COLORS.npc);
    }
    for (const m of map.placements.mobs ?? []) {
      const g = catalog.monsterGroups.find(x => Number(x.id) === Number(m.groupId));
      const def = g ? catalog.monsters.find(d => Number(d.id) === Number(g.members?.[0]?.id)) : null;
      label(Number(m.x), Number(m.y), def?.name || `组${m.groupId}`, TILE_KIND_COLORS.monster);
    }
    for (const p of map.placements.props ?? []) {
      const def = catalog.props.find(x => Number(x.id) === Number(p.propId));
      label(Number(p.gx), Number(p.gy), def?.kind === 'gate' ? '门' : '装饰', TILE_KIND_COLORS.prop);
    }
    for (const portal of map.placements.portals ?? []) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.strokeRect(portal.x * cell + 2, portal.y * cell + 2, cell - 4, cell - 4);
      label(portal.x, portal.y, `门→${portal.targetMapId}`, '#ffd166');
    }

    if (map.entry) {
      const ex = Math.floor(Number(map.entry.x) / CELL);
      const ey = Math.floor(Number(map.entry.y) / CELL);
      ctx.strokeStyle = tokens.color.success;
      ctx.lineWidth = 2;
      ctx.strokeRect(ex * cell + 1, ey * cell + 1, cell - 2, cell - 2);
    }
  }, [map, catalog, zoom]);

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

  return (
    <canvas
      ref={ref}
      className="map-canvas"
      style={{ cursor: place ? 'copy' : 'crosshair' }}
      onPointerDown={e => {
        const c = cellFromEvent(e);
        if (!c) return;
        if (place) {
          onPlace(c.x, c.y, e.shiftKey);
          return;
        }
        painting.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onPaint(c.x, c.y);
      }}
      onPointerMove={e => {
        if (!painting.current || place) return;
        const c = cellFromEvent(e);
        if (c) onPaint(c.x, c.y);
      }}
      onPointerUp={() => { painting.current = false; }}
      onPointerLeave={() => { painting.current = false; }}
    />
  );
}
