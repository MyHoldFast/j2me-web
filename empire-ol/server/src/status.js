// 战斗状态位：从 APK 的 GameBattleStatus / GameSkillStatusType 移植。
//
// 两套枚举一一对应：技能里的 statusBit 是 GameSkillStatusType 的下标 n，
// 落到战斗引擎就是 1<<n。证据：
//   GameBattleStatus   b/c/e.java（16 个位 + 3 个组合掩码）
//   GameSkillStatusType b/c/ac.java（0..15 + 255，带中文名）
//   e(1)  = 逃跑   ac.f94(0)  = 逃跑      → 1<<0
//   e(4)  = 死亡   ac.f90(2)  = 死亡      → 1<<2
//   e(32768) = 免疫定身_封魔_混乱  ac.f81__(15) → 1<<15
//
// 生效规则（全部有行号，指向 GameBattle.java = b/a/a.java）：
//   定身 HOLD        a.java:1164  ctype = BATTLE_NO_ACTION（整轮不动）
//   混乱 CHAOS       a.java:1167  目标随机，且避开自己（byte1 = (self+2)%20）
//   封魔 SILENCE     a.java:1263  技能不生效（返回空 Vector），普攻照常
//   防御 DEFENSE     a.java:1076/1085  伤害 >> 1
//   无敌/物攻无效     a.java:1591  近战/远程 → return 1 → 伤害 0
//   无敌/魔攻无效     a.java:1595  魔法/诅咒 → return 2 → 伤害 0
//   免疫控制 IMMUNE  m.java:1683 canResist() → 减益直接不施加
//   增益/减益分组    c.java( GameCommon.a )  f223 减益组 / f224 增益组
import { ATTACK_TYPE } from './powers.js';

/** 战斗状态位（GameBattleStatus） */
export const STATUS = {
  ESCAPE: 1,            // 逃跑
  DEFENSE: 2,
  DEAD: 4,
  POISON: 8,            // 中毒
  BURN: 16,             // 火烧
  SILENCE: 32,          // 封魔
  HOLD: 64,             // 定身
  CHAOS: 128,           // 混乱
  DOWN: 256,            // 属性减少
  UP: 512,              // 属性增加
  INVINCIBLE: 1024,
  NO_MAGIC: 2048,       // 魔法攻击无效
  NO_PHYSICAL: 4096,    // 物理攻击无效（近战/远程）
  REGEN_MP: 8192,
  REGEN_HP: 16384,
  CONTROL_IMMUNE: 32768, // 免疫定身/封魔/混乱
};

export const STATUS_NAME = {
  1: '逃跑', 2: '防御', 4: '死亡', 8: '中毒', 16: '火烧', 32: '封魔',
  64: '定身', 128: '混乱', 256: '属性减少', 512: '属性增加', 1024: '无敌',
  2048: '魔法攻击无效', 4096: '物理攻击无效', 8192: '持续回魔',
  16384: '持续回血', 32768: '免疫定身/封魔/混乱',
};

/** 组合掩码（GameBattleStatus 里的 f206/f219/f207） */
export const MASK = {
  // f206 = 封魔|定身|混乱
  CONTROL: STATUS.SILENCE | STATUS.HOLD | STATUS.CHAOS,
  // f219 = 中毒|火烧|封魔|定身|混乱|属性减少（减益组，c.java:26 → f223BUFF）
  NEGATIVE: STATUS.POISON | STATUS.BURN | STATUS.SILENCE | STATUS.HOLD | STATUS.CHAOS | STATUS.DOWN,
  // f207 = 属性增加|无敌|魔免|物免|回魔|回血|免疫控制（增益组，c.java:29 → f224BUFF）
  POSITIVE: STATUS.UP | STATUS.INVINCIBLE | STATUS.NO_MAGIC | STATUS.NO_PHYSICAL
    | STATUS.REGEN_MP | STATUS.REGEN_HP | STATUS.CONTROL_IMMUNE,
};

