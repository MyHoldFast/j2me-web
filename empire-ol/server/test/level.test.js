import test from 'node:test';
import assert from 'node:assert/strict';
import { expToNext, applyExp, hasTable, maxTableLevel, expTable } from '../src/level.js';

test('经验表来自官方资料库：1..65 级', () => {
  assert.equal(hasTable(), true);
  assert.equal(maxTableLevel(), 65);
  assert.equal(expToNext(1), 160);
  assert.equal(expToNext(2), 400);
  assert.equal(expToNext(10), 5200);
  assert.equal(expToNext(20), 21712);
  assert.equal(expToNext(43), 348400, '41~43 是分段手填，曲线有跳变');
  assert.equal(expToNext(65), 11407779);
  assert.equal(Object.keys(expTable()).length, 65);
});

test('表外等级按 1.2 倍外推', () => {
  const lv66 = expToNext(66);
  assert.equal(lv66, Math.round(11407779 * 1.2));
  assert.ok(expToNext(70) > lv66);
});

test('applyExp：不足不升级，经验累加', () => {
  const r = applyExp({ level: 1, exp: 0 }, 100);
  assert.deepEqual({ level: r.level, exp: r.exp, levelUps: r.levelUps }, { level: 1, exp: 100, levelUps: 0 });
  assert.equal(r.expMax, 160);
});

test('applyExp：刚好够升级，余量结转', () => {
  const r = applyExp({ level: 1, exp: 0 }, 200);
  assert.equal(r.level, 2);
  assert.equal(r.exp, 40, '200 - 160 结转');
  assert.equal(r.expMax, 400, '2 级升 3 级需要 400');
});

test('applyExp：一次连升多级', () => {
  // 1→2 需 160，2→3 需 400，3→4 需 720，合计 1280
  const r = applyExp({ level: 1, exp: 0 }, 1280);
  assert.equal(r.level, 4);
  assert.equal(r.exp, 0);
  assert.equal(r.levelUps, 3);
});

test('applyExp：异常大经验也受 20 级上限保护', () => {
  const r = applyExp({ level: 1, exp: 0 }, 1e15);
  assert.ok(r.levelUps <= 20);
  assert.ok(r.level <= 21);
});
