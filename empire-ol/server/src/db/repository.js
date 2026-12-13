// 玩家数据仓储：JSONB 快照 + 热点列。
//
// 为什么不是"每张表一个字段"：帝国 OL 的角色字段极度碎片化（r13 段位图的
// 二十多个段、装备词条、技能等级、buff 队列…），逐字段建表既写不完也对不上
// 客户端语义。所以主体走 jsonb，只把**需要查询/排序**的列提出来建索引：
//   level / exp（排行）、map_id + x/y（在线分布）、hp/mp（风控）
//
// 写策略：写后缓存（write-behind）。内存仍是读的唯一来源（68 个 handler 都是
// 同步读），落库是后台批量 upsert —— 这样既不改 handler 签名，又保证最终一致。

const PLAYER_COLUMNS = ['level', 'exp', 'exp_max', 'hp', 'mp', 'gold', 'map_id', 'x', 'y', 'dir'];

/**
 * accounts 行 → 内存账号对象（纯函数，便于无 PG 单测）。
 * role 为 NULL/空串时返回 ''，交给 AccountStore.roleOf 走 EMPIRE_ADMIN_USERS 兜底。
 */
export function mapAccountRow(r = {}) {
  return {
    uid: String(r.uid),
    salt: r.salt,
    pwdHash: r.pwd_hash,
    pwdAlgo: r.pwd_algo == null ? '' : String(r.pwd_algo),
    secondaryHash: r.secondary_hash == null ? '' : String(r.secondary_hash),
    secondarySalt: r.secondary_salt == null ? '' : String(r.secondary_salt),
    secondaryAlgo: r.secondary_algo == null ? '' : String(r.secondary_algo),
    secondaryAt: Number(r.secondary_at) || 0,
    key: r.session_key,
    role: r.role == null ? '' : String(r.role),
    banned: !!r.banned,
    banReason: r.ban_reason == null ? '' : String(r.ban_reason),
    createdAt: Number(r.created_at) || 0,
    lastLoginAt: Number(r.last_login_at) || 0,
  };
}

/** 内存账号对象 → accounts 行（纯函数，SQL 参数用）。 */
export function toAccountRow(a = {}) {
  return {
    un: String(a.un ?? ''),
    uid: Number(a.uid) || 0,
    salt: a.salt,
    pwd_hash: a.pwdHash,
    pwd_algo: a.pwdAlgo == null || a.pwdAlgo === '' ? null : String(a.pwdAlgo),
    secondary_hash: a.secondaryHash == null || a.secondaryHash === '' ? null : String(a.secondaryHash),
    secondary_salt: a.secondarySalt == null || a.secondarySalt === '' ? null : String(a.secondarySalt),
    secondary_algo: a.secondaryAlgo == null || a.secondaryAlgo === '' ? null : String(a.secondaryAlgo),
    secondary_at: Number(a.secondaryAt) || 0,
    session_key: a.key,
    role: a.role == null || a.role === '' ? null : String(a.role),
    banned: !!a.banned,
    ban_reason: String(a.banReason || ''),
    created_at: Number(a.createdAt) || 0,
    last_login_at: Number(a.lastLoginAt) || 0,
  };
}

/** 从角色对象拆出「热点列」与「其余字段」 */
export function splitPlayer(p = {}) {
  const cols = {
    level: Number(p.level ?? 1) || 1,
    exp: Number(p.exp ?? 0) || 0,
    exp_max: Number(p.expMax ?? 160) || 160,
    hp: Number(p.hp ?? 100) || 0,
    mp: Number(p.mp ?? 50) || 0,
    gold: Number(p.gold ?? 0) || 0,
    map_id: Number(p.mapId ?? p.map ?? 1) || 1,
    x: Number(p.x ?? 0) || 0,
    y: Number(p.y ?? 0) || 0,
    dir: Number(p.dir ?? 0) || 0,
  };
  const rest = { ...p };
  // 不进 jsonb 的：热点列的原名 + 运行时大数组（inventory/equipment 是派生行，
  // 由 bag/worn 重算，存两份只会互相打架）
  for (const k of ['level', 'exp', 'expMax', 'hp', 'mp', 'gold', 'mapId', 'map', 'x', 'y', 'dir']) delete rest[k];
  delete rest.inventory;
  delete rest.equipment;
  delete rest.buffs;
  return { cols, rest };
}

