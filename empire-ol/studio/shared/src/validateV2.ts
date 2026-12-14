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
  questIds: z.array(z.number().int().positive()).optional(),
  activityIds: z.array(z.number().int().positive()).optional(),
}).passthrough();
const dropEntry = z.object({
  defId: z.number().int().positive(), chance: z.number().int().min(0).max(10000),
  min: z.number().int().positive().optional(), max: z.number().int().positive().optional(),
}).passthrough();
const questReward = z.object({
  exp: z.number().int().min(0).optional(), gold: z.number().int().min(0).optional(),
  items: z.array(z.object({
    defId: z.number().int().positive(), count: z.number().int().positive(),
  }).passthrough()).optional(),
  skills: z.array(z.number().int().positive()).optional(),
}).passthrough();
const questDef = z.object({
  id: z.number().int().positive(), name: z.string(), desc: z.string().optional(),
  type: z.enum(['kill', 'collect', 'talk', 'visit']).optional(),
  targetDefIds: z.array(z.number().int().positive()).optional(),
  count: z.number().int().positive().optional(),
  mapId: z.number().int().positive().optional(),
  npcId: z.number().int().positive().optional(),
  giverNpcId: z.number().int().positive().optional(),
  turnInNpcId: z.number().int().positive().optional(),
  reward: questReward.optional(),
  prerequisites: z.array(z.number().int().positive()).optional(),
  minLevel: z.number().int().min(1).optional(), maxLevel: z.number().int().min(1).optional(),
  repeatable: z.boolean().optional(), autoAccept: z.boolean().optional(),
  chainNextId: z.number().int().positive().optional(),
}).passthrough();
const activityDef = z.object({
  id: z.number().int().positive(), name: z.string(), desc: z.string().optional(),
  date: z.string().optional(), title: z.string().optional(), details: z.string().optional(),
  mapId: z.number().int().positive().optional(),
  minLevel: z.number().int().min(1).optional(), maxLevel: z.number().int().min(1).optional(),
  startsAt: z.number().int().optional(), endsAt: z.number().int().optional(),
  repeatable: z.boolean().optional(),
  action: z.object({
    command: z.number().int().min(0).max(255).optional(),
    arg: z.number().int().optional(), arg2: z.number().int().optional(),
  }).passthrough().optional(),
  reward: questReward.optional(),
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
  drops: z.array(dropEntry).optional(),
}).passthrough();
const group = z.object({
  id: z.number().int().positive(),
  members: z.array(z.object({ id: z.number().int().positive(), flag: z.number().int().optional() }).passthrough()),
}).passthrough();
const itemDef = z.object({ id: z.number().int().positive(), name: z.string() }).passthrough();
const equipDef = z.object({ id: z.number().int().positive(), name: z.string() }).passthrough();
const skillDef = z.object({
  id: z.number().int().positive(), name: z.string(), value: z.number().int().optional(),
  kind: z.enum(['attack', 'heal', 'buff']).optional(),
  attackType: z.number().int().min(1).max(3).optional(),
  useMP: z.number().int().min(0).optional(), round: z.number().int().min(1).optional(),
  maxLevel: z.number().int().min(1).max(99).optional(),
  hits: z.number().int().min(1).max(20).optional(),
  power1: z.number().int().min(0).optional(), powerValue1: z.number().int().optional(),
  power2: z.number().int().min(0).optional(), powerValue2: z.number().int().optional(),
  crit: z.number().int().min(0).max(100).optional(),
  reqLevel: z.number().int().min(1).max(255).optional(),
  reqJob: z.number().int().min(0).max(255).optional(),
  reqRace: z.number().int().min(0).max(255).optional(),
  reqSex: z.number().int().min(0).max(255).optional(),
  icon: z.number().int().optional(), slotIndex: z.number().int().optional(),
  desc: z.string().optional(),
}).passthrough();
const shop = z.object({
  id: z.number().int().positive(), name: z.string(), mapId: z.number().int().optional(),
  npcId: z.number().int().optional(),
  currency: z.enum(['gold', 'gem', 'item']).optional(),
  currencyItemId: z.number().int().optional(),
  sellRate: z.number().min(0).max(1).optional(),
  items: z.array(z.object({
    itemId: z.number().int().positive(), price: z.number().int().min(0),
    count: z.number().int().positive().optional(),
    stock: z.number().int().min(0).optional(), restockSec: z.number().int().min(0).optional(),
  }).passthrough()),
}).passthrough();
const portalDef = z.object({
  id: z.number().int().positive(), name: z.string(), gatePropId: z.number().int().positive(),
  animation: z.enum(['pulse', 'none']),
}).passthrough();
const actorAppearance = z.object({
  descId: z.number().int().nonnegative().optional(),
  face: z.number().int().min(0).max(3).optional(),
  partCode: z.number().int().min(0).max(255).optional(),
  look: z.number().int().nonnegative().optional(),
  bz: z.number().int().nonnegative().optional(),
  bA: z.number().int().optional(),
  by: z.number().int().optional(),
}).passthrough();
const actorDef = z.object({
  id: z.number().int().positive(),
  kind: z.enum(['npc', 'monster', 'pet']),
  name: z.string(),
  desc: z.string().optional(),
  appearance: actorAppearance.optional(),
  npc: z.object({}).passthrough().optional(),
  monster: z.object({}).passthrough().optional(),
  pet: z.object({}).passthrough().optional(),
  skills: z.array(z.number().int().positive()).optional(),
  drops: z.array(dropEntry).optional(),
  ai: z.object({}).passthrough().optional(),
  growth: z.object({}).passthrough().optional(),
  legacyId: z.number().int().positive().optional(),
}).passthrough();

