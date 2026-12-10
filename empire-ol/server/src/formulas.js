// 战斗公式：从助手 APK 的 GameBattle 引擎逐条移植。
//
// 证据（反编译产物 com.fooapp.empire.helper.b.a.a = GameBattle.java）：
//   命中      a(f184/f191)  @ a.java:1131/1137  = clamp(物命中 + 技能命中 - 闪避, 30)
//   元素命中  a(f139)       @ a.java:1145      = clamp(元素命中 + 技能 - 元素抗性, 10)
//   诅咒命中  a(f179)       @ a.java:1152      = clamp(诅咒命中 + 技能 - 诅咒抗性, 10)
//   近战抵抗  a(f183)       @ a.java:1099      = clamp(((护甲 + 近战防御) - 破甲) * 150 / 100 / (等级+12), 0, 75)
//   远程抵抗  a(f190)       @ a.java:1113      同上，用 远战防御
//   近战AP    a(f181AP)     @ a.java:1127      = 近战攻击力 + rand(最低武器伤害..最高武器伤害) + 技能伤害
//   近战伤害  a(f182)       @ a.java:1075      = (100 - 近战抵抗) * 近战AP * rand(95..105) / 10000
//   远程伤害  a(f189)       @ a.java:1084      同上结构
//   魔法伤害  a(f200)       @ a.java:1093      = (魔法攻击力 + 技能伤害 + NPC武器rand) * 元素命中 * rand(95..105) / 10000
//   暴击率    a(f159)       @ a.java:1073      = 攻方暴击 + 技能暴击
//   暴击倍率  @ a.java:1563-1572              = 1.5；若暴击率超出 100，超出部分再掷骰命中则 1.7
//   魔法穿透  @ a.java:1540-1548              = rand(100) <= 魔法穿透力/10 → 改用 (魔攻-魔防)*(穿透/10+50)/100
//   韧性减伤  a(mVar,i)     @ a.java:1602      = 伤害 * (1000 - 韧性) / 1000
//   死亡减半  @ a.java:1076/1085              = 目标带「死亡」状态时伤害 >> 1
//   上限      @ a.java:1576-1580              = clamp 1..32767
//   随机区间  a(i,i2)       @ a.java:1026      = i + nextInt(i2-i+1)
//
// 这是**移植**，不是重写：分支顺序、取整方向（Java int 除法向零截断）、
// 下限（命中 30 / 元素命中 10 / 抵抗 0..75 / 伤害 ≥1）都按原样保留。
import { ID, SKILL_POWER, ATTACK_TYPE } from './powers.js';
import { damageModifiers } from './status.js';

export { ATTACK_TYPE };

const MAX_DAMAGE = 32767;

/** Java 的 int 除法向零截断，JS 的 / 是浮点，这里统一走 trunc。 */
const idiv = (a, b) => Math.trunc(a / b);

/** GameBattle.a(i,i2)：i == i2 时返回 i，否则 i + rand(i2-i+1)。 */
export function randRange(rng, min, max) {
  if (min === max) return min;
  return min + Math.floor(rng(max - min + 1));
}

/** rand(100) < pct 的概率判定（原码用 b(100) < iA2）。 */
function chance(rng, pct, take = 100) {
  return rng(take) < pct;
}

function n(v) {
  return Number.isFinite(Number(v)) ? Number(v) : 0;
}

/** 攻方/守方属性取值（缺省 0，和原版 getAttribute 默认一致）。 */
function A(f, id) {
  return n(f?.[id]);
}

/** 近战/远程抵抗：((护甲 + 对应防御) - 破甲) * 150 / 100 / (等级 + 12)，夹 0..75 */
export function resist(defender, attacker) {
  const raw = idiv(((A(defender, ID.ARMOR) + A(defender, ID.MELEE_DEF)) - A(attacker, ID.ARMOR_PEN)) * 150, 100);
  const denom = idiv(A(defender, ID.LEVEL) + 12, 1) || 1;
  const v = idiv(raw, denom);
  return Math.min(75, Math.max(0, v));
}

/** 远程抵抗：结构同上，用远战防御 */
export function rangedResist(defender, attacker) {
  const raw = idiv(((A(defender, ID.ARMOR) + A(defender, ID.RANGED_DEF)) - A(attacker, ID.ARMOR_PEN)) * 150, 100);
  const denom = idiv(A(defender, ID.LEVEL) + 12, 1) || 1;
  const v = idiv(raw, denom);
  return Math.min(75, Math.max(0, v));
}

/** 命中率：物命中 + 技能命中 - 闪避，下限 30 */
export function hitChance(attacker, defender, skillHit = 0) {
  return Math.max(30, A(attacker, ID.HIT) + n(skillHit) - A(defender, ID.DODGE));
}

/** 元素/诅咒命中：对应命中 + 技能 - 对应抗性，下限 10 */
export function elementHitChance(attacker, defender, skillHit = 0) {
  return Math.max(10, A(attacker, ID.ELEM_HIT) + n(skillHit) - A(defender, ID.ELEM_RESIST));
}

/** 近战/远程 AP = 攻击力 + rand(最低武器伤害..最高武器伤害) + 技能伤害 */
export function attackPower(attacker, skillDamage = 0, rng = Math.random) {
  const wpn = randRange(rng, A(attacker, ID.WPN_MIN), A(attacker, ID.WPN_MAX));
  return A(attacker, ID.MELEE_ATK) + wpn + n(skillDamage);
}

