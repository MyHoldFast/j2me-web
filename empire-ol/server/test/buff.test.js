import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBuff, tickBuff, tickBuffs, groupOf, remainingRounds, effectiveRounds,
  attrForPower, buffFromPower, MAX_STACK, ANIME, BUFF_GROUP,
} from '../src/buff.js';
import { STATUS } from '../src/status.js';
import { ID, SKILL_POWER } from '../src/powers.js';

test('buff 打包：statusBit 换成 1<<n 掩码，动画按正负取 14/10', () => {
  const b = createBuff({ attrId: ID.CRIT, value: 10, statusBit: 6, rounds: 3, targetSlot: 15 });
  assert.equal(b.statusMask, STATUS.HOLD, 'statusBit 6 = 定身 = 1<<6');
  assert.equal(b.rounds, 3);
  assert.equal(b.applied, 0);
  assert.equal(b.anime, ANIME.BLESS, '正数=增益');
  const neg = createBuff({ attrId: ID.HP, value: -30, rounds: 2 });
  assert.equal(neg.anime, ANIME.HIT, '负数=减益');
});

test('round = 0：立即生效一次，不进队列、不撤销', () => {
  const u = { crit: 5, statusFlags: 0 };
  const b = createBuff({ attrId: ID.CRIT, value: 7, rounds: 0 });
  const r = tickBuff(u, b, []);
  assert.equal(r.applied, true);
  assert.equal(u.crit, 12);
  assert.equal(b.done, true);
  // 再 tick 也不再变
  tickBuff(u, b, []);
  assert.equal(u.crit, 12);
});

test('round = 3：首回合生效，第 4 次结算才取负撤销', () => {
  const u = { crit: 5, statusFlags: 0 };
  const b = createBuff({ attrId: ID.CRIT, value: 10, rounds: 3 });

  tickBuff(u, b, []);
  assert.equal(u.crit, 15, '第 1 回合生效');
  assert.equal(remainingRounds(b), 3);

  tickBuff(u, b, []);
  assert.equal(u.crit, 15, '第 2 回合保持');
  tickBuff(u, b, []);
  assert.equal(u.crit, 15, '第 3 回合保持');
  assert.equal(remainingRounds(b), 1);

  const r = tickBuff(u, b, []);
  assert.equal(r.expired, true, '第 4 次结算到期');
  assert.equal(u.crit, 5, '取负撤销回到原值');
  assert.equal(effectiveRounds(b), 3, '有效回合数就是 round');
});

test('到期时清状态位，但若场上还有同来源则保留', () => {
  const u = { hp: 100, maxHp: 100, statusFlags: 0 };
  const a = createBuff({ attrId: ID.MELEE_ATK, value: 5, statusBit: 6, rounds: 1 });
  const b = createBuff({ attrId: ID.MELEE_DEF, value: 5, statusBit: 6, rounds: 5 });
  const queue = [a, b];

  tickBuff(u, a, queue);
  tickBuff(u, b, queue);
  assert.equal(u.statusFlags & STATUS.HOLD, STATUS.HOLD, '两个 buff 都带定身');

  // a 到期：b 还在，状态不该被清
  a.applied = a.rounds;
  tickBuff(u, a, queue);
  assert.equal(u.statusFlags & STATUS.HOLD, STATUS.HOLD, '还有同源，保留');

  // b 到期：没有同源 → 清掉
  b.applied = b.rounds;
  tickBuff(u, b, queue);
  assert.equal(u.statusFlags & STATUS.HOLD, 0);
});

