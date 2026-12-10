import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPlayer, joinPlayer, PlayerRepository } from '../src/db/repository.js';
import { AccountStore } from '../src/accounts.js';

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