/**
 * 一次攻击的完整结算。
 * @param {object} attacker 运行时属性表（键用 powers.ID 里的常量）
 * @param {object} defender 同上
 * @param {{type?:number, damage?:number, hitrate?:number, crit?:number, critDamage?:number}} skill
 * @param {() => number} rng 返回 [0,n) 的随机源
 * @returns {{hit:boolean, crit:boolean, damage:number, pierced:boolean}}
 */
export function resolveAttack(attacker, defender, skill = {}, rng = n => Math.floor(Math.random() * n)) {
  const type = Number(skill.type ?? ATTACK_TYPE.MELEE);

  // ⓪ 免伤判定（GameBattle.b(m,m,r)：无敌/物攻无效/魔攻无效 → 伤害 0）
  const mods = damageModifiers(defender, type);
  if (mods.immune) return { hit: true, crit: false, damage: 0, pierced: false, immune: true };

  // ① 命中判定（b(100) > 命中率 → 未命中）
  const hitPct = type === ATTACK_TYPE.MAGIC
    ? elementHitChance(attacker, defender, skill.hitrate)
    : hitChance(attacker, defender, skill.hitrate);
  const miss = chance(rng, hitPct) === false;   // rng(100) >= hitPct 即未命中
  if (miss) return { hit: false, crit: false, damage: 0, pierced: false };

  // ② 魔法穿透判定：rand(100) <= 魔法穿透力/10
  const pen = idiv(A(attacker, ID.MAGIC_PEN), 10);
  // 原码：b(100) > pen ? 1 : 0; pierced = !that  → rng(100) <= pen
  const pierced = type === ATTACK_TYPE.MAGIC && rng(100) <= pen;

  // ③ 基础伤害
  let dmg;
  if (type === ATTACK_TYPE.MAGIC) {
    if (pierced) {
      const raw = A(attacker, ID.MAGIC_ATK) - A(defender, ID.MAGIC_DEF);
      dmg = idiv((raw <= 0 ? 1 : raw) * (pen + 50), 100);
    } else {
      const wpn = (attacker.npc || attacker.pet) ? randRange(rng, A(attacker, ID.WPN_MIN), A(attacker, ID.WPN_MAX)) : 0;
      dmg = idiv((A(attacker, ID.MAGIC_ATK) + n(skill.damage) + wpn)
        * elementHitChance(attacker, defender, skill.hitrate)
        * randRange(rng, 95, 105), 10000);
    }
  } else if (type === ATTACK_TYPE.RANGED) {
    const ap = A(attacker, ID.RANGED_ATK) + n(skill.damage)
      + randRange(rng, A(attacker, ID.WPN_MIN), A(attacker, ID.WPN_MAX));
    dmg = idiv((100 - rangedResist(defender, attacker)) * ap * randRange(rng, 95, 105), 10000);
  } else {
    const ap = attackPower(attacker, skill.damage, rng);
    dmg = idiv((100 - resist(defender, attacker)) * ap * randRange(rng, 95, 105), 10000);
  }
  if (dmg <= 0) dmg = 1;

  // ④ 暴击：暴击率 = 攻方暴击 + 技能暴击；超出 100 的部分决定 1.7 倍
  const critPct = A(attacker, ID.CRIT) + n(skill.crit);
  let crit = false;
  if (chance(rng, critPct)) {
    crit = true;
    const over = Math.max(0, critPct - 100);
    const mult = chance(rng, over) ? 17 : 15;
    dmg = idiv(dmg * mult, 10);
  }

  // ⑤ 韧性减伤
  dmg = idiv(dmg * (1000 - A(defender, ID.RESILIENCE)), 1000);

  // ⑥ 防御姿态：伤害 >> 1（GameBattle 在伤害分支里直接右移）
  if (mods.halve) dmg = dmg >> 1;

  if (dmg <= 0) dmg = 1;
  if (dmg > MAX_DAMAGE) dmg = MAX_DAMAGE;
  return { hit: true, crit, damage: dmg, pierced };
}

/** 物理生命吸收：伤害的 x% 回血（d170 → m.setPhysicDamageToHP，见 q.java:475） */
export function lifeSteal(attacker, damage) {
  const pct = A(attacker, ID.LIFE_STEAL);
  return pct > 0 ? idiv(damage * pct, 100) : 0;
}

/** 反射伤害：按承受方反射率回敬（d144，见 q.java:480） */
export function reflect(defender, damage) {
  const pct = A(defender, ID.REFLECT);
  return pct > 0 ? idiv(damage * pct, 100) : 0;
}

/** 技能词条 → 伤害加成（GameSkill.getDamage @ r.java:2559） */
export function skillDamageOf(power1, value1, power2, value2) {
  let v = 0;
  if (Number(power1) === SKILL_POWER.SKILL_ATK) v += n(value1);
  if (Number(power2) === SKILL_POWER.SKILL_ATK) v += n(value2);
  return v;
}

/** 技能词条 → 命中加成（GameSkill.getHitrate @ r.java:2564） */
export function skillHitOf(power1, value1, power2, value2) {
  let v = 0;
  if (Number(power1) === SKILL_POWER.SKILL_HIT) v += n(value1);
  if (Number(power2) === SKILL_POWER.SKILL_HIT) v += n(value2);
  return v;
}

/** 出手顺序：出手速度越高越先手（d.f142，见 m.getSpeed / battle 排序） */
export function speedOf(f) {
  return A(f, ID.SPEED);
}
