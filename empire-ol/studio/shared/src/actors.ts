// P1：统一角色目录（Actor Core）。
//
// catalogs.actors 是 NPC / 怪物 / 宠物的唯一作者源：
//   - 外观统一用 appearance.descId（客户端 /ani 描述 id），不再散落 sprite/bz；
//   - 旧字段保留在 actor.npc / actor.monster 里，compileActors 投影回
//     catalogs.npcs / catalogs.monsters，地图引用和协议字节完全不变；
//   - 旧页面（实体库 / 战斗内容）继续可编辑，syncActorsFromLegacy 会把改动同步回 actors。
//
// 迁移原则：actors 不存在时从旧目录建立；存在时以 actors 为准，同时把新增的
// 旧目录条目吸收进来、把已删除的旧目录条目从 actors 里移除（保证删除能落盘）。
import type { MonsterDef } from './types';
import type { ActorDef, ContentCatalog, NpcDef, WorldV2 } from './v2';

export const DEFAULT_NPC_DESC = 212;
export const DEFAULT_MONSTER_DESC = 401;

/** 15 个战斗属性；[0]=伤害下限 k，[1]=伤害上限 l，k <= l。 */
export const DEFAULT_MONSTER_SHORTS = [2, 4, 0, 10, 0, 2, 2, 2, 0, 4, 0, 0, 0, 0, 0];

const num = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export function nextActorId(
  catalog: Pick<ContentCatalog, 'actors' | 'npcs' | 'monsters'>,
  kind: ActorDef['kind'] = 'npc',
): number {
  const ids = new Set<number>();
  for (const a of catalog.actors ?? []) ids.add(Number(a.id));
  const npcs = (catalog.npcs ?? []).map(n => Number(n.id));
  const monsters = (catalog.monsters ?? []).map(m => Number(m.id));
  // NPC / 怪物按旧目录的 id 段各自递增；宠物暂用 7xxx。
  const base = kind === 'monster'
    ? (monsters.length ? Math.max(...monsters) + 1 : 5001)
    : kind === 'pet'
      ? 7001
      : (npcs.length ? Math.max(...npcs) + 1 : 8001);
  let id = Math.max(1, base);
  while (ids.has(id) || npcs.includes(id) || monsters.includes(id)) id++;
  return id;
}

export function deriveActorFromNpc(npc: NpcDef): ActorDef {
  const raw = npc as Record<string, unknown>;
  const { id, name, sprite, desc, ...rest } = raw;
  const descId = num(sprite) ?? num(raw.modelId) ?? DEFAULT_NPC_DESC;
  const appearance: ActorDef['appearance'] = { descId };
  if (num(raw.face) !== undefined) appearance.face = num(raw.face);
  if (num(raw.partCode) !== undefined) appearance.partCode = num(raw.partCode);
  if (num(raw.modelId) !== undefined) appearance.look = num(raw.modelId);
  return {
    id: Number(id),
    kind: 'npc',
    name: String(name ?? `NPC ${id}`),
    ...(typeof desc === 'string' && desc ? { desc } : {}),
    appearance,
    npc: rest as ActorDef['npc'],
    legacyId: Number(id),
  };
}

export function deriveActorFromMonster(monster: MonsterDef): ActorDef {
  const raw = monster as Record<string, unknown>;
  const { id, name, bz, desc, drops, skills, ai, ...rest } = raw;
  const descId = num(bz) ?? num(raw.look) ?? DEFAULT_MONSTER_DESC;
  const appearance: ActorDef['appearance'] = { descId };
  if (num(raw.look) !== undefined) appearance.look = num(raw.look);
  if (num(raw.bA) !== undefined) appearance.bA = num(raw.bA);
  if (num(raw.by) !== undefined) appearance.by = num(raw.by);
  if (num(raw.face) !== undefined) appearance.face = num(raw.face);
  if (num(raw.partCode) !== undefined) appearance.partCode = num(raw.partCode);
  return {
    id: Number(id),
    kind: 'monster',
    name: String(name ?? `怪物 ${id}`),
    ...(typeof desc === 'string' && desc ? { desc } : {}),
    appearance,
    monster: rest as ActorDef['monster'],
    ...(Array.isArray(drops) ? { drops: drops as ActorDef['drops'] } : {}),
    ...(Array.isArray(skills) ? { skills: skills.map(Number) } : {}),
    ...(ai && typeof ai === 'object' ? { ai: ai as ActorDef['ai'] } : {}),
    legacyId: Number(id),
  };
}

