// 条件校验中间件：把「必须先有角色」「必须活着」「必须在战斗里」集中起来。
//
// 动机（对照 Rhynn 的 ClientCondition）：帝国 OL 这边原本把 pid/session 校验散在
// 各个 handler 里，有的查有的不查。结果是脏包（没有 pid、pid 不存在、角色已死）
// 会一路走到深处才炸——最典型的就是「没进图就收到 r=15」导致布局数组越界。
//
// 设计取舍：
//   - 只在**路由层**执行，不改 handler 签名，单测仍可直接调 handler（不受影响）；
//   - 拒绝时回「带真实 r 号 + 负 status + UTF 错误消息」的包，而不是裸 500，
//     因为客户端 bi.b 按 head 分发，空包/错头会被当成协议错直接退回登录；
//   - 每个 guard 都是纯函数 `(params, deps) => null | {code, message}`。
import { CMD } from './rcommands.js';

/**
 * 守卫模式：
 *   'strict'（默认）—— 校验失败即拒绝，回错误包
 *   'warn'          —— 只记日志、放行（灰度/兼容老客户端时用）
 * 之所以留这个开关：守卫是新加的行为，万一某个真实客户端在登录前就发了
 * r=13/r=12（pid=0），strict 会把它挡死；warn 可以先观察日志再收紧。
 */
let MODE = 'strict';
export function setGuardMode(mode) {
  MODE = mode === 'warn' ? 'warn' : 'strict';
  return MODE;
}
export function guardMode() { return MODE; }

/** 依赖注入（index.js 启动时喂进来，避免循环 import） */
let DEPS = { accounts: null, battles: null };

export function setDeps(deps = {}) {
  DEPS = { ...DEPS, ...deps };
  return DEPS;
}

const num = (v, def = 0) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : def;
};

/** pid 必须存在（角色存在 = 已创建角色） */
export function requirePlayer(params = {}) {
  const pid = num(params.pid, 0);
  if (!pid) return { code: -2, message: 'missing pid' };
  const acc = DEPS.accounts?.findPlayer?.(pid);
  if (!acc) return { code: -104, message: '角色不存在' };
  return null;
}

/** 角色必须活着（hp > 0）。死亡角色不允许发战斗/移动指令 */
export function requireAlive(params = {}) {
  const pid = num(params.pid, 0);
  const acc = DEPS.accounts?.findPlayer?.(pid);
  if (!acc) return { code: -104, message: '角色不存在' };
  if (Number(acc.hp ?? 1) <= 0) return { code: -108, message: '角色已死亡' };
  return null;
}

/** 必须在该玩家的战斗中（r=30/36 回合指令） */
export function requireInBattle(params = {}) {
  const pid = num(params.pid, 0);
  const s = DEPS.battles?.get?.(pid);
  if (!s) return { code: -109, message: '不在战斗中' };
  return null;
}

/** 会话校验（r=64 类：un + key） */
export function requireSession(params = {}) {
  const un = String(params.un ?? '');
  const key = String(params.key ?? '');
  if (!un || !key) return { code: -110, message: '缺少会话凭据' };
  if (!DEPS.accounts?.verifySession?.(un, key)) return { code: -111, message: '会话已失效' };
  return null;
}

/** 命令 → 需要的守卫（路由层查表） */
export const GUARDS = {
  [CMD.HEARTBEAT]: [requirePlayer],
  [CMD.MAP]: [requirePlayer],
  [CMD.MOVE]: [requirePlayer, requireAlive],
  [CMD.BROADCAST]: [requirePlayer],
  [CMD.EQUIPMENT]: [requirePlayer],
  [CMD.PROFILE]: [requirePlayer],
  [CMD.SKILL_LIST]: [requirePlayer],
  [CMD.ATTRIBUTES]: [requirePlayer],
  [CMD.ITEM_OP]: [requirePlayer],
  [CMD.ITEM_USE]: [requirePlayer],
  [CMD.WAREHOUSE]: [requirePlayer],
  [CMD.BATTLE_START]: [requirePlayer],
  [CMD.BATTLE_END]: [requirePlayer],
  [CMD.BATTLE_ACTION]: [requirePlayer],
  [CMD.BATTLE_AUTO]: [requirePlayer],
  [CMD.SESSION_CHECK]: [requireSession],
};

/**
 * 跑一组守卫。
 * @returns {null | {code:number, message:string, guard:string}}
 */
export function runGuards(list = [], params = {}) {
  for (const guard of list || []) {
    const err = guard(params, DEPS);
    if (err) return { ...err, guard: guard.name };
  }
  return null;
}

/** 该命令的守卫表（未登记 = 不需要守卫） */
export function guardsFor(cmdValue) {
  return GUARDS[Number(cmdValue)] || [];
}
