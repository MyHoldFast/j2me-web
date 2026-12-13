import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleShop, handleCommandResult, handleTaskList, handleQuestOp, handleMail, handleInventory, handlePetDetail, handleAuction, handleGem, handleRank52, handleAuctionConfirm } from '../src/handlers.js';
import { world } from '../src/world.js';
import { setDeps, requirePlayer } from '../src/middleware.js';
import * as shop from '../src/shop.js';
import * as quests from '../src/quests.js';
import * as mailbox from '../src/mail.js';
import * as social from '../src/social.js';
import * as pets from '../src/pets.js';
import * as arena from '../src/arena.js';
import * as auction from '../src/auction.js';
import * as gems from '../src/gems.js';
import * as items from '../src/items.js';
import { goldOf, findLedgerByRef } from '../src/economy.js';

const map = world.getMap(1);

function itemBag(player, defId, n) { return items.addItem(player, defId, n); }

function newPlayer(prefix, gold = 1000) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  assert.equal(acc.ok, true);
  const p = accounts.createPlayer(acc.uid, `${prefix}角色${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold, hp: 100 });
  return { un, acc, pid: String(p.id), player: playerFor(p.id, map) };
}

test('商店：购买扣金币、同 ref 幂等、出售按 50% 回收', () => {
  const { pid, player } = newPlayer('shop');
  const list = shop.listShop(map, player);
  assert.ok(list.length >= 2);
  const item = list.find(x => x.defId === 513);
  assert.ok(item, '地图 1 有红宝石');

  const owned = Number(player.bag.find(x => x.defId === 513)?.count ?? 0);
  const buy = shop.buy(player, map, { defId: 513, count: 2, ref: 'test-buy-1' });
  assert.equal(buy.ok, true);
  assert.equal(buy.total, item.price * 2);
  assert.equal(goldOf(player), 1000 - item.price * 2);
  assert.equal(player.bag.find(x => x.defId === 513).count, owned + 2);
  assert.ok(findLedgerByRef(player, 'test-buy-1'));

  const again = shop.buy(player, map, { defId: 513, count: 2, ref: 'test-buy-1' });
  assert.equal(again.duplicate, true);
  assert.equal(goldOf(player), 1000 - item.price * 2, '重放不重复扣钱');
  assert.equal(player.bag.find(x => x.defId === 513).count, owned + 2, '重放不重复给物品');

  const sell = shop.sell(player, map, { defId: 513, count: 1, ref: 'test-sell-1' });
  assert.equal(sell.ok, true);
  assert.equal(sell.total, Math.max(1, Math.floor(item.price * 0.5)));
  assert.equal(player.bag.find(x => x.defId === 513).count, owned + 1);

  const r80 = handleShop({ pid, map: '1' });
  assert.equal(r80[0], 80);
  assert.equal(r80.readInt32BE(1), 0);
});

test('r94：op=1 买 r=93 搜索到的挂单；op=2 撤回寄售（都不是卖店）', () => {
  // 证据：op=1 唯一来源 Z(s,int) @bi.java:15854 → ai.d(1, bu.ae)，
  // bu 来自 cg(45)（r=93 搜索结果，只有它给 ae 赋值，ai.java:6393）。
  const seller = newPlayer('r94-s');
  const buyer = newPlayer('r94-b');
  const defId = 513;

  // 卖家上架
  itemBag(seller.player, defId, 2);
  const sl = Buffer.alloc(19);
  sl.writeUInt16BE(1, 1); sl.writeInt32BE(120, 3); sl.writeInt32BE(0, 7);
  sl.writeInt32BE(0, 11); sl.writeInt32BE(defId, 15);
  const listed = handleAuctionConfirm({ pid: seller.pid, type: '1', sl: sl.toString('hex') });
  assert.equal(listed.readInt16BE(1), 0, '上架成功');
  const listing = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === seller.pid);
  assert.ok(listing);

  // r=93 搜索结果里的 ae 就是挂单 id（ai.java:6393），op=1 直接回传它下单
  const goldBefore = goldOf(buyer.player);
  const buy = handleCommandResult({ pid: buyer.pid, map: '1', op: '1', mid: String(listing.id) });
  assert.equal(buy[0], 94);
  assert.equal(buy.readInt16BE(1), 0);
  assert.equal(buy[7], 1, 'action=1 购买成功');
  assert.ok(goldOf(buyer.player) < goldBefore, '买家扣钱');
  assert.equal(auction.list({ status: 'open' }).some(a => a.id === listing.id), false, '挂单成交');

  // op=2：撤回自己的寄售（av.d(839)，bi.java:15735/15743）
  itemBag(seller.player, defId, 1);
  const sl2 = Buffer.alloc(19);
  sl2.writeUInt16BE(1, 1); sl2.writeInt32BE(50, 3); sl2.writeInt32BE(0, 7);
  sl2.writeInt32BE(0, 11); sl2.writeInt32BE(defId, 15);
  handleAuctionConfirm({ pid: seller.pid, type: '1', sl: sl2.toString('hex') });
  const mine = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === seller.pid);
  assert.ok(mine, '应已上架');
  const bagBefore = items.findInBagByDefId(seller.player, defId).count;
  const withdraw = handleCommandResult({ pid: seller.pid, map: '1', op: '2', mid: String(mine.id) });
  assert.equal(withdraw[7], 2, 'action=2 撤单成功');
  assert.equal(auction.list({ status: 'open' }).some(a => a.id === mine.id), false);
  assert.equal(items.findInBagByDefId(seller.player, defId).count, bagBefore + 1, '物品退回背包');
});

test('任务：接取 → 击杀进度 → 完成 → 领奖幂等', () => {
  const { pid, player } = newPlayer('quest');
  assert.equal(quests.accept(player, 1001).ok, true);
  assert.equal(quests.accept(player, 1001).reason, 'already_taken');

  assert.equal(quests.onKill(player, [5001]).length, 1);
  assert.equal(quests.stateOf(player, 1001).progress, 1);
  assert.equal(quests.claim(player, 1001).reason, 'not_complete');

  quests.onKill(player, [5002]);
  quests.onKill(player, [5101]);
  assert.equal(quests.stateOf(player, 1001).state, 'done');

  const before = goldOf(player);
  const claim = quests.claim(player, 1001);
  assert.equal(claim.ok, true);
  assert.equal(goldOf(player), before + 50);
  assert.ok(player.exp > 0);
  assert.equal(quests.claim(player, 1001).reason, 'already_claimed');

  const list = handleTaskList({ pid, type: '1', map: '1' });
  assert.equal(list[0], 107);
  assert.ok(list.readInt16BE(1) >= 1);

  // handler 层：接取另一个任务
  const op = handleQuestOp({ pid, map: '1', op: 'accept', id: '1002' });
  assert.equal(op.ok, true);
  assert.equal(quests.stateOf(player, 1002).state, 'active');
});

test('邮件：附件金币/物品领取一次，列表可按协议下发', () => {
  const { pid, player } = newPlayer('mail');
  const m = mailbox.send(player, {
    fromName: '系统', title: '补偿', body: '测试',
    gold: 100, attachments: [{ defId: 513, count: 2 }],
  });
  assert.ok(m && m.id);

  const before = goldOf(player);
  const owned = Number(player.bag.find(x => x.defId === 513)?.count ?? 0);
  const claim = mailbox.claim(player, m.id);
  assert.equal(claim.ok, true);
  assert.equal(goldOf(player), before + 100);
  assert.equal(player.bag.find(x => x.defId === 513).count, owned + 2);

  const again = mailbox.claim(player, m.id);
  assert.equal(again.alreadyClaimed, true);
  assert.equal(goldOf(player), before + 100);

  // 邮件列表走 r20 type=100（客户端 ai.x → be 列表）；r47 是比武对手列表。
  const inv = handleInventory({ pid, type: '100', map: '1' });
  assert.equal(inv[0], 20);
  assert.equal(inv.readInt16BE(1), 0);
  assert.equal(inv[3], 9, '1 封邮件 + 8 条联系人');
});

test('好友/公会/国家：最小数据模型', () => {
  const a = newPlayer('soc-a');
  const b = newPlayer('soc-b');
  assert.equal(social.addFriend(a.player, b.pid).ok, true);
  assert.deepEqual(social.listFriends(a.player), [b.pid]);
  assert.equal(social.addFriend(a.player, b.pid).duplicate, true);
  assert.equal(social.removeFriend(a.player, b.pid).ok, true);
  assert.deepEqual(social.listFriends(a.player), []);

  const gname = `兄弟会${Date.now()}`;
  const g = social.createGuild(a.player, gname);
  assert.equal(g.ok, true);
  assert.equal(social.joinGuild(b.player, g.guild.id).ok, true);
  assert.equal(social.listGuilds().some(x => x.id === g.guild.id), true);
  assert.equal(social.leaveGuild(b.player).ok, true);

  const n = social.createNation(a.player, `王国${Date.now()}`);
  assert.equal(n.ok, true);
  assert.equal(social.nationOf(a.player).name.startsWith('王国'), true);
});

test('宠物：领养/出战/喂养', () => {
  const { pid, player } = newPlayer('pet', 500);
  const adopted = pets.adopt(player, 9001, '小狼');
  assert.equal(adopted.ok, true);
  assert.equal(pets.activeOf(player).id, adopted.pet.id);

  const before = goldOf(player);
  const fed = pets.feed(player, adopted.pet.id, { gold: 20 });
  assert.equal(fed.ok, true);
  assert.equal(goldOf(player), before - 20);
  assert.ok(fed.pet.exp > 0);

  const r43 = handlePetDetail({ pid, map: '1' });
  assert.equal(r43[0], 43);
  assert.equal(r43.readInt16BE(1), 0);
});

test('竞技场：等级接近的两人可配对，配对后出队', () => {
  const a = newPlayer('arena-a');
  const b = newPlayer('arena-b');
  arena.enqueue(a.pid, 5);
  arena.enqueue(b.pid, 6);
  const match = arena.tryMatch(a.pid);
  assert.ok(match, '应配对成功');
  assert.equal(match.opponent.pid, b.pid);
  assert.equal(arena.queued(a.pid), null);
  assert.equal(arena.queued(b.pid), null);

  const rank = handleRank52({});
  assert.equal(rank[0], 52);
  assert.equal(rank.readInt16BE(1), 0);
  assert.ok(rank.readInt32BE(3) >= 1);
});

test('拍卖：上架 → 他人购买 → 5% 税；撤单退回物品', () => {
  const a = newPlayer('auc-a', 100);
  const b = newPlayer('auc-b', 1000);
  const initial = a.player.bag.filter(x => Number(x.defId) === 513).reduce((n, x) => n + Number(x.count || 0), 0);
  a.player.bag.push({ uid: 'auc_item_1', defId: 513, count: 2 });

  const sell = auction.sell(a.player, { defId: 513, count: 1, price: 100 });
  assert.equal(sell.ok, true);

  const buy = auction.buy(b.player, a.player, sell.listing.id);
  assert.equal(buy.ok, true);
  assert.equal(goldOf(b.player), 900);
  assert.equal(goldOf(a.player), 195, '卖家 100 + 售价 100 - 5% 税 = 195');
  assert.ok(b.player.bag.find(x => x.defId === 513).count >= 1);

  const sell2 = auction.sell(a.player, { defId: 513, count: 1, price: 50 });
  assert.equal(sell2.ok, true);
  const cancel = auction.cancel(a.player, sell2.listing.id);
  assert.equal(cancel.ok, true);
  const finalCount = a.player.bag.filter(x => Number(x.defId) === 513).reduce((n, x) => n + Number(x.count || 0), 0);
  assert.equal(finalCount, initial + 1, '撤单把物品退回背包');

  const r95 = handleAuction({ pid: a.pid, type: '1' });
  assert.equal(r95[0], 95);
});

test('宝石：3 颗同级合成 1 颗高一级', () => {
  const { pid, player } = newPlayer('gem');
  gems.add(player, 1, 1, 3);
  const r = gems.combine(player, { type: 1, level: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.gem.level, 2);
  assert.equal(gems.list(player).find(g => g.level === 1), undefined);

  const r96 = handleGem({ pid, map: '1' });
  assert.equal(r96[0], 96);
  assert.equal(r96.readInt16BE(1), 0);
});

test('封禁：requirePlayer 拒绝被封账号', () => {
  setDeps({ accounts });
  const { un, pid } = newPlayer('ban');
  accounts.setBanned(un, true, '测试封禁');
  const err = requirePlayer({ pid });
  assert.equal(err?.code, -115);
  accounts.setBanned(un, false);
  assert.equal(requirePlayer({ pid }), null);
});

test('r=20 type=<mailId> 返回邮件详情 cf 行（发件人/正文/附件）', () => {
  const { pid, player } = newPlayer('mail-detail');
  const m = mailbox.send(player, {
    fromName: '系统', title: '补偿', body: '这里是正文',
    gold: 100, attachments: [{ defId: 513, count: 2 }],
  });
  const buf = handleInventory({ pid, type: String(m.id), map: '1' });
  assert.equal(buf[0], 20);
  assert.equal(buf.readInt16BE(1), 0);
  assert.equal(buf[3], 1, '一份邮件详情');
  let p = 4;
  const i32 = () => { const v = buf.readInt32BE(p); p += 4; return v; };
  const i16 = () => { const v = buf.readInt16BE(p); p += 2; return v; };
  const u8 = () => buf.readUInt8(p++);
  const utf = () => { const n = buf.readUInt16BE(p); p += 2; const s = buf.subarray(p, p + n).toString('utf8'); p += n; return s; };
  const row = { a: i32(), b: i32() };
  row.c = utf(); row.e = utf(); row.f = utf();
  row.l = i32();
  for (let i = 0; i < 2; i++) i32();
  i32(); i32(); i32();
  i32();
  row.k = i16(); row.s = u8();
  p += 8 + 8;
  const hasItem = u8();
  assert.equal(row.c, '系统');
  assert.equal(row.f, '这里是正文');
  assert.equal(row.l, 100, '金币进 l（ak 的“金”）');
  assert.equal(row.k, 2, '附件数量');
  assert.equal(hasItem, 1, '有附件 bu');
  assert.ok(p <= buf.length, '附件 bu 从 p 开始');
});
