// pid ↔ 登录会话绑定。
//
// 协议限制：帝国 OL 的后续请求（r=12/r=13/r=15/r=22/r=33…）**不携带**
// uid/key，只带 pid。所以服务端无法像现代 HTTP 会话那样做严格的 token 校验。
// 能做到的是：
//   1. r=60/r=54 登录成功时记下「这个 IP 最近登录了哪个 uid/key」；
//   2. r=63/r=65 时把 pid 绑定到该 uid 的 key + 登录 IP；
//   3. 后续带 pid 的请求：key 匹配，或来源 IP 与绑定一致，才放行。
//
// 这是**内部演示级**的保护：同一 NAT / 反代后面的玩家共享 IP，彼此之间无法区分；
// 公开运营需要给客户端打补丁，把会话 key 带进每个请求（协议里没有现成字段）。
//
// 灰度：EMPIRE_AUTH_MODE=warn 只记日志放行，off 完全关闭；默认 strict。

import { liveops } from './liveopsStore.js';

const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;

export class SessionBindingStore {
  /**
   * @param {{now?:Function, ttlMs?:number, persist?:boolean, state?:object, save?:Function}} opts
   *   persist=true 时把 pid 绑定与 IP 登录记录快照到 state.sessionBindings，
   *   进程重启后已登录的客户端不用重新走 r=60（否则 strict 模式下会 unbound）。
   */
  constructor({ now = () => Date.now(), ttlMs = DEFAULT_TTL_MS, persist = false, state = null, save = null, saveIntervalMs = 30_000 } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.persist = persist === true;
    this.state = state || liveops.state;
    this.saveFn = typeof save === 'function'
      ? save
      : () => { if (this.state === liveops.state) liveops.save(); };
    // 滑动续期会在每个带 pid 的请求上触发；JSON 文件后端若每次都写盘会放大 IO。
    // noteLogin/bind/clear 强制落盘，纯滑动续期按这个间隔节流。
    this.saveIntervalMs = Math.max(0, Number(saveIntervalMs) || 0);
    this.lastSaveAt = 0;
    this.byPid = new Map();   // pid(String) -> { uid, key, ip, at, expiresAt }
    // 同一 IP 可能先后登录多个账号（反代/同一台机器多开），保留最近几条，
    // r=65 时按 pid 所属 uid 精确匹配，而不是只认最后登录的那个。
    this.byIp = new Map();    // ip -> [{ uid, key, at, expiresAt }]
    this.maxLoginsPerIp = 8;
    if (this.persist) this.#restore();
  }

  /** 状态被整体替换后重新 hydrate（PG 启动加载）。 */
  reload() {
    if (!this.persist) return;
    this.byPid.clear();
    this.byIp.clear();
    this.#restore();
  }

  #restore() {
    const saved = this.state.sessionBindings;
    if (!saved || typeof saved !== 'object') return;
    let dropped = false;
    if (saved.byPid && typeof saved.byPid === 'object') {
      for (const [pid, rec] of Object.entries(saved.byPid)) {
        if (!this.#fresh(rec)) { dropped = true; continue; }
        this.byPid.set(String(pid), rec);
      }
    }
    if (saved.byIp && typeof saved.byIp === 'object') {
      for (const [ip, list] of Object.entries(saved.byIp)) {
        const fresh = (Array.isArray(list) ? list : []).filter(r => this.#fresh(r));
        if (fresh.length) this.byIp.set(String(ip), fresh.slice(0, this.maxLoginsPerIp));
        else dropped = true;
      }
    }
    if (dropped) this.#save(true);
  }

  #save(force = false) {
    if (!this.persist) return;
    const now = this.now();
    if (!force && this.saveIntervalMs > 0 && now - this.lastSaveAt < this.saveIntervalMs) return;
    const byPid = {};
    for (const [pid, rec] of this.byPid) byPid[pid] = rec;
    const byIp = {};
    for (const [ip, list] of this.byIp) byIp[ip] = list;
    this.state.sessionBindings = { byPid, byIp };
    this.lastSaveAt = now;
    this.saveFn();
  }

