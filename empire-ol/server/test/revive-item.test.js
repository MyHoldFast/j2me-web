// type14 e=5：使用复活道具（ce.java:1484-1503 客户端本地不做任何事，必须服务端生效）。
//
// 证据：
//   · 客户端唯一构造：「使用复活道具」av.d(113) → `am.a((byte)92)` 找 bu.D/F==92
//     的物品（am.java:71-79），然后 `ce.b(5, 0, 槽位, pid, bu.l)`（bi.java:6520/13302）。
//     5 是 **e 字段**，命令类型固定 14（ce.java:570）。
//   · powers 92 =「战斗后复活并回复体力百分比」（powers.js:93）。
//   · 属性生效语义来自 attr.revive：hp<=0 时 hp=min(pct×maxHp/100, maxHp)，
//     并清空 status（attr.js:41-52，原版 m.java:1536-1549）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts } from '../src/handlers.js';
import * as activities from '../src/activities.js';
import * as items from '../src/items.js';

const REVIVE_ID = 99001;
const PLAIN_ID = 99002;

// 只给本测试进程注册两个物品（setCatalog 会重置为内置 + 这里给出的定义）
items.setCatalog([
  { id: REVIVE_ID, name: '复活神水', desc: '复活并回复 50% 生命', type: 29, count: 1, attr1Id: 92, attr1Val: 50 },
  { id: PLAIN_ID, name: '普通药水', desc: '不是复活道具', type: 27, count: 1, heal: 10 },
]);

function newPlayer(tag, patch = {}) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const p = accounts.createPlayer(`uid-${t}`, `复${t.slice(-6)}`, {}).player;
  Object.assign(p, patch);
  return p;
}

test('e=5 复活：hp<=0 时回满 pct%、清状态、消耗 1 个道具', () => {
  const p = newPlayer('revive', { hp: 0, maxHp: 100, mp: 0, maxMp: 50, statusFlags: 0x10, statusEffects: [{ id: 1 }] });
  items.addItem(p, REVIVE_ID, 2);
  const slot = p.bag.findIndex(r => Number(r.defId) === REVIVE_ID);
  assert.ok(slot >= 0);

  const res = activities.dispatchCommands(p, [{
    type: 14, fields: { e: 5, f: 0, g: slot, m: REVIVE_ID },
  }]);
  assert.equal(res.length, 1);
  assert.equal(res[0].ok, true, JSON.stringify(res[0]));
  assert.equal(res[0].kind, 'item_revive');
  assert.equal(p.hp, 50, '50% × maxHp');
  assert.equal(p.statusFlags, 0, '复活清空状态位');
  assert.deepEqual(p.statusEffects, []);
  assert.equal(items.findInBagByDefId(p, REVIVE_ID).count, 1, '消耗 1 个');
});

test('e=5 活着时使用无效，且不消耗道具', () => {
  const p = newPlayer('revive-alive', { hp: 80, maxHp: 100 });
  items.addItem(p, REVIVE_ID, 1);
  const slot = p.bag.findIndex(r => Number(r.defId) === REVIVE_ID);
  const res = activities.dispatchCommands(p, [{ type: 14, fields: { e: 5, g: slot, m: REVIVE_ID } }]);
  assert.equal(res[0].ok, false);
  assert.equal(res[0].reason, 'not_dead');
  assert.equal(p.hp, 80);
  assert.equal(items.findInBagByDefId(p, REVIVE_ID).count, 1);
});

test('e=5 对没有 attr 92 的普通药水不做任何事（不猜效果）', () => {
  const p = newPlayer('revive-plain', { hp: 0, maxHp: 100 });
  items.addItem(p, PLAIN_ID, 1);
  const slot = p.bag.findIndex(r => Number(r.defId) === PLAIN_ID);
  const res = activities.dispatchCommands(p, [{ type: 14, fields: { e: 5, g: slot, m: PLAIN_ID } }]);
  assert.deepEqual(res, [], '非复活道具返回 null，不产生动作');
  assert.equal(p.hp, 0);
  assert.equal(items.findInBagByDefId(p, PLAIN_ID).count, 1);
});