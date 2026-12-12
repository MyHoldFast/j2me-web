// 战斗会话/结算幂等表的持久化（进程重启后重连续战）。
//
// 背景：battles/permit/pvpPending 都是进程内 Map；重启即丢。
// 这里先持久化 BattleStore（PvE/PvP 会话 + claimSettlement 幂等键），
// 因为它是「重连回来还能继续打完」的最小闭环；permit 是 60s 一次性凭证，
// 持久化收益低且涉及安全，暂不做。
//
// 语义：
//   · BattleStore({persist:true}) 启动时从 liveops.state.battleSessions /
//     battleSettled 恢复（会话 30min、幂等键 5min TTL）；
//   · start/startPvp/round/end/claimSettlement/resetSettlement 都写快照；
//   · new BattleStore() 默认不持久化（测试隔离）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleStore } from '../src/battle.js';
import { accounts } from '../src/handlers.js';
import { world } from '../src/world.js';

const map = world.getMap(1);

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return accounts.createPlayer(`uid-${t}`, `续${t.slice(-6)}`, {}).player;
}

// 每个用例用独立 state 后端，避免与其它测试文件共享 liveops 文件造成竞态。
function freshState() {
  return { battleSessions: {}, battleSettled: {} };
}
function makeStore(state) {
  return new BattleStore({ persist: true, state, save() {} });
}

test('重启恢复：会话与回合数保留，可继续 round', () => {
  const state = freshState();
  const p = newPlayer('persist-a');
  const a = makeStore(state);
  const s = a.start({ pid: p.id, map, player: p, groupId: map.monsterGroups?.[0]?.id ?? 1 });
  assert.ok(s);
  a.round(String(p.id), { rng: () => 0.5 });
  const roundAfter = a.get(String(p.id)).round;
  assert.ok(roundAfter >= 1);

  const b = makeStore(state);
  const restored = b.get(String(p.id));
  assert.ok(restored, '新实例应恢复会话');
  assert.equal(restored.round, roundAfter, '回合数保留');
  const resp = b.round(String(p.id), { rng: () => 0.5 });
  assert.equal(resp[0], 30, '恢复后可继续出回合');
});

test('结算幂等键跨重启生效（挡住重复 r=33 发奖）', () => {
  const state = freshState();
  const p = newPlayer('persist-b');
  const a = makeStore(state);
  assert.equal(a.claimSettlement(p.id, 99), true);
  const b = makeStore(state);
  assert.equal(b.claimSettlement(p.id, 99), false, '重启后同一 bid 仍判重复');
  assert.equal(b.claimSettlement(p.id, 100), true, '不同 bid 可结算');
});

test('end() 后快照里不再有该会话', () => {
  const state = freshState();
  const p = newPlayer('persist-c');
  const a = makeStore(state);
  a.start({ pid: p.id, map, player: p, groupId: map.monsterGroups?.[0]?.id ?? 1 });
  const ended = a.end(String(p.id));
  assert.ok(ended, 'end 返回结算');
  const b = makeStore(state);
  assert.equal(b.get(String(p.id)), null, '重启后不应恢复已结束会话');
});

test('非持久化实例不写全局快照（测试隔离）', () => {
  const state = freshState();
  const p = newPlayer('persist-d');
  const np = new BattleStore(); // 默认 persist=false
  np.start({ pid: p.id, map, player: p, groupId: map.monsterGroups?.[0]?.id ?? 1 });
  assert.deepEqual(Object.keys(state.battleSessions || {}), [], '不写 battleSessions');
  const b = makeStore(state);
  assert.equal(b.get(String(p.id)), null);
});