/** 把 ActorDef 投影成 catalogs.npcs 的旧结构（地图/协议仍按旧结构读取）。 */
export function projectActorToNpc(actor: ActorDef): NpcDef {
  const payload = { ...(actor.npc ?? {}) } as Record<string, unknown>;
  const appearance = actor.appearance ?? {};
  const descId = num(appearance.descId) ?? num(payload.sprite) ?? num(payload.modelId) ?? DEFAULT_NPC_DESC;
  const out: Record<string, unknown> = {
    ...payload,
    id: Number(actor.id),
    name: actor.name || String(payload.name ?? `NPC ${actor.id}`),
    sprite: descId,
  };
  if (num(payload.modelId) === undefined && num(appearance.look) !== undefined) out.modelId = num(appearance.look);
  if (num(appearance.face) !== undefined) out.face = num(appearance.face);
  if (num(appearance.partCode) !== undefined) out.partCode = num(appearance.partCode);
  if (actor.desc) out.desc = actor.desc;
  return out as NpcDef;
}

/** 把 ActorDef 投影成 catalogs.monsters 的旧结构。 */
export function projectActorToMonster(actor: ActorDef): MonsterDef {
  const payload = { ...(actor.monster ?? {}) } as Record<string, unknown>;
  const appearance = actor.appearance ?? {};
  const descId = num(appearance.descId) ?? num(payload.bz) ?? num(payload.look) ?? DEFAULT_MONSTER_DESC;
  const level = Math.max(1, Math.min(255, Math.trunc(num(payload.level) ?? 1)));
  const hp = Math.max(1, Math.trunc(num(payload.hp) ?? 30));
  const shorts = Array.isArray(payload.shorts) && payload.shorts.length
    ? payload.shorts.map(v => Math.trunc(Number(v) || 0))
    : [...DEFAULT_MONSTER_SHORTS];
  const out: Record<string, unknown> = {
    ...payload,
    id: Number(actor.id),
    name: actor.name || String(payload.name ?? `怪物 ${actor.id}`),
    bz: descId,
    level,
    hp,
    shorts,
  };
  if (num(payload.mp) === undefined) out.mp = 0;
  if (actor.drops) out.drops = actor.drops;
  if (actor.skills) out.skills = actor.skills;
  if (actor.ai) out.ai = actor.ai;
  if (num(appearance.look) !== undefined) out.look = num(appearance.look);
  if (num(appearance.bA) !== undefined) out.bA = num(appearance.bA);
  if (num(appearance.by) !== undefined) out.by = num(appearance.by);
  if (num(appearance.face) !== undefined) out.face = num(appearance.face);
  if (num(appearance.partCode) !== undefined) out.partCode = num(appearance.partCode);
  if (actor.desc) out.desc = actor.desc;
  return out as MonsterDef;
}

function mergeNpcActor(prev: ActorDef, derived: ActorDef): ActorDef {
  return {
    ...prev,
    name: derived.name,
    appearance: { ...(prev.appearance ?? {}), ...(derived.appearance ?? {}) },
    npc: derived.npc,
    legacyId: prev.legacyId ?? derived.legacyId,
  };
}

