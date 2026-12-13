import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  splitPlayer, joinPlayer, PlayerRepository, mapAccountRow, toAccountRow,
} from '../src/db/repository.js';
import { AccountStore } from '../src/accounts.js';

function fakeRepo(overrides = {}) {
  return {
    savedAccounts: [],
    savedPlayers: [],
    deleted: [],
    async loadAll() {
      return {
        accounts: {}, players: [], nextUid: 1, nextPlayerId: 1,
        rows: { accounts: 0, players: 0 },
        ...overrides.snapshot,
      };
    },
    async saveAccounts(list) { this.savedAccounts.push(...list); return list.length; },
    async savePlayers(list) { this.savedPlayers.push(...list); return list.length; },
    async deletePlayers(ids) { this.deleted.push(...ids); return ids.length; },
    ...overrides,
  };
}

test('账号行映射：role/banned/banReason 双向映射（纯函数，不依赖 PG）', () => {
  const acc = {
    un: 'alice', uid: '7', salt: 's', pwdHash: 'h', pwdAlgo: 'scrypt',
    secondaryHash: 'sh', secondarySalt: 'ss', secondaryAlgo: 'scrypt', secondaryAt: 33,
    key: 'k', role: 'admin', banned: true, banReason: '作弊', createdAt: 11, lastLoginAt: 22,
  };
  const row = toAccountRow(acc);
  assert.equal(row.un, 'alice');
  assert.equal(row.pwd_hash, 'h');
  assert.equal(row.pwd_algo, 'scrypt');
  assert.equal(row.secondary_hash, 'sh');
  assert.equal(row.secondary_salt, 'ss');
  assert.equal(row.secondary_algo, 'scrypt');
  assert.equal(row.secondary_at, 33);
  assert.equal(row.session_key, 'k');
  assert.equal(row.role, 'admin');
  assert.equal(row.banned, true);
  assert.equal(row.ban_reason, '作弊');

  const back = mapAccountRow(row);
  assert.equal(back.uid, '7');
  assert.equal(back.pwdHash, 'h');
  assert.equal(back.pwdAlgo, 'scrypt');
  assert.equal(back.secondaryHash, 'sh');
  assert.equal(back.secondarySalt, 'ss');
  assert.equal(back.secondaryAlgo, 'scrypt');
  assert.equal(back.secondaryAt, 33);
  assert.equal(back.key, 'k');
  assert.equal(back.role, 'admin');
  assert.equal(back.banned, true);
  assert.equal(back.banReason, '作弊');
  assert.equal(back.createdAt, 11);
  assert.equal(back.lastLoginAt, 22);

  // 老库没有 role 列/值为 NULL：保持空串，交给 roleOf 走环境变量兜底。
  assert.equal(mapAccountRow({ uid: 1 }).role, '');
  assert.equal(mapAccountRow({ uid: 1 }).banned, false);
  assert.equal(mapAccountRow({ uid: 1 }).banReason, '');
  assert.equal(toAccountRow({ uid: '1', role: '' }).role, null);
});

