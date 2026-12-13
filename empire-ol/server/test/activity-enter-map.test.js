// 活动「进入地图」：r=91 行 (e,f,g) + ce type4 地图/格坐标 → pendingMaps。
//
// 证据：
//   · cq.java:151 / bi.java:16714：选了「Enter event map」后
//     `ce.b(ah.f, ah.g, pid, ah.e)`——4 参重载 o=4，
//     即 e=ah.f、f=ah.g、m=ah.e（ce.java:600 / 570）。
//   · ce.java:1137-1147：执行 type4 时 `bx.b(e,f)` → bp=e,bq=f,br=bs=*24。
//   所以 ah.e 是**目标地图 id**，ah.f/ah.g 是**格坐标**。
//   ★ 不能用 world.getMap 判地图：它对未知 id 回落到 maps[0]，会把活动 id 当地图。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleHeartbeat, handleMap } from '../src/handlers.js';
import * as activities from '../src/activities.js';
import { world } from '../src/world.js';

const MAP = '1';

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const acc = accounts.createPlayer(`uid-${t}`, `活${t.slice(-6)}`, {}).player;
  playerFor(acc.id, world.getMap(1));
  return acc;
}

function queue(pid, m, e = 0, f = 0, g = 0) {
  const head = Buffer.alloc(4);
  head.writeInt32BE(Number(pid) || 0, 0);
  // 线上记录 = type + [5..11] 七个字节：m(4) + e + f + g
  const rec = Buffer.alloc(8);
  rec[0] = 4;
  rec.writeInt32BE(Number(m) || 0, 1);
  rec[5] = e & 0xff;
  rec[6] = f & 0xff;
  rec[7] = g & 0xff;
  return Buffer.concat([head, rec]).toString('hex');
}

test('r91 行：e=目标地图 id、f/g=进入格坐标（内容配置才下发）', () => {
  activities.setActivityDefs([
    { id: 20001, name: '秘境', open: true, enterMap: 2, enterX: 5, enterY: 6 },
    { id: 20002, name: '活动无地图', open: true },
  ]);
  const p = newPlayer('r91-enter');
  const rows = activities.r91Rows(p);
  const withMap = rows.find(r => r.a === 20001);
  assert.ok(withMap);
  assert.equal(withMap.e, 2, 'e 是地图 id');
  assert.equal(withMap.f, 5);
  assert.equal(withMap.g, 6);
  const noMap = rows.find(r => r.a === 20002);
  assert.equal(noMap.e, 0, '没配地图 → e=0，客户端不显示「进入活动地图」');
});

test('心跳 type4 进图：pendingMaps 记地图+格坐标，下一次 r13 生效', async () => {
  const p = newPlayer('hb-enter');
  const d = queue(p.id, 2, 5, 6);
  const hb = handleHeartbeat({ r: '12', pid: String(p.id), map: MAP, d });
  assert.equal(hb[0], 12, '心跳仍回 head=12');

  const map = handleMap({ r: '13', pid: String(p.id), map: MAP, b: '0', t: '1' });
  assert.equal(map[0], 13);
  assert.equal(map.readInt32BE(5), 2, 'r13 头 mapId = 目标地图');
  // ★ 头 n4/n5/n6 现在是金币/银币/铜币（ai.g.J/K/L），坐标走 bit8 的 bx 实体。
  const { sessions } = await import('../src/sessions.js');
  const pos = sessions.get(p.id);
  assert.deepEqual([pos.x, pos.y], [5, 6], 'bit8 落点 = type4 的格坐标（e,f）');
});

test('活动 id 不是地图：type4 仍走任务/活动分发（不被误传送）', () => {
  activities.setActivityDefs([]); // 内置活动
  const p = newPlayer('hb-act');
  const before = world.allMaps().map(m => m.id);
  const d = queue(p.id, 1001, 0, 0);
  handleHeartbeat({ r: '12', pid: String(p.id), map: MAP, d });
  const map = handleMap({ r: '13', pid: String(p.id), map: MAP, b: '0', t: '1' });
  assert.equal(map.readInt32BE(5), 1, '没有 pendingMaps，仍在原地图');
  assert.deepEqual(world.allMaps().map(m => m.id), before, '地图表不变');
});