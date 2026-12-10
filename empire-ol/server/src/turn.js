// 回合结构与出手顺序：从 GameBattle 的回合推进移植。
//
// 证据（jadx 产物 com/fooapp/empire/helper/b/a/a.java = GameBattle.java）：
//   回合推进  b()        @ a.java:112-131
//       g();                       // 回合开始清理（复活/状态结算）
//       a(ad.f97=主动) / a(round)  // 收玩家指令
//       a(ad.f98=自动)             // 收 AI 指令
//       a(vector)  ── 排序 ──      // 见 a.java:213-259
//       合并执行 → this.l++ → 超时 = now + 40000ms
//   出手排序  a(Vector)  @ a.java:213
//       1) 选择排序，按 f142(出手速度) **降序**；比较用 `<`，相等不交换 → 同速保持原顺序
//       2) 排序后再做一次稳定分组：ctype == 53（BATTLE_DEFEND 防御）全部提到最前
//   结果码    e()        @ a.java:769
//       敌方全灭 + 我方全灭 → 3
//       敌方全灭            → 2（胜）
//       我方全灭            → 1（负，初值就是 1）
//       都活着              → 回合数 >= 30 ? 4 : 5
//   槽位      a(byte)    @ a.java:783
//       b==1 时扫 0..9（敌方，仅偶数槽）；b==2 时扫 10..19（我方，仅奇数槽）
//       玩家落在 15（奇数）→ 与 PROTOCOL §9 的「玩家槽位 15」一致
//   技能类型  ad          = 1 被动 / 2 自动 / 3 主动
//   速度增益  r.java:2748 → `(当前速度 * 百分比) / 100`，是覆盖式而非叠加
import { ID } from './powers.js';

/** 槽位布局（0..19，敌方偶数、我方奇数） */
export const SLOT = {
  ENEMY_START: 0,
  ENEMY_END: 9,
  ALLY_START: 10,
  ALLY_END: 19,
  /** 无宠物时玩家固定 15 */
  PLAYER: 15,
  /** 原版 len(e)=20：0..9 敌方、10..19 我方 */
  COUNT: 20,
};

/** 回合结果码（cr.c / e()） */
export const RESULT = {
  LOSE: 1,     // 我方全灭
  WIN: 2,      // 敌方全灭
  BOTH: 3,     // 同归于尽
  TIMEOUT: 4,  // 30 回合耗尽
  CONTINUE: 5, // 继续
};

export const MAX_ROUNDS = 30;
export const ROUND_TIMEOUT_MS = 40000;

/** 行动类型码（GameBattleAction.ctype） */
export const CTYPE = {
  ATTACK: 51,       // 普通攻击（混乱时改目标也用 51）
  NO_ACTION: 52,    // 不动（定身/眩晕）
  DEFEND: 53,       // 防御 —— 排序时永远提前
  ESCAPE: 54,       // 逃跑
  USE_ITEM: 55,     // 道具
  USE_SKILL: 57,    // 技能
};

/**
 * 出手顺序：
 *   1) 出手速度降序（稳定）
 *   2) 防御动作整体提前（原码把 ctype==53 全提到最前）
 *
 * @param {Array<{speed?:number, type?:number, slot?:number}>} actions
 * @returns {Array} 新数组，不改原数组
 */
export function orderActions(actions = []) {
  const list = (actions || []).filter(Boolean).slice();
  // JS 的 Array#sort 自 ES2019 起稳定，和原版选择排序（相等不交换）行为一致
  list.sort((a, b) => (Number(b.speed ?? 0) || 0) - (Number(a.speed ?? 0) || 0));
  const defend = list.filter(a => Number(a.type) === CTYPE.DEFEND);
  const rest = list.filter(a => Number(a.type) !== CTYPE.DEFEND);
  return defend.concat(rest);
}

/**
 * 速度增益/减益（技能词条指向 d.f142 时）。
 *
 * ★ 12-10 修正：原版是**两步**——先用 (当前速度 × 百分比)/100 算出**增量**
 *   （r.java:2748 传的是这个增量），再由 m.setAttribute 做 `speed += 增量`
 *   （m.java:1550）。所以加速 50% 是 120 → 180，不是覆盖成 60。
 */
export function applySpeedPercent(unit, percent) {
  const cur = speedOf(unit);
  const delta = Math.trunc((cur * (Number(percent) || 0)) / 100);
  unit.speed = cur + delta;
  if (unit[ID.SPEED] !== undefined) unit[ID.SPEED] = unit.speed;
  return unit.speed;
}

/** 从战斗单位取出手速度（缺省 100，与原版属性默认为 0 时排最后不冲突，这里给中性值） */
export function speedOf(unit = {}) {
  const v = unit?.[ID.SPEED];
  if (Number.isFinite(Number(v))) return Number(v);
  const s = Number(unit?.speed);
  return Number.isFinite(s) ? s : 100;
}

/**
 * 回合结果判定（严格照抄 e()）。
 * @param {{enemyWiped:boolean, allyWiped:boolean, round:number}} st
 */
export function resultOf({ enemyWiped = false, allyWiped = false, round = 0 } = {}) {
  if (enemyWiped && allyWiped) return RESULT.BOTH;
  if (enemyWiped) return RESULT.WIN;
  if (allyWiped) return RESULT.LOSE;
  return round >= MAX_ROUNDS ? RESULT.TIMEOUT : RESULT.CONTINUE;
}

/** 本回合是否超时（原版 this.m = now + 40000） */
export function isRoundTimeout(deadline, now = Date.now()) {
  return Number(deadline) > 0 && now >= Number(deadline);
}

/** 回合超时时间点（与 this.m 同义） */
export function roundDeadline(now = Date.now(), timeout = ROUND_TIMEOUT_MS) {
  return now + timeout;
}

/**
 * 把槽位映射成阵营（0..9 敌方 / 10..19 我方）。
 * 注意原版还有个「奇偶槽」细节：敌方只扫偶数槽、我方只扫奇数槽
 * （a.java:786 `if (i2 % 2 == 1) continue`），所以同侧单位之间永远隔一个空槽。
 */
export function sideOf(slot) {
  const s = Number(slot) || 0;
  if (s < SLOT.ALLY_START) return 'enemy';
  return 'ally';
}

/** 该槽是否是本方「真正占位」的槽（我方只认奇数槽） */
export function isOccupiable(slot, side) {
  const s = Number(slot) || 0;
  if (side === 'enemy') return s >= SLOT.ENEMY_START && s <= SLOT.ENEMY_END && s % 2 === 0;
  return s >= SLOT.ALLY_START && s <= SLOT.ALLY_END && s % 2 === 1;
}
