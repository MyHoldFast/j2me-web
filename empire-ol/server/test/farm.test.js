// 农场最小闭环：状态 + r105 三模式 + xfarm 命令 + ce type4 进入农场。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as farm from '../src/farm.js';
import { dispatchXCommand } from '../src/xcommands.js';
import { accounts, playerFor, handleHeartbeat, handleMap } from '../src/handlers.js';
import { world } from '../src/world.js';

function newPlayer(tag = 'farm') {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const acc = accounts.createPlayer(`uid-${t}`, `农${t.slice(-6)}`, {}).player;
  playerFor(acc.id, world.getMap(1));
  return acc;
}

function type4Hex(pid, m, e = 10, f = 10) {
  const head = Buffer.alloc(4);
  head.writeInt32BE(Number(pid) || 0, 0);
  const rec = Buffer.alloc(8);
  rec[0] = 4;
  rec.writeInt32BE(Number(m) || 0, 1);
  rec[5] = e & 0xff;
  rec[6] = f & 0xff;
  rec[7] = 0;
  return Buffer.concat([head, rec]).toString('hex');
}

test('农场创建：5 种类型 → 4 栋建筑，类型映射正确', () => {
  const p = { name: '甲', bag: [] };
  const r = farm.create(p, 1);
  assert.equal(r.ok, true);
  assert.equal(p.farm.buildings.length, 4);
  assert.deepEqual(p.farm.buildings.map(b => b.kind), [1, 2, 3, 4]);
  assert.equal(farm.create(p, 2).reason, 'already_exists');

  const p2 = { name: '乙', bag: [] };
  farm.create(p2, 2);
  assert.deepEqual(p2.farm.buildings.map(b => b.kind), [2, 2, 2, 2]);
  assert.equal(farm.remove(p2).ok, true);
  assert.equal(farm.farmOf(p2), null);
});

test('生产/收获：未到时间不能收，到时间后进背包并复位', () => {
  const p = { name: '丙', bag: [] };
  farm.create(p, 3); // 农田：4 块田地
  const prod = farm.produce(p, 0, { workers: 2 });
  assert.equal(prod.ok, true);
  assert.equal(prod.seconds, 45);
  assert.equal(p.farm.buildings[0].state, 'growing');
  assert.equal(farm.harvest(p, 0).reason, 'not_ready');

  p.farm.buildings[0].endAt = Date.now() - 1;
  const h = farm.harvest(p, 0);
  assert.equal(h.ok, true);
  assert.equal(h.defId, 20001, '田地产品 = 金创药');
  assert.equal(h.count, 1);
  assert.equal(p.farm.buildings[0].state, 'idle');
  assert.equal(p.farm.points, 1);
  assert.ok((p.bag || []).some(row => Number(row.defId) === 20001));
});

test('r105 三模式：列表 4 行 / 总览计时 / 详情字段', () => {
  const p = { name: '丁', bag: [] };
  farm.create(p, 1);
  farm.produce(p, 1);
  const list = farm.listRows(p.farm);
  assert.equal(list.length, 4);
  assert.deepEqual(list.map(r => r.c), [1, 2, 3, 4], 'c = 建筑类型');
  assert.ok(list[1].p > 0, '生产中带剩余秒数');
  const timers = farm.timerRows(p.farm);
  assert.equal(timers.length, 5, '4 栋 + 尾部 label 行');
  assert.equal(timers[1].g, 1, '生产中 g=1');
  const d = farm.detailRow(p.farm, 1);
  assert.equal(d.a, 1, 'a = slot（xfarmproduce 第一个参数）');
  assert.equal(d.c, 2, 'c = 建筑类型');
  assert.equal(d.f, 90, 'f = 生产时长（秒）');
  assert.ok(d.seconds > 0);
});

test('xfarmcreate / xfarmproduce / xfarmharvest 客户端命令闭环', () => {
  const p = newPlayer('cmd');
  const deps = { resolvePlayer: id => accounts.findPlayer(id), players: accounts.state.players || [] };
  const c = dispatchXCommand(p, 'xfarmcreate 1', deps);
  assert.equal(c.handled, true);
  assert.equal(c.result.ok, true);
  assert.equal(p.farm.buildings.length, 4);

  const prod = dispatchXCommand(p, 'xfarmproduce 0 1 0 0', deps);
  assert.equal(prod.result.ok, true);
  assert.equal(p.farm.buildings[0].state, 'growing');

  p.farm.buildings[0].endAt = Date.now() - 1;
  const h = dispatchXCommand(p, 'xfarmharvest 0', deps);
  assert.equal(h.result.ok, true);
  assert.equal(p.farm.buildings[0].state, 'idle');

  assert.equal(dispatchXCommand(p, 'xfarmdelete', deps).result.ok, true);
  assert.equal(farm.farmOf(p), null);
});

test('ce type4 m=0x20000000|pid：r13 进农场图并下发农场段', () => {
  const p = newPlayer('enter');
  farm.create(p, 1);
  farm.produce(p, 0);
  const fid = farm.farmMapId(p.id);
  const hb = handleHeartbeat({ r: '12', pid: String(p.id), map: '1', d: type4Hex(p.id, fid) });
  assert.equal(hb[0], 12);

  const resp = handleMap({ r: '13', pid: String(p.id), map: '1', b: '0', t: '1' });
  assert.equal(resp[0], 13);
  assert.equal(resp.readInt32BE(5), fid, '响应头 mapId = 农场图 id');
  const flags = resp.readInt32BE(29);
  assert.ok(flags & (1 << 25), '带 bit25 农场信息段');
  assert.ok(resp.includes(Buffer.from('农场', 'utf8')), '包含农场名');
});