// Buff 队列：skill.round 到底怎么生效，逐行照抄 GameBattle.b(aVar, m, Vector)。
//
// 证据链：
//   技能出效果  r.java:2580/2587（自身）、2703/2710（对目标）
//       processBattlePowerSelf(m, power, value, statusBit, round, anime3)
//       processBattlePower(m, target, power, value, statusBit, round, anime3)
//   状态位换算  r.java:2601  `s2 = (short)(b < 0 ? 0 : 1 << b)`  ← statusBit 是「下标」
//   动画类型    r.java:2602  `b4 = s >= 0 ? 14 : 10`             ← 14 增益 / 10 减益
//   打包        r.java 各处  create_BATTLE_AFFECT_BUFF(pos, 0, attrId, round, value, statusMask, anime, target)
//       → byte3 = round、short0 = value、short1 = 状态掩码、short2 高字节 = 动画
//   仅 buff 类才要求 round  r.java:2645 等处 `if (b2 <= 0) return null;`
//   每回合结算  a.java:627-676 `b(aVar, m, Vector)` ← 下面这段就是它
//
// 原码（省略判空）：
//     byte b  = aVar.byte1;   // 已经生效了几次
//     byte b3 = aVar.byte3;   // 总回合数 = skill.round
//     short s  = aVar.short0; // 数值
//     short s2 = aVar.short1; // 状态掩码
//     if (b3 == 0) { m.changeAttribute(attr, s); return true; }        // 一次性
//     if (b >= b3) {                                                   // 到期
//         if (s2 != 0 && 同状态来源数 <= 0) m.changeAttribute(f167 清状态, s2);
//         aVar.byte1 = b + 1;
//         m.changeAttribute(attr, -s);                                 // ★ 撤销
//         return true;
//     }
//     if (b == 0) {                                                    // 首次
//         if (同类 buff >= 3) 顶掉最早的那个;
//         m.changeAttribute(f177 设状态, s2);
//         m.changeAttribute(attr, s);
//         aVar.byte1++;
//         入队; return true;
//     }
//     aVar.byte1++; 入队; return false;
//
// 关键语义（容易搞反的三点）：
//   1. round 是**总生效回合数**，不是剩余回合数；
//   2. 到期不是「消失」，而是**取负再应用一次**（-s），所以增益会被真正抹掉；
//   3. round == 0 是「立即生效、永不撤销」，不会被放进队列。
import { applyAttrChange, applyStatusAttr } from './attr.js';
import { ATTACK_TYPE, ATTR, ID, powerId } from './powers.js';

/**
 * 技能词条（POWER）→ 运行时属性（ATTR）。只有能落到属性上的词条才建 buff，
 * 「技能攻击力/技能命中」这类是公式入参，由 skills.attackSpecOf 处理，不走 buff。
 * 映射依据：两套枚举的中文名一一对应（见 powers.js）。
 */
export const POWER_TO_ATTR = {
  [powerId('力量')]: ATTR[4],                 // 力量 → f143(4)
  [powerId('体质')]: ATTR[5],                 // 体质 → f136(5)
  [powerId('智力')]: ATTR[6],
  [powerId('意志')]: ATTR[7],
  [powerId('敏捷')]: ATTR[8],
  [powerId('灵巧')]: ATTR[9],
  [powerId('生命值')]: ID.MAX_HP,             // 生命值 → 最大生命（f163=2）
  [powerId('法力值')]: ID.MAX_MP,
  [powerId('近战攻击力')]: ID.MELEE_ATK,
  [powerId('远程攻击力')]: ID.RANGED_ATK,
  [powerId('魔法攻击力')]: ID.MAGIC_ATK,
  [powerId('近战防御力')]: ID.MELEE_DEF,
  [powerId('远战防御力')]: ID.RANGED_DEF,
  [powerId('魔法防御力')]: ID.MAGIC_DEF,
  [powerId('暴击')]: ID.CRIT,
  [powerId('出手速度')]: ID.SPEED,
  [powerId('出手速度百分比')]: ID.SPEED,
  [powerId('元素魔法抗性')]: ID.ELEM_RESIST,
  [powerId('诅咒魔法抗性')]: ID.CURSE_RESIST,
  [powerId('闪避')]: ID.DODGE,
  [powerId('物理攻击命中')]: ID.HIT,
  [powerId('强韧')]: ID.RESILIENCE,
  [powerId('破甲')]: ID.ARMOR_PEN,
  [powerId('魔法穿透力')]: ID.MAGIC_PEN,
  [powerId('反射伤害')]: ID.REFLECT,
  [powerId('暴击伤害率')]: ID.CRIT_DMG,
};

/** 词条 id → 属性 id；映射不到返回 0（表示「不是属性类词条」） */
export function attrForPower(power) {
  const v = POWER_TO_ATTR[Number(power)];
  return Number(v) || 0;
}

/**
 * 从技能词条造 buff。attribute 类才能造，其余返回 null。
 * @param {{power:number, value:number, statusBit?:number, rounds?:number, targetSlot?:number}} spec
 */
export function buffFromPower({ power = 0, value = 0, statusBit = 0, rounds = 0, targetSlot = 0 } = {}) {
  const attrId = attrForPower(power);
  if (!attrId) return null;
  // 百分比类词条（出手速度百分比）在技能里由 r.java:2748 换算成绝对值再传，这里同处理
  let v = Number(value) || 0;
  if (Number(power) === powerId('出手速度百分比')) {
    // 调用方传当前速度，换算交给 caller；这里只标出是百分比
    v = Number(value) || 0;
  }
  return createBuff({ attrId, value: v, statusBit, rounds, targetSlot });
}

/** 同类 buff 上限（a.java:655 `iA >= 3` 时顶掉最早一个） */
export const MAX_STACK = 3;

