import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUS, MASK, STATUS_NAME, SKILL_STATUS, statusBitOf, skillStatusOf,
  isNegative, isPositive, canResist, damageModifiers, canAct, isChaotic, isSilenced,
  applyStatus, clearStatus, tickStatuses,
} from '../src/status.js';
import { resolveAttack, ATTACK_TYPE } from '../src/formulas.js';
import { ID } from '../src/powers.js';

test('状态位来自 APK：16 个位 + 组合掩码', () => {
  assert.equal(STATUS.HOLD, 64);
  assert.equal(STATUS.CONTROL_IMMUNE, 32768);
  assert.equal(MASK.CONTROL, STATUS.SILENCE | STATUS.HOLD | STATUS.CHAOS);
  // 减益组/增益组：GameCommon.a() 的两组掩码
  assert.equal(isNegative(STATUS.POISON), true);
  assert.equal(isNegative(STATUS.UP), false);
  assert.equal(isPositive(STATUS.INVINCIBLE), true);
  assert.equal(isPositive(STATUS.HOLD), false);
  assert.equal(STATUS_NAME[64], '定身');
});

test('技能状态下标 n ↔ 状态位 1<<n（GameSkillStatusType）', () => {
  assert.equal(SKILL_STATUS[3], '中毒');
  assert.equal(statusBitOf(3), 8);
  assert.equal(statusBitOf(15), 32768);
  assert.equal(statusBitOf(255), 0, '255=无');
  assert.equal(skillStatusOf(64), 6, '6=定身');
});

test('免疫控制：只挡定身/封魔/混乱，不挡中毒', () => {
  const unit = { statusFlags: STATUS.CONTROL_IMMUNE };
  assert.equal(canResist(unit, STATUS.HOLD), false);
  assert.equal(canResist(unit, STATUS.SILENCE), false);
  assert.equal(canResist(unit, STATUS.CHAOS), false);
  assert.equal(canResist(unit, STATUS.POISON), true, '中毒属于异常，不受免疫控制保护');
});

test('免伤判定：无敌挡全部，物免只挡近战/远程，魔免只挡魔法/诅咒', () => {
  const inv = { statusFlags: STATUS.INVINCIBLE };
  assert.equal(damageModifiers(inv, ATTACK_TYPE.MELEE).immune, true);
  assert.equal(damageModifiers(inv, ATTACK_TYPE.MAGIC).immune, true);

  const noPhys = { statusFlags: STATUS.NO_PHYSICAL };
  assert.equal(damageModifiers(noPhys, ATTACK_TYPE.MELEE).immune, true);
  assert.equal(damageModifiers(noPhys, ATTACK_TYPE.MAGIC).immune, false);

  const noMagic = { statusFlags: STATUS.NO_MAGIC };
  assert.equal(damageModifiers(noMagic, ATTACK_TYPE.MAGIC).immune, true);
  assert.equal(damageModifiers(noMagic, ATTACK_TYPE.RANGED).immune, false);

  const def = { statusFlags: STATUS.DEFENSE };
  assert.deepEqual(damageModifiers(def, ATTACK_TYPE.MELEE), { immune: false, halve: true });
});

test('伤害入口吃状态：无敌 → 0，防御 → 减半', () => {
  const atk = { [ID.MELEE_ATK]: 100, [ID.WPN_MIN]: 0, [ID.WPN_MAX]: 0, [ID.HIT]: 999 };
  const base = { [ID.LEVEL]: 0 };
  const plain = resolveAttack(atk, base, {}, () => 0);
  const guarded = resolveAttack(atk, { ...base, statusFlags: STATUS.DEFENSE }, {}, () => 0);
  const immune = resolveAttack(atk, { ...base, statusFlags: STATUS.INVINCIBLE }, {}, () => 0);
  assert.equal(plain.damage, 95);
  assert.equal(guarded.damage, 47, '95 >> 1');
  assert.equal(immune.damage, 0);
  assert.equal(immune.immune, true);
});

test('行动限制：定身不动、死亡不动、混乱/封魔单独判定', () => {
  assert.equal(canAct({ statusFlags: STATUS.HOLD }), false);
  assert.equal(canAct({ statusFlags: STATUS.DEAD }), false);
  assert.equal(canAct({ statusFlags: STATUS.CHAOS }), true, '混乱仍能行动，只是打错人');
  assert.equal(isChaotic({ statusFlags: STATUS.CHAOS }), true);
  assert.equal(isSilenced({ statusFlags: STATUS.SILENCE }), true);
  assert.equal(isSilenced({ statusFlags: STATUS.HOLD }), false);
});

