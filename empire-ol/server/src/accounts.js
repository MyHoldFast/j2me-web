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
    this.flushTimer = null;
    this.flushLog = { runs: 0, accounts: 0, players: 0, errors: 0, lastMs: 0 };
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
    if (!accNames.length && !pids.length) return { accounts: 0, players: 0 };

    this.dirtyAccounts = new Set();
    this.dirtyPlayers = new Set();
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
      this.flushLog.runs += 1;
      this.flushLog.accounts += accounts.length;
      this.flushLog.players += players.length;
      this.flushLog.lastMs = Date.now() - started;
      return { accounts: accounts.length, players: players.length, ms: this.flushLog.lastMs };
    } catch (e) {
      this.flushLog.errors += 1;
      // 失败就把脏标记放回去，等下一轮 tick 重试（不丢数据）
      for (const un of accNames) this.dirtyAccounts.add(un);
      for (const id of pids) this.dirtyPlayers.add(id);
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
      const h = AccountStore.#hash(pwd, existing.salt);
      if (h !== existing.pwdHash) {
        return { ok: false, error: '密码错误', code: -104 };
      }
      existing.lastLoginAt = now;
      // 每次登录换新的 session key
      existing.key = crypto.randomBytes(16).toString('hex');
      this.#markAccount(name);
      this.#save();
      return { ok: true, uid: existing.uid, key: existing.key, created: false };
    }

    // 首次登录即注册
    const uid = String(this.state.nextUid++);
    const salt = crypto.randomBytes(8).toString('hex');
    const key = crypto.randomBytes(16).toString('hex');
    this.state.accounts[name] = {
      uid, salt, pwdHash: AccountStore.#hash(pwd, salt), key,
      createdAt: now, lastLoginAt: now,
    };
    this.#markAccount(name);
    this.#save();
    return { ok: true, uid, key, created: true };
  }

  findByName(un) {
    return this.state.accounts[String(un || '').trim()] || null;
  }

  // 会话校验（r=64 用：lan,pid,key,un,pwd）
  verifySession(un, key) {
    const a = this.state.accounts[String(un || '').trim()];
    if (!a) return false;
    return a.key === key;
  }

  // ── 角色 ──
  playersOf(uid) {
    return this.state.players.filter(p => p.uid === String(uid));
  }

  findPlayer(id) {
    return this.state.players.find(p => String(p.id) === String(id)) || null;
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
      dirty: { accounts: this.dirtyAccounts.size, players: this.dirtyPlayers.size },
      flush: { ...this.flushLog },
    };
  }
}