/** 行 → 角色对象（jsonb 打底，热点列覆盖） */
export function joinPlayer(row = {}) {
  const data = row.data && typeof row.data === 'object' ? row.data : {};
  return {
    ...data,
    id: String(row.id),
    uid: String(row.uid),
    name: row.name,
    level: Number(row.level) || 1,
    exp: Number(row.exp) || 0,
    expMax: Number(row.exp_max) || 160,
    hp: Number(row.hp) || 0,
    mp: Number(row.mp) || 0,
    gold: Number(row.gold) || 0,
    mapId: Number(row.map_id) || 1,
    x: Number(row.x) || 0,
    y: Number(row.y) || 0,
    dir: Number(row.dir) || 0,
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  };
}

export class PlayerRepository {
  constructor(db) {
    this.db = db;
  }

  /** 启动时全量读回（账号 + 角色） */
  async loadAll() {
    const acc = await this.db.query('SELECT * FROM accounts ORDER BY uid');
    const ply = await this.db.query('SELECT * FROM players ORDER BY id');
    const accounts = {};
    let maxUid = 0;
    for (const r of acc.rows) {
      accounts[r.un] = mapAccountRow(r);
      maxUid = Math.max(maxUid, Number(r.uid) || 0);
    }
    const players = ply.rows.map(joinPlayer);
    const maxPid = players.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
    return {
      accounts,
      players,
      nextUid: maxUid + 1,
      nextPlayerId: maxPid + 1,
      rows: { accounts: acc.rowCount, players: ply.rowCount },
    };
  }

  /** 批量 upsert 账号（登录时 key 会轮换） */
  async saveAccounts(list = []) {
    if (!list.length) return 0;
    await this.db.withTx(async (c) => {
      for (const a of list) {
        const r = toAccountRow(a);
        await c.query(
          `INSERT INTO accounts (un, uid, salt, pwd_hash, session_key, role, banned, ban_reason, created_at, last_login_at, pwd_algo, secondary_hash, secondary_salt, secondary_algo, secondary_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           ON CONFLICT (un) DO UPDATE SET
             salt = EXCLUDED.salt,
             pwd_hash = EXCLUDED.pwd_hash,
             pwd_algo = EXCLUDED.pwd_algo,
             secondary_hash = EXCLUDED.secondary_hash,
             secondary_salt = EXCLUDED.secondary_salt,
             secondary_algo = EXCLUDED.secondary_algo,
             secondary_at = EXCLUDED.secondary_at,
             session_key = EXCLUDED.session_key,
             last_login_at = EXCLUDED.last_login_at,
             role = EXCLUDED.role,
             banned = EXCLUDED.banned,
             ban_reason = EXCLUDED.ban_reason`,
          [r.un, r.uid, r.salt, r.pwd_hash, r.session_key, r.role, r.banned, r.ban_reason, r.created_at, r.last_login_at, r.pwd_algo, r.secondary_hash, r.secondary_salt, r.secondary_algo, r.secondary_at],
        );
      }
    });
    return list.length;
  }