test('同类最多 3 层：第 4 个顶掉最早那个', () => {
  const u = { crit: 0, statusFlags: 0 };
  const queue = [];
  for (let i = 0; i < MAX_STACK; i += 1) {
    const b = createBuff({ attrId: ID.CRIT, value: 10, rounds: 5 });
    tickBuff(u, b, queue);
    queue.push(b);
  }
  assert.equal(u.crit, 30);

  const fourth = createBuff({ attrId: ID.CRIT, value: 10, rounds: 5 });
  const r = tickBuff(u, fourth, queue);
  queue.push(fourth);
  assert.equal(r.removedOldest, true);
  // 顶掉最早 +10 再加上新的 +10 → 仍是 30
  assert.equal(u.crit, 30);
  assert.equal(queue.filter(x => !x.done).length, MAX_STACK);
});

test('死亡/逃跑状态下不再施加（a.java:652）', () => {
  const dead = { crit: 0, statusFlags: STATUS.DEAD };
  const b = createBuff({ attrId: ID.CRIT, value: 10, rounds: 3 });
  tickBuff(dead, b, []);
  assert.equal(dead.crit, 0);

  const escaped = { crit: 0, statusFlags: STATUS.ESCAPE };
  tickBuff(escaped, b, []);
  assert.equal(escaped.crit, 0);
});

test('组别判定：减益组/增益组', () => {
  assert.equal(groupOf(createBuff({ statusBit: 3 })), BUFF_GROUP.NEGATIVE, '中毒=减益');
  assert.equal(groupOf(createBuff({ statusBit: 10 })), BUFF_GROUP.POSITIVE, '无敌=增益');
  assert.equal(groupOf(createBuff({ statusBit: 0 })), BUFF_GROUP.OTHER);
});

test('词条映射：暴击→属性 57，技能攻击力不产生 buff', () => {
  assert.equal(attrForPower(46), ID.CRIT);
  assert.equal(attrForPower(SKILL_POWER.SKILL_ATK), 0, '60 是公式入参');
  assert.equal(buffFromPower({ power: SKILL_POWER.SKILL_ATK, value: 20, rounds: 3 }), null);
  const b = buffFromPower({ power: 46, value: 12, rounds: 2 });
  assert.equal(b.attrId, ID.CRIT);
  assert.equal(b.value, 12);
});

test('tickBuffs：一轮跑完把 done 的移出队列', () => {
  const u = { crit: 0, statusFlags: 0 };
  const keep = createBuff({ attrId: ID.CRIT, value: 5, rounds: 5 });
  const once = createBuff({ attrId: ID.CRIT, value: 3, rounds: 0 });
  u.buffs = [keep, once];
  tickBuffs(u, u.buffs);
  assert.equal(u.crit, 8);
  assert.equal(u.buffs.length, 1);
  assert.equal(u.buffs[0], keep);
});

test('战斗接入：技能挂 3 回合暴击 buff，到期自动消失', async () => {
  const skills = await import('../src/skills.js');
  const { BattleStore } = await import('../src/battle.js');

  // 自定义技能：暴击 +10，持续 3 回合
  skills.setSkillDefs([{ id: 99, name: '凝神', power1: 46, powerValue1: 10, round: 3, useMP: 0 }]);

  const store = new BattleStore();
  const me = { id: '921', name: '甲', level: 3, str: 10, vit: 10, bag: [], worn: {}, hp: 500, maxHp: 500, speed: 200 };
  const foe = { id: '922', name: '乙', level: 3, str: 10, vit: 10, bag: [], worn: {}, hp: 500, maxHp: 500, speed: 10 };
  store.startPvp({ pid: '921', player: me, opponentPid: '922', opponent: foe });

  const s = store.get('921');
  const base = s.me.crit;
  store.round('921', { skillId: 99, rng: () => 0 });
  assert.equal(s.me.crit, base + 10, '首回合 +10');
  assert.equal(s.me.buffs.length, 1);

  // 只放一次技能，后续回合用普攻让 buff 自然走计时
  store.round('921', { skillId: 0, rng: () => 0 });
  store.round('921', { skillId: 0, rng: () => 0 });
  // 到期撤销（buff 自动出队）
  assert.equal(s.me.buffs.length, 0, '3 回合后出队');
  assert.equal(s.me.crit, base, '属性回到基准');
});