/** 技能状态（GameSkillStatusType）：下标 n 对应状态位 1<<n */
export const SKILL_STATUS = {
  0: '逃跑', 1: '防御', 2: '死亡', 3: '中毒', 4: '火烧', 5: '封魔',
  6: '定身', 7: '混乱', 8: '属性减少', 9: '属性增加', 10: '无敌',
  11: '魔法攻击无效', 12: '物理攻击无效', 13: '持续回魔', 14: '持续回血',
  15: '免疫定身/封魔/混乱', 255: '无',
};

/** 技能状态下标 → 状态位 */
export function statusBitOf(skillStatus) {
  const v = Number(skillStatus);
  if (!Number.isFinite(v) || v === 255 || v < 0 || v > 15) return 0;
  return 1 << v;
}

/** 状态位 → 技能状态下标（反查，客户端 statusBit 展示用） */
export function skillStatusOf(bit) {
  for (let i = 0; i <= 15; i += 1) if ((1 << i) === Number(bit)) return i;
  return 255;
}

export function isNegative(bit) {
  return (MASK.NEGATIVE & bit) !== 0;
}

export function isPositive(bit) {
  return (MASK.POSITIVE & bit) !== 0;
}

/** 该状态是否被「免疫定身/封魔/混乱」挡掉（m.java:1683 canResist） */
export function canResist(unit, bit) {
  const flags = Number(unit?.statusFlags ?? 0);
  if ((flags & STATUS.CONTROL_IMMUNE) === 0) return true;
  return (MASK.CONTROL & bit) === 0;
}

/**
 * 伤害侧的状态影响（GameBattle.b(m,m,r) + 伤害分支里的 halve）：
 * @returns {{immune:boolean, halve:boolean}}
 */
export function damageModifiers(defender, attackType = ATTACK_TYPE.MELEE) {
  const flags = Number(defender?.statusFlags ?? 0);
  const physical = attackType === ATTACK_TYPE.MELEE || attackType === ATTACK_TYPE.RANGED;
  const magical = attackType === ATTACK_TYPE.MAGIC || attackType === ATTACK_TYPE.CURSE;
  let immune = false;
  if (physical && (flags & (STATUS.INVINCIBLE | STATUS.NO_PHYSICAL)) !== 0) immune = true;
  if (magical && (flags & (STATUS.INVINCIBLE | STATUS.NO_MAGIC)) !== 0) immune = true;
  return { immune, halve: (flags & STATUS.DEFENSE) !== 0 };
}

/** 能不能行动：定身 → 整轮不动（a.java:1164） */
export function canAct(unit) {
  const flags = Number(unit?.statusFlags ?? 0);
  if ((flags & STATUS.DEAD) !== 0) return false;
  if ((flags & STATUS.ESCAPE) !== 0) return false;
  return (flags & STATUS.HOLD) === 0;
}

/** 是否被混乱（a.java:1167：目标随机且避开自己） */
export function isChaotic(unit) {
  return (Number(unit?.statusFlags ?? 0) & STATUS.CHAOS) !== 0;
}

/** 是否被封魔（a.java:1263：技能不可用，普攻不受影响） */
export function isSilenced(unit) {
  return (Number(unit?.statusFlags ?? 0) & STATUS.SILENCE) !== 0;
}

/**
 * 施加状态。durations 存成 [{bit, rounds, power}]，rounds<=0 表示永久（到战斗结束）。
 * 返回 false 表示被免疫挡掉。
 */
export function applyStatus(unit, bit, { rounds = 0, power = 0 } = {}) {
  const b = Number(bit) || 0;
  if (!b) return false;
  if (isNegative(b) && !canResist(unit, b)) return false;
  if (!unit.statusFlags) unit.statusFlags = 0;
  unit.statusFlags |= b;
  if (!Array.isArray(unit.statusEffects)) unit.statusEffects = [];
  const exist = unit.statusEffects.find(e => e.bit === b);
  if (exist) {
    exist.rounds = Math.max(exist.rounds, rounds);
    exist.power = Math.max(exist.power, power);
  } else {
    unit.statusEffects.push({ bit: b, rounds, power });
  }
  return true;
}

