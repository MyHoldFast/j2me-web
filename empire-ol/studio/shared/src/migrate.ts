// V1（地图内嵌一切）→ V2（全局实体 + 地图摆放引用）迁移。
// 迁移是幂等的：已经是 V2 的输入只补齐缺省数组。
import type {
  BaObject, GameMap, Item, MonsterDef, MonsterGroup, WorldState,
} from './types';
import { PROP_CATALOG } from './catalog';
import type {
  ContentCatalog, Dialogue, EquipmentTemplate, GameMapV2, ItemTemplate, MapPlacements,
  NpcDef, ObjectDef, PortalDef, SkillDef, WorldV2,
} from './v2';
import { isWorldV2 } from './v2';
import { migrateActors } from './actors';

const SPATIAL_KEYS = new Set([
  'id', 'name', 'tiles', 'width', 'height', 'layers', 'grid', 'spawn', 'entry',
  'mapX', 'mapY', 'levelMin', 'levelMax', 'bas', 'mobs', 'props', 'npcs',
  'monsterGroups', 'monsterDefs', 'resources',
]);
const PLAYER_KEYS = ['profile', 'inventory', 'equipment', 'warehouse', 'skills'];
const SHOP_KEYS = ['shopItems'];

export interface MigrationResult {
  world: WorldV2;
  migrated: boolean;
  warnings: string[];
}

export function migrateWorld(input: unknown): MigrationResult {
  if (isWorldV2(input)) {
    const warnings: string[] = [];
    fillDefaults(input, warnings);
    return { world: input, migrated: false, warnings };
  }
  return migrateV1(input as WorldState);
}

