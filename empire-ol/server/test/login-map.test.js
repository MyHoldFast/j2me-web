import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleLogin, handleMainLogin, handleCreatePlayer, handleMap } from '../src/handlers.js';
import { world } from '../src/world.js';
import { loginFullResponse } from '../src/protocol.js';

test('r=60 角色列表带 face（选人页造型随角色变化）', () => {
  const tag = Date.now();
  const un0 = `look0-${tag}`, un3 = `look3-${tag}`;
  const a0 = accounts.findOrCreate(un0, 'pwd');
  const a3 = accounts.findOrCreate(un3, 'pwd');
  const n = `外观${tag}`;
  accounts.createPlayer(a0.uid, n, { face: 0, race: 2, gender: 1, klass: 4 });
  accounts.createPlayer(a3.uid, n, { face: 3, race: 2, gender: 1, klass: 4 });
  const b0 = handleLogin({ r: '60', un: un0, pwd: 'pwd', v: '1' });
  const b3 = handleLogin({ r: '60', un: un3, pwd: 'pwd', v: '1' });
  assert.equal(b0[0], 60);
  assert.equal(b3[0], 60);
  assert.notDeepEqual(b0, b3, '不同 face 的 r60 响应必须不同（造型下发了）');
});

test('重登后 r13 重新下发完整地图（co/ba/贴图），不是 198 字节增量', () => {
  const tag = Date.now();
  const acc = accounts.createPlayer(`map-${tag}`, `地图${tag}`, {});
  const pid = String(acc.player.id);

  // 第一次进图：完整包
  const first = handleMap({ r: '13', pid, map: '-1', b: '2304', t: '1' });
  assert.ok(first.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])), '首次包含 PNG');

  // 日常同步：增量包
  const sync = handleMap({ r: '13', pid, map: '1', b: '2304', t: '1' });
  assert.equal(sync.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])), false, '日常同步不含 PNG');
  assert.ok(sync.length < 1000, `增量包应很小，实际 ${sync.length}`);

  // ★ 重新登录（新客户端场景）→ 下一次 r13 必须又是完整包
  handleMainLogin({ r: '65', pid, map: '1' });
  const afterRelogin = handleMap({ r: '13', pid, map: '1', b: '2304', t: '1' });
  assert.ok(afterRelogin.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])), '重登后应重新拿到地图 PNG');
  assert.ok(afterRelogin.length > 10000, `重登后应是完整包，实际 ${afterRelogin.length}`);
});

test('world.applyDbMaps：PG 里的地图能替换内存世界', () => {
  const snapshot = world.snapshotMaps();
  assert.ok(snapshot.length >= 2);
  const clone = JSON.parse(JSON.stringify(snapshot));
  clone[0].name = '__db_map__';
  assert.equal(world.applyDbMaps(clone), clone.length);
  assert.equal(world.getMap(clone[0].id).name, '__db_map__');
  // 还原，避免影响同进程其他测试
  world.applyDbMaps(snapshot);
  assert.notEqual(world.getMap(clone[0].id).name, '__db_map__');
});
