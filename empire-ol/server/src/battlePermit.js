// 一次性战斗凭证（battle permit）。
//
// 背景：帝国 OL 的 PvE 战斗 100% 在客户端本地模拟，服务端只收到 r=33 的
// 「结果码 + 怪物组 + 战斗日志」。原版没有「开战凭证」这种东西，所以任何能
// 发 HTTP 的人都可以直接 POST 一条 r=33&bs=2 来领经验/金币/掉落。
//
// 这里补一层最小闭环：
//   1. 客户端进场时会发 ce type50（`ai.C(groupId)` @ ai.java:6909）。
//      服务端在 r=12/r=13 的命令队列里看到 type50 时签发 permit，
//      绑定 pid + mapId + groupId + seed（= r13 下发的 ai.aF）。
//   2. r=33 结算时必须带同一 permit：group/seed 匹配、未过期、只能用一次。
//   3. permit.id 同时作为结算幂等键，解决 PvE 的 r=33 **没有 bid**
//      （ai.a(cr,int) 的 PvE 分支只带 mgid/bs/seed）导致
//      `pid:nosession` 把 5 分钟内第二场战斗也当成重发的问题。
//
// 注意：这不是强反作弊。客户端仍然可以伪造一次「进场」再伪造结算；
// 它挡住的是「完全不打架、直接刷 r33」以及重放/串场。真正逐回合校验需要
// 服务端重放整场战斗（见 PROGRESS.md 的边界说明）。

import { liveops } from './liveopsStore.js';

const DEFAULT_TTL_MS = 30 * 60 * 1000;

let seq = 0;
function nextId() {
  seq = (seq + 1) % 1_000_000;
  return `bp-${Date.now().toString(36)}-${seq.toString(36)}`;
}

export class BattlePermitStore {
  /**
   * @param {{now?:Function, ttlMs?:number, persist?:boolean, state?:object, save?:Function}} opts
   *   persist=true 时把凭证快照到 state.battlePermits，进程重启后不会把
   *   「已签发的合法战斗」误判成 missing，也不会让已消费的 permit 复活。
   */
  constructor({ now = () => Date.now(), ttlMs = DEFAULT_TTL_MS, persist = false, state = null, save = null } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.persist = persist === true;
    this.state = state || liveops.state;
    this.saveFn = typeof save === 'function'
      ? save
      : () => { if (this.state === liveops.state) liveops.save(); };
    this.byPid = new Map();   // pid(String) -> permit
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
    const saved = this.state.battlePermits;
    if (!saved || typeof saved !== 'object') return;
    let dropped = false;
    for (const [pid, p] of Object.entries(saved)) {
      if (!p || typeof p !== 'object') { dropped = true; continue; }
      // 过期（含已消费后过 TTL）的凭证不恢复：等价于进程内 #prune。
      if (now - Number(p.issuedAt || 0) > Number(p.ttlMs || this.ttlMs)) {
        dropped = true;
        continue;
      }
      this.byPid.set(String(pid), p);
    }
    // 恢复时顺手把过期项从快照里清掉，避免陈旧数据无限累积。
    if (dropped) this.#save();
  }

