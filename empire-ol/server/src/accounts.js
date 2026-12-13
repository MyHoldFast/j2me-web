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

  // 旧版/二级密码兼容用：sha256(salt:pwd)。新密码一律走 scrypt。
  static #hash(pwd, salt) {
    return crypto.createHash('sha256').update(`${salt}:${pwd}`).digest('hex');
  }

  // 慢哈希：scrypt(N=16384,r=8,p=1,32B)。数据库泄露时比裸 sha256 难爆破得多。
  static #scrypt(pwd, salt) {
    return crypto.scryptSync(String(pwd ?? ''), String(salt ?? ''), 32, {
      N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
    }).toString('hex');
  }

  /** 定长十六进制比较，避免字符串比较的早退时序差异。 */
  static #equal(a, b) {
    const A = Buffer.from(String(a ?? ''), 'hex');
    const B = Buffer.from(String(b ?? ''), 'hex');
    return A.length > 0 && A.length === B.length && crypto.timingSafeEqual(A, B);
  }

  static #hashFor(algo, pwd, salt) {
    return algo === 'scrypt' ? AccountStore.#scrypt(pwd, salt) : AccountStore.#hash(pwd, salt);
  }

  /** 按账号当前算法校验主密码（历史账号仍是 sha256）。 */
  static #verifyPassword(acc, pwd) {
    const algo = acc.pwdAlgo === 'scrypt' ? 'scrypt' : 'sha256';
    return AccountStore.#equal(AccountStore.#hashFor(algo, pwd, acc.salt), acc.pwdHash);
  }

  /** 设置主密码；keepSalt=true 用于「登录时把旧 sha256 升级成 scrypt」。 */
  static #setPassword(acc, pwd, { keepSalt = false } = {}) {
    if (!keepSalt) acc.salt = crypto.randomBytes(16).toString('hex');
    acc.pwdHash = AccountStore.#scrypt(pwd, acc.salt);
    acc.pwdAlgo = 'scrypt';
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
      if (!AccountStore.#verifyPassword(existing, pwd)) {
        return { ok: false, error: '密码错误', code: -104 };
      }
      // 历史账号：登录成功时把 sha256 平滑升级成 scrypt（保留 salt，
      // 这样旧的 secondaryHash 仍然能用；下次改密再换 salt）。
      if (existing.pwdAlgo !== 'scrypt') {
        AccountStore.#setPassword(existing, pwd, { keepSalt: true });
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
    const salt = crypto.randomBytes(16).toString('hex');
    const key = crypto.randomBytes(16).toString('hex');
    this.state.accounts[name] = {
      uid, salt, pwdHash: AccountStore.#scrypt(pwd, salt), pwdAlgo: 'scrypt', key,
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
    acc.secondarySalt = crypto.randomBytes(8).toString('hex');
    acc.secondaryHash = AccountStore.#scrypt(text, acc.secondarySalt);
    acc.secondaryAlgo = 'scrypt';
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
    const algo = acc.secondaryAlgo === 'scrypt' ? 'scrypt' : 'sha256';
    const salt = acc.secondarySalt || acc.salt;   // 旧存档二级密码用主 salt
    const h = AccountStore.#hashFor(algo, String(pwd ?? ''), salt);
    if (!AccountStore.#equal(h, acc.secondaryHash)) return { ok: false, error: '二级密码错误' };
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
    // 旧二级密码是用主 salt 算的：换 salt 前先把它固定下来，否则改密后二级密码失效。
    if (a.secondaryHash && !a.secondarySalt) a.secondarySalt = a.salt;
    AccountStore.#setPassword(a, newPwd);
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
    if (!AccountStore.#verifyPassword(a, oldPwd)) {
      return { ok: false, error: '旧密码错误', code: -104 };
    }
    if (a.secondaryHash && !a.secondarySalt) a.secondarySalt = a.salt;
    AccountStore.#setPassword(a, newPwd);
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

  /** 按角色名查找（角色名全局唯一，createPlayer 已保证）。 */
  findPlayerByName(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    return this.state.players.find(p => p.name === n) || null;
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
