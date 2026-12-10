// 技能：定义（对齐 APK 的 GameSkill 模型）+ 结算（调用 formulas 的移植公式）。
//
// 技能字段来自反编译 com.fooapp.empire.helper.b.r = GameSkill.java：
//   skillID / skillName / skillNameCN / skillLevel / maxLevel / sp / useMP / round
//   power1 + powerValue1 / power2 + powerValue2   ← 词条（GamePowerType）
//   skillAttackType（攻击类型 近战/远程/魔法）/ skillType / area
//   statusBit1 / statusBit2 / reqLevel / reqJob / reqRace / reqSex / icon / slot
//
// 其中「技能攻击力」「技能命中」不是单独字段，而是 power 词条等于
// w.f402(60) / w.f401(61) 时取 powerValue——见 GameSkill.getDamage/getHitrate
// （r.java:2559 / 2564）。这里保留同一套语义。
//
// 结算边界：PvE 仍是客户端本地模拟（PROTOCOL §9.3），服务端只在 PvP 与 r=33
// 校验时真正用这套公式。
import { ATTACK_TYPE, resolveAttack, skillDamageOf, skillHitOf } from './formulas.js';
import { ID, SKILL_POWER } from './powers.js';

export const SKILL_KIND = { ATTACK: 'attack', HEAL: 'heal', BUFF: 'buff' };

/**
 * 内置技能：对应内容 playerDefaults.skills 的三条。
 * 故意保留 power1/powerValue1 写法（= GameSkill 字段），而不是自造的 power/mp。
 */
const BUILTIN = [
  {
    id: 1, name: '基础剑术', kind: SKILL_KIND.ATTACK, attackType: ATTACK_TYPE.MELEE,
    useMP: 0, round: 1, maxLevel: 9, power1: SKILL_POWER.SKILL_ATK, powerValue1: 12,
    power2: 0, powerValue2: 0,
  },
  {
    id: 2, name: '烈火斩', kind: SKILL_KIND.ATTACK, attackType: ATTACK_TYPE.MELEE,
    useMP: 12, round: 1, maxLevel: 9, power1: SKILL_POWER.SKILL_ATK, powerValue1: 26,
    power2: SKILL_POWER.SKILL_HIT, powerValue2: 8,
  },
  {
    id: 3, name: '疾风步', kind: SKILL_KIND.ATTACK, attackType: ATTACK_TYPE.RANGED,
    useMP: 8, round: 1, maxLevel: 9, power1: SKILL_POWER.SKILL_ATK, powerValue1: 18,
    power2: SKILL_POWER.SKILL_HIT, powerValue2: 12,
  },
];

let DEFS = new Map(BUILTIN.map(s => [s.id, { ...s }]));

/** 把内容里的技能（可能是 {id,name,value} 的老写法）合并进来。 */
export function setSkillDefs(list = []) {
  DEFS = new Map(BUILTIN.map(s => [s.id, { ...s }]));
  for (const raw of list) {
    if (!raw) continue;
    const id = Number(raw.id ?? raw.bk ?? 0);
    if (!id) continue;
    const base = DEFS.get(id) || {
      id, name: '', kind: SKILL_KIND.ATTACK, attackType: ATTACK_TYPE.MELEE,
      useMP: 0, round: 1, maxLevel: 9, power1: 0, powerValue1: 0, power2: 0, powerValue2: 0,
    };
    DEFS.set(id, normalizeSkill({ ...base, ...raw, id }));
  }
  return DEFS.size;
}

/** 统一成 GameSkill 风格：老字段（mp/power/hits）映射到 power1/useMP。 */
export function normalizeSkill(raw = {}) {
  const useMP = Number(raw.useMP ?? raw.mp ?? 0) || 0;
  let power1 = Number(raw.power1 ?? 0) || 0;
  let powerValue1 = Number(raw.powerValue1 ?? 0) || 0;
  if (!power1 && raw.power) {
    // 老写法：power 是倍率，转成「技能攻击力」词条的固定加成（按 100 点基准）
    power1 = SKILL_POWER.SKILL_ATK;
    powerValue1 = Math.round((Number(raw.power) || 1) * 100 / 10);
  }
  const hits = Math.max(1, Number(raw.hits ?? 1) || 1);
  return {
    ...raw,
    id: Number(raw.id ?? raw.skillID ?? 0) || 0,
    name: String(raw.name ?? raw.skillNameCN ?? raw.skillName ?? ''),
    kind: raw.kind ?? SKILL_KIND.ATTACK,
    attackType: Number(raw.attackType ?? raw.skillAttackType ?? ATTACK_TYPE.MELEE) || ATTACK_TYPE.MELEE,
    useMP,
    round: Number(raw.round ?? 1) || 1,
    maxLevel: Number(raw.maxLevel ?? 9) || 9,
    hits,
    power1, powerValue1,
    power2: Number(raw.power2 ?? 0) || 0,
    powerValue2: Number(raw.powerValue2 ?? 0) || 0,
    crit: Number(raw.crit ?? 0) || 0,
  };
}

