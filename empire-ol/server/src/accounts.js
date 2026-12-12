// 账号 / 角色存储。零依赖，JSON 落盘（后续要换 SQLite 只需替换本文件）。
//
// 设计依据：
//   - r=60 请求带 un/pwd（ai.v() @ ai.java:1661）
//   - r=60 响应要回 uid/key（ai.f() 读 av.bm/av.bn）
//   - r=60 失败时 status<0 + UTF 错误消息，客户端会弹框
//
// 策略：首次登录即注册（findOrCreate）。已存在的账号必须密码正确，
//       否则返回错误码，让客户端弹「密码错误」（av.d(104)）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sessionTokens } from './sessionTokens.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.join(HERE, '..', '.data');

export class AccountStore {
  constructor(dataDir = process.env.EMPIRE_DATA_DIR || DEFAULT_DIR) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'accounts.json');
    this.state = this.#load();
    // ── 持久化层（写后缓存）──────────────────────────────────────────
    // 内存仍是读的唯一来源（68 个 handler 都是同步读），落库在后台批量完成。
    // 没有注入 repo 时（单测 / 单机无 PG）退回原来的 JSON 落盘。
    this.repo = null;
    this.dirtyAccounts = new Set();
    this.dirtyPlayers = new Set();
    // 已从内存删除、尚未同步到 PG 的角色 id（写后缓存不能只删内存）。
    this.deletedPlayers = new Set();
    this.flushTimer = null;
    this.flushLog = { runs: 0, accounts: 0, players: 0, deleted: 0, errors: 0, lastMs: 0 };
  }

  /** 注入 PostgreSQL 仓储，并把库里已有的数据读回内存（库为空则把内存灌进去） */
  async attachDatabase(repo) {
    this.repo = repo;
    const snap = await repo.loadAll();
    const hasDb = snap.players.length > 0 || Object.keys(snap.accounts).length > 0;
    if (hasDb) {
      this.state = {
        accounts: snap.accounts,
        players: snap.players,
        nextUid: snap.nextUid,
        nextPlayerId: snap.nextPlayerId,
      };
      // 库是权威：接库前的内存脏标记/待删标记都不再适用。
      this.dirtyAccounts = new Set();
      this.dirtyPlayers = new Set();
      this.deletedPlayers = new Set();
    } else {
      // 首次接库：把 JSON 里的历史数据迁进去
      this.dirtyAccounts = new Set(Object.keys(this.state.accounts));
      this.dirtyPlayers = new Set(this.state.players.map(p => String(p.id)));
      await this.flushNow();
    }
    return this.stats();
  }

  #markAccount(un) { this.dirtyAccounts.add(String(un)); }
  #markPlayer(id) { this.dirtyPlayers.add(String(id)); }
  #saveOnly() { /* 占位：子类/测试可覆写 */ }

  #load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const s = JSON.parse(raw);
      if (!s.accounts) s.accounts = {};
      if (!s.players) s.players = [];
      if (typeof s.nextUid !== 'number') s.nextUid = 1;
      if (typeof s.nextPlayerId !== 'number') s.nextPlayerId = 1;
      return s;
    } catch {
      return { nextUid: 1, nextPlayerId: 1, accounts: {}, players: [] };
    }
  }

  #save() {
    // 有 PG：走批量 upsert（防抖 80ms，避免每个请求都写库）
    if (this.repo) {
      if (this.flushTimer) return;
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flushNow().catch(() => {});
      }, 80);
      if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();
      return;
    }
    // 无 PG：保持原来的 JSON 落盘（单机开发/单测）
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.tmp';
    const body = JSON.stringify(this.state, null, 2);
    try {
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, this.file);
    } catch {
      try {
        fs.writeFileSync(this.file, body);
      } catch { /* 磁盘/权限问题由调用方从读回结果感知 */ }
    }
  }

  /** 立即把脏数据刷进 PG（tick / 退出 / 测试都调它） */
  async flushNow() {
    if (!this.repo) return { skipped: true };
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    const accNames = [...this.dirtyAccounts];
    const pids = [...this.dirtyPlayers];
    const deleted = [...this.deletedPlayers];
    if (!accNames.length && !pids.length && !deleted.length) {
      return { accounts: 0, players: 0, deleted: 0 };
    }

    this.dirtyAccounts = new Set();
    this.dirtyPlayers = new Set();
    this.deletedPlayers = new Set();
    const accounts = accNames
      .map(un => ({ un, ...(this.state.accounts[un] || {}) }))
      .filter(a => a.uid);
    const players = pids
      .map(id => this.state.players.find(p => String(p.id) === String(id)))
      .filter(Boolean);
    const started = Date.now();
    try {
      if (accounts.length) await this.repo.saveAccounts(accounts);
      if (players.length) await this.repo.savePlayers(players);
      if (deleted.length) await this.repo.deletePlayers(deleted);
      this.flushLog.runs += 1;
      this.flushLog.accounts += accounts.length;
      this.flushLog.players += players.length;
      this.flushLog.deleted = (this.flushLog.deleted || 0) + deleted.length;
      this.flushLog.lastMs = Date.now() - started;
      return {
        accounts: accounts.length, players: players.length,
        deleted: deleted.length, ms: this.flushLog.lastMs,
      };
    } catch (e) {
      this.flushLog.errors += 1;
      // 失败就把脏标记/待删标记放回去，等下一轮 tick 重试（不丢数据）
      for (const un of accNames) this.dirtyAccounts.add(un);
      for (const id of pids) this.dirtyPlayers.add(id);
      for (const id of deleted) this.deletedPlayers.add(id);
      throw e;
    }
  }

  static #hash(pwd, salt) {
    return crypto.createHash('sha256').update(`${salt}:${pwd}`).digest('hex');
  }

  // 登录：账号不存在则注册；存在则校验密码
  // 返回 { ok, uid, key, created, error }
  findOrCreate(un, pwd) {
    const name = String(un || '').trim();
    if (!name) return { ok: false, error: '账号不能为空' };
    if (!pwd) return { ok: false, error: '密码不能为空' };

    const now = Date.now();
    const existing = this.state.accounts[name];

    if (existing) {
      if (existing.banned) {
        return { ok: false, error: existing.banReason || '账号已被封禁', code: -115 };
      }
      const h = AccountStore.#hash(pwd, existing.salt);
      if (h !== existing.pwdHash) {
        return { ok: false, error: '密码错误', code: -104 };
      }
      existing.lastLoginAt = now;
      // 每次登录换新的 session key
      existing.key = crypto.randomBytes(16).toString('hex');
      this.#markAccount(name);
      this.#save();
      return {
        ok: true, uid: existing.uid, key: existing.key,
        role: this.roleOf(name), created: false,
      };
    }

    // 首次登录即注册
    const uid = String(this.state.nextUid++);
    const salt = crypto.randomBytes(8).toString('hex');
    const key = crypto.randomBytes(16).toString('hex');
    this.state.accounts[name] = {
      uid, salt, pwdHash: AccountStore.#hash(pwd, salt), key,
      role: this.roleOf(name),
      banned: false, banReason: '',
      createdAt: now, lastLoginAt: now,
    };
    this.#markAccount(name);
    this.#save();
    return {
      ok: true, uid, key, role: this.roleOf(name), created: true,
    };
  }

  findByName(un) {
    return this.state.accounts[String(un || '').trim()] || null;
  }

  /**
   * r=28 type=1：设置/修改二级（安全）密码。
   * 客户端流程见 bi.java:6863-6900：成功后 code=1 才弹出「保存到手机」菜单。
   */
  setSecondaryPwd(uid, pwd) {
    const acc = this.findAccountByUid(uid);
    if (!acc) return { ok: false, error: '账号不存在' };
    const text = String(pwd ?? '');
    if (text.length < 6) return { ok: false, error: '密码至少 6 位' };
    acc.secondaryHash = AccountStore.#hash(text, acc.salt);
    acc.secondaryAt = Date.now();
    const un = this.#nameOfAccount(acc);
    if (un) this.#markAccount(un);
    this.#save();
    return { ok: true };
  }

  /** r=28 type=2：校验二级密码（成功 code=2 → 客户端 av.bs=true 解锁本次会话）。 */
  verifySecondaryPwd(uid, pwd) {
    const acc = this.findAccountByUid(uid);
    if (!acc) return { ok: false, error: '账号不存在' };
    if (!acc.secondaryHash) return { ok: false, error: '未设置二级密码' };
    const h = AccountStore.#hash(String(pwd ?? ''), acc.salt);
    if (h !== acc.secondaryHash) return { ok: false, error: '二级密码错误' };
    return { ok: true };
  }

  /** 账号对象 → 用户名（PG 增量落库需要 key）。 */
  #nameOfAccount(acc) {
    for (const [un, a] of Object.entries(this.state.accounts || {})) {
      if (a === acc) return un;
    }
    return null;
  }

  /**
   * 账号角色：player / admin / cs（客服）。
   * 环境变量 EMPIRE_ADMIN_USERS=admin1,admin2 可作为临时超管白名单；
   * 数据库里的 account.role 优先。
   */
  roleOf(un) {
    const name = String(un || '').trim();
    const acc = this.state.accounts[name];
    if (acc?.role) return String(acc.role);
    const admins = String(process.env.EMPIRE_ADMIN_USERS || '')
      .split(',').map(s => s.trim()).filter(Boolean);
    return admins.includes(name) ? 'admin' : 'player';
  }

  /** 按 uid 找账号（r=65 只带 pid，需要回查当前 session key 做绑定）。 */
  findAccountByUid(uid) {
    const key = String(uid ?? '');
    return Object.values(this.state.accounts).find(a => String(a?.uid) === key) || null;
  }

  // 会话校验（r=64 用：lan,pid,key,un,pwd）
  verifySession(un, key) {
    const a = this.state.accounts[String(un || '').trim()];
    if (!a) return false;
    return a.key === key;
  }

  /** 封禁/解封账号（GM）。 */
  setBanned(un, banned, reason = '') {
    const a = this.state.accounts[String(un || '').trim()];
    if (!a) return null;
    a.banned = !!banned;
    a.banReason = banned ? String(reason || '').slice(0, 200) : '';
    this.#markAccount(String(un).trim());
    this.#save();
    return { un: String(un).trim(), banned: a.banned, reason: a.banReason };
  }

  isBanned(un) {
    return !!this.state.accounts[String(un || '').trim()]?.banned;
  }

  /** 找回流程用：验证码已在调用方校验，直接重置密码并轮换 key。 */
  resetPassword(un, newPwd) {
    const name = String(un || '').trim();
    const a = this.state.accounts[name];
    if (!a) return { ok: false, error: '账号不存在', code: -105 };
    if (!newPwd || String(newPwd).length < 4) return { ok: false, error: '新密码至少 4 位', code: -106 };
    a.salt = crypto.randomBytes(8).toString('hex');
    a.pwdHash = AccountStore.#hash(newPwd, a.salt);
    a.key = crypto.randomBytes(16).toString('hex');
    sessionTokens.revokeUid(a.uid);
    this.#markAccount(name);
    this.#save();
    return { ok: true, uid: a.uid, key: a.key };
  }

  /** 改密：旧密码校验通过后换 salt/hash/key，并作废旧 key。 */
  changePassword(un, oldPwd, newPwd) {
    const name = String(un || '').trim();
    const a = this.state.accounts[name];
    if (!a) return { ok: false, error: '账号不存在', code: -105 };
    if (!newPwd || String(newPwd).length < 4) return { ok: false, error: '新密码至少 4 位', code: -106 };
    if (AccountStore.#hash(oldPwd, a.salt) !== a.pwdHash) {
      return { ok: false, error: '旧密码错误', code: -104 };
    }
    a.salt = crypto.randomBytes(8).toString('hex');
    a.pwdHash = AccountStore.#hash(newPwd, a.salt);
    a.key = crypto.randomBytes(16).toString('hex');
    sessionTokens.revokeUid(a.uid);
    this.#markAccount(name);
    this.#save();
    return { ok: true, uid: a.uid, key: a.key };
  }

  // ── 角色 ──
  playersOf(uid) {
    return this.state.players.filter(p => p.uid === String(uid));
  }

  findPlayer(id) {
    return this.state.players.find(p => String(p.id) === String(id)) || null;
  }

  removePlayer(id) {
    const i = this.state.players.findIndex(p => String(p.id) === String(id));
    if (i < 0) return null;
    const [p] = this.state.players.splice(i, 1);
    const key = String(id);
    this.dirtyPlayers.delete(key);
    // 内存删掉了还不够：有 PG 时必须把 DELETE 排进下一次 flush；JSON 模式
    // #save() 会直接把删后的 state 写盘。
    this.deletedPlayers.add(key);
    this.#save();
    return p;
  }

  renamePlayer(id, name) {
    const n = String(name || '').trim();
    if (!n) return { ok: false, error: '角色名不能为空', code: -105 };
    const p = this.findPlayer(id);
    if (!p) return { ok: false, error: '角色不存在', code: -104 };
    if (this.state.players.some(x => x !== p && x.name === n)) {
      return { ok: false, error: '角色名已被使用', code: -107 };
    }
    p.name = n;
    this.#markPlayer(p.id);
    this.#save();
    return { ok: true, player: p };
  }

  /** GM 回滚：用快照整体替换角色字段，保留 id/uid。 */
  replacePlayer(id, snapshot) {
    const i = this.state.players.findIndex(p => String(p.id) === String(id));
    if (i < 0 || !snapshot) return null;
    const keep = { id: String(snapshot.id ?? id), uid: String(snapshot.uid) };
    this.state.players[i] = { ...snapshot, ...keep };
    this.#markPlayer(keep.id);
    this.#save();
    return this.state.players[i];
  }

  createPlayer(uid, name, attrs = {}) {
    const n = String(name || '').trim();
    if (!n) return { ok: false, error: '角色名不能为空' };
    if (this.state.players.some(p => p.name === n)) {
      return { ok: false, error: '角色名已被使用', code: -107 };
    }
    const p = {
      ...attrs,   // 种族/性别/职业/造型（r=63 的 d 参数解析结果）
      id: String(this.state.nextPlayerId++),
      uid: String(uid),
      name: n,
      level: 1,
      createdAt: Date.now(),
    };
    this.state.players.push(p);
    this.#markPlayer(p.id);
    this.#save();
    return { ok: true, player: p };
  }

  // 战斗/任务等系统回写角色状态（HP/经验/金币/背包/位置）
  updatePlayer(id, patch = {}) {
    const p = this.findPlayer(id);
    if (!p) return null;
    Object.assign(p, patch);
    this.#markPlayer(p.id);
    this.#save();
    return p;
  }

  // 调试用
  stats() {
    return {
      accounts: Object.keys(this.state.accounts).length,
      players: this.state.players.length,
      file: this.file,
      backend: this.repo ? 'postgres' : 'json',
      dirty: {
        accounts: this.dirtyAccounts.size,
        players: this.dirtyPlayers.size,
        deleted: this.deletedPlayers.size,
      },
      flush: { ...this.flushLog },
    };
  }
}
