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
  }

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
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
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
    this.#save();
    return { ok: true, player: p };
  }

  // 战斗/任务等系统回写角色状态（HP/经验/金币/背包/位置）
  updatePlayer(id, patch = {}) {
    const p = this.findPlayer(id);
    if (!p) return null;
    Object.assign(p, patch);
    this.#save();
    return p;
  }

  // 调试用
  stats() {
    return {
      accounts: Object.keys(this.state.accounts).length,
      players: this.state.players.length,
      file: this.file,
    };
  }
}
