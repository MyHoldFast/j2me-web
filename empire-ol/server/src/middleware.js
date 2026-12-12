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
import { sessionBindings, authMode as envAuthMode } from './sessionBinding.js';
import { sessionTokens } from './sessionTokens.js';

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

/** 会话绑定模式：strict（默认）/ warn（只记日志）/ off */
let AUTH_MODE = envAuthMode();
export function setAuthMode(mode) {
  AUTH_MODE = mode === 'warn' || mode === 'off' ? mode : 'strict';
  return AUTH_MODE;
}
export function authMode() { return AUTH_MODE; }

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

/** pid 必须存在（角色存在 = 已创建角色），且所属账号未被封禁。 */
export function requirePlayer(params = {}) {
  const pid = num(params.pid, 0);
  if (!pid) return { code: -2, message: 'missing pid' };
  const acc = DEPS.accounts?.findPlayer?.(pid);
  if (!acc) return { code: -104, message: '角色不存在' };
  const account = DEPS.accounts?.findAccountByUid?.(acc.uid);
  if (account?.banned) {
    return { code: -115, message: account.banReason || '账号已被封禁' };
  }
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

/**
 * pid 必须属于当前登录会话。
 *
 * 原始客户端后续请求只带 pid、不带 key，所以这里用两种证据：
 *   1. 请求显式带 key 且与账号当前 key 一致；
 *   2. 请求来源 IP 与该 pid 的登录 IP 一致（r=65 时补绑）。
 * 见 sessionBinding.js 顶部的限制说明。
 */
export function requirePidOwner(params = {}, deps = DEPS, ctx = {}) {
  if (AUTH_MODE === 'off') return null;
  const pid = num(params.pid, 0);
  if (!pid) return { code: -2, message: 'missing pid' };
  const acc = deps.accounts?.findPlayer?.(pid);
  if (!acc) return { code: -104, message: '角色不存在' };

  // 新 Web/WS 客户端：Bearer token 优先，且必须与 pid 的账号一致。
  if (ctx.token) {
    const rec = sessionTokens.verify(ctx.token);
    if (!rec || String(rec.uid) !== String(acc.uid)) {
      return { code: -113, message: 'token 无效或不属于该角色' };
    }
    sessionTokens.bindPid(ctx.token, pid);
    return null;
  }

  const r = sessionBindings.check(pid, {
    uid: acc.uid,
    ip: ctx.ip ?? null,
    key: params.key ?? null,
  });
  if (r.ok) return null;
  if (AUTH_MODE === 'warn') {
    DEPS.logger?.warn?.('[auth] unbound pid', pid, r.reason);
    return null;
  }
  return { code: -113, message: '会话未绑定，请重新登录' };
}

/**
 * 创建角色（r=63）的凭据：客户端会带 un + key；缺 key 时退回「该 IP 最近一次登录」。
 */
export function requireAccountKey(params = {}, deps = DEPS, ctx = {}) {
  if (AUTH_MODE === 'off') return null;
  const un = String(params.un ?? '');
  const key = String(params.key ?? '');
  if (ctx.token) {
    const rec = sessionTokens.verify(ctx.token);
    const acc = un ? deps.accounts?.findByName?.(un) : null;
    if (rec && acc && String(rec.uid) === String(acc.uid)) return null;
    if (rec && !acc) return { code: -105, message: '账号不存在' };
    return { code: -113, message: 'token 无效或账号不匹配' };
  }
  if (un && key) {
    return deps.accounts?.verifySession?.(un, key)
      ? null
      : { code: -111, message: '会话已失效' };
  }
  if (!un) return { code: -110, message: '缺少会话凭据' };
  const acc = deps.accounts?.findByName?.(un);
  const login = ctx.ip ? sessionBindings.recentLogin(ctx.ip, acc?.uid ?? null) : null;
  if (login && (!acc || String(login.uid) === String(acc.uid))) return null;
  if (AUTH_MODE === 'warn') return null;
  return { code: -110, message: '缺少会话凭据' };
}

/** 命令 → 需要的守卫（路由层查表） */
export const GUARDS = {
  [CMD.HEARTBEAT]: [requirePlayer, requirePidOwner],
  [CMD.MAP]: [requirePlayer, requirePidOwner],
  [CMD.MOVE]: [requirePlayer, requirePidOwner, requireAlive],
  [CMD.BROADCAST]: [requirePlayer, requirePidOwner],
  [CMD.EQUIPMENT]: [requirePlayer, requirePidOwner],
  [CMD.PROFILE]: [requirePlayer, requirePidOwner],
  [CMD.RANK_LIST]: [requirePlayer, requirePidOwner],
  [CMD.ATTRIBUTES]: [requirePlayer, requirePidOwner],
  [CMD.ITEM_OP]: [requirePlayer, requirePidOwner],
  [CMD.ITEM_USE]: [requirePlayer, requirePidOwner],
  [CMD.WAREHOUSE]: [requirePlayer, requirePidOwner],
  [CMD.BATTLE_START]: [requirePlayer, requirePidOwner],
  [CMD.BATTLE_END]: [requirePlayer, requirePidOwner],
  [CMD.BATTLE_ACTION]: [requirePlayer, requirePidOwner],
  [CMD.BATTLE_AUTO]: [requirePlayer, requirePidOwner],
  [CMD.MAIN_LOGIN]: [requirePlayer, requirePidOwner],
  [CMD.CREATE_PLAYER]: [requireAccountKey],
  // r64 删除角色：原版会带 un/key，这里复用会话校验。
  [CMD.SESSION_CHECK]: [requireSession],
  // ── 运营系统（12-11）────────────────────────────────────────────
  // r94 是商店购买/出售/撤单（客户端 ai.q），必须绑定 pid 归属。
  [CMD.ACTIVITY]: [requirePlayer, requirePidOwner],       // r91 活动列表/详情
  [CMD.AUCTION_SEARCH]: [requirePlayer, requirePidOwner], // r93 寄售搜索
  [CMD.ITEM_OP]: [requirePlayer, requirePidOwner],        // r94 物品/商店操作
  [92]: [requirePlayer, requirePidOwner],                 // r92 寄售/购买确认（无 CMD 常量，见 rcommands 注释）
  [CMD.SHOP]: [requirePlayer, requirePidOwner],
  [CMD.AUCTION]: [requirePlayer, requirePidOwner],
  [CMD.GEM]: [requirePlayer, requirePidOwner],
  [CMD.TASK]: [requirePlayer, requirePidOwner],
  [CMD.MAIL]: [requirePlayer, requirePidOwner],
  [CMD.PET]: [requirePlayer, requirePidOwner],
  [CMD.MERCENARY]: [requirePlayer, requirePidOwner],
  [CMD.MARRIAGE]: [requirePlayer, requirePidOwner],
  [CMD.ARENA_OPPONENTS]: [requirePlayer, requirePidOwner],
  [CMD.ARENA_INFO]: [requirePlayer, requirePidOwner],
  [CMD.RANK_48]: [requirePlayer, requirePidOwner],
  [CMD.RANK_52]: [requirePlayer, requirePidOwner],
  [CMD.NATION_TEXT]: [requirePlayer, requirePidOwner],
  [CMD.NATION_INFO]: [requirePlayer, requirePidOwner],
  [CMD.NATION]: [requirePlayer, requirePidOwner],
};

/**
 * 跑一组守卫。
 * @returns {null | {code:number, message:string, guard:string}}
 */
export function runGuards(list = [], params = {}, ctx = {}) {
  for (const guard of list || []) {
    const err = guard(params, DEPS, ctx);
    if (err) return { ...err, guard: guard.name };
  }
  return null;
}

/** 该命令的守卫表（未登记 = 不需要守卫） */
export function guardsFor(cmdValue) {
  return GUARDS[Number(cmdValue)] || [];
}
