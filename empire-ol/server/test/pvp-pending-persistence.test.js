// 竞技场配对结果（pvpPending）持久化：重启后配对与「已提示」都不丢。
import test from 'node:test';
import assert from 'node:assert/strict';
import { PvpPendingStore, PVP_PENDING_TTL_MS } from '../src/pvpPending.js';

test('重启恢复：双方配对关系与 notified 标记保留', () => {
  let now = 1000;
  const state = { pvpPending: {} };
  const a = new PvpPendingStore({ state, save() {}, now: () => now });
  a.set('1', { opponentPid: '2', at: now });
  a.set('2', { opponentPid: '1', at: now });
  // 心跳提示后标记 notified 并落盘
  const t = a.get('1');
  t.notified = true;
  a.set('1', t);

  const b = new PvpPendingStore({ state, save() {}, now: () => now });
  assert.equal(b.get('1').opponentPid, '2');
  assert.equal(b.get('1').notified, true, '重启后不再重复推泡泡');
  assert.equal(b.get('2').opponentPid, '1');
});

test('超过 120s 的配对在恢复时被丢弃', () => {
  let now = 1000;
  const state = { pvpPending: {} };
  const a = new PvpPendingStore({ state, save() {}, now: () => now });
  a.set('3', { opponentPid: '4', at: now });
  now += PVP_PENDING_TTL_MS + 1;
  const b = new PvpPendingStore({ state, save() {}, now: () => now });
  assert.equal(b.get('3'), null);
  assert.deepEqual(state.pvpPending, {}, '陈旧项从快照清掉');
});

test('delete/clear 会同步快照', () => {
  const state = { pvpPending: {} };
  const s = new PvpPendingStore({ state, save() {} });
  s.set('5', { opponentPid: '6', at: 1 });
  assert.ok(state.pvpPending['5']);
  assert.equal(s.delete('5'), true);
  assert.equal(state.pvpPending['5'], undefined);
  s.set('7', { opponentPid: '8', at: 1 });
  s.clear();
  assert.deepEqual(state.pvpPending, {});
});

test('persist=false 不触碰 state（测试隔离）', () => {
  const state = { pvpPending: { keep: { opponentPid: 'x', at: 1 } } };
  const s = new PvpPendingStore({ persist: false, state });
  s.set('9', { opponentPid: '10', at: 1 });
  assert.deepEqual(state.pvpPending, { keep: { opponentPid: 'x', at: 1 } });
});