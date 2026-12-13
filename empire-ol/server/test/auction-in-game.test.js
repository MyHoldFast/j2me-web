// 游戏内寄售/拍卖闭环（12-13）：r=93 搜索 → r=92 确认（type=1 上架 / type=2 购买）。
//
// 证据：
//   r=93 请求 ai.a(int,int,String,int,int) @ ai.java:2558
//        "r=93&pid=&type=&value=&page=&psize=30&name="
//   r=93 响应 ai.a(Vector,byte[]) @ ai.java:6377
//        [u8 93][i16 status][u8 标记][u8 n] + n×(bu, i32 ae, UTF, u8 aa, i32 ab, i32 ac, i32 ad)
//        ★ 只有 status==1 客户端才打开结果框（bi.java:8188），空结果它自己提示。
//   r=92 请求 ai.a(String,byte) @ ai.java:2547
//        "r=92&pid=&sl=<19 字节 hex>&type="
//        sl 由 ai.a(byte,short,int,int,int,int) @ ai.java:1264 生成：
//          [0] i(byte) [1..2] 数量(u16) [3..6] 金 [7..10] 银 [11..14] 铜 [15..18] 物品 id
//        调用点：bi.java:2771（cg(14)="Consignment items" → type=1）
//                bi.java:2870（cg(46) 购买 → type=2）
//   r=92 响应 ai.k(byte[],StringBuffer) @ ai.java:6333
//        [u8 92][i16 status][UTF msg][u8 result][i16 n][12B×n]；status<0 → 弹框并关窗。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as auction from '../src/auction.js';
import { accounts, playerFor, handleItemDetail, handleAuctionConfirm, handleCommandResult, handleAuction } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as items from '../src/items.js';

const DEF_ID = 20001; // 金创药（内容目录里 type=27、可交易）

function makePlayer(tag, patch = {}) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const made = accounts.createPlayer(`uid-${t}`, `寄${t.slice(-6)}`, {});
  assert.equal(made.ok, true);
  Object.assign(made.player, patch);
  // 初始化初始背包（否则 playerFor 在 handler 里才发初始物品，数量断言会错位）
  playerFor(made.player.id, world.getMap(1));
  Object.assign(made.player, patch);
  return made.player;
}

/** 复刻客户端 19 字节 sl 的构造（ai.java:1264） */
function slHex({ i = 0, count = 1, gold = 0, silver = 0, copper = 0, defId }) {
  const b = Buffer.alloc(19);
  b[0] = i & 0xff;
  b.writeUInt16BE(count & 0xffff, 1);
  b.writeInt32BE(gold, 3);
  b.writeInt32BE(silver, 7);
  b.writeInt32BE(copper, 11);
  b.writeInt32BE(defId, 15);
  return b.toString('hex').toUpperCase();
}

/** 复刻 ai.b(DataInputStream) @ ai.java:2667 的读取（与 protocol.test.js 的 readBu 同构） */
function readBu(b, p) {
  p.i16(); p.i16(); p.utf(); p.utf();
  p.u8();
  const type = p.u8();
  p.u8(); p.i32(); p.u8(); p.u8(); p.i16();  // p B j A k
  if (type === 28) { p.u8(); return; }
  if (type === 29 || type === 30 || type === 31 || type === 35) {
    p.u8(); p.i16(); p.u8(); p.i16(); p.u8(); p.u8(); p.u8(); return;
  }
  const isCase3 = type === 27;
  const isCase1 = (!isCase3 && type >= 12 && type <= 25) || type === 36;
  p.u8(); p.i16(); p.u8(); p.i16();       // D/E/F/G
  if (isCase3) p.u8();
  p.i32(); p.u8(); p.u8();                 // n/o/t
  for (let k = 0; k < 6; k++) p.i16();     // u..z
  p.u8(); p.i16(); p.u8(); p.i16();        // H/I J/K
  p.u8(); p.u8(); p.u8(); p.u8(); p.i16(); // b R c d e
  // case3（type 27）到 e 就结束，直接 L/M/N/O（ai.java:2724-2755）
  if (isCase3) { p.u8(); p.i16(); p.i16(); p.u8(); return; }
  const f = p.i16(); if (f > 0) { p.u8(); p.utf(); }
  p.i16(); p.u8(); p.i16();                // ag/ah/ai
  if (isCase1) { p.u8(); p.i16(); p.i16(); p.u8(); }
  else p.i16();
}

