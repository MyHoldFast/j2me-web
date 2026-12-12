// 客户端已本地执行的变更不能再回推（否则双扣/双加）。
// 证据：
//   ce type15 e=6（商店购买）在客户端先做完整本地事务：
//     `player.a((byte)15/16/17, -价)` 扣三币 + `bN.a(bu,1)` 加物品（ce.java:1446-1471），
//     然后才把 ce 命令上报；type14 同样是「本地改完再上报」。
//   所以服务端处理这两类命令时必须静默：只落账本，不推 xalter_money* / ce type14。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as activities from '../src/activities.js';
import * as shop from '../src/shop.js';
import * as items from '../src/items.js';
import * as economy from '../src/economy.js';
import * as push from '../src/push.js';
import * as skills from '../src/skills.js';

const map = world.getMap(1);

function newPlayer(prefix, gold = 1000) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold, silver: 0, copper: 0, level: 10 });
  const pid = String(p.id);
  push.clearMoney(pid); push.clearBagAdds(pid); push.clearBag(pid); push.clearProgress(pid);
  return { pid, player: accounts.findPlayer(pid) };
}

test('type15 e=6 商店购买：服务端记账但**不回推**（客户端已本地扣）', () => {
  const a = newPlayer('silent-shop');
  const before = economy.moneyOf(a.player);
  const res = activities.dispatchCommands(a.player, [{
    type: 15, fields: { e: 6, j: 513, f: 1 },
  }], { map });
  assert.equal(res[0].ok, true, JSON.stringify(res[0]));
  const after = economy.moneyOf(a.player);
  assert.ok(after.gold < before.gold, '服务端金币必须扣');

  // 静默：没有任何回推排队
  assert.equal(push.pending(a.pid), 0, '不应有聊天/控制推送');
  assert.deepEqual(push.drainMoney(a.pid), [], '不应回推 xalter_money*');
  assert.deepEqual(push.drainBagAdds(a.pid), [], '不应回推 ce type14（客户端已本地加物品）');
});

test('HTTP/服务端发起的购买仍要回推（客户端没有本地扣）', () => {
  const a = newPlayer('noisy-shop');
  const res = shop.buy(a.player, map, { defId: 513, count: 1 });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(push.drainMoney(a.pid).length > 0, '服务端发起的扣费必须回推 xalter_money*');
  assert.ok(push.drainBagAdds(a.pid).length > 0, '服务端发起的加物品必须回推 ce type14');
});

test('type14 背包上报同样静默', () => {
  const a = newPlayer('silent-t14');
  activities.dispatchCommands(a.player, [{
    type: 14, fields: { e: 1, f: 1, g: 20, m: 513 },
  }], { map });
  assert.deepEqual(push.drainBagAdds(a.pid), []);
  assert.deepEqual(push.drainMoney(a.pid), []);
});

test('inSilence 即使抛错也会恢复（不把玩家永久静默）', () => {
  const a = newPlayer('silent-throw');
  assert.throws(() => push.inSilence(a.pid, () => { throw new Error('boom'); }));
  assert.equal(push.isSilent(a.pid), false, '异常后必须解除静默');
  economy.grantGold(a.player, 5, { reason: 't', ref: `s:${a.pid}` });
  assert.ok(push.drainMoney(a.pid).length > 0, '解除后回推应恢复');
});