export function clearStatus(unit, bit) {
  const b = Number(bit) || 0;
  if (!unit?.statusFlags) return;
  unit.statusFlags &= ~b;
  if (Array.isArray(unit.statusEffects)) {
    unit.statusEffects = unit.statusEffects.filter(e => e.bit !== b);
  }
}

/**
 * 回合末结算：中毒/火烧掉血、持续回血回魔、状态倒计时。
 * 返回事件列表，交给调用方决定怎么表现（服务端权威 / PvP 脚本）。
 *
 * 每跳数值：优先用施加时的 power（技能 powerValue），没有则按上限的 5%。
 */
export function tickStatuses(unit) {
  const events = [];
  const flags = Number(unit?.statusFlags ?? 0);
  const maxHp = Math.max(1, Number(unit?.maxHp ?? unit?.hp ?? 1) || 1);
  const maxMp = Math.max(0, Number(unit?.maxMp ?? unit?.mp ?? 0) || 0);
  const effects = Array.isArray(unit?.statusEffects) ? unit.statusEffects : [];
  const powerOf = bit => {
    const e = effects.find(x => x.bit === bit);
    return e && e.power > 0 ? e.power : Math.max(1, Math.round(maxHp * 0.05));
  };

  if ((flags & STATUS.POISON) !== 0) {
    const dmg = Math.min(unit.hp ?? maxHp, powerOf(STATUS.POISON));
    unit.hp = Math.max(0, (unit.hp ?? maxHp) - dmg);
    events.push({ kind: 'dot', bit: STATUS.POISON, delta: -dmg });
  }
  if ((flags & STATUS.BURN) !== 0) {
    const dmg = Math.min(unit.hp ?? maxHp, powerOf(STATUS.BURN));
    unit.hp = Math.max(0, (unit.hp ?? maxHp) - dmg);
    events.push({ kind: 'dot', bit: STATUS.BURN, delta: -dmg });
  }
  if ((flags & STATUS.REGEN_HP) !== 0) {
    const heal = Math.min(maxHp - (unit.hp ?? maxHp), powerOf(STATUS.REGEN_HP));
    if (heal > 0) {
      unit.hp = (unit.hp ?? maxHp) + heal;
      events.push({ kind: 'regen', bit: STATUS.REGEN_HP, delta: heal });
    }
  }
  if ((flags & STATUS.REGEN_MP) !== 0 && maxMp > 0) {
    const heal = Math.min(maxMp - (unit.mp ?? maxMp), powerOf(STATUS.REGEN_MP));
    if (heal > 0) {
      unit.mp = (unit.mp ?? maxMp) + heal;
      events.push({ kind: 'regen', bit: STATUS.REGEN_MP, delta: heal });
    }
  }

  // 倒计时：只有「带回合数」的状态会递减，rounds=0 视为持续到战斗结束
  if (effects.length) {
    for (const e of effects) {
      // 手工构造/反序列化的状态可能没有 counting 字段：按 rounds>0 推断
      if (e.counting === undefined) e.counting = (Number(e.rounds) || 0) > 0;
      if (e.counting) e.rounds = Math.max(0, e.rounds - 1);
    }
    const expired = effects.filter(e => e.counting && e.rounds === 0 && e.bit !== 0);
    for (const e of expired) {
      clearStatus(unit, e.bit);
      events.push({ kind: 'expire', bit: e.bit });
    }
  }
  if ((unit.hp ?? 1) <= 0 && (unit.statusFlags & STATUS.DEAD) === 0) {
    unit.statusFlags |= STATUS.DEAD;
    events.push({ kind: 'dead' });
  }
  return events;
}
