import test from 'node:test';
import assert from 'node:assert/strict';
import { JavaRandom } from '../src/rng.js';
import { ATTACK_TYPE, ID } from '../src/powers.js';
import { replayHit, replayBattle, verifySettlement, resistOf } from '../src/clientReplay.js';

const fighter = (over = {}) => ({
  [ID.LEVEL]: 5, [ID.ARMOR]: 0, [ID.MELEE_DEF]: 0, [ID.RANGED_DEF]: 0,
  [ID.HIT]: 200, [ID.DODGE]: 0, [ID.MELEE_ATK]: 100, [ID.WPN_MIN]: 10, [ID.WPN_MAX]: 10,
  [ID.CRIT]: 0, [ID.RESILIENCE]: 0, [ID.ELEM_HIT]: 100, [ID.ELEM_RESIST]: 0,
  ...over,
});

test('抵抗公式：与客户端 case66 同结构', () => {
  const def = fighter({ [ID.ARMOR]: 20, [ID.MELEE_DEF]: 40, [ID.LEVEL]: 8 });
  const atk = fighter({ [ID.ARMOR_PEN]: 10 });
  // ((20+40-10)*150/100) / (8+12) = 75/20 = 3
  assert.equal(resistOf(def, atk), 3);
  assert.equal(resistOf(fighter({ [ID.ARMOR]: 99999, [ID.MELEE_DEF]: 99999, [ID.LEVEL]: 1 }), atk), 75);
});

test('RNG 顺序：命中失败只掷 1 次骰', () => {
  // 命中率下限 30；rng(100)=31 → 未命中
  // 直接用一个必不中的构造：闪避拉满使 hitPct=30，再固定 rng 第一次掷 31
  let call = 0;
  const rng = { absMod: n => { call += 1; assert.equal(n, 100); return 31; } };
  const out = replayHit({ attacker: fighter(), defender: fighter({ [ID.DODGE]: 999 }), rng });
  assert.equal(out.hit, false);
  assert.equal(out.rngCalls, 1);
  assert.equal(call, 1, '只掷了一次');
});

test('RNG 顺序：命中后近战掷 4 次（命中/武器/抖动/暴击）', () => {
  let calls = 0;
  const rng = { absMod: () => { calls += 1; return 0; } };
  const out = replayHit({ attacker: fighter(), defender: fighter(), rng });
  assert.equal(out.hit, true);
  assert.equal(out.rngCalls, 4, `实际 ${out.rngCalls}`);
  // 100 抵抗0 AP=110 抖动95 → (100*110*95)/10000 = 104
  assert.equal(out.damage, 104);
});

test('RNG 顺序：暴击率超 100 时多掷一次（共 5 次）', () => {
  let calls = 0;
  const rng = { absMod: () => { calls += 1; return 0; } };
  const out = replayHit({ attacker: fighter({ [ID.CRIT]: 150 }), defender: fighter(), rng });
  assert.equal(out.crit, true);
  assert.equal(out.rngCalls, 5);
  assert.equal(out.damage, Math.floor(104 * 17 / 10));
});

test('RNG 顺序：魔法分支掷 4 次（命中/穿透/抖动/暴击）', () => {
  let calls = 0;
  const rng = { absMod: () => { calls += 1; return 0; } };
  const out = replayHit({
    attacker: fighter({ [ID.MAGIC_ATK]: 200, [ID.MAGIC_PEN]: 500 }),
    defender: fighter({ [ID.MAGIC_DEF]: 50 }), rng, type: ATTACK_TYPE.MAGIC,
  });
  assert.equal(out.rngCalls, 4);
  assert.equal(out.pierced, true);
  assert.equal(out.damage, 150, '(200-50)*(50+50)/100');
});

test('replayBattle：确定性重放（同 seed 同日志 → 同 hp）', () => {
  const sides = new Map([
    [15, { hp: 500, maxHp: 500, ...Object.fromEntries(Object.entries(fighter())) }],
    [0, { hp: 500, maxHp: 500, ...Object.fromEntries(Object.entries(fighter())) }],
  ]);
  const orders = [
    { type: 51, actor: 15, target: 0 },
    { type: 53, actor: 0, target: 0 },
    { type: 51, actor: 0, target: 15 },
    { type: 51, actor: 15, target: 0 },
  ];
  const a = replayBattle({ seed: 12345, orders, sides });
  const b = replayBattle({ seed: 12345, orders, sides });
  assert.deepEqual([...a.hp.entries()], [...b.hp.entries()]);
  assert.equal(a.rngCalls > 0, true);
  assert.ok(a.hp.get(0) < 500 && a.hp.get(15) < 500, '双方都掉血');

  const c = replayBattle({ seed: 99999, orders, sides });
  assert.notDeepEqual([...c.hp.entries()], [...a.hp.entries()], '不同 seed 结果不同');
});

test('verifySettlement：ehp 与预估值对照', () => {
  assert.deepEqual(verifySettlement({ predictedHp: 40, reportedHp: 40 }), { consistent: true, delta: 0 });
  assert.equal(verifySettlement({ predictedHp: 40, reportedHp: 35, tolerance: 3 }).consistent, false);
  assert.equal(verifySettlement({ predictedHp: 40, reportedHp: 38, tolerance: 3 }).consistent, true);
  assert.equal(verifySettlement({}).reason, 'missing_hp');
});
