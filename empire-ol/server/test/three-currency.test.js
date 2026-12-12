// 三币种（12-13 收尾）。
// 证据：
//   客户端三币种 = bv 的 attr 15/16/17（bv.J/K/L，bv.java:1168-1200，增量语义）
//   服务端 → 客户端：`xalter_money1/2/3 <delta>` → ai.g.a((byte)15/16/17, n)（bi.java:19506-19525）
//   兑换命令：360/361/362 xexchangemoney1to2/1to3/2to3 <金额>（bi.java:18908-18912）
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleMap, handleMainLogin } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as econ from '../src/economy.js';
import * as push from '../src/push.js';
import * as xcommands from '../src/xcommands.js';
import { packText } from '../src/protocol.js';

const map = world.getMap(1);

function newPlayer(prefix, extra = {}) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold: 0, silver: 0, copper: 0, level: 5, ...extra });
  const pid = String(p.id);
  handleMap({ pid, map: String(map.id) });
  push.clearMoney(pid);
  return { pid, player: accounts.findPlayer(pid) };
}

test('recordMoney 任一币种不足就整体失败（不做部分扣款）', () => {
  const a = newPlayer('money-atomic', { gold: 5, silver: 0 });
  const before = econ.moneyOf(a.player);
  const r = econ.recordMoney(a.player, { gold: -3, silver: -1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'insufficient_silver');
  assert.deepEqual(econ.moneyOf(a.player), before, '失败不应改动任何币种');
});

test('兑换 1to2：扣金币、加银币，按服务端汇率', () => {
  const a = newPlayer('money-ex12', { gold: 10 });
  const r = econ.exchange(a.player, '1to2', 2);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(econ.moneyOf(a.player), { gold: 8, silver: 200, copper: 0 });
});

test('兑换 2to3 需要银币；1to3 一次到底', () => {
  const a = newPlayer('money-ex23', { gold: 1 });
  assert.equal(econ.exchange(a.player, '2to3', 1).ok, false, '没有银币不能兑');
  const b = econ.exchange(a.player, '1to3', 1);
  assert.ok(b.ok, JSON.stringify(b));
  assert.deepEqual(econ.moneyOf(a.player), { gold: 0, silver: 0, copper: 10_000 });
});

test('金币变动会推送 xalter_money1 增量（否则客户端显示不动）', () => {
  const a = newPlayer('money-push');
  econ.grantGold(a.player, 50, { reason: 'test', ref: `t:${a.pid}` });
  accounts.updatePlayer(a.pid, { gold: a.player.gold });

  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  assert.ok(buf.includes(packText('xalter_money1 50')), '打包流里应有金币增量命令');
});

test('同一周期多次变动合并成一条', () => {
  const a = newPlayer('money-merge');
  econ.grantGold(a.player, 10, { reason: 't', ref: `m:${a.pid}:1` });
  econ.grantGold(a.player, 15, { reason: 't', ref: `m:${a.pid}:2` });
  accounts.updatePlayer(a.pid, { gold: a.player.gold });
  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  assert.ok(buf.includes(packText('xalter_money1 25')), '合并后应为 25');
});

test('登录（r65）把服务端余额当增量推一遍', () => {
  const a = newPlayer('money-login', { gold: 7, silver: 8, copper: 9 });
  push.clearMoney(a.pid);
  handleMainLogin({ pid: a.pid, map: String(map.id) }, { ip: '127.0.0.1' });
  // 登录会清掉 baSynced 标记 → 下一次 r13 走 BASE（不含 bit1024），先过一次再取增量段
  handleMap({ pid: a.pid, map: String(map.id) });
  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  for (const line of ['xalter_money1 7', 'xalter_money2 8', 'xalter_money3 9']) {
    assert.ok(buf.includes(packText(line)), `缺少 ${line}`);
  }
});

test('xexchangemoney1to2 走 &cmd= 通道', () => {
  const a = newPlayer('money-cmd', { gold: 5 });
  const r = xcommands.dispatchXCommand(a.player, 'xexchangemoney1to2 3', {});
  assert.equal(r.handled, true);
  assert.equal(r.result.ok, true, JSON.stringify(r.result));
  assert.deepEqual(econ.moneyOf(a.player), { gold: 2, silver: 300, copper: 0 });
});