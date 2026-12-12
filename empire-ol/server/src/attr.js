// 属性变更语义：从 GameEntity.setAttribute(int, int) 移植（m.java:1500-1560）。
//
// 为什么单独一层：技能/装备/状态的最终生效，都是往单位身上「改属性」。
// 原版每种属性 id 有自己的改法——加算、百分比复利、位或、复活——不能一律 +=。
//
// 证据（jadx 产物 b/m.java = GameEntity.java）：
//   f177 设置状态   → lastStatus = status; status |= 掩码            （1514-1516）
//   f167 清除状态   → lastStatus = status; status &= ~掩码           （1518-1520）
//   f145 复活       → hp<=0 时 hp = min(i×最大生命/100, 最大生命)，**status=0 全清**（1536-1549）
//   f142 出手速度   → speed += i                                     （1550）
//   f159 暴击       → critical += i                                  （1552）
//   f156 攻击       → atkMelee/atkRange/atkMagic 三系同时 += i       （1502-1505）
//   f197 防御       → defMelee/defRange/defMagic 三系同时 += i       （1506-1509）
//   f183 近战抵抗   → i>0 ? 值×(i+100)/100 : 值×100/(100-i)          （1521-1528）
//   f190 远程抵抗   → 同上
//   f203 魔防 / f140 魔抗 / f180 诅咒抗 → += i
//
// ★ 关键：**速度和暴击是加算**。技能里写的 `(速度 × 百分比) / 100` 只是把
//   「当前速度的 x%」算成一个**增量**，再 += 到单位上（r.java:2748）。
//   所以加速 50% 是 120 → 180，而不是覆盖成 60。
import { ATTR, ID } from './powers.js';
import { STATUS } from './status.js';

/** 百分比复利：正数按 (100+i)% 乘，负数按 100/(100-i) 除（保证 +50% 与 -50% 对称可逆） */
export function percentCompound(current, pct) {
  const cur = Number(current) || 0;
  const i = Number(pct) || 0;
  if (i > 0) return Math.trunc((cur * (i + 100)) / 100);
  if (i < 0) {
    const denom = 100 - i;
    return denom === 0 ? cur : Math.trunc((cur * 100) / denom);
  }
  return cur;
}

/**
 * 复活（f145）：把 hp 设成「最大生命的 x%」，并清空全部状态位。
 * 活着时调用无效果（原版直接 return true）。
 * @returns {boolean} 是否真的复活了
 */
export function revive(unit, pct) {
  if (!unit) return false;
  if ((Number(unit.hp) || 0) > 0) return false;
  const maxHp = Math.max(1, Number(unit.maxHp ?? unit[ID.MAX_HP] ?? 1) || 1);
  const heal = Math.min(Math.trunc((Number(pct) || 0) * maxHp / 100), maxHp);
  unit.hp = Math.max(0, heal);
  // ★ 原版复活后 status = 0（1534），不是只清死亡位
  unit.statusFlags = 0;
  unit.statusEffects = [];
  return true;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 统一的属性变更入口，语义对齐 m.setAttribute(d, i)。
 * @param {object} unit 战斗单位（hp/mp/maxHp/maxMp/speed/crit/atk/def/statusFlags…）
 * @param {number} attrId GameAttributeType id
 * @param {number} value 变更值
 * @returns {boolean} 是否发生了实际变更
 */
export function applyAttrChange(unit, attrId, value) {
  if (!unit) return false;
  const v = Number(value) || 0;
  const id = Number(attrId) || 0;
  const maxHp = () => Math.max(1, Number(unit.maxHp ?? 1) || 1);
  const maxMp = () => Math.max(0, Number(unit.maxMp ?? 0) || 0);

  switch (id) {
    case ID.HP:
      unit.hp = clamp((Number(unit.hp) || 0) + v, 0, maxHp());
      return true;
    case ID.MP:
      unit.mp = clamp((Number(unit.mp) || 0) + v, 0, maxMp());
      return true;
    case ID.MAX_HP:
      unit.maxHp = Math.max(1, (Number(unit.maxHp) || 0) + v);
      unit.hp = clamp(Number(unit.hp) || 0, 0, unit.maxHp);
      return true;
    case ID.MAX_MP:
      unit.maxMp = Math.max(0, (Number(unit.maxMp) || 0) + v);
      unit.mp = clamp(Number(unit.mp) || 0, 0, unit.maxMp);
      return true;
    case ID.SPEED:
      // 加算（1550）：技能传进来的已经是「当前速度×百分比/100」的增量
      unit.speed = (Number(unit.speed) || 0) + v;
      if (unit[ID.SPEED] !== undefined) unit[ID.SPEED] = unit.speed;
      return true;
    case ID.CRIT:
      unit.crit = (Number(unit.crit) || 0) + v;
      return true;
    case ID.MELEE_ATK:
    case ID.RANGED_ATK:
    case ID.MAGIC_ATK:
      // 156 = f156 攻击：三系一起加
      unit.atk = (Number(unit.atk) || 0) + v;
      return true;
    case ID.MELEE_DEF:
    case ID.RANGED_DEF:
    case ID.MAGIC_DEF:
      // 197 = f197 防御：三系一起加
      unit.def = (Number(unit.def) || 0) + v;
      return true;
    case ID.MELEE_RESIST:
      unit.rdMelee = percentCompound(unit.rdMelee ?? 0, v);
      return true;
    case ID.RANGED_RESIST:
      unit.rdRange = percentCompound(unit.rdRange ?? 0, v);
      return true;
    case ID.ELEM_RESIST:
      unit.resistMagic = (Number(unit.resistMagic) || 0) + v;
      return true;
    case ID.CURSE_RESIST:
      unit.resistCurse = (Number(unit.resistCurse) || 0) + v;
      return true;
    case ID.REVIVE:
    case ID.REVIVE_AFTER_BATTLE:
      return revive(unit, v);
    default:
      return false;
  }
}

/** 状态位变更：f177 设置 / f167 清除（原版会先把旧值存进 lastStatus） */
export function applyStatusAttr(unit, bit, on = true) {
  if (!unit) return false;
  const b = Number(bit) || 0;
  if (!b) return false;
  unit.lastStatusFlags = Number(unit.statusFlags) || 0;
  if (on) unit.statusFlags = (Number(unit.statusFlags) || 0) | b;
  else unit.statusFlags = (Number(unit.statusFlags) || 0) & ~b;
  return true;
}

/** 状态位 → 中文名（调试/日志用） */
export function statusNames(flags) {
  return Object.entries(STATUS)
    .filter(([, bit]) => ((Number(flags) || 0) & bit) !== 0)
    .map(([name]) => name);
}

/** 属性 id → 名称（日志用） */
export function attrName(id) {
  return ATTR[Number(id)] || String(id);
}
