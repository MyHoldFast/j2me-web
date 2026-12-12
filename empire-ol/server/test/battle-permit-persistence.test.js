// 战斗凭证（battle permit）持久化：进程重启不误伤合法玩家，也不让已消费的
// permit 复活（否则重启后同一张 permit 能再结算一次）。
//
// 现状：permits 是进程内 Map。重启后：
//   · 「进场已签发、还没结算」的玩家 r=33 会被判 missing（合法玩家丢奖励）；
//   · 「已消费」记录消失，严格模式虽然仍会拒绝（missing），但把已消费的
//     合法凭证恢复出来会让「重启 → 重放 r=33」重新可行。
// 这里把凭证快照到可注入 state，行为与进程内一致（30min TTL、consumed 标记）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { BattlePermitStore } from '../src/battlePermit.js';

function makeStore(state, now, { ttlMs = 1000, save = () => {} } = {}) {
  return new BattlePermitStore({ persist: true, state, save, now: () => now(), ttlMs });
}

test('重启恢复：未消费的 permit 仍可校验并结算一次', () => {
  let now = 1000;
  const state = { battlePermits: {} };
  const a = makeStore(state, () => now);
  const p = a.issue({ pid: '11', mapId: 2, groupId: 5, seed: 77 });
  assert.ok(p.id);

  // 「重启」：新实例从 state 恢复
  const b = makeStore(state, () => now);
  const v = b.verify('11', { mapId: 2, groupId: 5, seed: 77 });
  assert.equal(v.ok, true, '重启后未消费凭证仍有效');
  assert.equal(v.permit.id, p.id, 'id 不变');
  assert.equal(b.consume('11', { mapId: 2, groupId: 5, seed: 77 }).ok, true);

  // 再重启：已消费标记必须保留
  const c = makeStore(state, () => now);
  assert.equal(c.verify('11', {}).reason, 'consumed', '已消费不能复活');
});

test('过期凭证在重启时被丢弃（与进程内 #prune 一致）', () => {
  let now = 1000;
  const state = { battlePermits: {} };
  const a = makeStore(state, () => now);
  a.issue({ pid: '22', mapId: 1, groupId: 1, seed: 1 });
  now += 5000; // 超过 ttl=1000
  const b = makeStore(state, () => now);
  assert.equal(b.verify('22', {}).reason, 'missing', '过期项不恢复');
  assert.deepEqual(Object.keys(state.battlePermits), [], '新的空快照会覆盖旧数据');
});

test('签发时刷新会写快照；clear 会移除', () => {
  let now = 1000;
  const saved = [];
  const state = { battlePermits: {} };
  const a = makeStore(state, () => now, { save: () => saved.push(Object.keys(state.battlePermits)) });
  a.issue({ pid: '33', mapId: 1, groupId: 2, seed: 3 });
  assert.equal(state.battlePermits['33'].groupId, 2);
  a.issue({ pid: '33', mapId: 3, groupId: 4, seed: 3 }); // 复用未消费凭证
  assert.equal(state.battlePermits['33'].mapId, 3);
  const id = state.battlePermits['33'].id;
  a.clear('33');
  assert.equal(state.battlePermits['33'], undefined);
  assert.equal(saved.length >= 3, true, '每次写操作都落盘');
  assert.ok(id);
});

test('非持久化实例（默认）不触碰 state', () => {
  const state = { battlePermits: { keep: { id: 'x' } } };
  const s = new BattlePermitStore({ state });
  s.issue({ pid: '44', mapId: 1, groupId: 1 });
  assert.deepEqual(state.battlePermits, { keep: { id: 'x' } });
});