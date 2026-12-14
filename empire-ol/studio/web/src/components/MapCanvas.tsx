import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContentCatalog, GameMapV2, PlaceKind } from '@empire/studio-shared';
import { M6K_TILE_INDEX, TILE_CATALOG } from '@empire/studio-shared';
import type { Selection } from '@/store/worldStore';
import { TILE_KIND_COLORS, tokens } from '@/theme/tokens';

const CELL = tokens.layout.canvasCell;

export type MapTool = 'select' | 'pan' | 'terrain' | 'place' | 'collision' | 'marquee';

export interface MapLayers {
  terrain: boolean;
  props: boolean;
  actors: boolean;
  portals: boolean;
  collision: boolean;
  grid: boolean;
}

export const DEFAULT_LAYERS: MapLayers = {
  terrain: true, props: true, actors: true, portals: true, collision: false, grid: true,
};

interface MapCanvasProps {
  map: GameMapV2;
  catalog: ContentCatalog;
  tool: MapTool;
  place: PlaceKind | null;
  selected?: Selection | Selection[] | null;
  mini?: boolean;
  realTiles?: boolean;
  layers?: MapLayers;
  onPaint?: (x: number, y: number) => void;
  onCollision?: (x: number, y: number) => void;
  onPlace?: (x: number, y: number, keep: boolean) => void;
  onSelect?: (selection: Selection | null, additive?: boolean) => void;
  onMove?: (selection: Selection, x: number, y: number) => void;
  /** 拖动选中对象时按格增量平移（支持多选整体移动）。 */
  onTranslate?: (dx: number, dy: number) => void;
  onHover?: (cell: { x: number; y: number } | null) => void;
  onDropCell?: (cell: { x: number; y: number }, payload: string) => void;
  onMarquee?: (rect: { x1: number; y1: number; x2: number; y2: number }) => void;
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

function tileDescriptor(map: GameMapV2, index: number): { tileIndex?: number; resourceFile?: string; sub: number } | null {
  let base = 0;
  for (const t of map.tiles ?? []) {
    const count = Math.max(1, (t.cols || 1) * (t.rows || 1));
    if (index >= base && index < base + count) {
      const cat = TILE_CATALOG.find(c => Number(c.id) === Number(t.id));
      const tileIndex = M6K_TILE_INDEX[Number(t.id)] ?? cat?.preview?.tile;
      const resourceFile = (map.resources ?? []).find(r => Number(r.id) === Number(t.id))?.file;
      return { tileIndex, resourceFile, sub: index - base };
    }
    base += count;
  }
  return null;
}

function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

function assetUrl(file: string): string {
  return '/studio/assets/server/' + file.split('/').map(encodeURIComponent).join('/');
}

/** 当前格最上层的可选中摆放（传送门 > 物件 > NPC > 怪物 > 装饰）。 */
function pickAt(map: GameMapV2, x: number, y: number): Selection | null {
  const portalIndex = map.placements.portals.findIndex(p => p.x === x && p.y === y);
  if (portalIndex >= 0) return { kind: 'portal', index: portalIndex };
  const objectIndex = map.placements.objects.findIndex(o => o.x === x && o.y === y);
  if (objectIndex >= 0) return { kind: 'object', index: objectIndex };
  const npcIndex = (map.placements.npcs ?? []).findIndex(n => Math.floor(Number(n.x) / CELL) === x && Math.floor(Number(n.y) / CELL) === y);
  if (npcIndex >= 0) return { kind: 'npc', index: npcIndex };
  const mobIndex = map.placements.mobs.findIndex(o => o.x === x && o.y === y);
  if (mobIndex >= 0) return { kind: 'mob', index: mobIndex };
  const propIndex = map.placements.props.findIndex(p => p.gx === x && p.gy === y);
  if (propIndex >= 0) return { kind: 'prop', index: propIndex };
  return null;
}

export function MapCanvas({
  map, catalog, tool, place, selected, mini, realTiles = true,
  layers = DEFAULT_LAYERS, onPaint, onCollision, onPlace, onSelect, onMove, onTranslate, onHover, onDropCell, onMarquee,
}: MapCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const images = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imageTick, setImageTick] = useState(0);
  const [animTick, setAnimTick] = useState(0);
  const [size, setSize] = useState({ w: 900, h: 620 });
  const [view, setView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const marqueeRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const drag = useRef<{
    mode: 'pan' | 'entity' | 'paint' | 'collision' | 'place' | 'marquee';
    cell?: { x: number; y: number };
    startX: number; startY: number;
    panX: number; panY: number;
    selection?: Selection;
    startCell?: { x: number; y: number };
    lastX?: number;
    lastY?: number;
    lastCell?: { x: number; y: number };
  } | null>(null);
  const spaceRef = useRef(false);

  // 容器尺寸：canvas 始终填满视口，缩放/平移在绘制变换里完成。
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ w: Math.max(120, Math.round(r.width)), h: Math.max(120, Math.round(r.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const baseScale = useMemo(() => {
    if (mini) return Math.max(0.1, Math.min(size.w / (map.width * CELL), size.h / (map.height * CELL)));
    const pad = 40;
    return Math.max(0.1, Math.min((size.w - pad) / (map.width * CELL), (size.h - pad) / (map.height * CELL)));
  }, [size, map.width, map.height, mini]);

  const scale = baseScale * view.zoom;
  const mapW = map.width * CELL * scale;
  const mapH = map.height * CELL * scale;
  const offX = (size.w - mapW) / 2 + view.panX;
  const offY = (size.h - mapH) / 2 + view.panY;

  useEffect(() => {
    for (const r of map.resources ?? []) {
      if (!r?.file) continue;
      const key = `res:${r.file}`;
      if (images.current.has(key)) continue;
      const img = new Image();
      img.onload = () => setImageTick(x => x + 1);
      img.onerror = () => setImageTick(x => x + 1);
      img.src = assetUrl(r.file);
      images.current.set(key, img);
    }
  }, [map.resources]);

  useEffect(() => {
    for (const idx of Object.values(M6K_TILE_INDEX)) {
      const key = `tile:${idx}`;
      if (images.current.has(key)) continue;
      const img = new Image();
      img.onload = () => setImageTick(x => x + 1);
      img.onerror = () => setImageTick(x => x + 1);
      img.src = `/studio/api/art/preview?template=tile:${idx}`;
      images.current.set(key, img);
    }
  }, []);

  // 角色 / 怪物 / 装饰 / 传送门：真实素材，全部预加载。
  useEffect(() => {
    const descs = new Set<number>();
    for (const p of map.placements.npcs ?? []) {
      const def = catalog.npcs.find(n => Number(n.id) === Number(p.npcId));
      const desc = Number(def?.sprite ?? def?.modelId ?? 0);
      if (desc > 0) descs.add(desc);
    }
    for (const o of map.placements.objects ?? []) {
      if (o.kind !== 'npc') continue;
      const def = catalog.npcs.find(n => Number(n.id) === Number(o.refId));
      const desc = Number(def?.sprite ?? def?.modelId ?? 0);
      if (desc > 0) descs.add(desc);
    }
    for (const m of map.placements.mobs ?? []) {
      const g = catalog.monsterGroups.find(x => Number(x.id) === Number(m.groupId));
      const def = g ? catalog.monsters.find(d => Number(d.id) === Number(g.members?.[0]?.id)) : null;
      const desc = Number(m.model ?? def?.bz ?? 0);
      if (desc > 0) descs.add(desc);
    }
    for (const desc of descs) {
      const key = `actor:${desc}`;
      if (images.current.has(key)) continue;
      const img = new Image();
      img.onload = () => setImageTick(x => x + 1);
      img.onerror = () => setImageTick(x => x + 1);
      img.src = `/studio/api/art/desc.png?desc=${desc}&partCode=0&frame=0&scale=1`;
      images.current.set(key, img);
    }

    const propIds = new Set<number>();
    for (const p of map.placements.props ?? []) propIds.add(Number(p.propId));
    for (const p of map.placements.portals ?? []) {
      const def = catalog.portals.find(x => Number(x.id) === Number(p.portalId));
      if (def) propIds.add(Number(def.gatePropId));
    }
    for (const propId of propIds) {
      const def = catalog.props.find(x => Number(x.id) === propId);
      if (!def) continue;
      def.files.forEach((file, frame) => {
        const key = `prop:${propId}:${frame}`;
        if (images.current.has(key)) return;
        const img = new Image();
        img.onload = () => setImageTick(x => x + 1);
        img.onerror = () => setImageTick(x => x + 1);
        img.src = assetUrl(file);
        images.current.set(key, img);
      });
    }
  }, [map.placements, catalog]);

  // 门/火焰等动画帧推进；没有动画对象时不跑定时器。
  useEffect(() => {
    const animatedProps = (map.placements.props ?? []).some(p => {
      const def = catalog.props.find(x => Number(x.id) === Number(p.propId));
      return !!def && (p.anim || def.files.length > 1);
    });
    const animatedPortals = (map.placements.portals ?? []).length > 0;
    if (!animatedProps && !animatedPortals) return;
    const timer = setInterval(() => setAnimTick(t => t + 1), 150);
    return () => clearInterval(timer);
  }, [map.placements, catalog]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 视口底色：比页面更深，形成“工作区里的一块画布”。
    ctx.fillStyle = '#0a0908';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const x0 = Math.max(0, Math.floor((0 - offX) / (CELL * scale)) - 1);
    const y0 = Math.max(0, Math.floor((0 - offY) / (CELL * scale)) - 1);
    const x1 = Math.min(map.width - 1, Math.ceil((canvas.width - offX) / (CELL * scale)) + 1);
    const y1 = Math.min(map.height - 1, Math.ceil((canvas.height - offY) / (CELL * scale)) + 1);
    const cell = CELL * scale;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = map.grid[y]?.[x] ?? 0;
        // 像素对齐：相邻格共用同一条整数边界。缩放比通常不是整数（fit 到窗口），
        // 用浮点 sx/sy + 0.5 叠画会在每格边缘产生半透明接缝。
        const sx = Math.round(offX + x * cell);
        const sy = Math.round(offY + y * cell);
        const ex = Math.round(offX + (x + 1) * cell);
        const ey = Math.round(offY + (y + 1) * cell);
        const dw = Math.max(1, ex - sx);
        const dh = Math.max(1, ey - sy);
        if (layers.terrain) {
          const desc = tileDescriptor(map, idx);
          const resImg = desc?.resourceFile ? images.current.get(`res:${desc.resourceFile}`) : null;
          const m6kImg = desc?.tileIndex !== undefined ? images.current.get(`tile:${desc.tileIndex}`) : null;
          const img = resImg ?? m6kImg;
          if (realTiles && desc && img && img.complete && img.naturalWidth > 0 && (desc.resourceFile || desc.tileIndex !== undefined)) {
            const cols = Math.max(1, Math.floor(img.naturalWidth / CELL));
            const rows = Math.max(1, Math.floor(img.naturalHeight / CELL));
            const total = cols * rows;
            const sub = total > 0 ? desc.sub % total : 0;
            ctx.drawImage(
              img,
              (sub % cols) * CELL, Math.floor(sub / cols) * CELL, CELL, CELL,
              sx, sy, dw, dh,
            );
          } else {
            ctx.fillStyle = tileColor(map, idx);
            ctx.fillRect(sx, sy, dw, dh);
          }
        } else {
          ctx.fillStyle = '#17130f';
          ctx.fillRect(sx, sy, dw, dh);
        }
      }
    }

    // 地图外框，明确“整张图”的边界。
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(offX - 0.5, offY - 0.5, mapW + 1, mapH + 1);

    const dot = (x: number, y: number, color: string, text?: string, alpha = 1) => {
      const w = Math.max(36, Math.min(cell, 96));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(0,0,0,.62)';
      ctx.fillRect(offX + x * cell + 1, offY + y * cell + 1, w, 13);
      ctx.fillStyle = color;
      ctx.font = '10px sans-serif';
      ctx.fillText((text ?? '').slice(0, 10), offX + x * cell + 3, offY + y * cell + 11);
      ctx.globalAlpha = 1;
    };

    const actor = (x: number, y: number, desc: number, color: string, text: string, label: boolean) => {
      if (desc > 0) {
        const img = images.current.get(`actor:${desc}`);
        if (img?.complete && img.naturalWidth > 0) {
          // 1 个地图像素 = 1 个屏幕像素；用素材原始尺寸，不再强行缩到一格。
          const s = cell / CELL;
          const w = img.naturalWidth * s;
          const h = img.naturalHeight * s;
          ctx.drawImage(img, offX + x * cell + (cell - w) / 2, offY + y * cell + cell - h, w, h);
        }
      }
      if (label) dot(x, y, color, text, 0.9);
    };

    // 以“脚底 y”排序，近处遮远处。
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];

    const selList = selected ? (Array.isArray(selected) ? selected : [selected]) : [];
    const selSet = new Set(selList.map(x => `${x.kind}:${x.index}`));
    const isSelected = (kind: string, index: number) => selSet.has(`${kind}:${index}`);

    if (layers.actors) {
      (map.placements.npcs ?? []).forEach((p, index) => {
        const def = catalog.npcs.find(n => Number(n.id) === Number(p.npcId));
        const x = Math.floor(Number(p.x) / CELL);
        const y = Math.floor(Number(p.y) / CELL);
        const flags = [def?.questIds?.length ? '任务' : '', def?.shopId ? '商店' : '', def?.dialogue ? '对话' : ''].filter(Boolean).join('/');
        const isSel = isSelected('npc', index);
        items.push({
          y,
          draw: () => actor(x, y, Number(def?.sprite ?? def?.modelId ?? 0), TILE_KIND_COLORS.npc, `${def?.name ?? 'NPC'}${flags ? ` · ${flags}` : ''}`, isSel),
        });
      });
      (map.placements.objects ?? []).forEach((o, index) => {
        const def = o.kind === 'npc'
          ? catalog.npcs.find(n => Number(n.id) === Number(o.refId))
          : catalog.objects.find(n => Number(n.id) === Number(o.refId));
        const isSel = isSelected('object', index);
        items.push({
          y: Number(o.y),
          draw: () => actor(
            Number(o.x), Number(o.y),
            o.kind === 'npc' ? Number((def as { sprite?: number } | undefined)?.sprite ?? 0) : 0,
            TILE_KIND_COLORS.npc,
            def?.name || (o.kind === 'npc' ? 'NPC' : '物件'),
            isSel,
          ),
        });
      });
      (map.placements.mobs ?? []).forEach((m, index) => {
        const g = catalog.monsterGroups.find(x => Number(x.id) === Number(m.groupId));
        const def = g ? catalog.monsters.find(d => Number(d.id) === Number(g.members?.[0]?.id)) : null;
        const isSel = isSelected('mob', index);
        items.push({
          y: Number(m.y),
          draw: () => actor(Number(m.x), Number(m.y), Number(m.model ?? def?.bz ?? 0), TILE_KIND_COLORS.monster, def?.name || `组${m.groupId}`, isSel),
        });
      });
    }

    if (layers.props) {
      for (const p of map.placements.props ?? []) {
        const def = catalog.props.find(x => Number(x.id) === Number(p.propId));
        if (!def || def.unsupported || !def.files.length) {
          items.push({
            y: Number(p.gy),
            draw: () => {
              const sx = offX + Number(p.gx) * cell;
              const sy = offY + Number(p.gy) * cell;
              ctx.strokeStyle = 'rgba(255,180,80,.9)';
              ctx.lineWidth = 1.5;
              ctx.setLineDash([4, 3]);
              ctx.strokeRect(sx + 2, sy + 2, cell - 4, cell - 4);
              ctx.setLineDash([]);
              dot(Number(p.gx), Number(p.gy), '#ffb450', '未切片', 0.95);
            },
          });
          continue;
        }
        const frameCount = Math.max(1, def.files.length);
        const animated = p.anim || frameCount > 1;
        const frame = animated ? (animTick + Number(p.gx) + Number(p.gy)) % frameCount : Math.max(0, Number(p.frame ?? 1) - 1) % frameCount;
        const img = images.current.get(`prop:${p.propId}:${frame}`) ?? images.current.get(`prop:${p.propId}:0`);
        if (!img?.complete || img.naturalWidth <= 0) continue;
        items.push({
          y: Number(p.gy),
          draw: () => {
            const s = cell / CELL;
            const w = Math.max(cell * 0.35, Number(def.w || CELL) * s);
            const h = Math.max(cell * 0.35, Number(def.h || CELL) * s);
            ctx.drawImage(img, offX + Number(p.gx) * cell + (cell - w) / 2, offY + Number(p.gy) * cell + cell - h, w, h);
          },
        });
      }
    }

    // 装饰/角色可以比一格高，必须裁在地图矩形内，避免画到工作区黑底上。
    ctx.save();
    ctx.beginPath();
    ctx.rect(offX, offY, mapW, mapH);
    ctx.clip();

    items.sort((a, b) => a.y - b.y).forEach(i => i.draw());

    if (layers.portals) {
      const t = animTick / 10;
      for (const portal of map.placements.portals ?? []) {
        const cx = offX + portal.x * cell + cell / 2;
        const cy = offY + (portal.y + 0.88) * cell;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2);
        const radius = cell * (0.72 + 0.14 * pulse);
        const glow = ctx.createRadialGradient(cx, cy, cell * 0.1, cx, cy, radius);
        glow.addColorStop(0, `rgba(255,214,102,${0.4 + 0.18 * pulse})`);
        glow.addColorStop(0.65, `rgba(255,180,60,${0.16 + 0.1 * pulse})`);
        glow.addColorStop(1, 'rgba(255,180,60,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
        // 地面门圈：椭圆更接近客户端里“站在门上”的透视。
        ctx.strokeStyle = 'rgba(40,25,10,.85)';
        ctx.lineWidth = Math.max(3, cell * 0.1);
        ctx.beginPath();
        ctx.ellipse(cx, cy, cell * 0.5, cell * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,232,150,${0.8 + 0.2 * pulse})`;
        ctx.lineWidth = Math.max(2, cell * 0.075);
        ctx.beginPath();
        ctx.ellipse(cx, cy, cell * 0.5, cell * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,210,.9)';
        ctx.lineWidth = Math.max(1, cell * 0.035);
        ctx.setLineDash([cell * 0.14, cell * 0.12]);
        ctx.lineDashOffset = -t * cell * 0.28;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cell * 0.4, cell * 0.17, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // 门资源缺失时也要有视觉锚点，避免“传送点只有一个标签”。
        const def = catalog.portals.find(x => Number(x.id) === Number(portal.portalId));
        const gateProp = def ? catalog.props.find(x => Number(x.id) === Number(def.gatePropId)) : null;
        const hasPlacedGate = (map.placements.props ?? []).some(p =>
          Number(p.propId) === Number(def?.gatePropId) && Number(p.gx) === Number(portal.x) && Number(p.gy) === Number(portal.y));
        if (!hasPlacedGate && gateProp?.files.length) {
          const frame = (animTick + portal.x + portal.y) % gateProp.files.length;
          const img = images.current.get(`prop:${gateProp.id}:${frame}`) ?? images.current.get(`prop:${gateProp.id}:0`);
          if (img?.complete && img.naturalWidth > 0) {
            const s = cell / CELL;
            const w = Math.max(cell * 0.5, gateProp.w * s);
            const h = Math.max(cell * 0.5, gateProp.h * s);
            ctx.drawImage(img, offX + portal.x * cell + (cell - w) / 2, offY + portal.y * cell + cell - h, w, h);
          }
        }
        dot(portal.x, portal.y, '#ffd166', `门→${portal.targetMapId}`, 0.95);
      }
    }
    ctx.restore();

    if (layers.collision && map.walk) {
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          if (map.walk[y]?.[x] !== false) continue;
          const sx = offX + x * cell;
          const sy = offY + y * cell;
          ctx.fillStyle = 'rgba(239,107,107,.28)';
          ctx.fillRect(sx, sy, cell, cell);
          ctx.strokeStyle = 'rgba(239,107,107,.72)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx + 4, sy + 4);
          ctx.lineTo(sx + cell - 4, sy + cell - 4);
          ctx.moveTo(sx + cell - 4, sy + 4);
          ctx.lineTo(sx + 4, sy + cell - 4);
          ctx.stroke();
        }
      }
    }

    if (layers.grid && cell >= 10) {
      ctx.strokeStyle = 'rgba(255,255,255,.055)';
      ctx.lineWidth = 1;
      for (let x = x0; x <= x1 + 1; x++) {
        ctx.beginPath();
        ctx.moveTo(offX + x * cell + 0.5, Math.max(offY, 0));
        ctx.lineTo(offX + x * cell + 0.5, Math.min(offY + mapH, canvas.height));
        ctx.stroke();
      }
      for (let y = y0; y <= y1 + 1; y++) {
        ctx.beginPath();
        ctx.moveTo(Math.max(offX, 0), offY + y * cell + 0.5);
        ctx.lineTo(Math.min(offX + mapW, canvas.width), offY + y * cell + 0.5);
        ctx.stroke();
      }
    }

    if (hover && !mini) {
      ctx.strokeStyle = 'rgba(110,168,254,.75)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(offX + hover.x * cell + 0.5, offY + hover.y * cell + 0.5, cell - 1, cell - 1);
    }

    if (marquee) {
      const mx1 = Math.min(marquee.x1, marquee.x2);
      const my1 = Math.min(marquee.y1, marquee.y2);
      const mx2 = Math.max(marquee.x1, marquee.x2);
      const my2 = Math.max(marquee.y1, marquee.y2);
      ctx.fillStyle = 'rgba(110,168,254,.14)';
      ctx.fillRect(offX + mx1 * cell, offY + my1 * cell, (mx2 - mx1 + 1) * cell, (my2 - my1 + 1) * cell);
      ctx.strokeStyle = 'rgba(110,168,254,.85)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(offX + mx1 * cell + .5, offY + my1 * cell + .5, (mx2 - mx1 + 1) * cell - 1, (my2 - my1 + 1) * cell - 1);
      ctx.setLineDash([]);
    }

    selList.forEach((sel, si) => {
      const pos = sel.kind === 'object'
        ? map.placements.objects[sel.index]
        : sel.kind === 'npc' ? map.placements.npcs[sel.index]
          : sel.kind === 'mob' ? map.placements.mobs[sel.index]
            : sel.kind === 'prop' ? map.placements.props[sel.index]
              : map.placements.portals[sel.index];
      if (!pos) return;
      const px = sel.kind === 'prop' ? (pos as { gx: number }).gx : sel.kind === 'npc' ? Math.floor(Number((pos as { x: number }).x) / CELL) : (pos as { x: number }).x;
      const py = sel.kind === 'prop' ? (pos as { gy: number }).gy : sel.kind === 'npc' ? Math.floor(Number((pos as { y: number }).y) / CELL) : (pos as { y: number }).y;
      ctx.strokeStyle = si === 0 ? '#6ea8fe' : 'rgba(110,168,254,.55)';
      ctx.lineWidth = si === 0 ? 2 : 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(offX + px * cell + 0.5, offY + py * cell + 0.5, cell - 1, cell - 1);
      ctx.setLineDash([]);
    });

    if (map.entry) {
      const ex = offX + Math.floor(Number(map.entry.x) / CELL) * cell;
      const ey = offY + Math.floor(Number(map.entry.y) / CELL) * cell;
      ctx.strokeStyle = tokens.color.success;
      ctx.lineWidth = 2;
      ctx.strokeRect(ex + 1, ey + 1, cell - 2, cell - 2);
      ctx.fillStyle = tokens.color.success;
      ctx.beginPath();
      ctx.moveTo(ex + cell / 2, ey + 4);
      ctx.lineTo(ex + cell / 2 - 5, ey + 12);
      ctx.lineTo(ex + cell / 2 + 5, ey + 12);
      ctx.closePath();
      ctx.fill();
    }
  }, [map, catalog, selected, realTiles, layers, animTick, imageTick, scale, offX, offY, mapW, mapH, hover, marquee, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = size.w;
    canvas.height = size.h;
    draw();
  }, [draw, size]);

  const toCell = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left - offX) / (CELL * scale));
    const y = Math.floor((clientY - rect.top - offY) / (CELL * scale));
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
    return { x, y };
  };

  // 滚轮缩放：以鼠标位置为锚点；用原生监听才能 preventDefault。
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || mini) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - offX) / (CELL * scale);
      const wy = (my - offY) / (CELL * scale);
      setView(v => {
        const nz = Math.max(0.5, Math.min(8, v.zoom * Math.exp(-e.deltaY * 0.0015)));
        const nScale = baseScale * nz;
        const nOffX = (size.w - map.width * CELL * nScale) / 2 + v.panX;
        const nOffY = (size.h - map.height * CELL * nScale) / 2 + v.panY;
        return {
          zoom: nz,
          panX: v.panX + (mx - (nOffX + wx * CELL * nScale)),
          panY: v.panY + (my - (nOffY + wy * CELL * nScale)),
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mini, offX, offY, scale, baseScale, size, map.width, map.height]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT' || t?.isContentEditable;
      if (typing) return;
      if (e.code === 'Space') { spaceRef.current = true; }
      if (e.key === '0') setView({ zoom: 1, panX: 0, panY: 0 });
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceRef.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const moveTo = (selection: Selection, x: number, y: number) => {
    if (selection.kind === 'prop') {
      const p = map.placements.props[selection.index];
      if (!p || (p.gx === x && p.gy === y)) return;
    } else if (selection.kind === 'npc') {
      const p = map.placements.npcs[selection.index];
      if (!p || (Math.floor(Number(p.x) / CELL) === x && Math.floor(Number(p.y) / CELL) === y)) return;
    } else {
      const list = selection.kind === 'object' ? map.placements.objects
        : selection.kind === 'mob' ? map.placements.mobs : map.placements.portals;
      const p = list[selection.index] as { x: number; y: number } | undefined;
      if (!p || (p.x === x && p.y === y)) return;
    }
    onMove?.(selection, x, y);
  };

  return (
    <div
      className={`map-viewport${mini ? ' mini' : ''}`}
      ref={wrapRef}
      onDragOver={e => { if (onDropCell) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
      onDrop={e => {
        if (!onDropCell) return;
        e.preventDefault();
        const c = toCell(e.clientX, e.clientY);
        if (c) onDropCell(c, e.dataTransfer.getData('text/plain'));
      }}
    >
      <canvas
        ref={canvasRef}
        className="map-canvas"
        style={{
          width: size.w,
          height: size.h,
          cursor: drag.current?.mode === 'pan' ? 'grabbing' : tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair',
        }}
        onPointerDown={e => {
          if (e.button === 1 || tool === 'pan' || spaceRef.current) {
            e.preventDefault();
            drag.current = { mode: 'pan', startX: e.clientX, startY: e.clientY, panX: view.panX, panY: view.panY };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
          const c = toCell(e.clientX, e.clientY);
          if (!c) return;
          if (tool === 'terrain') {
            drag.current = { mode: 'paint', startX: e.clientX, startY: e.clientY, panX: 0, panY: 0, lastCell: c };
            onPaint?.(c.x, c.y);
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
          if (tool === 'collision') {
            drag.current = { mode: 'collision', startX: e.clientX, startY: e.clientY, panX: 0, panY: 0, lastCell: c };
            onCollision?.(c.x, c.y);
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
          if (tool === 'marquee') {
            const m = { x1: c.x, y1: c.y, x2: c.x, y2: c.y };
            marqueeRef.current = m;
            setMarquee(m);
            drag.current = { mode: 'marquee', startX: e.clientX, startY: e.clientY, panX: 0, panY: 0, cell: c };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
          if (tool === 'place' && place) {
            drag.current = { mode: 'place', startX: e.clientX, startY: e.clientY, panX: 0, panY: 0, lastCell: c };
            onPlace?.(c.x, c.y, e.shiftKey);
            return;
          }
          const hit = pickAt(map, c.x, c.y);
          onSelect?.(hit, e.shiftKey);
          if (hit) {
            drag.current = {
              mode: 'entity', startX: e.clientX, startY: e.clientY, panX: 0, panY: 0,
              selection: hit, lastCell: c, startCell: c, lastX: c.x, lastY: c.y,
            };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={e => {
          const c = toCell(e.clientX, e.clientY);
          setHover(c);
          onHover?.(c);
          const d = drag.current;
          if (!d) return;
          if (d.mode === 'pan') {
            setView(v => ({ ...v, panX: d.panX + (e.clientX - d.startX), panY: d.panY + (e.clientY - d.startY) }));
            return;
          }
          if (!c) return;
          if (d.mode === 'marquee') {
            const m = { x1: d.cell?.x ?? c.x, y1: d.cell?.y ?? c.y, x2: c.x, y2: c.y };
            marqueeRef.current = m;
            setMarquee(m);
            return;
          }
          if (d.lastCell && d.lastCell.x === c.x && d.lastCell.y === c.y) return;
          d.lastCell = c;
          if (d.mode === 'paint') onPaint?.(c.x, c.y);
          else if (d.mode === 'collision') onCollision?.(c.x, c.y);
          else if (d.mode === 'place' && place) onPlace?.(c.x, c.y, true);
          else if (d.mode === 'entity' && d.selection) {
            if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) < 3) return;
            if (onTranslate && d.lastX != null && d.lastY != null) {
              const dx = c.x - d.lastX;
              const dy = c.y - d.lastY;
              if (dx || dy) {
                d.lastX = c.x;
                d.lastY = c.y;
                onTranslate(dx, dy);
              }
            } else {
              moveTo(d.selection, c.x, c.y);
            }
          }
        }}
        onPointerUp={() => {
          const d = drag.current;
          if (d?.mode === 'marquee') {
            const m = marqueeRef.current;
            if (m) {
              onMarquee?.({
                x1: Math.min(m.x1, m.x2), y1: Math.min(m.y1, m.y2),
                x2: Math.max(m.x1, m.x2), y2: Math.max(m.y1, m.y2),
              });
            }
            marqueeRef.current = null;
            setMarquee(null);
          }
          drag.current = null;
        }}
        onPointerCancel={() => { marqueeRef.current = null; setMarquee(null); drag.current = null; }}
        onPointerLeave={() => { marqueeRef.current = null; setMarquee(null); drag.current = null; setHover(null); onHover?.(null); }}
        onContextMenu={e => e.preventDefault()}
      />

      {!mini && (
        <>
          <div className="map-viewport-toolbar">
            <button
              type="button"
              className="vp-btn"
              title="适应窗口（0）"
              onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })}
            >⤢</button>
            <button
              type="button"
              className="vp-btn"
              title="缩小"
              onClick={() => setView(v => ({ ...v, zoom: Math.max(0.5, v.zoom / 1.25) }))}
            >−</button>
            <span className="vp-zoom">{Math.round(view.zoom * 100)}%</span>
            <button
              type="button"
              className="vp-btn"
              title="放大"
              onClick={() => setView(v => ({ ...v, zoom: Math.min(8, v.zoom * 1.25) }))}
            >+</button>
            <span className="vp-sep" />
            <span className="vp-hint">滚轮缩放 · 空格/中键拖动画布</span>
          </div>
          <div className="map-viewport-status">
            <span>{map.width}×{map.height}</span>
            <span className="vp-sep" />
            <span>{hover ? `x ${hover.x} · y ${hover.y}` : '鼠标移入地图查看坐标'}</span>
            <span className="vp-sep" />
            <span>{selected ? (Array.isArray(selected) ? `${selected.length} 个对象` : `${selected.kind} #${selected.index}`) : '未选择'}</span>
          </div>
        </>
      )}
    </div>
  );
}