import test from 'node:test';
import assert from 'node:assert/strict';
import {
  percentCompound, revive, applyAttrChange, applyStatusAttr, statusNames,
} from '../src/attr.js';
import { ID } from '../src/powers.js';
import { STATUS } from '../src/status.js';

test('百分比复利：照抄 f183 的双公式（注意减益比增益弱）', () => {
  // i>0: cur*(i+100)/100
  assert.equal(percentCompound(100, 50), 150);
  // i<0: cur*100/(100-i)   —— i=-50 → cur*100/150 ≈ 0.667 倍
  assert.equal(percentCompound(100, -50), 66);
  assert.equal(percentCompound(200, -50), 133);
  assert.equal(percentCompound(100, 0), 100);
  assert.equal(percentCompound(0, 50), 0);
  // 这套写法让「增 50% 再减 50%」不能回到原点（150 → 100），原版就是这样
  assert.equal(percentCompound(percentCompound(100, 50), -50), 100);
});

test('复活 f145：按最大生命百分比回血，并清空全部状态', () => {
  const u = {
    hp: 0, maxHp: 200, mp: 0, maxMp: 50, speed: 100,
    statusFlags: STATUS.DEAD | STATUS.POISON | STATUS.HOLD,
    statusEffects: [{ bit: STATUS.POISON, rounds: 3, counting: true, power: 10 }],
  };
  assert.equal(revive(u, 30), true);
  assert.equal(u.hp, 60, '200 的 30%');
  assert.equal(u.statusFlags, 0, '原版复活后 status = 0（不是只清死亡位）');
  assert.equal(u.statusEffects.length, 0);
});

test('复活：活着时无效，百分比超过 100 按满血', () => {
  const alive = { hp: 10, maxHp: 100 };
  assert.equal(revive(alive, 50), false);
  assert.equal(alive.hp, 10);

  const dead = { hp: 0, maxHp: 100 };
  revive(dead, 200);
  assert.equal(dead.hp, 100, '夹到最大生命');
});

test('属性变更：速度/暴击/攻击/防御都是加算（m.java:1502-1552）', () => {
  const u = { hp: 100, maxHp: 100, speed: 120, crit: 5, atk: 30, def: 20 };
  applyAttrChange(u, ID.SPEED, 60);
  assert.equal(u.speed, 180);
  applyAttrChange(u, ID.CRIT, 10);
  assert.equal(u.crit, 15);
  applyAttrChange(u, ID.MELEE_ATK, 7);
  assert.equal(u.atk, 37, 'f156 三系攻击一起加');
  applyAttrChange(u, ID.MAGIC_DEF, 4);
  assert.equal(u.def, 24, 'f197 三系防御一起加');
});

test('属性变更：HP/MP 夹在 0..上限，上限变更同步夹当前值', () => {
  const u = { hp: 100, maxHp: 100, mp: 10, maxMp: 50 };
  applyAttrChange(u, ID.HP, 50);
  assert.equal(u.hp, 100, '不超过上限');
  applyAttrChange(u, ID.HP, -150);
  assert.equal(u.hp, 0, '不低于 0');
  applyAttrChange(u, ID.MAX_HP, -60);
  assert.equal(u.maxHp, 40);
  assert.equal(u.hp, 0, '上限降低后当前值同步夹紧');
  applyAttrChange(u, ID.MP, 999);
  assert.equal(u.mp, 50);
});

test('属性变更：抵抗类走百分比复利，不是加算', () => {
  const u = { rdMelee: 40, rdRange: 40 };
  applyAttrChange(u, ID.MELEE_RESIST, 50);
  assert.equal(u.rdMelee, 60, '40 × 1.5');
  applyAttrChange(u, ID.RANGED_RESIST, -50);
  assert.equal(u.rdRange, 26, '40 × 100/150 截断');
});

test('状态位变更：f177 设置 / f167 清除，旧值留存 lastStatus', () => {
  const u = { statusFlags: STATUS.HOLD };
  applyStatusAttr(u, STATUS.POISON | STATUS.BURN, true);
  assert.equal(u.statusFlags & STATUS.POISON, STATUS.POISON);
  assert.equal(u.lastStatusFlags, STATUS.HOLD);
  applyStatusAttr(u, STATUS.HOLD, false);
  assert.equal(u.statusFlags & STATUS.HOLD, 0);
  assert.equal(u.statusFlags & STATUS.POISON, STATUS.POISON, '清除只影响指定位');
  assert.ok(statusNames(u.statusFlags).includes('POISON'));
});

test('回合顺序结论：复活会清状态，所以 DoT 必须在复活之后不再结算', () => {
  const u = {
    hp: 0, maxHp: 100,
    statusFlags: STATUS.DEAD | STATUS.POISON,
    statusEffects: [{ bit: STATUS.POISON, rounds: 0, counting: false, power: 20 }],
  };
  // 先 DoT 后复活：中毒把血打到 0 后再复活，状态被清 → 下一回合不再掉血
  revive(u, 50);
  assert.equal(u.hp, 50);
  assert.equal(u.statusFlags & STATUS.POISON, 0, '复活后中毒消失');
});

test('回合收尾顺序：DoT 致死 → 复活清状态 → 结果码不判负', async () => {
  const { tickStatuses } = await import('../src/status.js');
  const { resultOf, RESULT } = await import('../src/turn.js');

  const u = {
    hp: 5, maxHp: 100,
    statusFlags: STATUS.POISON,
    statusEffects: [{ bit: STATUS.POISON, rounds: 0, counting: false, power: 30 }],
  };

  // ① DoT：5 - 30 → 0，并置死亡位
  const ev = tickStatuses(u);
  assert.equal(u.hp, 0);
  assert.ok(ev.some(e => e.kind === 'dead'));
  assert.equal(resultOf({ allyWiped: u.hp <= 0, round: 1 }), RESULT.LOSE, '没复活就是负');

  // ② 复活：hp 回到 40%，状态全清
  assert.equal(revive(u, 40), true);
  assert.equal(u.hp, 40);
  assert.equal(u.statusFlags & STATUS.POISON, 0, '复活把中毒一起清了，下回合不再掉血');

  // ③ 复活后再算结果码：活着 → 继续
  assert.equal(resultOf({ allyWiped: u.hp <= 0, round: 1 }), RESULT.CONTINUE);

  // ④ 反例：先复活再 tick，因为状态已清，不会掉血（说明顺序在此处不敏感）
  const u2 = { hp: 0, maxHp: 100, statusFlags: STATUS.POISON, statusEffects: [{ bit: STATUS.POISON, rounds: 0, counting: false, power: 30 }] };
  revive(u2, 40);
  tickStatuses(u2);
  assert.equal(u2.hp, 40, '复活清状态后 DoT 不再生效');
});
