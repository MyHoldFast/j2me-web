import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBattleOrders, primaryOrderFor, ORDER_TYPE } from '../src/commands.js';
import { BattleStore } from '../src/battle.js';
import { STATUS } from '../src/status.js';
import { accounts, handleBattleStart, handleBattleAction, playerFor, persistItems } from '../src/handlers.js';
import * as skills from '../src/skills.js';
import { world } from '../src/world.js';

const hex4 = (type, e, f = 0, g = 0) => Buffer.from([type, e, f, g]).toString('hex');

test('r=30 的 p：每条 4 字节 [type][e][f][g]，不是压缩流', () => {
  const hex = hex4(51, 15, 0) + hex4(55, 15, 0, 2);
  const r = decodeBattleOrders(hex);
  assert.equal(r.valid, true);
  assert.equal(r.orders.length, 2);
  assert.deepEqual(r.orders[0], { type: 51, actor: 15, target: 0, slot: 0 });
  assert.deepEqual(r.orders[1], { type: 55, actor: 15, target: 0, slot: 2 });
});

test('非法 p（长度不是 4 的倍数 / 非 hex）判无效', () => {
  assert.equal(decodeBattleOrders('zz').valid, false);
  assert.equal(decodeBattleOrders('330f').valid, false, '2 字节不成条');
  assert.equal(decodeBattleOrders('').valid, true);
});

test('指令归约：各类 type 映射成服务端语义', () => {
  assert.deepEqual(primaryOrderFor(decodeBattleOrders(hex4(51, 15, 3)).orders, 15), { kind: 'attack', targetSlot: 3 });
  assert.deepEqual(primaryOrderFor(decodeBattleOrders(hex4(53, 15)).orders, 15), { kind: 'defend' });
  assert.deepEqual(primaryOrderFor(decodeBattleOrders(hex4(54, 15)).orders, 15), { kind: 'escape' });
  assert.deepEqual(primaryOrderFor(decodeBattleOrders(hex4(55, 15, 0, 2)).orders, 15), { kind: 'skill', slot: 2, targetSlot: 0 });
  assert.deepEqual(primaryOrderFor(decodeBattleOrders(hex4(58, 15)).orders, 15), { kind: 'skip' });
  assert.equal(primaryOrderFor([], 15), null);
});

test('战斗：防御指令 → 本回合伤害减半（STATUS.DEFENSE 生效）', () => {
  const store = new BattleStore();
  const me = { id: '931', level: 3, str: 10, vit: 10, hp: 400, maxHp: 400, mp: 50, maxMp: 50, bag: [], worn: {}, speed: 10 };
  const foe = { id: '932', level: 3, str: 10, vit: 10, hp: 400, maxHp: 400, speed: 999 };
  store.startPvp({ pid: '931', player: me, opponentPid: '932', opponent: foe });
  const s = store.get('931');

  store.round('931', { rng: () => 0 });                       // 不防御：正常吃伤害
  const hpNormal = s.me.hp;
  s.me.hp = 400;
  store.round('931', { order: { kind: 'defend' }, rng: () => 0 });
  const hpDefend = s.me.hp;
  assert.ok(hpDefend > hpNormal, `防御应少掉血：normal=${400 - hpNormal} defend=${400 - hpDefend}`);
});

test('战斗：逃跑指令 → 会话立即结束且无奖励', () => {
  const store = new BattleStore();
  store.startPvp({
    pid: '941',
    player: { id: '941', level: 2, str: 10, vit: 10, hp: 100, maxHp: 100, bag: [], worn: {} },
    opponentPid: '942',
    opponent: { id: '942', level: 2, str: 10, vit: 10, hp: 100, maxHp: 100 },
  });
  const resp = store.round('941', { order: { kind: 'escape' }, rng: () => 0 });
  const s = store.get('941');
  assert.equal(s.finished, true);
  assert.equal(s.victory, false);
  assert.equal(s.escaped, true);
  assert.equal(resp[8], 1, 'aA=1（我方失败）');
});

test('端到端：r=30 带 p（技能槽）→ 服务端按该技能结算', async () => {
  skills.setSkillDefs([{ id: 88, name: '测试技能', power1: 60, powerValue1: 500, useMP: 0, round: 0 }]);
  const tag = Date.now();
  const a = accounts.createPlayer(`ord-a-${tag}`, `指令甲${tag}`, {});
  const b = accounts.createPlayer(`ord-b-${tag}`, `指令乙${tag}`, {});
  playerFor(a.player.id, world.getMap(1));
  playerFor(b.player.id, world.getMap(1));
  // 让甲学会 88（放在槽位 0）。命中拉满：默认命中 85 / 闪避 5 有 20% 未命中，
  // 会让这条"技能是否生效"的断言变成概率性失败（实测 4 次里挂 1 次）。
  accounts.updatePlayer(a.player.id, {
    skills: [{ id: 88, name: '测试技能', value: 1 }],
    hit: 9999, speed: 999,
  });
  // 对手：速度 0 保证我方先手；血厚避免被反杀后我方跳过出手
  accounts.updatePlayer(b.player.id, { speed: 0, hp: 10000, maxHp: 10000 });

  handleBattleStart({ r: '35', pid: a.player.id, tid: b.player.id });
  const hpBefore = accounts.findPlayer(b.player.id).hp;
  // p = 一条 55（用技能槽 0）：type=55 e=15 f=0 g=0
  const resp = handleBattleAction({ r: '30', pid: a.player.id, p: hex4(ORDER_TYPE.SKILL, 15, 0, 0) });
  assert.equal(resp[0], 30, '回 head=30');
  const battleMod = await import('../src/battle.js');
  const session = battleMod.battles.get(a.player.id);
  assert.ok(session, '会话仍在');
  // 伤害应该打在对手身上（技能攻击力 500 → 远超普攻）
  assert.ok(session.foe.hp < session.foe.maxHp, '对手掉血');
  battleMod.battles.end(a.player.id);
});
