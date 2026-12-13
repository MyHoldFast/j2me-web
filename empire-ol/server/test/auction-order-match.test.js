// 求购单 × 固定价挂单自动撮合（12-13）。
//
// 以前 placeOrder 只登记 + 托管金币，matchable:false，永远不成交。
// 现在：
//   - 上架 fixed 时，若有同物品/同数量的未成交求购单且托管足够 → 立即成交；
//   - 发布求购时，若已有满足价格的同物品/同数量 fixed 挂单 → 立即成交；
//   - 成交价 = 挂单价，求购总价的差额退回买家；
//   - 只做整单匹配（不做部分成交），买家离线也成交并落库。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as auction from '../src/auction.js';
import * as items from '../src/items.js';
import * as economy from '../src/economy.js';
import { accounts, playerFor } from '../src/handlers.js';
import { world } from '../src/world.js';
import { liveops } from '../src/liveopsStore.js';

const DEF_ID = 20001; // 金创药（可交易）

function makePlayer(tag, gold = 0) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const made = accounts.createPlayer(`uid-${t}`, `撮${t.slice(-6)}`, {});
  assert.equal(made.ok, true);
  playerFor(made.player.id, world.getMap(1));
  if (gold) economy.grantGold(made.player, gold, { reason: 'test' });
  return made.player;
}

function bagCount(player) {
  return (player.bag || []).filter(r => Number(r.defId) === DEF_ID).reduce((n, r) => n + Number(r.count || 0), 0);
}

function give(player, count = 1) {
  items.addItem(player, DEF_ID, count);
  items.syncPlayerRows(player);
}

test('先有求购单：卖家上架时自动成交，差额退回买家', () => {
  const savedAuctions = liveops.state.auctions;
  const savedOrders = liveops.state.auctionOrders;
  liveops.state.auctions = [];
  liveops.state.auctionOrders = [];
  const persisted = [];
  auction.setPlayerResolver(id => accounts.findPlayer(id));
  auction.setPlayerPersister(p => persisted.push(String(p.id)));

  const buyer = makePlayer('buyer-a', 1000);
  const seller = makePlayer('seller-a');
  give(seller, 1);
  const beforeBuyerBag = bagCount(buyer);

  const order = auction.placeOrder(buyer, { defId: DEF_ID, count: 1, price: 100 });
  assert.equal(order.ok, true);
  assert.equal(order.order.matchable, true);
  assert.equal(order.matched, null, '此时没有挂单');

  const sold = auction.sell(seller, { defId: DEF_ID, count: 1, price: 80 });
  assert.equal(sold.ok, true);
  assert.ok(sold.matched, '上架应立刻匹配求购单');
  assert.equal(sold.matched.price, 80);
  assert.equal(sold.matched.refund, 20, '求购 100 - 成交 80 = 退 20');

  assert.equal(bagCount(buyer), beforeBuyerBag + 1, '买家收到物品');
  assert.equal(economy.goldOf(buyer), 1000 - 80, '买家实际只花 80');
  assert.equal(economy.goldOf(seller), 76, '卖家净额 80 - 5% 税');
  assert.equal(liveops.state.auctionOrders[0].status, 'filled');
  assert.equal(liveops.state.auctions[0].status, 'sold');
  assert.equal(liveops.state.auctions[0].settledBy, 'order_match');
  assert.ok(persisted.includes(String(buyer.id)), '离线买家也要落库');
  assert.ok(persisted.includes(String(seller.id)), '卖家落库');

  auction.setPlayerResolver(null);
  auction.setPlayerPersister(null);
  liveops.state.auctions = savedAuctions;
  liveops.state.auctionOrders = savedOrders;
});

test('先有挂单：发布求购时自动成交', () => {
  const savedAuctions = liveops.state.auctions;
  const savedOrders = liveops.state.auctionOrders;
  liveops.state.auctions = [];
  liveops.state.auctionOrders = [];
  auction.setPlayerResolver(id => accounts.findPlayer(id));
  auction.setPlayerPersister(() => {});

  const seller = makePlayer('seller-b');
  const buyer = makePlayer('buyer-b', 500);
  give(seller, 1);
  const listing = auction.sell(seller, { defId: DEF_ID, count: 1, price: 70 });
  assert.equal(listing.ok, true);
  assert.equal(listing.matched, null);

  const before = bagCount(buyer);
  const order = auction.placeOrder(buyer, { defId: DEF_ID, count: 1, price: 90 });
  assert.equal(order.ok, true);
  assert.ok(order.matched, '发布求购应立刻匹配挂单');
  assert.equal(order.matched.price, 70);
  assert.equal(order.matched.refund, 20);
  assert.equal(bagCount(buyer), before + 1);
  assert.equal(economy.goldOf(buyer), 500 - 70);
  assert.equal(order.order.status, 'filled');

  auction.setPlayerResolver(null);
  auction.setPlayerPersister(null);
  liveops.state.auctions = savedAuctions;
  liveops.state.auctionOrders = savedOrders;
});

test('价格/数量不匹配时不成交', () => {
  const savedAuctions = liveops.state.auctions;
  const savedOrders = liveops.state.auctionOrders;
  liveops.state.auctions = [];
  liveops.state.auctionOrders = [];
  auction.setPlayerResolver(id => accounts.findPlayer(id));
  auction.setPlayerPersister(() => {});

  const buyer = makePlayer('buyer-c', 1000);
  const seller = makePlayer('seller-c');
  give(seller, 2);

  const order = auction.placeOrder(buyer, { defId: DEF_ID, count: 1, price: 50 });
  assert.equal(order.ok, true);
  const expensive = auction.sell(seller, { defId: DEF_ID, count: 1, price: 80 });
  assert.equal(expensive.matched, null, '求购价低于挂单价不成交');
  assert.equal(liveops.state.auctionOrders[0].status, 'open');
  assert.equal(liveops.state.auctions[0].status, 'open');

  const wrongCount = auction.sell(seller, { defId: DEF_ID, count: 2, price: 40 });
  assert.equal(wrongCount.matched, null, '数量不同不部分成交');

  auction.setPlayerResolver(null);
  auction.setPlayerPersister(null);
  liveops.state.auctions = savedAuctions;
  liveops.state.auctionOrders = savedOrders;
});

test('不能撮合自己的挂单', () => {
  const savedAuctions = liveops.state.auctions;
  const savedOrders = liveops.state.auctionOrders;
  liveops.state.auctions = [];
  liveops.state.auctionOrders = [];
  auction.setPlayerResolver(id => accounts.findPlayer(id));
  auction.setPlayerPersister(() => {});

  const p = makePlayer('self-d', 1000);
  give(p, 1);
  const listing = auction.sell(p, { defId: DEF_ID, count: 1, price: 80 });
  assert.equal(listing.ok, true);
  const order = auction.placeOrder(p, { defId: DEF_ID, count: 1, price: 100 });
  assert.equal(order.ok, true);
  assert.equal(order.matched, null, '自己的挂单不能撮合');
  assert.equal(liveops.state.auctionOrders[0].status, 'open');

  auction.setPlayerResolver(null);
  auction.setPlayerPersister(null);
  liveops.state.auctions = savedAuctions;
  liveops.state.auctionOrders = savedOrders;
});