export function skillDef(id) {
  const d = DEFS.get(Number(id));
  return d ? normalizeSkill(d) : null;
}

export function allSkillDefs() {
  return [...DEFS.values()].map(normalizeSkill);
}

/** 玩家已学技能：兼容 [{id,level}] 与 {1:1} 两种写法。 */
export function learnedOf(player = {}) {
  const raw = player.skills;
  if (Array.isArray(raw)) {
    return raw
      .map(s => ({ id: Number(s.id ?? s.bk ?? 0) || 0, level: Number(s.level ?? s.value ?? s.bz ?? 1) || 1 }))
      .filter(s => s.id > 0);
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([k, v]) => ({ id: Number(k) || 0, level: Number(v) || 1 })).filter(s => s.id > 0);
  }
  return [];
}

export function knowsSkill(player, id) {
  return learnedOf(player).some(s => s.id === Number(id));
}

/** 技能等级倍率：每级 +8%（服务端约定，原版未在客户端暴露成长曲线）。 */
function levelMul(level) {
  return 1 + (Math.max(1, Number(level) || 1) - 1) * 0.08;
}

/** 技能 → 战斗公式需要的入参。 */
export function attackSpecOf(skillId, level = 1) {
  const def = skillDef(skillId) || normalizeSkill(BUILTIN[0]);
  const dmg = Math.round(skillDamageOf(def.power1, def.powerValue1, def.power2, def.powerValue2) * levelMul(level));
  const hit = skillHitOf(def.power1, def.powerValue1, def.power2, def.powerValue2);
  return {
    type: def.attackType,
    damage: dmg,
    hitrate: hit,
    crit: def.crit,
  };
}

/** 蓝耗（随等级轻微上升）。 */
export function mpCostOf(skillId, level = 1) {
  const def = skillDef(skillId);
  if (!def) return 0;
  return Math.floor(def.useMP * (1 + (Math.max(1, level) - 1) * 0.05));
}

/**
 * 结算一次技能。
 * @param {object} actorFighter  fighterOf() 产物（ATTR id 键）
 * @param {object} targetFighter 同上
 * @param {{id:number, level?:number}} skillRef
 * @param {(n:number)=>number} rng
 */
export function resolveSkill(actorFighter = {}, targetFighter = {}, skillRef = {}, rng = n => Math.floor(Math.random() * n)) {
  const def = skillDef(skillRef.id) || normalizeSkill(BUILTIN[0]);
  const lv = Math.max(1, Number(skillRef.level ?? 1) || 1);
  const mpCost = mpCostOf(def.id, lv);

  if (def.kind === SKILL_KIND.HEAL) {
    const value = Math.max(1, Math.round((Number(actorFighter?.[ID.MP] ?? 0) + 20) * levelMul(lv)));
    return { kind: SKILL_KIND.HEAL, value, crit: false, mpCost, hits: 1, pierced: false };
  }

  const spec = attackSpecOf(def.id, lv);
  let total = 0;
  let crit = false;
  let pierced = false;
  let hit = true;
  for (let h = 0; h < (def.hits || 1); h++) {
    const r = resolveAttack(actorFighter, targetFighter, spec, rng);
    if (!r.hit) { hit = false; continue; }
    total += r.damage;
    crit = crit || r.crit;
    pierced = pierced || r.pierced;
  }
  return {
    kind: SKILL_KIND.ATTACK,
    value: hit ? Math.max(1, total) : 0,
    crit, mpCost, hits: def.hits || 1, pierced, missed: !hit,
  };
}

/** r=33 校验用：单次伤害的合理上限。 */
export function maxSaneDamage(actor = {}, target = {}) {
  const hp = Math.max(1, Number(target.maxHp ?? target[ID.MAX_HP] ?? 1) || 1);
  const atk = Math.max(1, Number(actor.atk ?? actor[ID.MELEE_ATK] ?? 1) || 1);
  return Math.max(hp, atk * 20);
}
