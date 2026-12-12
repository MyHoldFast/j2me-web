// 会话 token（给 WebSocket / 新 Web 客户端 / HTTP Bearer 用）。
//
// 和 accounts.key 的区别：
//   - accounts.key 是「账号当前会话 key」，每次 r60 登录轮换，只有一份；
//   - token 可以多设备并存、带 pid/role/过期时间，也方便 WS 重连。
//
// 当前实现是**单进程内存**。多实例部署时必须换成 Redis：
//   key = token:<hex> → record（TTL），并加一次性的 revoke 广播。
// 这不是最终形态，但足以把「只靠 IP 绑定」升级成真正的凭据校验。
import crypto from 'node:crypto';
import { liveops } from './liveopsStore.js';

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export class SessionTokenStore {
  /**
   * @param {{now?:Function, ttlMs?:number, persist?:boolean, state?:object,
   *          save?:Function, saveIntervalMs?:number}} opts
   *   persist=true 时把 token 记录快照到 state.sessionTokens，进程重启后
   *   WS/HTTP 客户端用同一个 token 重连仍然有效。verify() 的滑动续期按
   *   saveIntervalMs 节流，避免每个鉴权请求都写盘。
   */
  constructor({ now = () => Date.now(), ttlMs = DEFAULT_TTL_MS, persist = false, state = null, save = null, saveIntervalMs = 30_000 } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.persist = persist === true;
    this.state = state || liveops.state;
    this.saveFn = typeof save === 'function'
      ? save
      : () => { if (this.state === liveops.state) liveops.save(); };
    this.saveIntervalMs = Math.max(0, Number(saveIntervalMs) || 0);
    this.lastSaveAt = 0;
    this.byToken = new Map();   // token -> record
    this.byUid = new Map();     // uid(String) -> Set<token>
    if (this.persist) this.#restore();
  }

  /** 状态被整体替换后重新 hydrate（PG 启动加载）。 */
  reload() {
    if (!this.persist) return;
    this.byToken.clear();
    this.byUid.clear();
    this.#restore();
  }

  #restore() {
    const saved = this.state.sessionTokens;
    if (!saved || typeof saved !== 'object') return;
    const now = this.now();
    let dropped = false;
    for (const [token, rec] of Object.entries(saved)) {
      if (!rec || typeof rec !== 'object' || now > Number(rec.expiresAt || 0)) {
        dropped = true;
        continue;
      }
      this.byToken.set(token, rec);
      const uid = String(rec.uid);
      if (!this.byUid.has(uid)) this.byUid.set(uid, new Set());
      this.byUid.get(uid).add(token);
    }
    if (dropped) this.#save(true);
  }

  #save(force = false) {
    if (!this.persist) return;
    const now = this.now();
    if (!force && this.saveIntervalMs > 0 && now - this.lastSaveAt < this.saveIntervalMs) return;
    const out = {};
    for (const [token, rec] of this.byToken) out[token] = rec;
    this.state.sessionTokens = out;
    this.lastSaveAt = now;
    this.saveFn();
  }

  #prune() {
    const now = this.now();
    for (const [token, rec] of this.byToken) {
      if (now > Number(rec.expiresAt || 0)) this.#delete(token);
    }
  }

  #delete(token) {
    const rec = this.byToken.get(token);
    if (!rec) return;
    this.byToken.delete(token);
    const set = this.byUid.get(String(rec.uid));
    if (set) {
      set.delete(token);
      if (!set.size) this.byUid.delete(String(rec.uid));
    }
  }

  /**
   * 签发 token。
   * @param {{uid:string|number, un:string, pid?:string|number|null, role?:string, ttlMs?:number}} opts
   */
  issue({ uid, un = '', pid = null, role = 'player', ttlMs = null } = {}) {
    if (uid == null) return null;
    this.#prune();
    const now = this.now();
    const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : this.ttlMs;
    const token = crypto.randomBytes(32).toString('hex');
    const rec = {
      token,
      uid: String(uid),
      un: String(un || ''),
      pid: pid == null ? null : String(pid),
      role: String(role || 'player'),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + ttl,
    };
    this.byToken.set(token, rec);
    if (!this.byUid.has(rec.uid)) this.byUid.set(rec.uid, new Set());
    this.byUid.get(rec.uid).add(token);
    this.#save(true);
    return { ...rec };
  }

  /** 校验并滑动续期；无效返回 null。 */
  verify(token) {
    const t = String(token || '');
    if (!t) return null;
    const rec = this.byToken.get(t);
    if (!rec) return null;
    const now = this.now();
    if (now > Number(rec.expiresAt || 0)) {
      this.#delete(t);
      this.#save(true);
      return null;
    }
    rec.lastSeenAt = now;
    // 滑动续期，但不超过 TTL
    rec.expiresAt = Math.max(Number(rec.expiresAt), now + this.ttlMs);
    this.#save();
    return { ...rec };
  }

  /** 把 token 绑定到某个角色（登录选角后）。 */
  bindPid(token, pid) {
    const rec = this.byToken.get(String(token || ''));
    if (!rec) return null;
    rec.pid = pid == null ? null : String(pid);
    rec.lastSeenAt = this.now();
    this.#save(true);
    return { ...rec };
  }

  revoke(token) {
    const t = String(token || '');
    this.#delete(t);
    this.#save(true);
  }

  revokeUid(uid) {
    const set = this.byUid.get(String(uid));
    if (!set) return 0;
    let n = 0;
    for (const token of [...set]) {
      this.#delete(token);
      n += 1;
    }
    this.#save(true);
    return n;
  }

  /** 账号下的设备/token 列表（不返回完整 token）。 */
  listUid(uid) {
    this.#prune();
    const set = this.byUid.get(String(uid));
    if (!set) return [];
    const out = [];
    for (const token of set) {
      const rec = this.byToken.get(token);
      if (!rec) continue;
      out.push({
        token: `${token.slice(0, 8)}…`,
        createdAt: rec.createdAt ?? null,
        lastSeenAt: rec.lastSeenAt ?? null,
        expiresAt: rec.expiresAt ?? null,
        pid: rec.pid ?? null,
        role: rec.role ?? null,
      });
    }
    return out;
  }

  /** 校验 token 是否属于该 uid / pid。 */
  owns(token, { uid = null, pid = null } = {}) {
    const rec = this.verify(token);
    if (!rec) return false;
    if (uid != null && String(rec.uid) !== String(uid)) return false;
    if (pid != null && rec.pid != null && String(rec.pid) !== String(pid)) return false;
    return true;
  }

  stats() {
    this.#prune();
    return { tokens: this.byToken.size, accounts: this.byUid.size };
  }
}

export const sessionTokens = new SessionTokenStore({ persist: true });
liveops.onStateLoaded(() => sessionTokens.reload());

/** 环境变量：EMPIRE_TOKEN_TTL_MS，默认 24h。 */
export function tokenTtlFromEnv(env = process.env) {
  const n = Number.parseInt(env.EMPIRE_TOKEN_TTL_MS ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TTL_MS;
}
