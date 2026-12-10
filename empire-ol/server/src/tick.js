// 服务端 tick：把"请求驱动"变成"时间驱动"。
//
// 为什么必须有 tick：
//   现在的推进全靠客户端发请求（r12 心跳 / r30 回合）。带来两个硬伤：
//     1. 对手掉线/不操作 → PvP 回合永远卡住（turn.js 有 40s deadline，但没人执行）
//     2. 写后缓存要靠请求触发才落库，长时间无请求就会丢最后一段数据
//   这两件事都不是协议问题，是"服务器没心跳"的问题。
//
// tick 只做低频、幂等的事，不改协议：
//   - 战斗回合超时（deadline 到了 → 判超时结束，让 r33 能结算）
//   - 会话离线清理（sessions 的 TTL 顺带扫一遍）
//   - 持久化刷盘（accounts.flushNow，把脏账号/角色批量 upsert 到 PG）
//   - 在线位置落库（best-effort，失败不影响游戏）
// 频率默认 1s，可通过 EMPIRE_TICK_MS 调。

import { isRoundTimeout, RESULT } from './turn.js';

const DEFAULT_INTERVAL = 1000;

/** 一次 tick 的纯函数核心（便于单测，不依赖定时器） */
export function tickOnce({
  battles = null, sessions = null, accounts = null, positions = null, now = Date.now(),
} = {}) {
  const out = { battlesExpired: [], sessionsDropped: 0, flushed: null, positions: 0 };

  // 1) 战斗回合超时
  if (battles?.sessions) {
    for (const [pid, s] of battles.sessions) {
      if (!s || s.finished) continue;
      // deadline 未设置（老会话/刚创建）→ 补一个，避免永远不过期
      if (!s.deadline) {
        s.deadline = now + 40000;
        continue;
      }
      if (!isRoundTimeout(s.deadline, now)) continue;
      s.finished = true;
      s.victory = false;
      s.timeout = true;
      s.result = RESULT.TIMEOUT;
      s.deadline = 0;
      out.battlesExpired.push(pid);
    }
  }

  // 2) 会话离线清理（SessionStore 自己有 TTL，这里调 onlineCount 触发一次清扫）
  if (sessions?.onlineCount) {
    const before = sessions.byPid?.size ?? 0;
    sessions.onlineCount();
    const after = sessions.byPid?.size ?? 0;
    out.sessionsDropped = Math.max(0, before - after);
  }

  return out;
}

/**
 * 启动周期任务。
 * @param {{intervalMs?:number, deps:object, onError?:Function}} opts
 * @returns {{stop:Function, runNow:Function, stats:Function}}
 */
export function startTick({
  intervalMs = Number(process.env.EMPIRE_TICK_MS) || DEFAULT_INTERVAL,
  deps = {},
  onError = null,
} = {}) {
  let timer = null;
  let running = false;
  const stats = { ticks: 0, errors: 0, lastMs: 0, expired: 0, flushedPlayers: 0 };

  const run = async () => {
    if (running) return null;      // 上一轮没跑完就跳过，避免堆积
    running = true;
    const t0 = Date.now();
    try {
      const r = tickOnce({ ...deps, now: t0 });
      stats.ticks += 1;
      stats.expired += r.battlesExpired.length;

      // 刷盘：账号/角色（写后缓存）
      if (deps.accounts?.flushNow) {
        const f = await deps.accounts.flushNow();
        if (f && f.players) stats.flushedPlayers += f.players;
        r.flushed = f;
      }
      // 在线位置（best-effort）
      if (deps.positions?.snapshot && deps.repo?.saveSessions) {
        const list = deps.positions.snapshot();
        if (list.length) {
          await deps.repo.saveSessions(list);
          r.positions = list.length;
        }
      }
      stats.lastMs = Date.now() - t0;
      return r;
    } catch (e) {
      stats.errors += 1;
      onError?.(e);
      return null;
    } finally {
      running = false;
    }
  };

  timer = setInterval(() => { run(); }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    runNow: run,
    stats: () => ({ ...stats, intervalMs }),
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