function reader(b, start = 0) {
  let p = start;
  return {
    get pos() { return p; },
    u8() { return b.readUInt8(p++); },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    i32() { const v = b.readInt32BE(p); p += 4; return v; },
    utf() { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; },
  };
}

/** 复刻 ai.a(Vector,byte[]) @6377：r=93 */
function parseR93(buf) {
  let p = 0;
  const head = buf[p++];
  const status = buf.readInt16BE(p); p += 2;
  if (status < 0) {
    const n = buf.readUInt16BE(p); p += 2;
    const msg = buf.subarray(p, p + n).toString('utf8'); p += n;
    return { head, status, msg, rows: [], consumed: p };
  }
  const mark = buf[p++];
  const count = buf[p++];
  const pr = reader(buf, p);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const start = pr.pos;
    const defId = buf.readInt16BE(start);
    readBu(buf, pr);
    const ae = pr.i32();
    const ignored = pr.utf();
    const aa = pr.u8();
    const ab = pr.i32();
    const ac = pr.i32();
    const ad = pr.i32();
    rows.push({ defId, ae, ignored, aa, ab, ac, ad });
  }
  return { head, status, mark, rows, consumed: pr.pos };
}

/** 复刻 ai.k(byte[],StringBuffer) @6333：r=92 */
function parseR92(buf) {
  let p = 0;
  const head = buf[p++];
  const status = buf.readInt16BE(p); p += 2;
  const n = buf.readUInt16BE(p); p += 2;
  const msg = buf.subarray(p, p + n).toString('utf8'); p += n;
  if (status < 0) return { head, status, msg, result: null, consumed: p };
  const result = buf[p++];
  const cmdCount = buf.readInt16BE(p); p += 2;
  p += cmdCount * 12;
  return { head, status, msg, result, commands: cmdCount, consumed: p };
}

// ── r=93 搜索 ─────────────────────────────────────────────────────

test('r=93 我的寄售：只列自己的挂单，status=1，字节恰好消费完', () => {
  const me = makePlayer('auc-me');
  items.addItem(me, DEF_ID, 9);
  const okSell = handleAuctionConfirm({
    pid: me.id, type: '1', sl: slHex({ count: 3, gold: 111, defId: DEF_ID }),
  });
  const sold = parseR92(okSell);
  assert.equal(sold.head, 92);
  assert.equal(sold.status, 0);
  assert.equal(sold.msg, '');
  assert.equal(sold.result, 0);
  assert.equal(sold.consumed, okSell.length);

  const buf = handleItemDetail({ pid: me.id, type: '1', page: '0' });
  const got = parseR93(buf);
  assert.equal(got.head, 93);
  assert.equal(got.status, 1, 'status 必须是 1，客户端才打开结果框');
  assert.equal(got.consumed, buf.length, 'r=93 字节恰好消费完');
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0].defId, DEF_ID);
  assert.equal(got.rows[0].aa, 3, '数量回显');
  assert.equal(got.rows[0].ab, 111, '金价回显');
  const mineListing = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === String(me.id));
  assert.equal(got.rows[0].ae, Number(mineListing.id), 'ae 是真实挂单 id（r=94 会拿它当 mid）');
});

test('r=93 搜索是服务端真实数据：其他玩家的挂单在我的列表里看不到', () => {
  const me = makePlayer('auc-me2');
  const other = makePlayer('auc-other2');
  items.addItem(me, DEF_ID, 2);
  items.addItem(other, DEF_ID, 2);
  handleAuctionConfirm({ pid: me.id, type: '1', sl: slHex({ count: 1, gold: 50, defId: DEF_ID }) });
  handleAuctionConfirm({ pid: other.id, type: '1', sl: slHex({ count: 1, gold: 60, defId: DEF_ID }) });

  const mine = parseR93(handleItemDetail({ pid: me.id, type: '1', page: '0' }));
  assert.equal(mine.rows.length, 1);
  assert.equal(mine.rows[0].ab, 50);

  // type=2 名称搜索：两家都能搜到
  const search = parseR93(handleItemDetail({ pid: me.id, type: '2', name: '金创药', page: '0' }));
  assert.ok(search.rows.some(r => r.ab === 50));
  assert.ok(search.rows.some(r => r.ab === 60));
});

