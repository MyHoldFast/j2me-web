// 竞技场配对结果（pvpPending）持久化。
//
// 背景：配对成功后，服务端只能通过 r13 聊天泡泡告诉玩家「对手是谁」，
// 等玩家自己发 r=35 才真正开局。这个 pending 原本是进程内 Map：
//   · 重启后刚配对成功的玩家拿到泡泡点了挑战 → 服务端不认配对，退回客户端 tid；
//   · 两头都重启时，双方都丢失配对，等于白匹配一次。
//
// 这里把 pid → { opponentPid, at, notified } 快照到 liveops.state，
// 120s TTL 与 handleHeartbeat / handleBattleStart 的判定保持一致。
import { liveops } from './liveopsStore.js';

export const PVP_PENDING_TTL_MS = 120_000;

export class PvpPendingStore {
  constructor({ persist = true, state = null, save = null, now = () => Date.now() } = {}) {
    this.persist = persist === true;
    this.state = state || liveops.state;
    this.saveFn = typeof save === 'function'
      ? save
      : () => { if (this.state === liveops.state) liveops.save(); };
    this.now = now;
    this.byPid = new Map();
    if (this.persist) this.#restore();
  }

  /** 状态被整体替换后重新 hydrate（PG 启动加载）。 */
  reload() {
    if (!this.persist) return;
    this.byPid.clear();
    this.#restore();
  }

  #restore() {
    const now = this.now();
    const saved = this.state.pvpPending;
    if (!saved || typeof saved !== 'object') return;
    let dropped = false;
    for (const [pid, v] of Object.entries(saved)) {
      if (!v || typeof v !== 'object') { dropped = true; continue; }
      if (now - Number(v.at || 0) >= PVP_PENDING_TTL_MS) { dropped = true; continue; }
      this.byPid.set(String(pid), v);
    }
    if (dropped) this.#save();
  }

  #save() {
    if (!this.persist) return;
    const out = {};
    for (const [pid, v] of this.byPid) out[pid] = v;
    this.state.pvpPending = out;
    this.saveFn();
  }

  set(pid, entry) {
    this.byPid.set(String(pid), entry);
    this.#save();
    return entry;
  }

  get(pid) {
    return this.byPid.get(String(pid)) || null;
  }

  delete(pid) {
    const had = this.byPid.delete(String(pid));
    if (had) this.#save();
    return had;
  }

  clear() {
    this.byPid.clear();
    this.#save();
  }

  get size() { return this.byPid.size; }
}

export const pvpPending = new PvpPendingStore({ persist: true });
liveops.onStateLoaded(() => pvpPending.reload());