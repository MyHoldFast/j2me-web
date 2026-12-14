import type { ContentCatalog, GameMapV2, MapPlacements } from '@empire/studio-shared';
import { config } from './config.js';

// P4：从游戏端 PG/内存反向导入地图。
// 游戏端 /__admin/world-maps 返回的是**运行时地图**（bas/mobs/props/npcs）和 catalogs，
// 这里转换回 V2（world/placements）；目录只补缺失 id，不覆盖创作台已有定义。

export interface ImportResult {
  ok: boolean;
  source: 'pg' | 'memory' | 'unknown';
  url?: string;
  maps: GameMapV2[];
  warnings: string[];
  errors: string[];
}

export interface CatalogPatch {
  tiles?: ContentCatalog['tiles'];
  props?: ContentCatalog['props'];
  npcs?: ContentCatalog['npcs'];
  objects?: ContentCatalog['objects'];
  monsters?: ContentCatalog['monsters'];
  monsterGroups?: ContentCatalog['monsterGroups'];
  items?: ContentCatalog['items'];
  equipment?: ContentCatalog['equipment'];
  skills?: ContentCatalog['skills'];
  shops?: ContentCatalog['shops'];
  portals?: ContentCatalog['portals'];
  quests?: ContentCatalog['quests'];
  activities?: ContentCatalog['activities'];
  levelCurve?: ContentCatalog['levelCurve'];
}

export async function fetchWorldMaps(): Promise<{
  source: 'pg' | 'memory' | 'unknown'; url?: string;
  maps: Array<Record<string, unknown>>; catalogs?: ContentCatalog; error?: string;
}> {
  const bases = [...new Set([
    config.gameServer,
    'http://127.0.0.1:18790',
    'http://127.0.0.1:8910',
  ])].map(s => s.replace(/\/+$/, ''));
  const errors: string[] = [];
  for (const base of bases) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch(`${base}/__admin/world-maps`, {
          signal: ctrl.signal,
          headers: config.adminToken ? { 'x-admin-token': config.adminToken } : {},
        });
        const text = await res.text();
        if (!res.ok) {
          const hint = res.status === 403
            ? '（游戏端没有 /__admin/world-maps 或未授权：请更新游戏端代码，并让 STUDIO_TOKEN/EMPIRE_ADMIN_TOKEN 两边一致）'
            : '';
          errors.push(`${base}: HTTP ${res.status} ${text.slice(0, 120)}${hint}`);
          continue;
        }
        const body = JSON.parse(text) as { source?: string; maps?: unknown; catalogs?: unknown };
        const maps = Array.isArray(body.maps) ? body.maps as Array<Record<string, unknown>> : [];
        const catalogs = body.catalogs && typeof body.catalogs === 'object' ? body.catalogs as ContentCatalog : undefined;
        return {
          source: body.source === 'pg' ? 'pg' : body.source === 'memory' ? 'memory' : 'unknown',
          url: base, maps, catalogs,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      errors.push(`${base}: ${(e as Error).message}`);
    }
  }
  return { source: 'unknown', maps: [], error: errors.join(' | ') };
}

const CATALOG_KEYS = [
  'tiles', 'props', 'npcs', 'objects', 'monsters', 'monsterGroups',
  'items', 'equipment', 'skills', 'shops', 'portals', 'quests', 'activities',
] as const;

/**
 * 反向导入时只补当前世界缺失的目录定义，不覆盖创作台已有内容。
 * 运行时地图的 ba 引用 8200/8103 这类 NPC 时，如果目录没有就整条丢掉；
 * 这里用游戏端 catalogs 补齐，保证导回来的地图仍能保存/发布。
 */
export function buildCatalogPatch(
  imported: ContentCatalog | undefined,
  current: ContentCatalog,
): { patch: CatalogPatch; added: number; warnings: string[] } {
  const patch: CatalogPatch = {};
  const warnings: string[] = [];
  let added = 0;
  if (!imported) return { patch, added, warnings };
  for (const key of CATALOG_KEYS) {
    const src = (imported[key] ?? []) as Array<{ id: number }>;
    if (!Array.isArray(src) || !src.length) continue;
    const dst = (current[key] ?? []) as Array<{ id: number }>;
    const have = new Set(dst.map(x => Number(x.id)));
    const missing = src.filter(x => !have.has(Number(x.id)));
    const conflict = src.length - missing.length;
    if (missing.length) {
      (patch as Record<string, unknown>)[key] = missing;
      added += missing.length;
    }
    if (conflict > 0) {
      warnings.push(`目录 ${key} 有 ${conflict} 条 id 与创作台现有定义冲突，保留创作台版本（未覆盖）`);
    }
  }
  if (imported.levelCurve?.length && !current.levelCurve?.length) {
    patch.levelCurve = imported.levelCurve;
    added += imported.levelCurve.length;
  }
  return { patch, added, warnings };
}