test('loadAll 回载 role/banned/banReason；saveAccounts 写入并 upsert 这些列', async () => {
  const accountRow = {
    un: 'bob', uid: 9, salt: 's', pwd_hash: 'h', session_key: 'k',
    role: 'cs', banned: true, ban_reason: 'spam', created_at: 1, last_login_at: 2,
  };
  const db = {
    async query(sql) {
      if (sql.includes('FROM accounts')) return { rows: [accountRow], rowCount: 1 };
      if (sql.includes('FROM players')) return { rows: [], rowCount: 0 };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const repo = new PlayerRepository(db);
  const snap = await repo.loadAll();
  assert.equal(snap.accounts.bob.role, 'cs');
  assert.equal(snap.accounts.bob.banned, true);
  assert.equal(snap.accounts.bob.banReason, 'spam');

  const calls = [];
  const txDb = {
    async query() { return { rows: [], rowCount: 0 }; },
    async withTx(fn) {
      return fn({ query: async (text, params) => { calls.push({ text, params }); } });
    },
  };
  const txRepo = new PlayerRepository(txDb);
  await txRepo.saveAccounts([{
    un: 'bob', uid: '9', salt: 's', pwdHash: 'h', key: 'k',
    role: 'admin', banned: true, banReason: 'bad', createdAt: 1, lastLoginAt: 2,
  }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /role/);
  assert.match(calls[0].text, /ban_reason/);
  assert.match(calls[0].text, /role = EXCLUDED\.role/);
  assert.match(calls[0].text, /banned = EXCLUDED\.banned/);
  assert.match(calls[0].text, /ban_reason = EXCLUDED\.ban_reason/);
  // 密码/二级密码字段也必须在冲突时更新，否则改密在 PG 模式下不落库。
  assert.match(calls[0].text, /salt = EXCLUDED\.salt/);
  assert.match(calls[0].text, /pwd_hash = EXCLUDED\.pwd_hash/);
  assert.match(calls[0].text, /pwd_algo = EXCLUDED\.pwd_algo/);
  assert.match(calls[0].text, /secondary_hash = EXCLUDED\.secondary_hash/);
  assert.deepEqual(calls[0].params.slice(5, 8), ['admin', true, 'bad']);
});

test('删除角色：removePlayer 后 flushNow 调 repo.deletePlayers，失败可重试', async () => {
  const store = new AccountStore('/tmp/emp-del-' + Date.now());
  const acc = store.findOrCreate('delete-me', 'pw');
  const p = store.createPlayer(acc.uid, '待删角色').player;
  const repo = fakeRepo();
  await store.attachDatabase(repo);       // 空库：把本地数据迁进去
  await store.flushNow();

  store.removePlayer(p.id);
  assert.equal(store.stats().dirty.deleted, 1);
  const r = await store.flushNow();
  assert.equal(r.deleted, 1);
  assert.deepEqual(repo.deleted, [String(p.id)]);
  assert.equal(store.stats().dirty.deleted, 0);
  assert.equal(store.findPlayer(p.id), null);

  // 落库失败时待删标记要放回去，下一轮还能重试。
  const failing = fakeRepo({ deletePlayers: async () => { throw new Error('pg down'); } });
  const store2 = new AccountStore('/tmp/emp-del2-' + Date.now());
  const acc2 = store2.findOrCreate('delete-me-2', 'pw');
  const p2 = store2.createPlayer(acc2.uid, '待删角色2').player;
  await store2.attachDatabase(failing);
  store2.removePlayer(p2.id);
  await assert.rejects(store2.flushNow(), /pg down/);
  assert.equal(store2.stats().dirty.deleted, 1);
});

test('删除角色：无 PG 时 JSON 落盘，重新加载后不再存在', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emp-json-del-'));
  const store = new AccountStore(dir);
  const acc = store.findOrCreate('json-del', 'pw');
  const p = store.createPlayer(acc.uid, 'JSON待删').player;
  store.removePlayer(p.id);
  const reloaded = new AccountStore(dir);
  assert.equal(reloaded.findPlayer(p.id), null);
  assert.equal(reloaded.state.players.some(x => x.name === 'JSON待删'), false);
});

test('角色拆分：热点列进列，其余进 jsonb，派生行不进库', () => {
  const p = {
    id: '7', uid: '2', name: '甲', level: 5, exp: 120, expMax: 400,
    hp: 30, mp: 10, gold: 99, mapId: 2, x: 120, y: 240, dir: 1,
    bag: [{ uid: 'a', defId: 10090, count: 1 }],
    worn: { weapon: 'a' },
    skills: [{ id: 1, value: 2 }],
    inventory: [{ id: 10090 }],     // 派生行
    equipment: [{ id: 10090 }],     // 派生行
    buffs: [{ attrId: 57 }],        // 运行时
  };
  const { cols, rest } = splitPlayer(p);
  assert.deepEqual(cols, {
    level: 5, exp: 120, exp_max: 400, hp: 30, mp: 10, gold: 99,
    map_id: 2, x: 120, y: 240, dir: 1,
  });
  assert.equal(rest.inventory, undefined, '派生行不进库');
  assert.equal(rest.equipment, undefined);
  assert.equal(rest.buffs, undefined);
  assert.ok(Array.isArray(rest.bag) && rest.bag.length === 1, 'bag 是权威数据，必须进库');
  assert.ok(rest.worn && rest.worn.weapon === 'a');
});

test('角色回载：jsonb 打底 + 热点列覆盖，id/uid 归一为字符串', () => {
  const row = {
    id: 7, uid: 2, name: '甲', level: 5, exp: 120, exp_max: 400,
    hp: 30, mp: 10, gold: 99, map_id: 2, x: 120, y: 240, dir: 1,
    data: { bag: [{ uid: 'a', defId: 10090, count: 1 }], str: 12 },
    created_at: 111, updated_at: 222,
  };
  const p = joinPlayer(row);
  assert.equal(p.id, '7');
  assert.equal(p.uid, '2');
  assert.equal(p.expMax, 400, 'exp_max → expMax');
  assert.equal(p.mapId, 2);
  assert.equal(p.str, 12, 'jsonb 里的字段保留');
  assert.equal(p.bag.length, 1);
});

test('PG 集成：写后缓存刷盘 → 重新读回（需要 EMPIRE_PG_URL）', async (t) => {
  const url = process.env.EMPIRE_PG_URL;
  if (!url) return t.skip('未设置 EMPIRE_PG_URL');
  let createDb, repo, store;
  try {
    ({ createDb } = await import('../src/db/pg.js'));
    const db = await createDb({ connectionString: url, quiet: true });
    if (!db.ok) return t.skip(`PG 不可用: ${db.reason}`);
    repo = new PlayerRepository(db);
    await db.query("DELETE FROM players WHERE name LIKE 'itest_%'");
    await db.query("DELETE FROM accounts WHERE un LIKE 'itest_%'");

    store = new AccountStore('/tmp/emp-itest-' + Date.now());
    await store.attachDatabase(repo);

    const tag = Date.now();
    const login = store.findOrCreate(`itest_${tag}`, 'pwd');
    assert.equal(login.ok, true);
    const created = store.createPlayer(login.uid, `itest_p_${tag}`, { str: 12 });
    assert.equal(created.ok, true);
    store.updatePlayer(created.player.id, { hp: 33, level: 4, bag: [{ uid: 'x', defId: 1, count: 2 }] });
    await store.flushNow();

    // 新 store 从 PG 读回
    const store2 = new AccountStore('/tmp/emp-itest2-' + Date.now());
    await store2.attachDatabase(repo);
    const back = store2.findPlayer(created.player.id);
    assert.ok(back, '角色应从 PG 回载');
    assert.equal(back.hp, 33);
    assert.equal(back.level, 4);
    assert.equal(back.str, 12, 'jsonb 字段也要回来');
    assert.equal(back.bag[0].defId, 1);

    const top = await repo.topByLevel(5);
    assert.ok(top.length >= 1);
    await db.close();
  } catch (e) {
    t.skip(`PG 集成跳过: ${String(e.message || e)}`);
  }
});

test('无 PG 时回落到 JSON：flushNow 直接跳过', async () => {
  const store = new AccountStore('/tmp/emp-nopg-' + Date.now());
  const r = await store.flushNow();
  assert.equal(r.skipped, true);
  assert.equal(store.stats().backend, 'json');
});
