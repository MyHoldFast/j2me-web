import test from 'node:test';
import assert from 'node:assert/strict';
import * as skills from '../src/skills.js';
import { battles, BattleStore } from '../src/battle.js';
import { derivedStatsOf, maxHpOf } from '../src/stats.js';
import * as items from '../src/items.js';
import {
  accounts, handleBattleStart, handleBattleAction, handleBattleEnd,
  handleItemOp, handleItemUse, playerFor,
} from '../src/handlers.js';

items.setCatalog([
  { id: 10090, name: '短剑', type: 12, level: 1 },
  { id: 20010, name: '布衣', type: 13, level: 1 },
  { id: 30001, name: '金创药', type: 27, level: 1, heal: 60 },
]);
skills.setSkillDefs([]);

const zeroRng = () => 0;
const maxRng = n => n - 1;

test('技能结算：走移植后的公式（命中/伤害/蓝耗）', async () => {
  const { fighterOf } = await import('../src/stats.js');
  const { ID } = await import('../src/powers.js');
  const actor = fighterOf({ id: '1', level: 5, str: 20, vit: 20, bag: [], worn: {} });
  const target = fighterOf({ id: '2', level: 5, str: 10, vit: 10, bag: [], worn: {} });
  // 固定随机源：0 表示总是「最有利」的一侧
  const zeroRng = () => 0;

  const basic = skills.resolveSkill(actor, target, { id: 1, level: 1 }, zeroRng);
  assert.equal(basic.kind, 'attack');
  assert.ok(basic.value > 0, '普攻有伤害');
  assert.equal(basic.mpCost, 0);

  const fire = skills.resolveSkill(actor, target, { id: 2, level: 1 }, zeroRng);
  assert.ok(fire.value > basic.value, '烈火斩（技能攻击力 26）比基础剑术（12）高');
  assert.equal(fire.mpCost, 12);

  // 命中率下限：把闪避拉到极高也只会压到 30
  const dodgy = fighterOf({ id: '3', level: 1, dodge: 999, bag: [], worn: {} });
  const { hitChance } = await import('../src/formulas.js');
  assert.equal(hitChance(actor, dodgy, 0), 30);

  // 必中情形下暴击判定：暴击 100 时 rng(100)=0 必暴
  const critActor = { ...actor, [ID.CRIT]: 100 };
  const crit = skills.resolveSkill(critActor, target, { id: 1, level: 1 }, zeroRng);
  assert.equal(crit.crit, true);
});

test('PvP 会话：双方槽位与服务端权威血量', () => {
  const a = { id: '901', name: 'A', level: 3, str: 12, vit: 12, bag: [], worn: {} };
  const b = { id: '902', name: 'B', level: 5, str: 20, vit: 20, bag: [], worn: {} };
  const store = new BattleStore();
  const s = store.startPvp({ pid: '901', player: a, opponentPid: '902', opponent: b });
  assert.equal(s.kind, 'pvp');
  assert.equal(s.me.slot, 15);
  assert.equal(s.foe.slot, 20, 'ab.a 以 >=20 判敌方');
  assert.equal(s.me.maxHp, maxHpOf(a));
  assert.ok(s.foe.maxHp > s.me.maxHp, '高等级对手血更多');
});

test('PvP 回合：脚本记录合法，打到分出胜负后 aA=2', () => {
  const a = { id: '911', name: 'A', level: 9, str: 40, vit: 20, bag: [], worn: {} };
  const b = { id: '912', name: 'B', level: 1, str: 10, vit: 5, bag: [], worn: {} };
  const store = new BattleStore();
  store.startPvp({ pid: '911', player: a, opponentPid: '912', opponent: b });

  let resp = null;
  let guard = 0;
  do {
    resp = store.round('911', { rng: zeroRng });
    guard += 1;
  } while (resp && guard < 20 && !store.get('911')?.finished);

  const s = store.get('911');
  assert.equal(s.finished, true, '20 回合内必须结束');
  assert.equal(s.victory, true);
  // 结算包布局：[30][u8 round][i32 bid][i16 seconds][u8 aA][i16 n]…
  const aA = resp[8];
  assert.equal(aA, 2, `结果码应为胜(2)，实际 ${aA}`);

  const info = store.end('911');
  assert.equal(info.kind, 'pvp');
  assert.ok(info.exp > 0);
  assert.equal(info.me.hp > 0, true);
  assert.equal(info.foe.pid, '912');
});