test('施加状态：免疫挡减益、可叠回合、可清除', () => {
  const u = { hp: 100, maxHp: 100 };
  assert.equal(applyStatus(u, STATUS.POISON, { rounds: 3, power: 10 }), true);
  assert.equal(u.statusFlags & STATUS.POISON, STATUS.POISON);
  assert.equal(u.statusEffects[0].rounds, 3);

  // 再施加同状态：取较大回合
  applyStatus(u, STATUS.POISON, { rounds: 5, power: 12 });
  assert.equal(u.statusEffects.length, 1);
  assert.equal(u.statusEffects[0].rounds, 5);
  assert.equal(u.statusEffects[0].power, 12);

  clearStatus(u, STATUS.POISON);
  assert.equal(u.statusFlags & STATUS.POISON, 0);

  const immune = { hp: 100, maxHp: 100, statusFlags: STATUS.CONTROL_IMMUNE };
  assert.equal(applyStatus(immune, STATUS.HOLD, { rounds: 2 }), false);
  assert.equal(applyStatus(immune, STATUS.POISON, { rounds: 2 }), true);
});

test('回合末结算：中毒/火烧掉血、持续回血回魔、到期清除', () => {
  const u = {
    hp: 100, maxHp: 100, mp: 10, maxMp: 50,
    statusFlags: STATUS.POISON | STATUS.REGEN_HP | STATUS.REGEN_MP,
    statusEffects: [
      { bit: STATUS.POISON, rounds: 2, power: 30 },
      { bit: STATUS.REGEN_HP, rounds: 0, power: 15 },
      { bit: STATUS.REGEN_MP, rounds: 0, power: 20 },
    ],
  };
  const ev = tickStatuses(u);
  const dot = ev.find(e => e.kind === 'dot');
  assert.equal(dot.delta, -30);
  assert.equal(u.hp, 85, '100-30+15');
  assert.equal(u.mp, 30, '10+20');
  // rounds 2 → 1（未到期）
  assert.equal(ev.some(e => e.kind === 'expire' && e.bit === STATUS.POISON), false);

  const ev2 = tickStatuses(u);
  assert.equal(ev2.some(e => e.kind === 'expire' && e.bit === STATUS.POISON), true);
  assert.equal(u.statusFlags & STATUS.POISON, 0);
});

test('回合末结算：没有 power 时按上限 5% 掉血；血量归零置死亡', () => {
  const u = { hp: 40, maxHp: 100, statusFlags: STATUS.BURN, statusEffects: [{ bit: STATUS.BURN, rounds: 0, power: 0 }] };
  const ev = tickStatuses(u);
  assert.equal(ev.find(e => e.kind === 'dot').delta, -5);
  assert.equal(u.hp, 35);

  u.hp = 3;
  tickStatuses(u);
  assert.equal(u.hp, 0);
  assert.equal(u.statusFlags & STATUS.DEAD, STATUS.DEAD);
  assert.equal(tickStatuses(u).some(e => e.kind === 'dead'), false, '不会重复死亡事件');
});

test('战斗接入：定身不出手、封魔退普攻、中毒回合末掉血', async () => {
  const { BattleStore } = await import('../src/battle.js');
  const store = new BattleStore();
  const me = { id: '901', name: '甲', level: 5, str: 20, vit: 20, bag: [], worn: {}, hp: 200, maxHp: 200, mp: 50, maxMp: 50 };
  const foe = { id: '902', name: '乙', level: 1, str: 10, vit: 10, bag: [], worn: {}, hp: 60, maxHp: 60 };
  store.startPvp({ pid: '901', player: me, opponentPid: '902', opponent: foe });

  const s = store.get('901');
  applyStatus(s.me, STATUS.HOLD, { rounds: 2 });
  const resp = store.round('901', { rng: () => 0 });

  // 记录区：[i16 条数] 在 offset 9..10，之后连续 12 字节 ce
  const count = resp.readInt16BE(9);
  const recs = [];
  for (let i = 0; i < count; i += 1) recs.push(resp.subarray(11 + i * 12, 23 + i * 12));
  // 我方被定身：出现 ce70 且 hits(第 5 字节)=0 的「不动」记录
  assert.equal(recs.some(b => b[0] === 70 && b[4] === 0), true, '定身应产生 no-action 记录');
  assert.equal(s.me.statusEffects.find(e => e.bit === STATUS.HOLD).rounds, 1, '回合数递减');

  // 封魔：技能退回普攻（不会消耗蓝）
  const s2 = store.get('901');
  applyStatus(s2.me, STATUS.SILENCE, { rounds: 0 });
  const mpBefore = s2.me.mp;
  store.round('901', { skillId: 2, rng: () => 0 });
  assert.equal(s2.me.mp, mpBefore, '封魔时技能不生效，不扣蓝');

  // 中毒：回合末掉血
  const s3 = store.get('901');
  const hpBefore = s3.me.hp;
  applyStatus(s3.me, STATUS.POISON, { rounds: 0, power: 10 });
  store.round('901', { rng: () => 0 });
  assert.ok(s3.me.hp <= hpBefore - 10, `中毒应至少掉 10 点（before=${hpBefore}, after=${s3.me.hp}）`);
});
