import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLOT, RESULT, CTYPE, MAX_ROUNDS, ROUND_TIMEOUT_MS,
  orderActions, speedOf, resultOf, isRoundTimeout, roundDeadline, sideOf, isOccupiable,
} from '../src/turn.js';
import { ID } from '../src/powers.js';

test('槽位布局：敌方 0..9（偶数），我方 10..19（奇数），玩家 15', () => {
  assert.equal(SLOT.PLAYER, 15);
  assert.equal(sideOf(0), 'enemy');
  assert.equal(sideOf(9), 'enemy');
  assert.equal(sideOf(10), 'ally');
  assert.equal(sideOf(15), 'ally');
  // 原版 a(byte) 只扫同侧奇偶槽（a.java:786）
  assert.equal(isOccupiable(0, 'enemy'), true);
  assert.equal(isOccupiable(1, 'enemy'), false, '敌方只认偶数槽');
  assert.equal(isOccupiable(15, 'ally'), true);
  assert.equal(isOccupiable(14, 'ally'), false, '我方只认奇数槽');
});

test('出手顺序：速度降序', () => {
  const list = [
    { name: 'slow', speed: 50 },
    { name: 'fast', speed: 200 },
    { name: 'mid', speed: 120 },
  ];
  assert.deepEqual(orderActions(list).map(a => a.name), ['fast', 'mid', 'slow']);
});

test('出手顺序：同速保持原顺序（稳定排序）', () => {
  const list = [
    { name: 'a', speed: 100 },
    { name: 'b', speed: 100 },
    { name: 'c', speed: 100 },
  ];
  assert.deepEqual(orderActions(list).map(a => a.name), ['a', 'b', 'c']);
});

test('出手顺序：防御动作整体提前，且防御之间保序', () => {
  const list = [
    { name: 'fast', speed: 300 },
    { name: 'def1', speed: 10, type: CTYPE.DEFEND },
    { name: 'mid', speed: 200 },
    { name: 'def2', speed: 20, type: CTYPE.DEFEND },
  ];
  // 先按速度排：fast, mid, def2, def1；再把防御提到最前（def2 速度更高，在前）
  assert.deepEqual(orderActions(list).map(a => a.name), ['def2', 'def1', 'fast', 'mid']);
});

test('出手顺序：不改原数组，非法项被丢弃', () => {
  const list = [null, { name: 'x', speed: 1 }, undefined];
  const out = orderActions(list);
  assert.equal(out.length, 1);
  assert.equal(list.length, 3);
});

test('出手速度取值：幂等 ATTR id 优先，缺省 100', () => {
  assert.equal(speedOf({ [ID.SPEED]: 155 }), 155);
  assert.equal(speedOf({ speed: 88 }), 88);
  assert.equal(speedOf({}), 100);
});

test('回合结果码严格按 GameBattle.e()', () => {
  assert.equal(resultOf({ enemyWiped: true, allyWiped: true, round: 3 }), RESULT.BOTH, '3 同归于尽');
  assert.equal(resultOf({ enemyWiped: true, round: 3 }), RESULT.WIN, '2 敌方全灭');
  assert.equal(resultOf({ allyWiped: true, round: 3 }), RESULT.LOSE, '1 我方全灭');
  assert.equal(resultOf({ round: 29 }), RESULT.CONTINUE, '未满 30 回合继续');
  assert.equal(resultOf({ round: MAX_ROUNDS }), RESULT.TIMEOUT, '满 30 回合超时');
});

test('回合超时：40 秒窗口', () => {
  assert.equal(ROUND_TIMEOUT_MS, 40000);
  const now = 1000;
  const deadline = roundDeadline(now);
  assert.equal(deadline, now + 40000);
  assert.equal(isRoundTimeout(deadline, now + 39999), false);
  assert.equal(isRoundTimeout(deadline, now + 40000), true);
  assert.equal(isRoundTimeout(0, now), false, '未设置超时不触发');
});

test('战斗接入：速度快的一方先出手', async () => {
  const { BattleStore } = await import('../src/battle.js');
  const store = new BattleStore();
  const me = { id: '911', name: '慢', level: 2, str: 10, vit: 10, bag: [], worn: {}, hp: 300, maxHp: 300, speed: 50 };
  const foe = { id: '912', name: '快', level: 2, str: 10, vit: 10, bag: [], worn: {}, hp: 300, maxHp: 300, speed: 500 };
  store.startPvp({ pid: '911', player: me, opponentPid: '912', opponent: foe });

  const resp = store.round('911', { rng: () => 0 });
  const count = resp.readInt16BE(9);
  const recs = [];
  for (let i = 0; i < count; i += 1) recs.push(resp.subarray(11 + i * 12, 23 + i * 12));
  const firstHeader = recs.find(b => b[0] === 70);
  assert.equal(firstHeader[1], 20, '先手应是对手（槽位 20，速度 500）');
});

test('速度百分比修改：算出增量后加算（m.java:1550）', async () => {
  const { applySpeedPercent } = await import('../src/turn.js');
  const u = { speed: 120, [ID.SPEED]: 120 };
  assert.equal(applySpeedPercent(u, 50), 180, '加速 50% → 120 + 60');
  assert.equal(applySpeedPercent(u, 150), 450, '再加速 150% → 180 + 270');
  assert.equal(u[ID.SPEED], 450, 'ATTR 键同步更新');
  assert.equal(applySpeedPercent(u, -50), 225, '减速 50% → 450 - 225');
});