/** 把 patch 合并进一份临时 catalogs，供 reverseMap 解析引用（不写回 store）。 */
export function mergeCatalogPatch(current: ContentCatalog, patch: CatalogPatch): ContentCatalog {
  for (const key of CATALOG_KEYS) {
    const add = patch[key] as Array<{ id: number }> | undefined;
    if (!Array.isArray(add) || !add.length) continue;
    const dst = (current[key] ?? []) as Array<{ id: number }>;
    const have = new Set(dst.map(x => Number(x.id)));
    for (const def of add) {
      if (!have.has(Number(def.id))) { dst.push(def); have.add(Number(def.id)); }
    }
  }
  if (patch.levelCurve?.length && !current.levelCurve?.length) current.levelCurve = patch.levelCurve;
  return current;
}

const KNOWN = new Set([
  'id', 'name', 'width', 'height', 'layers', 'tiles', 'grid', 'walk', 'entry', 'spawn', 'world', 'placements',
  'mapX', 'mapY', 'levelMin', 'levelMax', 'resources', 'npcs', 'mobs', 'props', 'portals', 'bas',
  'monsterGroups', 'monsterDefs', 'inventory', 'equipment', 'warehouse', 'skills', 'quests', 'activities',
  'startingQuests', 'profile', 'shopItems', 'legacy',
]);