  /** 批量 upsert 角色；data 用 jsonb 合并（|| 只覆盖本次提供的键） */
  async savePlayers(list = []) {
    if (!list.length) return 0;
    const now = Date.now();
    await this.db.withTx(async (c) => {
      for (const p of list) {
        const { cols, rest } = splitPlayer(p);
        await c.query(
          `INSERT INTO players (id, uid, name, level, exp, exp_max, hp, mp, gold, map_id, x, y, dir, data, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             level = EXCLUDED.level, exp = EXCLUDED.exp, exp_max = EXCLUDED.exp_max,
             hp = EXCLUDED.hp, mp = EXCLUDED.mp, gold = EXCLUDED.gold,
             map_id = EXCLUDED.map_id, x = EXCLUDED.x, y = EXCLUDED.y, dir = EXCLUDED.dir,
             data = players.data || EXCLUDED.data,
             updated_at = EXCLUDED.updated_at`,
          [
            Number(p.id), Number(p.uid) || 0, String(p.name ?? ''),
            cols.level, cols.exp, cols.exp_max, cols.hp, cols.mp, cols.gold,
            cols.map_id, cols.x, cols.y, cols.dir,
            JSON.stringify(rest), Number(p.createdAt) || now, now,
          ],
        );
        await c.query(
          'INSERT INTO player_audit (pid, patch, at) VALUES ($1,$2::jsonb,$3)',
          [Number(p.id), JSON.stringify({ cols, keys: Object.keys(rest || {}) }), now],
        );
      }
    });
    return list.length;
  }

  async deletePlayers(ids = []) {
    if (!ids.length) return 0;
    await this.db.query('DELETE FROM players WHERE id = ANY($1::bigint[])', [ids.map(Number)]);
    return ids.length;
  }

  /** 在线位置（sessions 表，best-effort） */
  async saveSessions(list = []) {
    if (!list.length) return 0;
    await this.db.withTx(async (c) => {
      for (const s of list) {
        await c.query(
          `INSERT INTO sessions (pid, map_id, x, y, dir, last_seen, data)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
           ON CONFLICT (pid) DO UPDATE SET
             map_id = EXCLUDED.map_id, x = EXCLUDED.x, y = EXCLUDED.y,
             dir = EXCLUDED.dir, last_seen = EXCLUDED.last_seen, data = EXCLUDED.data`,
          [Number(s.pid), Number(s.mapId) || 1, Number(s.x) || 0, Number(s.y) || 0,
            Number(s.dir) || 0, Number(s.lastSeen) || Date.now(), JSON.stringify(s.data || {})],
        );
      }
    });
    return list.length;
  }

  /** 从 PG 读回世界地图（JSONB → 对象） */
  async loadWorldMaps() {
    const r = await this.db.query('SELECT data FROM world_maps ORDER BY id');
    return r.rows.map(x => (typeof x.data === 'string' ? JSON.parse(x.data) : x.data));
  }

  /** 把当前世界地图写进 PG（首次播种 / 创作台保存） */
  async saveWorldMaps(list = []) {
    if (!list.length) return 0;
    await this.db.withTx(async (c) => {
      for (const m of list) {
        await c.query(
          `INSERT INTO world_maps (id, data, updated_at) VALUES ($1,$2::jsonb,$3)
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [Number(m.id), JSON.stringify(m), Date.now()],
        );
      }
    });
    return list.length;
  }

  /** 排行（示例查询，证明 JSONB+索引方案能支撑后续玩法） */
  /** 运营状态（单行 JSONB；没有时返回 null）。 */
  async loadLiveOpsState() {
    const r = await this.db.query('SELECT data FROM liveops_state WHERE id = 1');
    return r.rows[0]?.data ?? null;
  }

  async saveLiveOpsState(data) {
    await this.db.query(
      `INSERT INTO liveops_state (id, data, updated_at) VALUES (1, $1::jsonb, $2)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(data ?? {}), Date.now()],
    );
    return true;
  }

  async topByLevel(limit = 10) {
    const r = await this.db.query(
      'SELECT id, name, level, exp FROM players ORDER BY level DESC, exp DESC LIMIT $1',
      [Math.min(100, Math.max(1, Number(limit) || 10))],
    );
    return r.rows.map(x => ({ id: String(x.id), name: x.name, level: Number(x.level), exp: Number(x.exp) }));
  }
}

export const PLAYER_FIELDS = PLAYER_COLUMNS;
