import { z } from 'zod';
import type { ValidationIssue, ValidationResult } from './types';
import type { ContentCatalog, GameMapV2, MapPlacements, WorldV2 } from './v2';
import { TILE_PX } from './catalog';

const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
};

const vec = z.object({ x: z.number(), y: z.number(), dir: z.number() }).passthrough();
const tile = z.object({
  id: z.number().int(), cols: z.number().int().min(1).max(15),
  rows: z.number().int().min(1).max(15), kind: z.string().optional(),
  desc: z.string().optional(), walk: z.boolean().optional(),
}).passthrough();
const resource = z.object({ id: z.number().int(), file: z.string() }).passthrough();
const npcDef = z.object({
  id: z.number().int().positive(), name: z.string(), sprite: z.number().int(),
  kind: z.number().int().optional(), type: z.number().int().optional(),
  modelId: z.number().int().optional(),
  dialogue: z.object({}).passthrough().optional(), shopId: z.number().int().optional(),
}).passthrough();
const objectDef = z.object({
  id: z.number().int().positive(), name: z.string(), kind: z.number().int(),
  b: z.number().int(), sprite: z.number().int(),
  dialogue: z.object({}).passthrough().optional(),
}).passthrough();
const monster = z.object({
  id: z.number().int().positive(), name: z.string(), bz: z.number().int().nonnegative(),
  level: z.number().int().min(1).max(255), hp: z.number().int().positive(),
  mp: z.number().int().optional(), shorts: z.array(z.number().int()),
}).passthrough();
const group = z.object({
  id: z.number().int().positive(),
  members: z.array(z.object({ id: z.number().int().positive(), flag: z.number().int().optional() }).passthrough()),
}).passthrough();
const itemDef = z.object({ id: z.number().int().positive(), name: z.string() }).passthrough();
const equipDef = z.object({ id: z.number().int().positive(), name: z.string() }).passthrough();
const skillDef = z.object({ id: z.number().int().positive(), name: z.string(), value: z.number().int() }).passthrough();
const shop = z.object({
  id: z.number().int().positive(), name: z.string(), mapId: z.number().int().optional(),
  items: z.array(z.object({ itemId: z.number().int().positive(), price: z.number().int() }).passthrough()),
}).passthrough();
const portalDef = z.object({
  id: z.number().int().positive(), name: z.string(), gatePropId: z.number().int().positive(),
  animation: z.enum(['pulse', 'none']),
}).passthrough();

const mapSchema = z.object({
  id: z.number().int().positive(), name: z.string(),
  width: z.number().int().min(5).max(64), height: z.number().int().min(5).max(64),
  tiles: z.array(tile).min(1),
  grid: z.array(z.array(z.number().int().nonnegative())),
  entry: vec, spawn: vec.optional(),
  world: z.object({
    x: z.number().int(), y: z.number().int(),
    levelMin: z.number().int().min(1).max(255), levelMax: z.number().int().min(1).max(255),
  }).passthrough(),
  placements: z.object({
    npcs: z.array(z.object({ npcId: z.number().int().positive(), x: z.number(), y: z.number() }).passthrough()).default([]),
    objects: z.array(z.object({
      kind: z.enum(['npc', 'object']), refId: z.number().int().positive(),
      x: z.number().int(), y: z.number().int(), instanceId: z.number().int().optional(),
    }).passthrough()).default([]),
    mobs: z.array(z.object({
      instanceId: z.number().int(), groupId: z.number().int().positive(),
      x: z.number().int(), y: z.number().int(), range: z.number().int().min(0).max(9),
      model: z.number().int().optional(), w: z.number().int().optional(), level: z.number().int().optional(),
    }).passthrough()).default([]),
    props: z.array(z.object({
      instanceId: z.number().int().optional(), propId: z.number().int().positive(),
      gx: z.number().int(), gy: z.number().int(), frame: z.number().int().optional(), anim: z.boolean().optional(),
    }).passthrough()).default([]),
    portals: z.array(z.object({
      portalId: z.number().int().positive(), x: z.number().int(), y: z.number().int(),
      targetMapId: z.number().int().positive(), targetX: z.number(), targetY: z.number(),
    }).passthrough()).default([]),
  }).passthrough(),
  resources: z.array(resource).default([]),
  legacy: z.object({}).passthrough().optional(),
}).passthrough();

