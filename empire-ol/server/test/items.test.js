import test from 'node:test';
import assert from 'node:assert/strict';
import * as items from '../src/items.js';
import { maxHpOf, maxMpOf, derivedStatsOf, attributeRowsOf } from '../src/stats.js';

// 目录里注入两件装备 + 一瓶药（模拟内容表）
items.setCatalog([
  { id: 10090, name: '短剑', type: 12, level: 1 },
  { id: 20010, name: '布衣', type: 13, level: 1 },
  { id: 30001, name: '金创药', type: 27, level: 1, heal: 60 },
]);

function newPlayer(extra = {}) {
  return { id: '1', name: 'T', level: 1, str: 10, vit: 10, bag: [], worn: {}, ...extra };
}

test('加入/扣除物品：同 defId 合并 count，扣空自动移除', () => {
  const p = newPlayer();
  items.addItem(p, 10090, 2);
  items.addItem(p, 10090, 3);
  assert.equal(p.bag.length, 1);
  assert.equal(p.bag[0].count, 5);
  const uid = p.bag[0].uid;
  assert.equal(items.removeItem(p, uid, 4), true);
  assert.equal(p.bag[0].count, 1);
  assert.equal(items.removeItem(p, uid, 5), false, '数量不足不扣');
  assert.equal(items.removeItem(p, uid, 1), true);
  assert.equal(p.bag.length, 0);
});

test('穿戴/卸下：按客户端 type 判槽位，同槽自动替换', () => {
  const p = newPlayer();
  const sword = items.addItem(p, 10090, 1);
  const armor = items.addItem(p, 20010, 1);

  assert.equal(items.slotOf(items.catalogDef(10090)), 'weapon');
  assert.equal(items.slotOf(items.catalogDef(20010)), 'armor');

  const r1 = items.equip(p, sword.uid);
  assert.deepEqual({ ok: r1.ok, slot: r1.slot }, { ok: true, slot: 'weapon' });
  const r2 = items.equip(p, armor.uid);
  assert.equal(r2.slot, 'armor');
  assert.equal(Object.keys(p.worn).length, 2);

  const rows = items.equipRowsOf(p);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.slot), [0, 1], 'r=40 顺序按 SLOTS');

  const un = items.unequip(p, { uid: sword.uid });
  assert.equal(un.ok, true);
  assert.equal(p.worn.weapon, undefined);
});

test('装备加成：穿布衣后生命上限提高，卸下后回落', () => {
  const p = newPlayer();
  const base = maxHpOf(p);
  const armor = items.addItem(p, 20010, 1);
  items.equip(p, armor.uid);
  const withArmor = maxHpOf(p);
  assert.ok(withArmor > base, `穿甲后上限应上升：${base} -> ${withArmor}`);
  const bonus = items.bonusOf(p);
  assert.ok(bonus.def > 0);
  items.unequip(p, { uid: armor.uid });
  assert.equal(maxHpOf(p), base);
});

test('药品：回血 + 消耗 + 上限夹紧；非药品拒绝使用', () => {
  const p = newPlayer({ hp: 10 });
  const potion = items.addItem(p, 30001, 2);
  const maxHp = maxHpOf(p);

  const r = items.useItem(p, potion.uid, { maxHp, maxMp: maxMpOf(p) });
  assert.equal(r.ok, true);
  assert.equal(r.hp, 70);
  assert.equal(r.remaining, 1, '用掉一瓶');

  // 满血再吃不再溢出
  p.hp = maxHp;
  const r2 = items.useItem(p, potion.uid, { maxHp, maxMp: maxMpOf(p) });
  assert.equal(r2.hp, maxHp);
  assert.equal(r2.remaining, 0, '最后一瓶用完即删除');

  const sword = items.addItem(p, 10090, 1);
  const bad = items.useItem(p, sword.uid, { maxHp, maxMp: maxMpOf(p) });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'not_usable');
});

test('残血不会被当成上限（历史 bug 回归）', () => {
  const p = newPlayer({ hp: 12, maxHp: 12 });
  // maxHp 显式值低于等级基准 → 不采信，回落到基准
  assert.equal(maxHpOf(p), 100);
  assert.equal(derivedStatsOf(p).hp, 12, '当前血量保留');
});

test('属性表下发包含装备加成', () => {
  const p = newPlayer();
  const armor = items.addItem(p, 20010, 1);
  items.equip(p, armor.uid);
  const rows = attributeRowsOf(p);
  const byId = new Map(rows.map(r => [r.a, r.b]));
  assert.equal(byId.get(3), maxHpOf(p));
  assert.ok(byId.get(2) > Math.floor(10 / 3), '防御含装备加成');
});

test('老数据迁移：模板 inventory/equipment → bag/worn，且补初始药品', () => {
  const p = { id: '2', name: 'M', level: 1, str: 10, vit: 10 };
  items.ensurePlayerItems(p, {
    inventory: [{ id: 10090, count: 1 }],
    equipment: [{ id: 20010 }],
  });
  assert.ok(p.bag.length >= 2);
  assert.equal(p.worn.armor !== undefined, true);
  assert.ok(p.bag.some(r => items.kindOf(items.catalogDef(r.defId)) === items.KIND.POTION), '有初始药品');

  // 再调用一次不重复发药
  const n = p.bag.length;
  items.ensurePlayerItems(p, { inventory: [{ id: 10090 }], equipment: [] });
  assert.equal(p.bag.length, n);
});
