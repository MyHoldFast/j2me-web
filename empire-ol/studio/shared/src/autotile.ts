// 地图自动拼贴（autotile）。
//
// 只处理有真实过渡素材的组合：草地 ↔ 沙地。过渡图集来自 /m/6k 的 id=400
// （4×3 = 12 格），由客户端 co 场景按普通 tile id 加载，因此烘焙进 grid 后
// 游戏内与编辑器预览完全一致。
//
// 图集语义（按实际像素确认）：
//   0 NW 角   1 N 边   2 NE 角
//   4 W 边    5 中心   6 E 内角/备用
//   8 SW 角   9 S 边  10 SE 角
// 过渡格放在**草地一侧**：沙地从边缘侵入草地，沙地格保持纯沙。
import type { TileGroup } from './types';
import type { GameMapV2 } from './v2';
import { TILE_CATALOG } from './catalog';

export type TerrainFamily = 'grass' | 'sand' | 'road' | 'water' | 'transition' | 'other';

export const TRANSITION_TILE_ID = 400;
export const TRANSITION_COLS = 4;
export const TRANSITION_ROWS = 3;
/** JAR 原生 48x48 无缝草地（2x2 格）；存在时优先用它铺底，不再随机取 399 的变化格。 */
export const SEAMLESS_GRASS_TILE_ID = 398;

export function tileKind(t: TileGroup): string {
  if (t.kind) return t.kind;
  const cat = TILE_CATALOG.find(c => Number(c.id) === Number(t.id));
  return cat?.kind ?? '';
}

export function terrainFamily(kind: string): TerrainFamily {
  if (kind === 'grass') return 'grass';
  if (kind === 'sand' || kind === 'sandstone') return 'sand';
  if (kind === 'road' || kind === 'brick') return 'road';
  if (kind === 'water') return 'water';
  if (kind === 'transition') return 'transition';
  return 'other';
}

interface GroupRange {
  group: TileGroup;
  base: number;
  count: number;
  family: TerrainFamily;
}

function groupRanges(map: GameMapV2): GroupRange[] {
  let base = 0;
  return (map.tiles ?? []).map(group => {
    const count = Math.max(1, (group.cols || 1) * (group.rows || 1));
    const range = { group, base, count, family: terrainFamily(tileKind(group)) };
    base += count;
    return range;
  });
}

function indexFamily(ranges: GroupRange[], index: number): TerrainFamily | null {
  for (const r of ranges) {
    if (index >= r.base && index < r.base + r.count) return r.family;
  }
  return null;
}

function at(map: GameMapV2, ranges: GroupRange[], x: number, y: number): TerrainFamily | null {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  const idx = map.grid?.[y]?.[x];
  if (idx === undefined) return null;
  return indexFamily(ranges, idx);
}

export interface NeighborMask {
  n: boolean; e: boolean; s: boolean; w: boolean;
  nw: boolean; ne: boolean; sw: boolean; se: boolean;
}

/**
 * 根据“邻居是沙地”的 8 方向掩码，选 4×3 过渡图集里的格子。
 * 返回 null 表示不需要过渡。
 */
export function transitionIndex(mask: NeighborMask): number | null {
  const edge = mask.n || mask.e || mask.s || mask.w;
  const diag = mask.nw || mask.ne || mask.sw || mask.se;
  if (!edge && !diag) return null;
  // 边 + 同侧对角（例如 S+SE）优先用角块，避免只剩半条过渡。
  if ((mask.n && mask.w) || (mask.n && mask.nw) || (mask.w && mask.nw)) return 0;
  if ((mask.n && mask.e) || (mask.n && mask.ne) || (mask.e && mask.ne)) return 2;
  if ((mask.s && mask.w) || (mask.s && mask.sw) || (mask.w && mask.sw)) return 8;
  if ((mask.s && mask.e) || (mask.s && mask.se) || (mask.e && mask.se)) return 10;
  if (mask.n) return 1;
  if (mask.w) return 4;
  if (mask.e) return 7;
  if (mask.s) return 9;
  if (mask.nw) return 0;
  if (mask.ne) return 2;
  if (mask.sw) return 8;
  if (mask.se) return 10;
  return null;
}