export const worldV2Schema = z.object({
  version: z.literal(2),
  catalogs: z.object({
    tiles: z.array(tile), props: z.array(z.object({
      id: z.number().int().positive(), files: z.array(z.string()), w: z.number().int(),
      h: z.number().int(), kind: z.string(), desc: z.string(),
    }).passthrough()),
    npcs: z.array(npcDef), objects: z.array(objectDef), monsters: z.array(monster),
    monsterGroups: z.array(group), items: z.array(itemDef), equipment: z.array(equipDef),
    skills: z.array(skillDef), shops: z.array(shop), portals: z.array(portalDef),
  }).passthrough(),
  maps: z.array(mapSchema).min(1),
  playerDefaults: z.object({
    profile: z.object({}).passthrough().optional(),
    inventory: z.array(itemDef.extend({ slot: z.number().int().min(0).max(255), n: z.number().int().optional() })).default([]),
    equipment: z.array(equipDef).default([]),
    warehouse: z.array(itemDef.extend({ slot: z.number().int().min(0).max(255), n: z.number().int().optional() })).default([]),
    skills: z.array(skillDef).default([]),
  }).passthrough(),
}).passthrough();

const PLAYER_KEYS = ['profile', 'inventory', 'equipment', 'warehouse', 'skills', 'shopItems'];

export function validateWorldV2(input: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (path: string, msg: string) => errors.push({ path, msg, severity: 'error' });
  const warn = (path: string, msg: string) => warnings.push({ path, msg, severity: 'warning' });

  const parsed = worldV2Schema.safeParse(input);
  if (!parsed.success) {
    for (const i of parsed.error.issues) err(i.path.join('.') || '(root)', i.message);
    return { ok: false, errors, warnings };
  }
  const world = parsed.data as unknown as WorldV2;
  const cat = world.catalogs;

  // ── 目录唯一性与内容 ──
  uniqueIds(cat.items, 'catalogs.items', err);
  uniqueIds(cat.equipment, 'catalogs.equipment', err);
  uniqueIds(cat.skills, 'catalogs.skills', err);
  uniqueIds(cat.npcs, 'catalogs.npcs', err);
  uniqueIds(cat.objects, 'catalogs.objects', err);
  uniqueIds(cat.monsterGroups, 'catalogs.monsterGroups', err);
  uniqueIds(cat.portals, 'catalogs.portals', err);
  uniqueIds(cat.shops, 'catalogs.shops', err);

  const npcIds = new Set<number>(cat.npcs.map((n: { id: number }) => int(n.id)));
  const objectIds = new Set<number>(cat.objects.map((o: { id: number }) => int(o.id)));
  const groupIds = new Set<number>(cat.monsterGroups.map((g: { id: number }) => int(g.id)));
  const defIds = new Set<number>(cat.monsters.map((d: { id: number }) => int(d.id)));
  const propIds = new Set<number>(cat.props.map((p: { id: number }) => int(p.id)));
  const portalIds = new Set<number>(cat.portals.map((p: { id: number }) => int(p.id)));
  const itemIds = new Set<number>(cat.items.map((i: { id: number }) => int(i.id)));
  const mapIds = new Set(world.maps.map(m => int(m.id)));

  for (const [di, d] of cat.monsters.entries()) {
    const dp = `catalogs.monsters[${di}]`;
    if (int(d.id) >= 9000 && int(d.id) <= 9999) {
      err(`${dp}.id`, `${d.id} 落在 9000-9999：客户端会按玩家造型加载`);
    }
    const s = d.shorts ?? [];
    if (s.length !== 15) warn(`${dp}.shorts`, `战斗属性应为 15 个 short，当前 ${s.length}`);
    if (int(s[0] ?? 0) > int(s[1] ?? 0)) {
      err(`${dp}.shorts`, `伤害下限 k=${s[0]} > 上限 l=${s[1]}：客户端随机区间为 0 会除零崩溃`);
    }
  }
  for (const [gi, g] of cat.monsterGroups.entries()) {
    for (const [mi, m] of (g.members ?? []).entries()) {
      if (!defIds.has(int(m.id))) err(`catalogs.monsterGroups[${gi}].members[${mi}].id`, `引用了不存在的怪物定义 ${m.id}`);
    }
    if (!g.members?.length) warn(`catalogs.monsterGroups[${gi}].members`, '空怪物组，开战会没有敌人');
  }
  for (const [pi, p] of cat.portals.entries()) {
    if (!propIds.has(int(p.gatePropId))) err(`catalogs.portals[${pi}].gatePropId`, `装饰 ${p.gatePropId} 不存在`);
    const prop = cat.props.find((x: { id: number; files?: string[] }) => int(x.id) === int(p.gatePropId));
    if (p.animation === 'pulse' && (prop?.files?.length ?? 0) < 2) {
      warn(`catalogs.portals[${pi}]`, '动画门需要至少 2 帧 PNG（PROP_CATALOG.files）');
    }
  }
  for (const [si, shop] of cat.shops.entries()) {
    for (const [ii, it] of shop.items.entries()) {
      if (!itemIds.has(int(it.itemId))) err(`catalogs.shops[${si}].items[${ii}].itemId`, `引用了不存在的物品模板 ${it.itemId}`);
    }
    if (shop.mapId != null && !mapIds.has(int(shop.mapId))) {
      warn(`catalogs.shops[${si}].mapId`, `商店关联的地图 ${shop.mapId} 不存在`);
    }
  }

  // ── 玩家初始配置（不是地图背包）──
  for (const key of ['inventory', 'warehouse'] as const) {
    const list = world.playerDefaults?.[key] ?? [];
    const slots = new Set<number>();
    for (const [ii, it] of list.entries()) {
      const ip = `playerDefaults.${key}[${ii}]`;
      if (!(int(it.id) > 0)) err(`${ip}.id`, '物品 id 必须是正整数');
      if (!itemIds.has(int(it.id))) warn(`${ip}.id`, `物品模板 ${it.id} 不存在`);
      const slot = int(it.slot);
      if (slots.has(slot)) err(`${ip}.slot`, `槽位 ${slot} 重复`);
      slots.add(slot);
      if (key === 'warehouse' && slot < 50) warn(`${ip}.slot`, '仓库槽位通常是 50+');
    }
  }

  // ── 地图与摆放引用 ──
  const mapIdSeen = new Set<number>();
  for (const [mi, map] of world.maps.entries()) {
    validateMap(map, `maps[${mi}]`, {
      cat, npcIds, objectIds, groupIds, defIds, propIds, portalIds, mapIds, mapIdSeen,
    }, err, warn);
  }

  return { ok: errors.length === 0, errors, warnings };
}