const mapSchema = z.object({
  id: z.number().int().positive(), name: z.string(),
  width: z.number().int().min(5).max(64), height: z.number().int().min(5).max(64),
  tiles: z.array(tile).min(1),
  grid: z.array(z.array(z.number().int().nonnegative())),
  walk: z.array(z.array(z.boolean())).optional(),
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
    quests: z.array(questDef).default([]), activities: z.array(activityDef).default([]),
    levelCurve: z.array(z.object({
      level: z.number().int().min(1).max(255),
      exp: z.number().int().positive(),
    }).passthrough()).optional(),
    actors: z.array(actorDef).optional(),
  }).passthrough(),
  maps: z.array(mapSchema).min(1),
  playerDefaults: z.object({
    profile: z.object({}).passthrough().optional(),
    inventory: z.array(itemDef.extend({ slot: z.number().int().min(0).max(255), n: z.number().int().optional() })).default([]),
    equipment: z.array(equipDef).default([]),
    warehouse: z.array(itemDef.extend({ slot: z.number().int().min(0).max(255), n: z.number().int().optional() })).default([]),
    skills: z.array(skillDef).default([]),
    quests: z.array(z.number().int().positive()).default([]),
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
  uniqueIds(cat.quests, 'catalogs.quests', err);
  uniqueIds(cat.activities, 'catalogs.activities', err);
  uniqueIds(cat.actors ?? [], 'catalogs.actors', err);

  if (cat.actors) {
    for (const [ai, a] of cat.actors.entries()) {
      const ap = `catalogs.actors[${ai}]`;
      if (a.kind === 'npc') {
        const hasDesc = Number.isFinite(Number(a.appearance?.descId)) || Number.isFinite(Number(a.npc?.sprite));
        if (!hasDesc) warn(`${ap}.appearance.descId`, 'NPC 没有外观 descId，投影会回落到 212');
      }
      // 运行时选择器自检：desc 必须在人形/怪物段，partCode 只对玩家装备生效。
      const desc = Number(a.appearance?.descId
        ?? (a.kind === 'monster' ? a.monster?.bz : a.npc?.sprite) ?? 0);
      if ((a.kind === 'npc' || a.kind === 'monster') && desc > 0 && desc < 200) {
        warn(`${ap}.appearance.descId`, `desc ${desc} 属于道具/特效模型段（<200），NPC/怪物通常画不出人形`);
      }
      const partCode = Number(a.appearance?.partCode ?? 0);
      if ((a.kind === 'npc' || a.kind === 'monster') && partCode > 0) {
        warn(`${ap}.appearance.partCode`, 'NPC/地图怪物 ba 只发短整型 sprite，partCode 不会生效；换装请改 descId');
      }
      if (a.kind === 'monster') {
        const shorts = Array.isArray(a.monster?.shorts) ? a.monster.shorts : [];
        if (shorts.length && shorts.length !== 15) warn(`${ap}.monster.shorts`, `战斗属性应为 15 个 short，当前 ${shorts.length}`);
        if (shorts.length === 15 && int(shorts[0]) > int(shorts[1])) {
          err(`${ap}.monster.shorts`, `伤害下限 k=${shorts[0]} > 上限 l=${shorts[1]}`);
        }
      }
      if (a.kind === 'pet' && !a.pet) warn(ap, '宠物 actor 还没有 pet 载荷，运行时不会被宠物系统加载');
    }
  }

  if (cat.levelCurve) {
    const seen = new Set<number>();
    let prev = 0;
    for (const [i, e] of cat.levelCurve.entries()) {
      const lv = int(e.level);
      const exp = int(e.exp);
      if (seen.has(lv)) err(`catalogs.levelCurve[${i}].level`, `等级 ${lv} 重复`);
      seen.add(lv);
      if (exp <= 0) err(`catalogs.levelCurve[${i}].exp`, '经验必须 > 0');
      if (lv <= prev) warn(`catalogs.levelCurve[${i}].level`, `等级未升序（${prev} → ${lv}）`);
      prev = lv;
    }
  }

  const npcIds = new Set<number>(cat.npcs.map((n: { id: number }) => int(n.id)));
  const objectIds = new Set<number>(cat.objects.map((o: { id: number }) => int(o.id)));
  const groupIds = new Set<number>(cat.monsterGroups.map((g: { id: number }) => int(g.id)));
  const defIds = new Set<number>(cat.monsters.map((d: { id: number }) => int(d.id)));
  const propIds = new Set<number>(cat.props.map((p: { id: number }) => int(p.id)));
  const portalIds = new Set<number>(cat.portals.map((p: { id: number }) => int(p.id)));
  const itemIds = new Set<number>(cat.items.map((i: { id: number }) => int(i.id)));
  const equipIds = new Set<number>(cat.equipment.map((e: { id: number }) => int(e.id)));
  const skillIds = new Set<number>(cat.skills.map((s: { id: number }) => int(s.id)));
  const questIds = new Set<number>(cat.quests.map((q: { id: number }) => int(q.id)));
  const activityIds = new Set<number>(cat.activities.map((a: { id: number }) => int(a.id)));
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
    if (shop.npcId != null && !npcIds.has(int(shop.npcId))) {
      err(`catalogs.shops[${si}].npcId`, `商店关联的 NPC ${shop.npcId} 不存在`);
    }
    if (shop.currency === 'item' && !itemIds.has(int(shop.currencyItemId))) {
      err(`catalogs.shops[${si}].currencyItemId`, `货币物品 ${shop.currencyItemId} 不存在`);
    }
    const stockTotal = (shop.items ?? []).reduce((n: number, it: { stock?: number }) => n + (int(it.stock ?? 0) > 0 ? 1 : 0), 0);
    if (stockTotal > 0 && (shop.items ?? []).some((it: { restockSec?: number }) => int(it.restockSec ?? 0) <= 0)) {
      warn(`catalogs.shops[${si}].items`, '配置了 stock 但 restockSec <= 0，库存不会自动补货');
    }
  }

  // ── 技能数值 ──
  for (const [si, s] of cat.skills.entries()) {
    const sp = `catalogs.skills[${si}]`;
    if (int(s.useMP ?? 0) < 0) err(`${sp}.useMP`, '蓝耗不能为负');
    if (int(s.maxLevel ?? 9) < 1) err(`${sp}.maxLevel`, '等级上限必须 >= 1');
    if (int(s.reqLevel ?? 1) > 255) err(`${sp}.reqLevel`, '需求等级超出客户端 u8 上限 255');
    if (s.power1 === undefined && int(s.value ?? 0) > 0) {
      warn(`${sp}.power1`, '只有 value 的老技能定义：战斗公式会退化为内置默认伤害');
    }
  }

  // ── 掉落 ──
  for (const [mi, m] of cat.monsters.entries()) {
    for (const [di, d] of (m.drops ?? []).entries()) {
      const dp = `catalogs.monsters[${mi}].drops[${di}]`;
      if (!itemIds.has(int(d.defId)) && !equipIds.has(int(d.defId))) {
        err(`${dp}.defId`, `掉落物品 ${d.defId} 不在物品/装备目录中`);
      }
      if (int(d.min ?? 1) > int(d.max ?? d.min ?? 1)) err(`${dp}`, 'min > max');
      if (int(d.chance) > 10000) err(`${dp}.chance`, 'chance 是万分比，不能超过 10000');
    }
  }

  // ── 任务 ──
  for (const [qi, q] of cat.quests.entries()) {
    const qp = `catalogs.quests[${qi}]`;
    const type = q.type ?? 'kill';
    if (type === 'kill') {
      for (const [ti, id] of (q.targetDefIds ?? []).entries()) {
        if (!defIds.has(int(id))) err(`${qp}.targetDefIds[${ti}]`, `怪物定义 ${id} 不存在`);
      }
      if (!(q.targetDefIds ?? []).length) warn(`${qp}.targetDefIds`, '击杀任务没有目标怪物');
    }
    if (type === 'collect') {
      for (const [ti, id] of (q.targetDefIds ?? []).entries()) {
        if (!itemIds.has(int(id)) && !equipIds.has(int(id))) err(`${qp}.targetDefIds[${ti}]`, `收集物品 ${id} 不存在`);
      }
    }
    if (int(q.count ?? 0) <= 0) warn(`${qp}.count`, '任务计数应 > 0');
    for (const [ri, it] of (q.reward?.items ?? []).entries()) {
      if (!itemIds.has(int(it.defId)) && !equipIds.has(int(it.defId))) {
        err(`${qp}.reward.items[${ri}].defId`, `奖励物品 ${it.defId} 不存在`);
      }
    }
    for (const [ri, id] of (q.reward?.skills ?? []).entries()) {
      if (!skillIds.has(int(id))) err(`${qp}.reward.skills[${ri}]`, `奖励技能 ${id} 不存在`);
    }
    for (const [pi, id] of (q.prerequisites ?? []).entries()) {
      if (!questIds.has(int(id))) err(`${qp}.prerequisites[${pi}]`, `前置任务 ${id} 不存在`);
      if (int(id) === int(q.id)) err(`${qp}.prerequisites[${pi}]`, '任务不能依赖自身');
    }
    if (q.chainNextId != null && !questIds.has(int(q.chainNextId))) {
      err(`${qp}.chainNextId`, `后续任务 ${q.chainNextId} 不存在`);
    }
    if (q.giverNpcId != null && !npcIds.has(int(q.giverNpcId))) {
      warn(`${qp}.giverNpcId`, `发布 NPC ${q.giverNpcId} 不存在`);
    }
    if (q.mapId != null && !mapIds.has(int(q.mapId))) warn(`${qp}.mapId`, `任务地图 ${q.mapId} 不存在`);
  }
  // 任务链环检测
  const questById = new Map(cat.quests.map((q: { id: number }) => [int(q.id), q]));
  for (const [qi, q] of cat.quests.entries()) {
    let cur = q as { id: number; chainNextId?: number };
    const seen = new Set<number>([int(q.id)]);
    for (let step = 0; step < 64 && cur?.chainNextId != null; step++) {
      const next = int(cur.chainNextId);
      if (seen.has(next)) { err(`catalogs.quests[${qi}].chainNextId`, '任务链存在环'); break; }
      seen.add(next);
      cur = questById.get(next) as { id: number; chainNextId?: number };
    }
  }

  // ── 活动 ──
  for (const [ai, a] of cat.activities.entries()) {
    const ap = `catalogs.activities[${ai}]`;
    // 客户端 ai.n(id) 用 10000 区分活动/普通条目（decompiled/ai.java:1692）
    if (int(a.id) > 0 && int(a.id) < 10000) {
      err(ap, `活动 id ${a.id} 必须 >= 10000（客户端 ai.n() 阈值）`);
    }
    if (a.mapId != null && !mapIds.has(int(a.mapId))) warn(`${ap}.mapId`, `活动地图 ${a.mapId} 不存在`);
    if (a.startsAt != null && a.endsAt != null && int(a.startsAt) >= int(a.endsAt)) {
      err(`${ap}`, 'startsAt 必须早于 endsAt');
    }
    if (a.action?.command != null && (int(a.action.command) < 0 || int(a.action.command) > 255)) {
      err(`${ap}.action.command`, '命令码必须是 0..255');
    }
    for (const [ri, it] of (a.reward?.items ?? []).entries()) {
      if (!itemIds.has(int(it.defId)) && !equipIds.has(int(it.defId))) {
        err(`${ap}.reward.items[${ri}].defId`, `奖励物品 ${it.defId} 不存在`);
      }
    }
    for (const [ri, id] of (a.reward?.skills ?? []).entries()) {
      if (!skillIds.has(int(id))) err(`${ap}.reward.skills[${ri}]`, `奖励技能 ${id} 不存在`);
    }
  }

  // ── NPC 关联 ──
  for (const [ni, n] of cat.npcs.entries()) {
    for (const [qi, id] of (n.questIds ?? []).entries()) {
      if (!questIds.has(int(id))) err(`catalogs.npcs[${ni}].questIds[${qi}]`, `任务 ${id} 不存在`);
    }
    for (const [ai, id] of (n.activityIds ?? []).entries()) {
      if (!activityIds.has(int(id))) err(`catalogs.npcs[${ni}].activityIds[${ai}]`, `活动 ${id} 不存在`);
    }
    if (n.shopId != null && !cat.shops.some(s => int(s.id) === int(n.shopId))) {
      err(`catalogs.npcs[${ni}].shopId`, `商店 ${n.shopId} 不存在`);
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
  if (map.walk) {
    if (map.walk.length !== h) err(`${p}.walk`, `walk 行数 ${map.walk.length} != height ${h}`);
    for (const [y, row] of map.walk.entries()) {
      if (row.length !== w) err(`${p}.walk[${y}]`, `walk 行宽 ${row.length} != width ${w}`);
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
    const prop = r.cat.props.find(x => int(x.id) === int(pr.propId));
    if (prop && (!prop.files?.length || prop.unsupported)) {
      warn(`${p}.placements.props[${i}]`, `装饰 ${pr.propId} 是未切片图集，游戏端不会绘制；请换用单帧资源或先合成 prefab`);
    }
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
