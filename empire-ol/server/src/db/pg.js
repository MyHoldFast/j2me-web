// PostgreSQL 连接与建表。
//
// 用真 PG 而不是 SQLite 的原因（用户要求 + 工程原因）：
//   - 多人同时在线需要行级锁与真正的并发写；SQLite 是库级写锁，第二个玩家
//     一移动就会和我们自己的 tick 抢写
//   - 后面要做排行/邮件/拍卖，需要窗口函数、GIN 索引、JSONB 查询
//
// 连接串：EMPIRE_PG_URL（默认 postgres://empire:empire@127.0.0.1:55432/empire）
// 没配置或连不上时：自动回落到 JSON 落盘（见 accounts.js），保证单机开发可跑。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_FILE = path.join(HERE, 'schema.sql');

export const DEFAULT_PG_URL = 'postgres://empire:empire@127.0.0.1:55432/empire';

/**
 * 建连接池并确保 schema 存在。
 * 注意：pg 是 ESM 包，必须动态 import，避免没装 pg 时整个服务起不来。
 */
export async function createDb({ connectionString = process.env.EMPIRE_PG_URL || DEFAULT_PG_URL, quiet = false } = {}) {
  let pg;
  try {
    pg = await import('pg');
  } catch {
    return { ok: false, reason: 'pg_driver_missing' };
  }
  const { Pool } = pg.default || pg;
  const pool = new Pool({ connectionString, max: 8, idleTimeoutMillis: 30000 });

  try {
    await pool.query('SELECT 1');
  } catch (e) {
    await pool.end().catch(() => {});
    if (!quiet) console.warn('[db] connect failed:', String(e.message || e));
    return { ok: false, reason: 'connect_failed', error: String(e.message || e) };
  }

  const schema = fs.readFileSync(SCHEMA_FILE, 'utf8');
  await pool.query(schema);
  if (!quiet) console.log(`[db] postgres ready: ${connectionString.replace(/:\/\/[^@]+@/, '://***@')}`);

  return {
    ok: true,
    pool,
    query: (text, params) => pool.query(text, params),
    async withTx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end().catch(() => {});
    },
  };
}