interface Refs {
  cat: ContentCatalog;
  npcIds: Set<number>;
  objectIds: Set<number>;
  groupIds: Set<number>;
  defIds: Set<number>;
  propIds: Set<number>;
  portalIds: Set<number>;
  mapIds: Set<number>;
  mapIdSeen: Set<number>;
}

function validateMap(map: GameMapV2, p: string, r: Refs, err: Sink, warn: Sink): void {
  if (r.mapIdSeen.has(int(map.id))) err(`${p}.id`, `地图 id ${map.id} 重复`);
  else r.mapIdSeen.add(int(map.id));
  const w = int(map.width), h = int(map.height);
  const gx = Math.floor(int(map.entry.x) / TILE_PX), gy = Math.floor(int(map.entry.y) / TILE_PX);
  if (!(gx >= 0 && gx < w && gy >= 0 && gy < h)) err(`${p}.entry`, `入口 (${gx},${gy}) 越界`);

  let total = 0;
  for (const t of map.tiles ?? []) total += Math.max(1, (t.cols || 1) * (t.rows || 1));
  if (map.grid.length !== h) err(`${p}.grid`, `grid 行数 ${map.grid.length} != height ${h}`);
  for (const [y, row] of (map.grid ?? []).entries()) {
    if (row.length !== w) { err(`${p}.grid[${y}]`, `该行宽度 ${row.length} != width ${w}`); continue; }
    for (const [x, v] of row.entries()) {
      if (!(int(v) >= 0 && int(v) < total)) err(`${p}.grid[${y}][${x}]`, `图块索引 ${v} 超出 0..${total - 1}`);
    }
  }

  for (const key of PLAYER_KEYS) {
    if ((map as Record<string, unknown>)[key] !== undefined) {
      err(`${p}.${key}`, '玩家数据不能放在地图上：背包/仓库/技能/商店应属于账号或全局模板');
    }
  }

  const pl: MapPlacements = map.placements;
  for (const [i, n] of (pl.npcs ?? []).entries()) {
    if (!r.npcIds.has(int(n.npcId))) err(`${p}.placements.npcs[${i}].npcId`, `NPC 定义 ${n.npcId} 不存在`);
    if (!(int(n.x) >= 0 && int(n.x) < w * TILE_PX && int(n.y) >= 0 && int(n.y) < h * TILE_PX)) {
      err(`${p}.placements.npcs[${i}]`, '像素坐标越界');
    }
  }
  for (const [i, o] of (pl.objects ?? []).entries()) {
    if (!(int(o.x) >= 0 && int(o.x) < w && int(o.y) >= 0 && int(o.y) < h)) {
      err(`${p}.placements.objects[${i}]`, '格子坐标越界');
    }
    const pool = o.kind === 'npc' ? r.npcIds : r.objectIds;
    if (!pool.has(int(o.refId))) err(`${p}.placements.objects[${i}].refId`, `${o.kind} 定义 ${o.refId} 不存在`);
  }
  for (const [i, m] of (pl.mobs ?? []).entries()) {
    if (!(int(m.x) >= 0 && int(m.x) < w && int(m.y) >= 0 && int(m.y) < h)) {
      err(`${p}.placements.mobs[${i}]`, '格子坐标越界');
    }
    const group = r.cat.monsterGroups.find(g => int(g.id) === int(m.groupId));
    if (!group) { err(`${p}.placements.mobs[${i}].groupId`, `怪物组 ${m.groupId} 不存在`); continue; }
    const bzs = (group.members ?? []).map(member =>
      int(r.cat.monsters.find(d => int(d.id) === int(member.id))?.bz)).filter(Number.isFinite);
    const model = int(m.model ?? bzs[0] ?? 0);
    if (bzs.length && !bzs.includes(model)) {
      warn(`${p}.placements.mobs[${i}].model`, `地图模型 ${model} 与战斗模型 [${bzs.join(', ')}] 不一致：进战斗后形象会变`);
    }
  }
  for (const [i, pr] of (pl.props ?? []).entries()) {
    if (!(int(pr.gx) >= 0 && int(pr.gx) < w && int(pr.gy) >= 0 && int(pr.gy) < h)) {
      warn(`${p}.placements.props[${i}]`, '装饰坐标越界，客户端会丢弃');
    }
    if (!r.propIds.has(int(pr.propId))) err(`${p}.placements.props[${i}].propId`, `装饰资源 ${pr.propId} 不存在`);
  }
  for (const [i, po] of (pl.portals ?? []).entries()) {
    const pp = `${p}.placements.portals[${i}]`;
    if (!r.portalIds.has(int(po.portalId))) err(`${pp}.portalId`, `传送门定义 ${po.portalId} 不存在`);
    if (!(int(po.x) >= 0 && int(po.x) < w && int(po.y) >= 0 && int(po.y) < h)) err(pp, '传送门坐标越界');
    const target = r.cat.portals.find(x => int(x.id) === int(po.portalId));
    const targetMap = r.mapIds.has(int(po.targetMapId));
    if (!targetMap) err(`${pp}.targetMapId`, `目标地图 ${po.targetMapId} 不存在`);
    if (target) {
      const hasGate = (pl.props ?? []).some(pr => int(pr.propId) === int(target.gatePropId)
        && int(pr.gx) === int(po.x) && int(pr.gy) === int(po.y));
      if (!hasGate) warn(pp, `传送门位置没有摆放 gate 装饰（prop ${target.gatePropId}）`);
    }
    if (!(int(po.targetX) >= 0 && int(po.targetY) >= 0)) warn(`${pp}`, '目标落点应使用像素坐标');
  }
}

function uniqueIds<T extends { id: number }>(list: T[], p: string, err: Sink): void {
  const seen = new Set<number>();
  for (const [i, v] of list.entries()) {
    const id = int(v.id);
    if (!(id > 0)) err(`${p}[${i}].id`, 'id 必须是正整数');
    else if (seen.has(id)) err(`${p}[${i}].id`, `id ${id} 重复`);
    else seen.add(id);
  }
}

type Sink = (path: string, msg: string) => void;