// ── r=92 确认：上架 + 购买闭环 ────────────────────────────────────

test('r=92 type=1 上架扣物品；type=2 是「求购单」并托管金币（不是立即买）', () => {
  const seller = makePlayer('auc-s');
  const buyer = makePlayer('auc-b', { gold: 1000 });
  items.addItem(seller, DEF_ID, 5);
  const before = items.findInBagByDefId(seller, DEF_ID).count;

  const sellResp = handleAuctionConfirm({
    pid: seller.id, type: '1', sl: slHex({ count: 2, gold: 250, defId: DEF_ID }),
  });
  assert.equal(parseR92(sellResp).status, 0);
  assert.equal(items.findInBagByDefId(seller, DEF_ID).count, before - 2, '上架扣物品');

  const listing = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === String(seller.id) && a.defId === DEF_ID);
  assert.ok(listing, '应生成挂单');
  assert.equal(listing.count, 2);
  assert.equal(listing.price, 250);

  // 「Acquisition Agent」确认 = 发布求购（bi.java:2870，type=2）
  const buyerOwnedBefore = Number(items.findInBagByDefId(buyer, DEF_ID)?.count || 0);
  const orderResp = handleAuctionConfirm({
    pid: buyer.id, type: '2', sl: slHex({ count: 2, gold: 200, defId: DEF_ID }),
  });
  assert.equal(parseR92(orderResp).status, 0, '求购应成功');
  const mineOrders = auction.listOrders({ buyerPid: buyer.id });
  assert.equal(mineOrders.length, 1);
  assert.equal(mineOrders[0].count, 2);
  assert.equal(mineOrders[0].price, 200);
  assert.equal(Number(accounts.findPlayer(buyer.id).gold), 800, '求购托管 200 金');
  assert.equal(Number(items.findInBagByDefId(buyer, DEF_ID)?.count || 0), buyerOwnedBefore, '求购不会立刻拿到物品');
});

test('买现有挂单走 r=94 op=3（mid=au.a），挂单成交、物品到手、金币转移', () => {
  const seller = makePlayer('auc-buy-s');
  const buyer = makePlayer('auc-buy-b', { gold: 1000 });
  items.addItem(seller, DEF_ID, 4);
  handleAuctionConfirm({ pid: seller.id, type: '1', sl: slHex({ count: 2, gold: 250, defId: DEF_ID }) });
  const listing = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === String(seller.id));
  assert.ok(listing);

  // 客户端：窗口 88（某物品的在售列表）确认 → ai.d(3, au.a, cnt) + &pos=（bi.java:2806）
  const ownedBefore = Number(items.findInBagByDefId(buyer, DEF_ID)?.count || 0);
  const buy = handleCommandResult({ pid: buyer.id, op: '3', mid: String(listing.id), cnt: '2', pos: '1' });
  assert.equal(buy[0], 94);
  assert.equal(buy.readInt16BE(1), 0);
  assert.equal(buy[7], 3, 'action=3 拍卖购买成功');
  assert.equal(Number(accounts.findPlayer(buyer.id).gold), 750, '扣 250 金');
  assert.equal(Number(items.findInBagByDefId(buyer, DEF_ID)?.count || 0), ownedBefore + 2);
  assert.equal(auction.list({ status: 'open' }).some(a => a.id === listing.id), false, '挂单不再 open');
});

test('r=92 三币种折算：金 + 银/100 + 铜/10000', () => {
  const seller = makePlayer('auc-c1');
  items.addItem(seller, DEF_ID, 3);
  handleAuctionConfirm({
    pid: seller.id, type: '1',
    sl: slHex({ count: 3, gold: 100, silver: 500, copper: 2000, defId: DEF_ID }),
  });
  const listing = auction.list({ status: 'open' }).find(a => String(a.sellerPid) === String(seller.id));
  assert.ok(listing);
  assert.equal(listing.price, 100 + 5 + 0, '500 银=5 金，2000 铜=0 金（不足 100 铜舍去）');
});

