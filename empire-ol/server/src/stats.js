// 角色派生属性（单一来源）。
//
// ★ 历史 bug：以前 maxHp 写成 `acc.maxHp || acc.hp || 100`，一旦某次结算把
//   客户端上报的残血（例如 12）写进 acc.hp，下一次登录/战斗就会把 12 当成
//   “血量上限”，角色一进战斗就被秒。等级才是上限的唯一依据，战斗中掉的血
//   不能反推上限。
//
// 现在的口径（装备系统接入后）：
//   maxHp = 等级基准 + 装备加成（显式 maxHp 仅当 >= 基准时采信）
//   hp    = 持久化残血，夹在 [1, maxHp]
//   这样「穿装备涨上限」和「残血不污染上限」两件事同时成立。
import { bonusOf } from './items.js';
import { combatBonus } from './pets.js';
import { ID } from './powers.js';

export function levelOf(p = {}) {
  return Math.max(1, Number(p.level ?? 1) || 1);
}

function bonusOr(p) {
  // p.bonus 是显式注入（临时计算/测试用），否则按穿戴算
  if (p && p.bonus && typeof p.bonus === 'object') return p.bonus;
  try {
    return bonusOf(p);
  } catch {
    return {};
  }
}

export function baseMaxHpOf(p = {}) {
  return 100 + (levelOf(p) - 1) * 20;
}

export function baseMaxMpOf(p = {}) {
  return 50 + (levelOf(p) - 1) * 10;
}

export function maxHpOf(p = {}, bonus = null) {
  const b = bonus || bonusOr(p);
  const base = baseMaxHpOf(p);
  const explicit = Number(p.maxHp);
  // 显式上限只在 >= 基准（确实是策划配的）时才采信
  const fromExplicit = Number.isFinite(explicit) && explicit > 0 && explicit >= base ? explicit : base;
  return Math.max(1, Math.round(fromExplicit + (Number(b.maxHp) || 0)));
}

export function maxMpOf(p = {}, bonus = null) {
  const b = bonus || bonusOr(p);
  const base = baseMaxMpOf(p);
  const explicit = Number(p.maxMp);
  const fromExplicit = Number.isFinite(explicit) && explicit > 0 && explicit >= base ? explicit : base;
  return Math.max(0, Math.round(fromExplicit + (Number(b.maxMp) || 0)));
}

// 战斗/登录时使用的当前 HP：夹在 [1, maxHp]；没有记录则满血。
export function currentHpOf(p = {}, bonus = null) {
  const max = maxHpOf(p, bonus);
  const hp = Number(p.hp);
  if (!Number.isFinite(hp) || hp <= 0) return max;
  return Math.min(hp, max);
}

export function currentMpOf(p = {}, bonus = null) {
  const max = maxMpOf(p, bonus);
  const mp = Number(p.mp);
  if (!Number.isFinite(mp) || mp < 0) return max;
  return Math.min(mp, max);
}

/**
 * 完整战斗属性（基础值 + 等级 + 装备）。PvP 回合、r=33 校验、属性表下发
 * 都用这一份，避免各处分头算导致口径不一致。
 */
export function derivedStatsOf(p = {}) {
  const level = levelOf(p);
  const b = bonusOr(p);
  const str = Math.max(1, (Number(p.str ?? 10) || 10) + (Number(b.str) || 0));
  const vit = Math.max(1, (Number(p.vit ?? 10) || 10) + (Number(b.vit) || 0));
  const maxHp = maxHpOf(p, b);
  const maxMp = maxMpOf(p, b);
  return {
    id: Number(p.id ?? 1) || 1,
    name: p.name ?? 'Player',
    level,
    str,
    vit,
    atk: 8 + level * 3 + Math.floor(str / 5) + (Number(b.atk) || 0),
    def: Math.floor(vit / 3) + (Number(b.def) || 0),
    crit: Number(b.crit) || 0,
    maxHp,
    maxMp,
    hp: currentHpOf(p, b),
    mp: currentMpOf(p, b),
  };
}

