// 竞技配对（12-14）：arena.tryMatch + xapplymatch 路由。
// 客户端证据：
//   参战确认（窗口 200）→ `xapplymatch <pid>`（bi.java:11680）
//   观战确认（窗口 202）→ `r=35&tid=<pid>`（bi.java:11698）
// 服务端 tryMatch 配对后由 queueArenaPush 写 pvpPending，r35 用配对结果覆盖 tid。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as arena from '../src/arena.js';
import { dispatchXCommand } from '../src/xcommands.js';

test('arena.tryMatch：两个已报名玩家配对成功并双双出队', () => {
  const a = `pairA-${Date.now()}`;
  const b = `pairB-${Date.now()}`;
  arena.enqueue(a, 10, 0);
  arena.enqueue(b, 10, 0);
  const m = arena.tryMatch(a, 5, 400);
  assert.ok(m, '应配对成功');
  assert.equal(String(m.opponent.pid), String(b));
  assert.equal(arena.queued(a), null, 'a 出队');
  assert.equal(arena.queued(b), null, 'b 出队');
});

test('xapplymatch：命令入队 + 命中已有队列时回调 onArenaMatch', () => {
  const a = `cmdA-${Date.now()}`;
  const b = `cmdB-${Date.now()}`;
  arena.enqueue(b, 10, 0); // b 先报名
  let pushed = null;
  const p = { id: a, level: 10, arenaPoints: 0, name: 'A' };
  const r = dispatchXCommand(p, 'xapplymatch 1', {
    onArenaMatch: (player, match) => { pushed = { pid: player.id, opp: String(match.opponent.pid) }; },
  });
  assert.equal(r.handled, true);
  assert.equal(r.result.matched, true);
  assert.equal(r.result.opponent.pid, b);
  assert.deepEqual(pushed, { pid: a, opp: String(b) });
  assert.equal(arena.queued(a), null);
});

test('arena.opponentsOf：等级差 >10 的玩家不进比武列表', () => {
  const players = [
    { id: '1', name: 'me', level: 20, hp: 100, atk: 10, def: 5 },
    { id: '2', name: 'near', level: 15, hp: 100, atk: 10, def: 5 },
    { id: '3', name: 'far', level: 40, hp: 100, atk: 10, def: 5 },
  ];
  const rows = arena.opponentsOf(players, '1', 20);
  assert.deepEqual(rows.map(r => r.id), [2]);
});