test('r=92 失败：背包不够 / 挂单不存在 / 格式错误都回 status<0 + UTF（客户端弹框）', () => {
  const p = makePlayer('auc-fail');
  const notEnough = handleAuctionConfirm({ pid: p.id, type: '1', sl: slHex({ count: 9, gold: 10, defId: DEF_ID }) });
  let got = parseR92(notEnough);
  assert.equal(got.head, 92);
  assert.ok(got.status < 0, 'status 必须为负');
  assert.ok(got.msg.length > 0, '必须带可读消息');
  assert.equal(got.consumed, notEnough.length, '错误包也要恰好消费完（先读 UTF 再判 status）');

  const noListing = handleAuctionConfirm({ pid: p.id, type: '2', sl: slHex({ count: 1, gold: 999999, defId: DEF_ID }) });
  got = parseR92(noListing);
  assert.ok(got.status < 0);

  const bad = handleAuctionConfirm({ pid: p.id, type: '1', sl: 'XYZ' });
  assert.ok(parseR92(bad).status < 0);
});
// ── r=95：kind 决定窗口与名字列 ───────────────────────────────────

/** 复刻 ai.G(byte[],Vector) @ ai.java:6458 */
function parseR95(buf) {
  let p = 0;
  const head = buf[p++];
  const status = buf.readInt16BE(p); p += 2;
  if (status < 0) {
    const n = buf.readUInt16BE(p); p += 2;
    const msg = buf.subarray(p, p + n).toString('utf8'); p += n;
    return { head, status, msg, kind: null, rows: [], consumed: p };
  }
  const kind = buf[p++];
  const count = buf[p++];
  const pr = reader(buf, p);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const a = pr.i32(); const h = pr.i16(); const d = pr.i16();
    const e = pr.i32(); const f = pr.i32(); const g = pr.i32();
    let c = ''; let b = '';
    if (kind === 1) c = pr.utf();
    else if (kind === 2) b = pr.utf();
    else { c = pr.utf(); b = pr.utf(); }
    rows.push({ a, h, d, e, f, g, c, b });
  }
  return { head, status, kind, rows, consumed: pr.pos };
}

test('r=95：kind 原样回传；列定义按 ao.java:136-183（h=剩余数量, d=需求, e/f/g=单价）', () => {
  const seller = makePlayer('k-s');
  const buyer = makePlayer('k-b', { gold: 5000 });
  items.addItem(seller, DEF_ID, 6);
  // 上架两笔不同价格的同物品挂单（总价 111 / 222，各 1 个）
  handleAuctionConfirm({ pid: seller.id, type: '1', sl: slHex({ count: 1, gold: 111, defId: DEF_ID }) });
  handleAuctionConfirm({ pid: seller.id, type: '1', sl: slHex({ count: 1, gold: 222, defId: DEF_ID }) });
  // 买家发求购：2 个、总价 666（单价 333）
  handleAuctionConfirm({ pid: buyer.id, type: '2', sl: slHex({ count: 2, gold: 666, defId: DEF_ID }) });

  // kind=1：我的求购（只读 c）
  const mineBuf = handleAuction({ pid: buyer.id, type: '1', page: '0' });
  const mine = parseR95(mineBuf);
  assert.equal(mine.head, 95);
  assert.equal(mine.kind, 1);
  assert.equal(mine.consumed, mineBuf.length);
  const myOrder = mine.rows.find(r => r.e === 333);
  assert.ok(myOrder, '求购单出现在 kind=1（单价=总价/数量）');
  assert.ok(myOrder.c.includes('金创药'), 'kind=1 的 col0 是物品名');
  assert.equal(myOrder.h, 2, 'h=剩余数量');
  assert.equal(myOrder.d, 2, 'd=需求数量');

  // kind=2：供货列表（只读 b = 卖家名）
  const listed = parseR95(handleAuction({ pid: buyer.id, type: '2', itemid: String(DEF_ID), page: '0' }));
  assert.equal(listed.kind, 2);
  assert.ok(listed.rows.some(r => r.e === 111));
  assert.ok(listed.rows.some(r => r.e === 222));
  assert.ok(listed.rows.every(r => r.e > 0 && r.f === 0 && r.g === 0), '单价在 e');
  const mine2 = listed.rows.filter(r => r.g === 0 && (r.e === 111 || r.e === 222));
  assert.ok(mine2.every(r => r.b === seller.name), 'kind=2 的 col0 是卖家名');
  assert.ok(listed.rows.every(r => Number.isInteger(r.a) && r.a > 0), 'a 是数字挂单 id');

  // kind=3：别人的求购单列表（标题「Demand order」，不是成交记录）
  const demand = parseR95(handleAuction({ pid: seller.id, type: '3', page: '0' }));
  assert.equal(demand.kind, 3);
  assert.ok(demand.rows.some(r => r.e === 333 && r.c.includes('金创药')), 'kind=3 列出所有 open 求购');
});