/**
 * 转成战斗公式需要的「运行时属性表」——键是 powers.ID 里的 ATTR id
 * （GameAttributeType），不是上面那套便于展示的短名字。
 *
 * 证据：GameBattle 的每个 case 都是 `mVar.getAttribute(d.fXXX)`，
 * 所以公式输入必须是这个 id 空间；这里做一次映射，避免两边各写一套。
 */
export function fighterOf(p = {}) {
  const s = derivedStatsOf(p);
  const b = bonusOr(p);
  const lvl = s.level;
  // 出战宠物助战：给服务端权威战斗（PvP / 服务端 PvE）加属性。
  // 客户端本地 PvE 仍由客户端自己模拟，不受这里影响。
  const pb = combatBonus(p);
  const maxHp = s.maxHp + pb.hp;
  const maxMp = s.maxMp + pb.mp;
  const f = {
    [ID.HP]: Math.min(maxHp, s.hp + pb.hp),
    [ID.MP]: Math.min(maxMp, s.mp + pb.mp),
    [ID.MAX_HP]: maxHp,
    [ID.MAX_MP]: maxMp,
    [ID.LEVEL]: lvl,
    [ID.EXP]: Number(p.exp ?? 0) || 0,
    // 攻击/防御：近战沿用等级+力量模型，远程/魔法按职业缺省取同值（原版由装备与职业决定）
    [ID.MELEE_ATK]: s.atk + pb.atk,
    [ID.RANGED_ATK]: s.atk + pb.atk,
    [ID.MAGIC_ATK]: 8 + lvl * 2 + Math.floor((Number(b.str) || 0) / 5) + pb.atk,
    [ID.MELEE_DEF]: s.def + pb.def,
    [ID.RANGED_DEF]: s.def + pb.def,
    [ID.MAGIC_DEF]: Math.floor((s.def + pb.def) / 2),
    [ID.ARMOR]: Number(b.def) || 0,
    [ID.DODGE]: Number(p.dodge ?? 5) || 0,
    [ID.HIT]: Number(p.hit ?? 85) || 0,
    [ID.CRIT]: s.crit + (Number(p.crit ?? 0) || 0),
    [ID.ELEM_HIT]: Number(p.elemHit ?? 80) || 0,
    [ID.CURSE_HIT]: Number(p.curseHit ?? 80) || 0,
    [ID.ELEM_RESIST]: Number(b.elemResist ?? 0) || 0,
    [ID.CURSE_RESIST]: Number(b.curseResist ?? 0) || 0,
    [ID.WPN_MIN]: Number(b.wpnMin ?? 0) || 0,
    [ID.WPN_MAX]: Number(b.wpnMax ?? 0) || 0,
    [ID.RESILIENCE]: Number(b.resilience ?? 0) || 0,
    [ID.ARMOR_PEN]: Number(b.armorPen ?? 0) || 0,
    [ID.MAGIC_PEN]: Number(b.magicPen ?? 0) || 0,
    [ID.LIFE_STEAL]: Number(b.lifeSteal ?? 0) || 0,
    [ID.REFLECT]: Number(b.reflect ?? 0) || 0,
    [ID.SPEED]: (Number(p.speed ?? 100) || 100) + pb.speed,
    // 展示用保留字段
    id: s.id, name: s.name, maxHp: s.maxHp, maxMp: s.maxMp,
    npc: !!p.npc, pet: !!p.pet,
  };
  return f;
}

/** 属性表（r=13 bit16 / r=87）：attrId → 值，客户端展示用。 */
export function attributeRowsOf(p = {}) {
  const s = derivedStatsOf(p);
  return [
    { a: 1, b: s.atk },
    { a: 2, b: s.def },
    { a: 3, b: s.maxHp },
    { a: 4, b: s.maxMp },
    { a: 5, b: s.str },
    { a: 6, b: s.vit },
    { a: 7, b: s.crit },
    { a: 8, b: s.hp },
    { a: 9, b: s.mp },
  ];
}