/** 动画类型（GameBattleAction.ANIME_TYPE_*）：14 增益、10 减益 */
export const ANIME = { BLESS: 14, HIT: 10 };

/** 组别（GameCommon.a(short)）：f223 减益 / f224 增益 / f225 其他 */
export const BUFF_GROUP = { NEGATIVE: 1, POSITIVE: 2, OTHER: 3 };

/**
 * 构造一条 buff 记录（等价于 AFFECT_BUFF 的字段打包）。
 * @param {{attrId:number, value:number, statusBit?:number, rounds?:number, targetSlot?:number, anime?:number}} spec
 */
export function createBuff({
  attrId = 0, value = 0, statusBit = 0, rounds = 0, targetSlot = 0, anime = null,
} = {}) {
  const mask = Number(statusBit) > 0 ? (1 << Number(statusBit)) : 0;
  return {
    attrId: Number(attrId) || 0,
    value: Number(value) || 0,
    statusMask: mask,               // short1 = 1 << statusBit
    rounds: Number(rounds) || 0,    // byte3 = skill.round
    applied: 0,                     // byte1 = 已生效次数
    targetSlot: Number(targetSlot) || 0,
    anime: anime ?? (Number(value) >= 0 ? ANIME.BLESS : ANIME.HIT),
    done: false,
  };
}

/** 按数值正负推组别（用于同类层数上限） */
export function groupOf(buff) {
  const mask = Number(buff?.statusMask) || 0;
  if (mask === 0) return BUFF_GROUP.OTHER;
  // 8=中毒 16=火烧 32=封魔 64=定身 128=混乱 256=属性减少
  const NEGATIVE = 8 | 16 | 32 | 64 | 128 | 256;
  return (mask & NEGATIVE) !== 0 ? BUFF_GROUP.NEGATIVE : BUFF_GROUP.POSITIVE;
}

/**
 * 一回合结算：完全对应 a.java:627-676 的 b(aVar, m, vector)。
 * @param {object} unit 单位
 * @param {object} buff createBuff 的产物
 * @param {object[]} queue 该单位的 buff 队列（用于层数上限与清状态判定）
 * @returns {{changed:boolean, expired:boolean, applied:boolean, removedOldest:boolean}}
 */
export function tickBuff(unit, buff, queue = []) {
  const out = { changed: false, expired: false, applied: false, removedOldest: false };
  if (!unit || !buff || buff.done) return out;
  const b = Number(buff.applied) || 0;
  const rounds = Number(buff.rounds) || 0;
  if (rounds < 0 || b < 0) return out;

  // round = 0：一次性立即生效，不进队列、永不撤销
  if (rounds === 0) {
    applyAttrChange(unit, buff.attrId, buff.value);
    buff.done = true;
    out.changed = true;
    out.applied = true;
    return out;
  }

  // 到期：撤销（-value）+ 无同源时清状态位
  if (b >= rounds) {
    const mask = Number(buff.statusMask) || 0;
    if (mask !== 0) {
      const sameSource = (queue || []).filter(x => x !== buff && !x.done
        && (Number(x.statusMask) || 0) === mask).length;
      if (sameSource <= 0) applyStatusAttr(unit, mask, false);
    }
    buff.applied = b + 1;
    applyAttrChange(unit, buff.attrId, -buff.value);
    buff.done = true;
    out.changed = true;
    out.expired = true;
    return out;
  }

  // 死亡/逃跑状态下不再施加（a.java:652）
  const DEAD = 4;
  const ESCAPE = 1;
  const flags = Number(unit.statusFlags) || 0;
  if (flags & DEAD || flags & ESCAPE) return out;

  if (b === 0) {
    // 同类 buff >= 3 时顶掉最早一个
    const group = groupOf(buff);
    const same = (queue || []).filter(x => !x.done && groupOf(x) === group);
    if (same.length >= MAX_STACK) {
      const oldest = same[0];
      oldest.done = true;
      applyAttrChange(unit, oldest.attrId, -oldest.value);
      if (Number(oldest.statusMask)) applyStatusAttr(unit, oldest.statusMask, false);
      out.removedOldest = true;
    }
    if (Number(buff.statusMask)) applyStatusAttr(unit, buff.statusMask, true);
    applyAttrChange(unit, buff.attrId, buff.value);
    buff.applied = b + 1;
    out.changed = true;
    out.applied = true;
    return out;
  }

  // 持续期内只累加，不重复应用
  buff.applied = b + 1;
  return out;
}

/**
 * 给一个单位跑一整轮 buff 结算（等价于每回合遍历 vector 调 b()）。
 * 返回仍然存活的 buff 列表。
 */
export function tickBuffs(unit, buffs = []) {
  const queue = buffs.slice();
  const events = [];
  for (const buff of queue) {
    if (buff.done) continue;
    const r = tickBuff(unit, buff, queue);
    if (r.changed) events.push({ buff, ...r });
  }
  unit.buffs = queue.filter(b => !b.done);
  return events;
}

/** 回合数含义说明：有效回合 = round；第 round+1 次结算才撤销 */
export function effectiveRounds(buff) {
  const r = Number(buff?.rounds) || 0;
  return r === 0 ? Infinity : r;
}

/** 客户端展示用的「剩余回合」（a.java:1663 `byte3 - byte1 + 1`） */
export function remainingRounds(buff) {
  const rounds = Number(buff?.rounds) || 0;
  if (rounds === 0) return 0;
  return Math.max(0, rounds - (Number(buff?.applied) || 0) + 1);
}

/** 技能攻击类型 → 是否施加减益（动画 14/10 的选择依据在 r.java:2602） */
export function isDebuffSkill(attackType) {
  return Number(attackType) !== ATTACK_TYPE.ASSIST;
}
