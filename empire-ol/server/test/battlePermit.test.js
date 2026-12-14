import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accounts, handleHeartbeat, handleBattleEnd, issueBattlePermit,
  seedOfPlayer, playerFor,
} from '../src/handlers.js';
import { world } from '../src/world.js';
import { BattlePermitStore, battlePermits } from '../src/battlePermit.js';
import { sessions } from '../src/sessions.js';
import * as quests from '../src/quests.js';

function type50Hex(l, i, e = 0, m = 0) {
  const b = Buffer.alloc(12);
  b[0] = 50; b.writeInt32BE(l, 1); b.writeInt32BE(m, 5); b[9] = e; b.writeInt16BE(i, 10);
  const out = Buffer.alloc(12);
  b.copy(out, 0, 1, 5);
  out[4] = 50;
  b.copy(out, 5, 5, 12);
  return out.toString('hex');
}

function newPlayer(tag = 'bp') {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const p = accounts.createPlayer(`uid-${t}`, `凭证${t.slice(-8)}`, {});
  playerFor(p.player.id, world.getMap(1));
  return p.player.id;
}

function statusOf(buf) {
  return buf.readInt16BE(1);
}

test('battlePermit 存储：签发/校验/一次性/种子/组/过期', () => {
  let now = 1000;
  const store = new BattlePermitStore({ now: () => now, ttlMs: 100 });
  const p = store.issue({ pid: '9', mapId: 1, groupId: 7, seed: 42 });
  assert.ok(p.id);
  assert.equal(store.verify('9', { mapId: 1, groupId: 7, seed: 42 }).ok, true);
  assert.equal(store.verify('9', { mapId: 1, groupId: 8, seed: 42 }).reason, 'group');
  assert.equal(store.verify('9', { mapId: 1, groupId: 7, seed: 43 }).reason, 'seed');
  assert.equal(store.verify('9', { mapId: 1, groupId: 7 }).reason, 'seed', '严格模式必须带 seed');
  assert.equal(store.verify('9', { mapId: 2, groupId: 7, seed: 42 }).reason, 'map');
  assert.equal(store.consume('9', { mapId: 1, groupId: 7, seed: 42 }).ok, true);
  assert.equal(store.verify('9', { mapId: 1, groupId: 7, seed: 42 }).reason, 'consumed');
  // 过期
  now += 101;
  const p2 = store.issue({ pid: '10', mapId: 1, groupId: 1, seed: 1 });
  assert.ok(p2);
  now += 101;
  assert.equal(store.verify('10', { mapId: 1, groupId: 1, seed: 1 }).reason, 'expired');
});

test('ce type50 进场握手签发 permit；r33 凭 permit 正常结算', () => {
  const pid = newPlayer('bp-ok');
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  handleHeartbeat({ r: '12', pid, map: '1', d: type50Hex(Number(pid), 1) });
  const permit = battlePermits.get(pid);
  assert.ok(permit, '进场握手后应有 permit');
  assert.equal(permit.groupId, 1);
  assert.equal(permit.seed, seed);

  const before = accounts.findPlayer(pid);
  const beforeExp = Number(before.exp) || 0;
  const beforeGold = Number(before.gold) || 0;
  const r = handleBattleEnd({
    r: '33', pid, bs: '2', mgid: '1', seed: String(seed),
    hp: '50', mp: '10',
  });
  assert.equal(statusOf(r), 1, '有 permit 应正常回结算包');
  const after = accounts.findPlayer(pid);
  assert.ok((Number(after.exp) || 0) > beforeExp, '发经验');
  assert.ok((Number(after.gold) || 0) > beforeGold, '发金币');
  assert.equal(battlePermits.get(pid).consumed, true, 'permit 已消费');
});

test('没有进场握手 → r33 被拒，不发任何奖励', () => {
  const pid = newPlayer('bp-no');
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  const before = accounts.findPlayer(pid);
  const r = handleBattleEnd({ r: '33', pid, bs: '2', mgid: '1', seed: String(seed) });
  assert.equal(statusOf(r), -112);
  const after = accounts.findPlayer(pid);
  assert.equal(Number(after.exp) || 0, Number(before.exp) || 0);
  assert.equal(Number(after.gold) || 0, Number(before.gold) || 0);
  assert.equal((after.bag || []).length, (before.bag || []).length);
});