test('静默是嵌套安全的（内层结束后外层仍生效）', () => {
  const a = newPlayer('silent-nest');
  push.inSilence(a.pid, () => {
    push.inSilence(a.pid, () => {});
    assert.equal(push.isSilent(a.pid), true, '内层退出后外层仍静默');
  });
  assert.equal(push.isSilent(a.pid), false);
});
test('type15 e=1 按物品 id 买 / e=2 按背包槽位卖（都静默镜像）', () => {
  const a = newPlayer('silent-buysell', 5000);
  const defId = 513;
  const beforeGold = economy.moneyOf(a.player).gold;
  const beforeCount = Number(items.findInBagByDefId(a.player, defId)?.count || 0);

  // e=1：客户端按 ai.c(id) 的 V/W/X/Y 成本本地扣费后上报（ce.java:1250-1279）
  const buy = activities.dispatchCommands(a.player, [{ type: 15, fields: { e: 1, j: defId, f: 1 } }], { map });
  assert.equal(buy[0].ok, true, JSON.stringify(buy[0]));
  assert.ok(economy.moneyOf(a.player).gold < beforeGold, '服务端要扣钱');
  assert.equal(Number(items.findInBagByDefId(a.player, defId).count), beforeCount + 1, '服务端要加物品');
  assert.deepEqual(push.drainMoney(a.pid), [], '客户端已本地扣 → 不回推');
  assert.deepEqual(push.drainBagAdds(a.pid), [], '客户端已本地加 → 不回推');

  // e=2：j 是背包槽位（ce.java:1280-1294），不是 defId
  const slot = (a.player.bag || []).findIndex(r => Number(r.defId) === defId);
  assert.ok(slot >= 0, '背包里应有可卖物品');
  const goldBeforeSell = economy.moneyOf(a.player).gold;
  const countBeforeSell = Number(a.player.bag[slot].count || 0);
  const sell = activities.dispatchCommands(a.player, [{ type: 15, fields: { e: 2, j: slot, f: 1 } }], { map });
  assert.equal(sell[0].ok, true, JSON.stringify(sell[0]));
  assert.ok(economy.moneyOf(a.player).gold > goldBeforeSell, '卖出要加钱');
  assert.equal(Number(a.player.bag[slot]?.count || 0), countBeforeSell - 1, '卖出扣物品');
  assert.deepEqual(push.drainMoney(a.pid), [], '卖出同样静默');
});

test('type15 e=1 只镜像当前地图商店真的在卖的物品（不凭空成交）', () => {
  const a = newPlayer('silent-notsold', 5000);
  const r = activities.dispatchCommands(a.player, [{ type: 15, fields: { e: 1, j: 99999, f: 1 } }], { map });
  assert.equal(r.length, 0, '不在售的 id 不做任何事');
  assert.equal(economy.moneyOf(a.player).gold, 5000);
});

test('type15 e=4 升级技能：镜像技能点/等级，且静默', () => {
  const a = newPlayer('silent-up', 1000);
  // 先学会 1 号技能，再给足技能点
  skills.learnSkill(a.player, 1);
  a.player.skillPoints = 10;
  const before = Number(a.player.skillPoints);
  const lvOf = (p, id) => Number((p.skills || []).find(s => Number(s.id) === id)?.value ?? (p.skills || []).find(s => Number(s.id) === id)?.level ?? 0);
  const lv0 = lvOf(a.player, 1);

  const r = activities.dispatchCommands(a.player, [{
    type: 15, fields: { e: 4, j: 1 },
  }], { map });
  assert.equal(r.length, 1);
  assert.equal(r[0].ok, true, JSON.stringify(r[0]));
  assert.equal(Number(a.player.skillPoints) < before, true, '扣技能点');
  const lv1 = lvOf(a.player, 1);
  assert.equal(lv1, lv0 + 1, '技能等级 +1');
  assert.deepEqual(push.drainMoney(a.pid), [], '客户端已本地扣 → 不回推');
});

test('type15 e=4 未学技能：返回 not_learned，不改数据', () => {
  const a = newPlayer('silent-up2', 1000);
  a.player.skillPoints = 10;
  const before = JSON.stringify(a.player.skills || []);
  const r = activities.dispatchCommands(a.player, [{ type: 15, fields: { e: 4, j: 99 } }], { map });
  assert.equal(r[0].ok, false);
  assert.equal(r[0].reason, 'not_found');
  assert.equal(JSON.stringify(a.player.skills || []), before);
});