  #fresh(rec) {
    return rec && this.now() <= Number(rec.expiresAt || 0);
  }

  #prune() {
    for (const [k, v] of this.byPid) if (!this.#fresh(v)) this.byPid.delete(k);
    for (const [k, list] of this.byIp) {
      const fresh = list.filter(r => this.#fresh(r));
      if (fresh.length) this.byIp.set(k, fresh);
      else this.byIp.delete(k);
    }
  }

  /** 登录成功（r=60/r=54）：记录该 IP 最近登录的账号（同一 IP 保留多条）。 */
  noteLogin({ uid, key = '', ip = null } = {}) {
    if (uid == null || !ip) return null;
    const now = this.now();
    const rec = {
      uid: String(uid),
      key: String(key || ''),
      at: now,
      expiresAt: now + this.ttlMs,
    };
    const list = (this.byIp.get(String(ip)) || []).filter(r => this.#fresh(r));
    list.unshift(rec);
    this.byIp.set(String(ip), list.slice(0, this.maxLoginsPerIp));
    this.#save(true);
    return { ...rec };
  }

  /** 该 IP 最近一次登录；给了 uid 时找该 uid 的最近一次。 */
  recentLogin(ip, uid = null) {
    if (!ip) return null;
    const list = this.byIp.get(String(ip));
    if (!list) return null;
    const fresh = list.filter(r => this.#fresh(r));
    if (fresh.length !== list.length) this.byIp.set(String(ip), fresh);
    if (!fresh.length) {
      this.byIp.delete(String(ip));
      return null;
    }
    const hit = uid == null ? fresh[0] : fresh.find(r => String(r.uid) === String(uid));
    return hit ? { ...hit } : null;
  }

  bind({ pid, uid, key = '', ip = null } = {}) {
    const id = String(pid ?? '0');
    if (!id || id === '0' || uid == null) return null;
    const now = this.now();
    const rec = {
      pid: id,
      uid: String(uid),
      key: String(key || ''),
      ip: ip == null ? null : String(ip),
      at: now,
      expiresAt: now + this.ttlMs,
    };
    this.byPid.set(id, rec);
    this.#save(true);
    return { ...rec };
  }

  get(pid) {
    const rec = this.byPid.get(String(pid ?? '0'));
    if (!this.#fresh(rec)) {
      if (rec) this.byPid.delete(String(pid ?? '0'));
      return null;
    }
    return { ...rec };
  }

  /**
   * 校验 pid 是否属于当前会话。
   * @returns {{ok:boolean, reason?:string, binding?:object}}
   */
  check(pid, { uid = null, ip = null, key = null } = {}) {
    const id = String(pid ?? '0');
    const now = this.now();
    let b = this.get(id);

    if (b) {
      // 显式带了 key：必须匹配；wrong key 直接拒绝（不能靠 IP 兜底）。
      if (key != null && String(key) !== '') {
        if (b.key && String(key) === b.key) {
          b.at = now; b.expiresAt = now + this.ttlMs;
          if (ip != null) b.ip = String(ip);
          this.byPid.set(id, b);
          this.#save();
          return { ok: true, binding: { ...b } };
        }
        return { ok: false, reason: 'key', binding: { ...b } };
      }
      // 没带 key：同 IP → 视为同一客户端（原始协议没有会话 token）
      if (ip != null && b.ip != null && String(ip) === String(b.ip)) {
        b.at = now; b.expiresAt = now + this.ttlMs;
        this.byPid.set(id, b);
        this.#save();
        return { ok: true, binding: { ...b } };
      }
      return { ok: false, reason: 'ip', binding: { ...b } };
    }

    // 还没有 pid 绑定：用「该 IP 最近一次登录」补绑（r=65 场景）
    const login = this.recentLogin(ip, uid);
    if (login && (uid == null || String(login.uid) === String(uid))) {
      const bound = this.bind({ pid: id, uid: login.uid, key: login.key, ip });
      return { ok: true, binding: bound };
    }
    return { ok: false, reason: 'unbound' };
  }

  clear(pid) {
    this.byPid.delete(String(pid ?? '0'));
    this.#save(true);
  }

  stats() {
    this.#prune();
    let logins = 0;
    for (const list of this.byIp.values()) logins += list.length;
    return { players: this.byPid.size, logins };
  }
}

export const sessionBindings = new SessionBindingStore({ persist: true });
liveops.onStateLoaded(() => sessionBindings.reload());

export function authMode(env = process.env) {
  const v = String(env.EMPIRE_AUTH_MODE || '').toLowerCase();
  if (v === 'off') return 'off';
  if (v === 'warn') return 'warn';
  return 'strict';
}