function mergeMonsterActor(prev: ActorDef, derived: ActorDef): ActorDef {
  return {
    ...prev,
    name: derived.name,
    appearance: { ...(prev.appearance ?? {}), ...(derived.appearance ?? {}) },
    monster: derived.monster,
    ...(derived.drops ? { drops: derived.drops } : {}),
    ...(derived.skills ? { skills: derived.skills } : {}),
    ...(derived.ai ? { ai: derived.ai } : prev.ai ? { ai: prev.ai } : {}),
    legacyId: prev.legacyId ?? derived.legacyId,
  };
}

/**
 * 让 actors 和旧的 npcs/monsters 保持一致。
 * - 旧目录新增/修改 → 吸收进 actors；
 * - 旧目录删除 → 对应 actor 删除（actors 已经存在时）；
 * - pet actor 不受旧目录影响。
 */
export function syncActorsFromLegacy(catalog: ContentCatalog): ContentCatalog {
  const hadActors = Array.isArray(catalog.actors) && catalog.actors.length > 0;
  const actors = new Map<string, ActorDef>();
  for (const a of catalog.actors ?? []) {
    const id = Number(a?.id);
    if (!id || !a.kind) continue;
    actors.set(`${a.kind}:${id}`, a);
  }

  const npcIds = new Set<number>();
  for (const npc of catalog.npcs ?? []) {
    const id = Number(npc?.id);
    if (!id) continue;
    npcIds.add(id);
    const derived = deriveActorFromNpc(npc);
    const prev = actors.get(`npc:${id}`);
    actors.set(`npc:${id}`, prev ? mergeNpcActor(prev, derived) : derived);
  }

  const monsterIds = new Set<number>();
  for (const mon of catalog.monsters ?? []) {
    const id = Number(mon?.id);
    if (!id) continue;
    monsterIds.add(id);
    const derived = deriveActorFromMonster(mon);
    const prev = actors.get(`monster:${id}`);
    actors.set(`monster:${id}`, prev ? mergeMonsterActor(prev, derived) : derived);
  }

  if (hadActors) {
    for (const [key, a] of [...actors.entries()]) {
      if (a.kind === 'npc' && !npcIds.has(Number(a.id))) actors.delete(key);
      else if (a.kind === 'monster' && !monsterIds.has(Number(a.id))) actors.delete(key);
    }
  }

  catalog.actors = [...actors.values()].sort((a, b) => {
    const order = { npc: 0, monster: 1, pet: 2 } as Record<string, number>;
    return (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || Number(a.id) - Number(b.id);
  });
  return catalog;
}

/** 把 actors 投影回 npcs/monsters（原地修改并返回同一个 catalog）。 */
export function compileActors(catalog: ContentCatalog): ContentCatalog {
  if (!catalog.actors?.length) return catalog;
  catalog.npcs = catalog.actors.filter(a => a.kind === 'npc').map(projectActorToNpc);
  catalog.monsters = catalog.actors.filter(a => a.kind === 'monster').map(projectActorToMonster);
  return catalog;
}

/** 迁移 + 投影，供 migrateWorld 调用。 */
export function migrateActors(world: WorldV2): { migrated: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const had = Array.isArray(world.catalogs.actors) && world.catalogs.actors.length > 0;
  // actors 存在时是唯一作者源：旧 npcs/monsters 只是投影，不允许反向覆盖。
  // 旧页面改 npcs/monsters 时，由前端 store 立即 syncActorsFromLegacy 回写。
  if (!had) syncActorsFromLegacy(world.catalogs);
  compileActors(world.catalogs);
  if (!had) {
    const counts = { npc: 0, monster: 0, pet: 0 };
    for (const a of world.catalogs.actors ?? []) counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    warnings.push(
      `已建立统一角色目录 catalogs.actors：NPC ${counts.npc}、怪物 ${counts.monster}、宠物 ${counts.pet}；`
      + '旧 npcs/monsters 仍由它投影生成。',
    );
  }
  return { migrated: !had, warnings };
}

export function findActor(catalog: ContentCatalog, kind: ActorDef['kind'], id: number): ActorDef | undefined {
  return (catalog.actors ?? []).find(a => a.kind === kind && Number(a.id) === Number(id));
}