test('r=35 带真实角色 id → 起 PvP 会话并回 head=35', () => {
  const tag = String(Date.now());
  const a = accounts.createPlayer(`pvp-a-${tag}`, `PK甲${tag}`);
  const b = accounts.createPlayer(`pvp-b-${tag}`, `PK乙${tag}`);
  assert.equal(a.ok && b.ok, true);

  const resp = handleBattleStart({ r: '35', pid: a.player.id, tid: b.player.id });
  // 布局：[35][i16 status][i32 battleId][u8 mode]…
  assert.equal(resp[0], 35, '响应头必须是 35');
  assert.equal(resp[7], 2, 'mode=2 表示人对人');
  const s = battles.get(a.player.id);
  assert.ok(s, '会话已建立');
  assert.equal(s.kind, 'pvp');
  assert.equal(s.opponentPid, String(b.player.id));
  battles.end(a.player.id);
});

test('r=30 回合推进 + r=33 结算：双方落库，血量不为 0', () => {
  const tag = String(Date.now());
  const a = accounts.createPlayer(`pvp2-a-${tag}`, `结算甲${tag}`);
  const b = accounts.createPlayer(`pvp2-b-${tag}`, `结算乙${tag}`);
  handleBattleStart({ r: '35', pid: a.player.id, tid: b.player.id });

  for (let i = 0; i < 40 && battles.get(a.player.id) && !battles.get(a.player.id).finished; i++) {
    handleBattleAction({ r: '30', pid: a.player.id });
  }
  const before = accounts.findPlayer(a.player.id);
  handleBattleEnd({ r: '33', pid: a.player.id, bs: '2' });

  const afterA = accounts.findPlayer(a.player.id);
  const afterB = accounts.findPlayer(b.player.id);
  assert.ok(afterA.hp >= 1, '甲方血量最低留 1');
  assert.ok(afterA.hp <= maxHpOf(afterA));
  assert.ok(afterB.hp >= 1, '乙方也要落库');
  assert.ok((Number(afterA.exp) || 0) >= (Number(before.exp) || 0));
});

test('r=22 穿装备：worn 生效，背包行标记 worn', () => {
  const tag = String(Date.now());
  const p = accounts.createPlayer(`eq-${tag}`, `穿装${tag}`, {});
  const acc = playerFor(p.player.id, { inventory: [{ id: 10090, count: 1 }], equipment: [] });
  const beforeHp = maxHpOf(acc);

  const resp = handleItemOp({ r: '22', pid: p.player.id, op: '1', id: '10090' });
  assert.equal(resp[0], 22);
  const after = accounts.findPlayer(p.player.id);
  assert.equal(after.worn.weapon !== undefined, true, '武器已穿戴');

  // 卸下
  handleItemOp({ r: '22', pid: p.player.id, op: '2', id: '10090' });
  const after2 = accounts.findPlayer(p.player.id);
  assert.equal(after2.worn.weapon, undefined);
  assert.equal(maxHpOf(after2), beforeHp);
});

test('r=81 用药品：回血并扣数量', () => {
  const tag = String(Date.now());
  const p = accounts.createPlayer(`pot-${tag}`, `吃药${tag}`, {});
  const acc = playerFor(p.player.id, { inventory: [{ id: 30001, count: 2 }], equipment: [] });
  acc.hp = 5;
  items.syncPlayerRows(acc);
  accounts.updatePlayer(acc.id, { bag: acc.bag, worn: acc.worn, inventory: acc.inventory, hp: 5 });

  const resp = handleItemUse({ r: '81', pid: p.player.id, item: '30001' });
  assert.equal(resp[0], 81);
  const after = accounts.findPlayer(p.player.id);
  assert.ok(after.hp > 5, '回血生效');
  const row = after.bag.find(x => Number(x.defId) === 30001);
  assert.equal(row.count, 1, '消耗一瓶');
});

test('r=33 残血持久化：上报 30 血不会被写成上限', () => {
  const tag = String(Date.now());
  const p = accounts.createPlayer(`hp-${tag}`, `残血${tag}`, {});
  playerFor(p.player.id, { inventory: [], equipment: [] });
  handleBattleEnd({ r: '33', pid: p.player.id, bs: '1', hp: '30', mp: '10' });
  const after = accounts.findPlayer(p.player.id);
  assert.equal(after.hp, 30);
  assert.equal(after.mp, 10);
  assert.equal(maxHpOf(after), 100, '上限仍按等级算');
});