function hash(map: GameMapV2, x: number, y: number): number {
  const n = (Number(map.id) * 73856093) ^ (x * 19349663) ^ (y * 83492791);
  return Math.abs(n) >>> 0;
}

function grassVariant(map: GameMapV2, ranges: GroupRange[], x: number, y: number): number {
  // 优先用无缝草地；399 的 14 格是带暗边的变化图集，整片随机铺会成方格。
  // 398 是 2x2 的 48x48 原生块，四格按图像位置平铺才能跨块连续。
  const seamless = ranges.find(r => Number(r.group.id) === SEAMLESS_GRASS_TILE_ID);
  if (seamless) {
    return seamless.count >= 4
      ? seamless.base + (y % 2) * 2 + (x % 2)
      : seamless.base;
  }
  const grass = ranges.find(r => r.family === 'grass');
  if (!grass) return 0;
  return grass.base + (hash(map, x, y) % grass.count);
}

export interface AutotileResult {
  changed: number;
  transitionGroupAdded: boolean;
  transitionCells: number;
}

/**
 * 把草地/沙地过渡烘焙进 map.grid，幂等：
 * - 已有过渡格但邻居不再满足时，恢复成草地变体；
 * - 缺少 id=400 图块组时自动追加（追加不影响已有索引）。
 */
export function bakeAutotile(map: GameMapV2, options: { addGroup?: boolean } = {}): AutotileResult {
  const addGroup = options.addGroup !== false;
  if (!map.grid?.length) return { changed: 0, transitionGroupAdded: false, transitionCells: 0 };

  let ranges = groupRanges(map);
  const hasGrass = ranges.some(r => r.family === 'grass');
  const hasSand = ranges.some(r => r.family === 'sand');
  let transitionGroupAdded = false;
  if (!hasGrass || !hasSand) return { changed: 0, transitionGroupAdded: false, transitionCells: 0 };

  let transition = ranges.find(r => Number(r.group.id) === TRANSITION_TILE_ID);
  if (!transition && addGroup) {
    const existing = TILE_CATALOG.find(c => Number(c.id) === TRANSITION_TILE_ID);
    const group: TileGroup = existing
      ? { ...existing }
      : { id: TRANSITION_TILE_ID, cols: TRANSITION_COLS, rows: TRANSITION_ROWS, kind: 'transition', desc: '草地/沙地过渡' };
    map.tiles = [...(map.tiles ?? []), group];
    ranges = groupRanges(map);
    transition = ranges.find(r => Number(r.group.id) === TRANSITION_TILE_ID);
    transitionGroupAdded = true;
  }

  const sandAt = (x: number, y: number) => at(map, ranges, x, y) === 'sand';
  let changed = 0;
  let transitionCells = 0;
  const next = map.grid.map(row => [...row]);

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const family = at(map, ranges, x, y);
      const idx = map.grid[y]?.[x] ?? 0;
      const inTransition = !!transition && idx >= transition.base && idx < transition.base + transition.count;

      // 过渡格按草地处理；这样反复烘焙也能正确恢复。
      if (family !== 'grass' && !(inTransition && family === 'transition')) {
        if (inTransition) next[y][x] = grassVariant(map, ranges, x, y);
        continue;
      }
      if (family === 'transition' && !inTransition) continue;

      const mask: NeighborMask = {
        n: sandAt(x, y - 1),
        e: sandAt(x + 1, y),
        s: sandAt(x, y + 1),
        w: sandAt(x - 1, y),
        nw: sandAt(x - 1, y - 1),
        ne: sandAt(x + 1, y - 1),
        sw: sandAt(x - 1, y + 1),
        se: sandAt(x + 1, y + 1),
      };
      const ti = transition ? transitionIndex(mask) : null;
      if (ti !== null && transition) {
        next[y][x] = transition.base + ti;
        transitionCells++;
      } else if (inTransition) {
        next[y][x] = grassVariant(map, ranges, x, y);
      }
      if (next[y][x] !== idx) changed++;
    }
  }
  map.grid = next;
  return { changed, transitionGroupAdded, transitionCells };
}

/** 当前地图是否具备草地/沙地两种地形（用于按钮可用性）。 */
export function canAutotile(map: GameMapV2): boolean {
  const families = new Set(groupRanges(map).map(r => r.family));
  return families.has('grass') && families.has('sand');
}