test('seed 与 permit 不符 → 拒绝并留下可观测记录', async () => {
  const pid = newPlayer('bp-seed');
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  handleHeartbeat({ r: '12', pid, map: '1', d: type50Hex(Number(pid), 1) });
  const before = accounts.findPlayer(pid);
  const r = handleBattleEnd({ r: '33', pid, bs: '2', mgid: '1', seed: String(seed + 1) });
  assert.equal(statusOf(r), -112);
  const after = accounts.findPlayer(pid);
  assert.equal(Number(after.exp) || 0, Number(before.exp) || 0);
  const { battleLogOf } = await import('../src/handlers.js');
  const log = battleLogOf(pid);
  assert.equal(log?.reason, 'seed');
  assert.equal(log?.seedMismatch, true);
});

test('同一 permit 的 r33 重发：空结算，不重复发奖', () => {
  const pid = newPlayer('bp-dup');
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  handleHeartbeat({ r: '12', pid, map: '1', d: type50Hex(Number(pid), 1) });
  const args = { r: '33', pid, bs: '2', mgid: '1', seed: String(seed), hp: '50', mp: '10' };
  handleBattleEnd(args);
  const once = accounts.findPlayer(pid);
  const r2 = handleBattleEnd(args);
  assert.equal(statusOf(r2), 1, '重发仍回成功包（客户端不卡）');
  const twice = accounts.findPlayer(pid);
  assert.equal(Number(twice.exp) || 0, Number(once.exp) || 0);
  assert.equal(Number(twice.gold) || 0, Number(once.gold) || 0);
});

test('第二场 PvE 重新握手 → 新 permit，不会被 pid:nosession 挡住', () => {
  const pid = newPlayer('bp-next');
  const play = () => {
    const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
    handleHeartbeat({ r: '12', pid, map: '1', d: type50Hex(Number(pid), 1) });
    return handleBattleEnd({ r: '33', pid, bs: '2', mgid: '1', seed: String(seed), hp: '50', mp: '10' });
  };
  assert.equal(statusOf(play()), 1);
  const firstExp = Number(accounts.findPlayer(pid).exp) || 0;
  assert.equal(statusOf(play()), 1, '第二场应正常结算');
  const secondExp = Number(accounts.findPlayer(pid).exp) || 0;
  assert.ok(secondExp > firstExp, '第二场也要发奖');
});

test('permit 组 id 与 r33 mgid 不符 → 拒绝', () => {
  const pid = newPlayer('bp-group');
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  handleHeartbeat({ r: '12', pid, map: '1', d: type50Hex(Number(pid), 1) });
  const r = handleBattleEnd({ r: '33', pid, bs: '2', mgid: '2', seed: String(seed) });
  assert.equal(statusOf(r), -112);
});

test('issueBattlePermit 测试助手：指定 seed 时与 r33 对齐', () => {
  const pid = newPlayer('bp-helper');
  const p = issueBattlePermit(pid, { mapId: 1, groupId: 1, seed: 4242 });
  assert.equal(p.seed, 4242);
  const r = handleBattleEnd({ r: '33', pid, bs: '1', mgid: '1', seed: '4242' });
  assert.equal(statusOf(r), 1);
});

test('非 1 号地图：r33 不带 map 时按 permit 地图结算，并推进击杀任务', () => {
  // 组内容按当前运行内容动态取（默认世界与 V2 内容的组 id/成员不同）
  const g = (world.getMap(2).monsterGroups || [])[0];
  assert.ok(g, 'map 2 至少有一组怪');
  const gid = Number(g.id);
  const ids = (g.members || []).map(m => Number(m && typeof m === 'object' ? m.id : m)).filter(Boolean);
  assert.ok(ids.length > 0);
  quests.setQuestDefs([{ id: 99001, name: '副本测试', type: 'kill', count: ids.length + 1, targetDefIds: ids }]);
  const pid = newPlayer('bp-map2');
  const acc = accounts.findPlayer(pid);
  quests.accept(acc, 99001);
  sessions.touch(pid, { mapId: 2 });
  const seed = seedOfPlayer(acc, pid);
  // 客户端在 map 2 的进场握手（ce50 i=组 id）
  handleHeartbeat({ r: '12', pid, map: '2', d: type50Hex(Number(pid), gid) });
  const permit = battlePermits.get(pid);
  assert.equal(permit?.mapId, 2, 'permit 签发在地图 2');
  assert.equal(permit?.groupId, gid);

  // r33 客户端不带 map（真机样本就是没有）
  const r = handleBattleEnd({ r: '33', pid, bs: '2', mgid: String(gid), seed: String(seed), hp: '50', mp: '10' });
  assert.equal(statusOf(r), 1, '不再因 reason=map 被拒');
  const st = quests.stateOf(accounts.findPlayer(pid), 99001);
  assert.equal(st?.progress, ids.length, '整组怪都计入击杀');
  quests.setQuestDefs([]);
});