test('r=93 type=3 过滤器：value = av.e(byte[4])（部位/品质/等级段/货币）', () => {
  const seller = makePlayer('f-s');
  items.addItem(seller, DEF_ID, 2);
  handleAuctionConfirm({ pid: seller.id, type: '1', sl: slHex({ count: 1, gold: 90, defId: DEF_ID }) });

  const pack = (slot, quality, level, currency) =>
    String((slot << 24) | (quality << 16) | (level << 8) | currency);

  // 金创药 level=1、无品质字段（默认普通）
  const goldOnly = parseR93(handleItemDetail({ pid: seller.id, type: '3', value: pack(0, 0, 0, 1), page: '0' }));
  assert.equal(goldOnly.status, 2, 'type=3 → status=2 → 客户端打开 cg(45)（含购买），不是 cg(46) 撤销寄售');
  assert.ok(goldOnly.rows.some(r => r.ab === 90), '货币=黄金 能看到');

  const silver = parseR93(handleItemDetail({ pid: seller.id, type: '3', value: pack(0, 0, 0, 2), page: '0' }));
  assert.equal(silver.rows.length, 0, '货币=银币 必然为空（我们只有金币价）');

  const low = parseR93(handleItemDetail({ pid: seller.id, type: '3', value: pack(0, 0, 1, 0), page: '0' }));
  assert.ok(low.rows.some(r => r.ab === 90), '等级段 <10 命中 Lv1');

  const high = parseR93(handleItemDetail({ pid: seller.id, type: '3', value: pack(0, 0, 2, 0), page: '0' }));
  assert.equal(high.rows.length, 0, '等级段 10-20 不命中 Lv1');

  const epic = parseR93(handleItemDetail({ pid: seller.id, type: '3', value: pack(0, 4, 0, 0), page: '0' }));
  assert.equal(epic.rows.length, 0, '品质=史诗 不命中普通物品');

  // 空结果不再退静态样例（否则过滤/搜索会失真）
  const none = parseR93(handleItemDetail({ pid: seller.id, type: '2', name: '绝对不存在的物品', page: '0' }));
  assert.equal(none.status, 2, 'type=2 也是搜索结果窗 cg(45)');
  assert.equal(none.rows.length, 0);
});

test('r=94 op=4：撤销我的求购单并退还托管金币（av.d(827)）', () => {
  const buyer = makePlayer('ord-revoke', { gold: 1000 });
  const order = handleAuctionConfirm({
    pid: buyer.id, type: '2', sl: slHex({ count: 1, gold: 300, defId: DEF_ID }),
  });
  assert.equal(parseR92(order).status, 0);
  const mine = auction.listOrders({ buyerPid: buyer.id });
  assert.equal(mine.length, 1);
  assert.equal(Number(accounts.findPlayer(buyer.id).gold), 700, '求购托管 300');

  // r=95 kind=1 的 au.a 就是求购单 id
  const listed = parseR95(handleAuction({ pid: buyer.id, type: '1', page: '0' }));
  assert.ok(listed.rows.some(r => r.a === Number(mine[0].id)));

  const revoke = handleCommandResult({ pid: buyer.id, op: '4', mid: String(mine[0].id) });
  assert.equal(revoke[0], 94);
  assert.equal(revoke[7], 4, 'action=4 撤销成功');
  assert.equal(auction.listOrders({ buyerPid: buyer.id }).length, 0, '求购单已关闭');
  assert.equal(Number(accounts.findPlayer(buyer.id).gold), 1000, '托管金币退回');
});