export function reverseMap(row: Record<string, unknown>, catalogs: ContentCatalog): { map: GameMapV2; warnings: string[] } {
  const warnings: string[] = [];
  const n = (v: unknown, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

  const id = n(row.id, 1);
  const width = n(row.width, 16);
  const height = n(row.height, 12);
  const legacy = obj(row.legacy);
  const knownLegacy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!KNOWN.has(k)) knownLegacy[k] = v;

  if (row.placements && row.world) {
    // 已经是 V2：直接带回来
    const map = {
      ...legacy,
      ...knownLegacy,
      id,
      name: String(row.name ?? `地图 ${id}`),
      width,
      height,
      layers: n(row.layers, 1),
      tiles: arr(row.tiles) as GameMapV2['tiles'],
      grid: arr(row.grid) as number[][],
      ...(Array.isArray(row.walk) ? { walk: row.walk as boolean[][] } : {}),
      entry: (row.entry ?? row.spawn ?? { x: 48, y: 48, dir: 0 }) as GameMapV2['entry'],
      spawn: (row.spawn ?? row.entry) as GameMapV2['spawn'],
      world: row.world as GameMapV2['world'],
      placements: row.placements as MapPlacements,
      resources: arr(row.resources).map(r => ({ id: n(obj(r).id), file: String(obj(r).file ?? '') })),
      legacy: { ...legacy, ...knownLegacy },
    } as GameMapV2;
    return { map, warnings };
  }

  const plIn = obj(row.placements);
  const usePl = !!row.placements;
  const refs = {
    npc: new Set(catalogs.npcs.map(x => Number(x.id))),
    object: new Set(catalogs.objects.map(x => Number(x.id))),
    group: new Set(catalogs.monsterGroups.map(x => Number(x.id))),
    prop: new Set(catalogs.props.map(x => Number(x.id))),
    portal: new Set(catalogs.portals.map(x => Number(x.id))),
  };
  const npcs: MapPlacements['npcs'] = usePl
    ? arr(plIn.npcs).map(x => ({ npcId: n(obj(x).npcId), x: n(obj(x).x), y: n(obj(x).y) }))
    : arr(row.npcs).map(x => ({ npcId: n(obj(x).id), x: n(obj(x).x), y: n(obj(x).y) }));
  const objects: MapPlacements['objects'] = usePl
    ? (arr(plIn.objects) as MapPlacements['objects'])
    : [];
  // 运行时 bas 里同时有 NPC 和交互物件；按当前 catalogs 反推回 npcs/objects。
  if (!usePl) {
    for (const b of arr(row.bas)) {
      const bo = obj(b);
      const bid = n(bo.id);
      const bx = n(bo.x);
      const by = n(bo.y);
      if (refs.npc.has(bid)) {
        if (!npcs.some(x => Number(x.npcId) === bid)) npcs.push({ npcId: bid, x: bx * 24, y: by * 24 });
      } else if (refs.object.has(bid)) {
        if (!objects.some(x => Number(x.refId) === bid && x.x === bx && x.y === by)) {
          objects.push({ kind: 'object', refId: bid, x: bx, y: by, instanceId: bid });
        }
      } else {
        // 运行时 ba 的 id 可能是 instanceId；用 name/kind/sprite 回找目录定义。
        const match = (catalogs.objects ?? []).find(d =>
          String(d.name ?? '') === String(bo.name ?? '')
          && Number(d.kind) === Number(bo.kind)
          && Number(d.sprite) === Number(bo.sprite));
        if (match && !objects.some(x => Number(x.refId) === Number(match.id) && x.x === bx && x.y === by)) {
          objects.push({ kind: 'object', refId: Number(match.id), x: bx, y: by, instanceId: bid || undefined });
        } else {
          warnings.push(`地图 ${id}：ba 物件 ${bid}（${String(bo.name ?? '')}）不在当前 catalogs.npcs/objects，已丢弃`);
        }
      }
    }
  }
  const mobs = usePl
    ? arr(plIn.mobs).map(x => ({
      instanceId: n(obj(x).instanceId), groupId: n(obj(x).groupId),
      x: n(obj(x).x), y: n(obj(x).y), range: n(obj(x).range),
      model: n(obj(x).model), level: n(obj(x).level), w: n(obj(x).w, 1),
    }))
    : arr(row.mobs).map(x => ({
      instanceId: n(obj(x).id), groupId: n(obj(x).groupId, 1),
      x: n(obj(x).x), y: n(obj(x).y), range: n(obj(x).range),
      model: n(obj(x).sprite), level: n(obj(x).level, 1), w: n(obj(x).w, 1),
    }));
  const props = usePl
    ? arr(plIn.props).map(x => ({
      instanceId: n(obj(x).instanceId), propId: n(obj(x).propId),
      gx: n(obj(x).gx), gy: n(obj(x).gy), frame: n(obj(x).frame, 1), anim: !!obj(x).anim,
    }))
    : arr(row.props).map(x => ({
      propId: n(obj(x).id), gx: n(obj(x).gx), gy: n(obj(x).gy),
      frame: n(obj(x).frame, 1), anim: !!obj(x).anim,
    }));
  const portals = usePl
    ? arr(plIn.portals).map(x => ({
      portalId: n(obj(x).portalId), x: n(obj(x).x), y: n(obj(x).y),
      targetMapId: n(obj(x).targetMapId, 1), targetX: n(obj(x).targetX), targetY: n(obj(x).targetY),
    }))
    : arr(row.portals).map(x => ({
      portalId: n(obj(x).portalId), x: n(obj(x).x), y: n(obj(x).y),
      targetMapId: n(obj(x).targetMapId, 1), targetX: n(obj(x).targetX), targetY: n(obj(x).targetY),
    }));

  for (const x of npcs) if (!refs.npc.has(x.npcId)) warnings.push(`地图 ${id}：NPC ${x.npcId} 不在当前 catalogs.npcs`);
  for (const x of mobs) if (!refs.group.has(x.groupId)) warnings.push(`地图 ${id}：怪物组 ${x.groupId} 不在当前 catalogs.monsterGroups`);
  for (const x of props) if (!refs.prop.has(x.propId)) warnings.push(`地图 ${id}：装饰 ${x.propId} 不在当前 catalogs.props`);
  for (const x of portals) if (!refs.portal.has(x.portalId)) warnings.push(`地图 ${id}：传送门定义 ${x.portalId} 不在当前 catalogs.portals`);

  return {
    map: {
      ...legacy,
      ...knownLegacy,
      id,
      name: String(row.name ?? `地图 ${id}`),
      width,
      height,
      layers: n(row.layers, 1),
      tiles: arr(row.tiles) as GameMapV2['tiles'],
      grid: arr(row.grid) as number[][],
      ...(Array.isArray(row.walk) ? { walk: row.walk as boolean[][] } : {}),
      entry: (row.entry ?? row.spawn ?? { x: 48, y: 48, dir: 0 }) as GameMapV2['entry'],
      spawn: (row.spawn ?? row.entry) as GameMapV2['spawn'],
      world: {
        x: n(obj(row.world).x, n(row.mapX, 0)),
        y: n(obj(row.world).y, n(row.mapY, 0)),
        levelMin: n(obj(row.world).levelMin, n(row.levelMin, 1)),
        levelMax: n(obj(row.world).levelMax, n(row.levelMax, 10)),
      },
      placements: { npcs, objects, mobs, props, portals },
      resources: arr(row.resources).map(r => ({ id: n(obj(r).id), file: String(obj(r).file ?? '') })),
      legacy: { ...legacy, ...knownLegacy },
    } as GameMapV2,
    warnings,
  };
}