  #save() {
    if (!this.persist) return;
    const out = {};
    for (const [pid, p] of this.byPid) out[pid] = p;
    this.state.battlePermits = out;
    this.saveFn();
  }

  /** @returns {boolean} 是否删掉了过期项（用于决定要不要落盘） */
  #prune() {
    const now = this.now();
    let changed = false;
    for (const [pid, p] of this.byPid) {
      if (now - Number(p.issuedAt || 0) > Number(p.ttlMs || this.ttlMs)) {
        this.byPid.delete(pid);
        changed = true;
      }
    }
    return changed;
  }

  /**
   * 签发/刷新一张 permit。同一场战斗里客户端会连续发 type50 i=组id、i=-5，
   * 两次都落到同一个 pid 上，所以「未消费的 permit」直接复用 id。
   */
  issue({ pid, mapId = null, groupId = null, seed = null, ttlMs = null } = {}) {
    const key = String(pid ?? '0');
    if (!key || key === '0') return null;
    this.#prune();
    const now = this.now();
    const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : this.ttlMs;
    const gid = groupId == null ? null : Number(groupId);
    const sd = seed == null ? null : Number(seed);

    let p = this.byPid.get(key);
    if (p && !p.consumed) {
      if (gid != null) p.groupId = gid;
      if (sd != null) p.seed = sd;
      if (mapId != null) p.mapId = Number(mapId);
      p.issuedAt = now;
      p.ttlMs = ttl;
      p.expiresAt = now + ttl;
      this.#save();
      return { ...p };
    }

    p = {
      id: nextId(),
      pid: key,
      mapId: mapId == null ? null : Number(mapId),
      groupId: gid,
      seed: sd,
      issuedAt: now,
      ttlMs: ttl,
      expiresAt: now + ttl,
      consumed: false,
      consumedAt: null,
    };
    this.byPid.set(key, p);
    this.#save();
    return { ...p };
  }

  get(pid) {
    this.#prune();
    const p = this.byPid.get(String(pid ?? '0'));
    return p ? { ...p } : null;
  }

  /**
   * 只校验，不消费。
   * @returns {{ok:boolean, reason?:string, permit?:object}}
   */
  verify(pid, { mapId = null, groupId = null, seed = null } = {}) {
    const key = String(pid ?? '0');
    // ★ 不能先 #prune：否则过期凭证会变成 'missing'，丢掉 'expired'
    //   这个对客户端/排障有意义的判定（历史测试也锁了这一点）。
    const p = this.byPid.get(key);
    if (!p) return { ok: false, reason: 'missing' };
    const now = this.now();
    if (now > Number(p.expiresAt || 0)) {
      this.byPid.delete(key);
      this.#save();
      return { ok: false, reason: 'expired' };
    }
    if (p.consumed) return { ok: false, reason: 'consumed', permit: { ...p } };

    if (mapId != null && p.mapId != null && Number(mapId) !== Number(p.mapId)) {
      return { ok: false, reason: 'map', permit: { ...p } };
    }
    const gid = groupId == null ? null : Number(groupId);
    if (p.groupId != null && gid != null && gid !== Number(p.groupId)) {
      return { ok: false, reason: 'group', permit: { ...p } };
    }
    // permit 签发时 i>0 已经知道组 id；若 r33 没带 mgid，就用 permit 里的。
    if (p.groupId == null && gid == null) {
      return { ok: false, reason: 'group', permit: { ...p } };
    }
    if (p.seed != null) {
      if (seed == null || !Number.isFinite(Number(seed))) {
        return { ok: false, reason: 'seed', permit: { ...p } };
      }
      if (Number(seed) !== Number(p.seed)) {
        return { ok: false, reason: 'seed', permit: { ...p } };
      }
    }
    return { ok: true, permit: { ...p } };
  }

  /** 校验并标记已消费。重复结算会返回 reason='consumed'。 */
  consume(pid, opts = {}) {
    const key = String(pid ?? '0');
    const r = this.verify(key, opts);
    if (!r.ok) return r;
    const p = this.byPid.get(key);
    if (p.groupId == null && opts.groupId != null) p.groupId = Number(opts.groupId);
    if (p.mapId == null && opts.mapId != null) p.mapId = Number(opts.mapId);
    p.consumed = true;
    p.consumedAt = this.now();
    this.#save();
    return { ok: true, permit: { ...p } };
  }

  clear(pid) {
    this.byPid.delete(String(pid ?? '0'));
    this.#save();
  }

  stats() {
    this.#prune();
    return { size: this.byPid.size };
  }
}

export const battlePermits = new BattlePermitStore({ persist: true });
liveops.onStateLoaded(() => battlePermits.reload());

/** 环境变量：strict（默认）/ warn（只记日志）/ off（兼容旧客户端） */
export function battlePermitMode(env = process.env) {
  const v = String(env.EMPIRE_BATTLE_PERMIT || '').toLowerCase();
  if (v === 'off') return 'off';
  if (v === 'warn') return 'warn';
  return 'strict';
}