function fillDefaults(world: WorldV2, warnings: string[] = []): WorldV2 {
  world.catalogs ??= {} as ContentCatalog;
  world.catalogs.tiles ??= [];
  world.catalogs.props ??= [...PROP_CATALOG];
  // 内置装饰会随素材切片方案升级（例如 9004 从 104×80 双门图集切成 52×80 单门）。
  // 自定义 id 原样保留；内置 id 用最新定义覆盖，避免旧 world.json 一直画整张 sheet。
  const builtInProps = new Map(PROP_CATALOG.map(p => [Number(p.id), p]));
  const mergedProps = (world.catalogs.props ?? []).map(p => {
    const builtIn = builtInProps.get(Number(p.id));
    return builtIn ? { ...p, ...structuredClone(builtIn) } : p;
  });
  for (const p of PROP_CATALOG) {
    if (!mergedProps.some(x => Number(x.id) === Number(p.id))) mergedProps.push(structuredClone(p));
  }
  world.catalogs.props = mergedProps;
  world.catalogs.npcs ??= [];
  world.catalogs.objects ??= [];
  world.catalogs.monsters ??= [];
  world.catalogs.monsterGroups ??= [];
  world.catalogs.items ??= [];
  world.catalogs.equipment ??= [];
  world.catalogs.skills ??= [];
  world.catalogs.shops ??= [];
  world.catalogs.portals ??= [];
  world.catalogs.quests ??= [];
  world.catalogs.activities ??= [];
  // P1：统一角色目录。存在时以 actors 为准投影回 npcs/monsters；
  // 不存在时从旧目录迁移（旧目录之后仍可通过实体库/战斗页编辑并同步）。
  warnings.push(...migrateActors(world).warnings);
  world.playerDefaults ??= {};
  world.playerDefaults.quests ??= [];
  for (const m of world.maps) {
    m.placements ??= { npcs: [], objects: [], mobs: [], props: [], portals: [] };
    m.placements.npcs ??= [];
    m.placements.objects ??= [];
    m.placements.mobs ??= [];
    m.placements.props ??= [];
    m.placements.portals ??= [];
    m.world ??= {
      x: Number(m.mapX ?? 0), y: Number(m.mapY ?? 0),
      levelMin: Number(m.levelMin ?? 1), levelMax: Number(m.levelMax ?? 10),
    };
    // 传送门必须对应一个 gate 装饰，且 pulse 动画门要打开 anim
    for (const po of m.placements.portals) {
      const def = world.catalogs.portals.find(p => Number(p.id) === Number(po.portalId));
      if (!def) continue;
      const gate = m.placements.props.find(p => Number(p.propId) === Number(def.gatePropId)
        && Number(p.gx) === Number(po.x) && Number(p.gy) === Number(po.y));
      if (gate) gate.anim = def.animation === 'pulse';
      else m.placements.props.push({
        propId: def.gatePropId, gx: po.x, gy: po.y, frame: 1, anim: def.animation === 'pulse',
      });
    }
    // 同格同资源只保留一份装饰
    const seen = new Set<string>();
    m.placements.props = m.placements.props.filter(p => {
      const key = `${p.propId}:${p.gx}:${p.gy}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return world;
}

function migrateV1(state: WorldState): MigrationResult {
  const warnings: string[] = [];
  const maps = Array.isArray(state?.maps) ? state.maps : [];
  const catalogs: ContentCatalog = {
    tiles: [], props: [...PROP_CATALOG], npcs: [], objects: [], monsters: [],
    monsterGroups: [], items: [], equipment: [], skills: [], shops: [],
    quests: [], activities: [],
    portals: [{ id: 1, name: '领土之门', gatePropId: 9004, animation: 'pulse' } satisfies PortalDef],
  };

  const outMaps: GameMapV2[] = [];
  const playerDefaults: WorldV2['playerDefaults'] = {};
  const tileKeys = new Set<string>();
  const monsterById = new Map<number, MonsterDef>();
  const groupById = new Map<number, MonsterGroup>();
  const npcById = new Map<number, NpcDef>();
  const objectById = new Map<number, ObjectDef>();
  const itemById = new Map<number, ItemTemplate>();
  const equipById = new Map<number, EquipmentTemplate>();
  const skillById = new Map<number, SkillDef>();
  let objectInstance = 500000;

  for (const [mi, raw] of maps.entries()) {
    const map = raw as GameMap;
    for (const t of map.tiles ?? []) {
      const key = `${t.id}:${t.cols}:${t.rows}`;
      if (!tileKeys.has(key)) { tileKeys.add(key); catalogs.tiles.push(t); }
    }
    for (const d of map.monsterDefs ?? []) mergeById(monsterById, d, `怪物定义 ${d.id}`, warnings);
    for (const g of map.monsterGroups ?? []) mergeById(groupById, g, `怪物组 ${g.id}`, warnings);

    // 玩家模板：取第一张有该字段的地图；地图不再拥有背包/仓库/技能。
    for (const key of PLAYER_KEYS) {
      if (playerDefaults[key] === undefined && map[key] !== undefined) {
        playerDefaults[key] = structuredClone(map[key]);
      }
    }
    for (const it of map.inventory ?? []) mergeItem(itemById, it);
    for (const it of map.warehouse ?? []) mergeItem(itemById, it);
    for (const it of map.shopItems ?? []) mergeItem(itemById, it);
    for (const e of map.equipment ?? []) mergeById(equipById, e, `装备 ${e.id}`, warnings);
    for (const s of map.skills ?? []) mergeById(skillById, s, `技能 ${s.id}`, warnings);

    // 商店：每张图的 shopItems 视为该图默认商店
    if (Array.isArray(map.shopItems) && map.shopItems.length) {
      catalogs.shops.push({
        id: 1000 + Number(map.id ?? mi + 1),
        name: `${map.name || '地图'} 商店`,
        mapId: Number(map.id ?? mi + 1),
        items: map.shopItems.map(it => ({
          itemId: Number(it.id) || 0,
          price: Number((it as { v1?: number }).v1 ?? 0) || 0,
          count: Number(it.n ?? 1) || 1,
        })),
      });
    }

    const placements: MapPlacements = { npcs: [], objects: [], mobs: [], props: [], portals: [] };

    // bit3 场景 NPC（像素坐标）
    for (const n of (map.npcs ?? []) as Array<{ id: number; name?: string; modelId?: number; x: number; y: number }>) {
      const id = Number(n.id) || nextNpcId(npcById);
      const existing = npcById.get(id);
      const def: NpcDef = {
        id, name: String(n.name ?? existing?.name ?? `NPC ${id}`),
        sprite: Number(n.modelId ?? existing?.sprite ?? 212),
        modelId: Number(n.modelId ?? existing?.modelId ?? 0),
        dialogue: existing?.dialogue,
      };
      npcById.set(id, { ...existing, ...def });
      placements.npcs.push({ npcId: id, x: Number(n.x) || 0, y: Number(n.y) || 0 });
    }

    // ba 物件：kind=0 → NPC 定义；其它 → 可复用物件定义
    for (const b of map.bas ?? []) {
      const ba = b as BaObject;
      const id = Number(ba.id) || nextObjectId(objectById);
      if (Number(ba.kind) === 0) {
        const def: NpcDef = {
          id, name: String(ba.name ?? `NPC ${id}`), sprite: Number(ba.sprite) || 212,
          kind: 0, type: Number(ba.type ?? 0),
          dialogue: dialogOf(ba),
        };
        npcById.set(id, { ...npcById.get(id), ...def });
        placements.objects.push({ kind: 'npc', refId: id, x: Number(ba.x) || 0, y: Number(ba.y) || 0, instanceId: ++objectInstance });
      } else {
        const def: ObjectDef = {
          id, name: String(ba.name ?? `物件 ${id}`), kind: Number(ba.kind ?? 2),
          b: Number(ba.b ?? 0), sprite: Number(ba.sprite) || 212, type: Number(ba.type ?? 0),
          dialogue: dialogOf(ba),
          options: Array.isArray(ba.options) ? (ba.options as ObjectDef['options']) : undefined,
          actions: Array.isArray(ba.actions) ? (ba.actions as ObjectDef['actions']) : undefined,
        };
        objectById.set(id, { ...objectById.get(id), ...def });
        placements.objects.push({ kind: 'object', refId: id, x: Number(ba.x) || 0, y: Number(ba.y) || 0, instanceId: ++objectInstance });
      }
    }

    for (const m of map.mobs ?? []) {
      placements.mobs.push({
        instanceId: Number(m.id) || 0,
        groupId: Number(m.groupId) || 1,
        x: Number(m.x) || 0, y: Number(m.y) || 0,
        range: Number(m.range ?? 0) || 0,
        model: Number(m.sprite ?? 401),
        w: m.w === undefined ? 1 : Number(m.w),
        level: m.level === undefined ? undefined : Number(m.level),
      });
    }
    for (const p of map.props ?? []) {
      placements.props.push({
        propId: Number(p.id) || 0,
        gx: Number(p.gx) || 0, gy: Number(p.gy) || 0,
        frame: p.frame === undefined ? 1 : Number(p.frame),
        anim: !!p.anim,
      });
    }

    const legacy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(map)) {
      if (SPATIAL_KEYS.has(key) || PLAYER_KEYS.includes(key) || SHOP_KEYS.includes(key)) continue;
      if (key === 'mapX' || key === 'mapY' || key === 'levelMin' || key === 'levelMax') continue;
      legacy[key] = structuredClone(value);
    }

    const v2: GameMapV2 = {
      id: Number(map.id ?? mi + 1),
      name: String(map.name ?? `地图 ${mi + 1}`),
      width: Number(map.width ?? 16), height: Number(map.height ?? 12),
      layers: Number(map.layers ?? 1),
      tiles: structuredClone(map.tiles ?? []),
      grid: structuredClone(map.grid ?? []),
      entry: { ...(map.entry ?? { x: 48, y: 48, dir: 0 }) },
      spawn: map.spawn ? { ...map.spawn } : { ...(map.entry ?? { x: 48, y: 48, dir: 0 }) },
      world: {
        x: Number(map.mapX ?? 0), y: Number(map.mapY ?? 0),
        levelMin: Number(map.levelMin ?? 1), levelMax: Number(map.levelMax ?? 10),
      },
      placements,
      resources: structuredClone(map.resources ?? []),
      legacy,
    };
    outMaps.push(v2);
  }

  catalogs.monsters = [...monsterById.values()];
  catalogs.monsterGroups = [...groupById.values()];
  catalogs.npcs = [...npcById.values()];
  catalogs.objects = [...objectById.values()];
  catalogs.items = [...itemById.values()];
  catalogs.equipment = [...equipById.values()];
  catalogs.skills = [...skillById.values()];

  addDefaultPortals(outMaps, catalogs, warnings);

  return {
    migrated: true,
    warnings,
    world: fillDefaults({ version: 2, catalogs, maps: outMaps, playerDefaults }),
  };
}

function mergeById<T extends { id: number }>(store: Map<number, T>, value: T, label: string, warnings: string[]): void {
  const id = Number(value.id);
  const existing = store.get(id);
  if (!existing) { store.set(id, structuredClone(value)); return; }
  if (JSON.stringify(existing) !== JSON.stringify(value)) {
    warnings.push(`${label} 在多张地图中定义不同，已保留第一份`);
  }
}

function mergeItem(store: Map<number, ItemTemplate>, item: Item): void {
  const id = Number(item.id);
  if (!id) return;
  const { slot: _slot, ...template } = item;
  if (!store.has(id)) store.set(id, structuredClone(template));
}

function dialogOf(ba: BaObject): Dialogue {
  return { d: ba.d, e: ba.e, f: ba.f, g: ba.g };
}

function nextNpcId(store: Map<number, NpcDef>): number {
  return 8001 + store.size;
}
function nextObjectId(store: Map<number, ObjectDef>): number {
  return 7001 + store.size;
}

/** 给没有传送门的地图补一对默认领土门（使用 real_gate），形成环形通路。 */
function addDefaultPortals(maps: GameMapV2[], catalogs: ContentCatalog, warnings: string[]): void {
  if (maps.length < 2) return;
  for (const [i, map] of maps.entries()) {
    if ((map.placements.portals ?? []).length) continue;
    const target = maps[(i + 1) % maps.length];
    if (!target || target.id === map.id) continue;
    // 已有 gate 装饰就沿用它的位置，避免重复/错位
    const gatePropId = catalogs.portals.find(p => p.id === 1)?.gatePropId ?? 9004;
    const existingGate = map.placements.props.find(p => Number(p.propId) === Number(gatePropId));
    const spot = existingGate
      ? { x: existingGate.gx, y: existingGate.gy }
      : findGateTile(map, i < maps.length - 1);
    if (!spot) { warnings.push(`地图 ${map.id} 找不到可放置传送门的格子`); continue; }
    map.placements.portals.push({
      portalId: 1,
      x: spot.x, y: spot.y,
      targetMapId: target.id,
      targetX: target.entry.x, targetY: target.entry.y,
    });
    if (existingGate) {
      existingGate.anim = true;
    } else {
      map.placements.props.push({
        propId: gatePropId, gx: spot.x, gy: spot.y, frame: 1, anim: true,
      });
    }
  }
  if (!catalogs.portals.some(p => p.id === 1)) {
    catalogs.portals.push({ id: 1, name: '领土之门', gatePropId: 9004, animation: 'pulse' });
  }
}

function findGateTile(map: GameMapV2, east: boolean): { x: number; y: number } | null {
  const startX = east ? map.width - 2 : 1;
  const dir = east ? -1 : 1;
  for (let x = startX; x >= 1 && x < map.width - 1; x += dir) {
    for (let y = 1; y < map.height - 1; y++) {
      if (walkable(map, x, y)) return { x, y };
    }
  }
  return null;
}

function walkable(map: GameMapV2, x: number, y: number): boolean {
  const idx = map.grid?.[y]?.[x];
  if (idx == null) return false;
  let base = 0;
  for (const t of map.tiles ?? []) {
    const count = Math.max(1, (t.cols ?? 1) * (t.rows ?? 1));
    if (idx >= base && idx < base + count) return t.walk !== false;
    base += count;
  }
  return true;
}

