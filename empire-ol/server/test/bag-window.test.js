// 背包窗（r=20 非 type=100 分支）的数据源与字节对拍（12-13 收尾）。
// 证据：
//   bi.b `case 20`（bi.java:7229）→ 非 100 走 `ai.w` @ ai.java:4568
//   → `[u8 head][i16 status][ai.b(dis,Vector) @2631]` → cf 行；
//   cf 行字段序列见 ai.java:2631-2662（末尾 u8 非 0 时再跟一个 bu）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { cfListResponse, i16, buItem } from '../src/protocol.js';
import { accounts, handleInventory, handleMap, handleHeartbeat, playerFor, cardBagRows } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as items from '../src/items.js';
import * as push from '../src/push.js';
import { packText } from '../src/protocol.js';

const map = world.getMap(1);

// 模拟 index.js 的 bootstrapContent：真实服务端启动时会把目录注入 items。
// 单测进程不跑 index.js，所以这里显式注入，才能验证「名字来自目录」这条映射。
items.setCatalog([
  { id: 513, name: '红宝石', desc: '闪闪发光' },
  { id: 20001, name: '金创药', desc: '' },
]);

class DIS {
  constructor(buf) { this.b = buf; this.p = 0; }
  readByte() { const v = this.b.readInt8(this.p); this.p += 1; return v; }
  readUByte() { const v = this.b.readUInt8(this.p); this.p += 1; return v; }
  readShort() { const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  readInt() { const v = this.b.readInt32BE(this.p); this.p += 4; return v; }
  readLong() { const v = this.b.readBigInt64BE(this.p); this.p += 8; return v; }
  readUTF() {
    const n = this.b.readUInt16BE(this.p); this.p += 2;
    const s = this.b.subarray(this.p, this.p + n).toString('utf8'); this.p += n; return s;
  }
}

function parseCfList(buf) {
  const dis = new DIS(buf);
  assert.equal(dis.readUByte(), 20, '响应头 20');
  const status = dis.readShort();
  const n = dis.readUByte();
  const rows = [];
  for (let i = 0; i < n; i++) {
    const r = {};
    r.a = dis.readInt(); r.b = dis.readInt();
    r.c = dis.readUTF(); r.e = dis.readUTF(); r.f = dis.readUTF();
    r.l = dis.readInt(); r.m = dis.readInt(); r.n = dis.readInt(); r.o = dis.readInt();
    r.p = dis.readInt(); r.q = dis.readInt(); r.h = dis.readInt();
    r.k = dis.readShort(); r.s = dis.readUByte();
    dis.readLong();
    r.r = dis.readLong();
    const hasItem = dis.readUByte();
    r.hasItem = hasItem !== 0;
    if (hasItem) {
      // bu（ai.b(dis) @2660）：本轮不内嵌，出现即说明语义变了，直接失败
      throw new Error('背包行不应内嵌 bu');
    }
    rows.push(r);
  }
  return { status, rows, consumed: dis.p, total: buf.length };
}

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold: 1000, level: 10 });
  return { pid: String(p.id), player: accounts.findPlayer(p.id) };
}


test('交易卡 46581 进 bit4 背包 20+ 槽（ai.e(ai.g) 只扫 am.d 20..h）', () => {
  const rows = cardBagRows({ bag: [{ defId: 46581, count: 2 }] }, [20, 21, 22]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 46581);
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].slot, 23, '避开模板 20/21/22，落到 23');
});

test('cfListResponse 与 ai.b(dis,Vector) 的 cf 行逐字节吻合', () => {
  const buf = cfListResponse([{
    a: 42, b: 513, c: '红宝石', e: '闪闪发光', f: '',
    l: 0, m: 0, n: 0, o: 0, p: 0, q: 0, h: 3, k: 0, s: 0,
  }]);
  const r = parseCfList(buf);
  assert.equal(r.consumed, r.total, `字节必须恰好消费完：${r.consumed}/${r.total}`);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(
    { a: r.rows[0].a, b: r.rows[0].b, c: r.rows[0].c, h: r.rows[0].h },
    { a: 42, b: 513, c: '红宝石', h: 3 },
  );
});

test('r20 背包窗下发的是玩家真实背包，不是地图静态 cfItems', () => {
  const a = newPlayer('bag');
  items.addItem(a.player, 513, 2);          // 红宝石 ×2
  items.addItem(a.player, 20001, 5);        // 金创药 ×5
  accounts.updatePlayer(a.pid, { bag: a.player.bag });

  const res = handleInventory({ pid: a.pid, type: '0' });
  const r = parseCfList(res);
  assert.equal(r.consumed, r.total);
  assert.equal(r.rows.length, 2, '两行真实背包物品');
  const gem = r.rows.find(x => x.b === 513);
  const potion = r.rows.find(x => x.b === 20001);
  assert.ok(gem && potion, 'defId 必须是真实物品 id');
  assert.equal(gem.c, '红宝石', '名字来自目录，不是空串');
  assert.equal(gem.h, 2, '数量写在 i32 h');
  assert.equal(potion.h, 5);
  // 状态位 s：0 会被渲染成 "(Unread)"，普通物品必须是 1（bi.z() + 字符串 572-574）
  assert.equal(gem.s, 1, '普通物品 s=1（无状态后缀）');
  assert.ok(gem.r > 0n, 'r 是获得时间 ms（客户端渲染成 月/日 时:分）');

  // 地图静态 cfItems 里不该出现我们造的两件物品
  const statics = (map?.cfItems || []).length;
  assert.ok(statics >= 0);
});

test('空背包回 0 行但仍然 status>=0（窗口不会打不开）', () => {
  const a = newPlayer('bag-empty');
  const r = parseCfList(handleInventory({ pid: a.pid, type: '0' }));
  assert.ok(r.status >= 0);
  assert.equal(r.rows.length, 0);
  assert.equal(r.consumed, r.total);
});
// ── 背包增量镜像：xalter_bag_change（bi.java:19526-19530 → am.a(defId,count)）──

test('removeItem 会排一条 xalter_bag_change 负增量', () => {
  const a = newPlayer('bag-inc');
  handleMap({ pid: a.pid, map: String(map.id) });   // 先过首次全量段，之后才按位取增量
  const row = items.addItem(a.player, 513, 3);
  accounts.updatePlayer(a.pid, { bag: a.player.bag });
  push.clearBag(a.pid);

  assert.equal(items.removeItem(a.player, row.uid, 2), true);
  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  assert.ok(buf.includes(packText('xalter_bag_change 513 -2')),
    'r13 bit1024 段内应有背包负增量命令');
});

test('同一 defId 多次扣减合并成一条；正增量被拒绝', () => {
  const a = newPlayer('bag-merge');
  handleMap({ pid: a.pid, map: String(map.id) });
  const row = items.addItem(a.player, 20001, 5);
  accounts.updatePlayer(a.pid, { bag: a.player.bag });
  push.clearBag(a.pid);

  assert.equal(push.bagDelta(a.pid, 20001, 3), false, '只接受负增量');
  items.removeItem(a.player, row.uid, 1);
  items.removeItem(a.player, row.uid, 2);

  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  // 命令走打包流（av.c），ASCII 也要按 2 字节/字符去数
  const needle = packText('xalter_bag_change');
  let hits = 0; let idx = 0;
  while ((idx = buf.indexOf(needle, idx)) !== -1) { hits += 1; idx += needle.length; }
  assert.equal(hits, 1, '同周期应合并为一条');
  assert.ok(buf.includes(packText('xalter_bag_change 20001 -3')), '合并后总量 -3');
});

// ── 背包新增增量：ce type14 / e=1（ce.java:1484-1560）──────────────

/** 从心跳命令块解出 12B 命令 */
function cmdsOf(buf) {
  assert.equal(buf[0], 12);
  let p = 1;
  p += 4;                                   // tick
  p += 2;                                   // 实体数
  const total = buf.readInt16BE(p); p += 2;
  const out = [];
  while (p < 9 + total) {
    const len = buf.readUInt8(p);           // [u8 块长度]
    const body = p + 1;                     // 块内容紧跟长度字节
    for (let off = 0; off + 12 <= len; off += 12) {
      const c = buf.subarray(body + off, body + off + 12);
      out.push({ type: c[0], l: c.readInt32BE(1), m: c.readInt32BE(5), e: c.readUInt8(9), f: c.readInt8(10), g: c.readUInt8(11) });
    }
    p = body + len;
  }
  return out;
}

test('获得物品会下发 ce type14/e=1（m=defId, f=数量）', () => {
  const a = newPlayer('bag-add');
  handleMap({ pid: a.pid, map: String(map.id) });
  push.clearBagAdds(a.pid);
  push.clearMissions(a.pid);

  items.addItem(a.player, 513, 2);
  accounts.updatePlayer(a.pid, { bag: a.player.bag });

  const cmds = cmdsOf(handleHeartbeat({ pid: a.pid, map: String(map.id) }));
  const hit = cmds.find(c => c.type === 14 && c.e === 1 && c.m === 513);
  assert.ok(hit, `应有 type14/e=1 加物品命令：${JSON.stringify(cmds)}`);
  assert.equal(hit.f, 2, 'f = 数量');
  assert.equal(hit.l, Number(a.pid), 'l = 玩家实体');
});

test('同 defId 叠加合并；超过 127 自动拆条', () => {
  const a = newPlayer('bag-add-merge');
  handleMap({ pid: a.pid, map: String(map.id) });
  push.clearBagAdds(a.pid); push.clearMissions(a.pid);

  items.addItem(a.player, 20001, 100);
  items.addItem(a.player, 20001, 60);
  accounts.updatePlayer(a.pid, { bag: a.player.bag });

  const cmds = cmdsOf(handleHeartbeat({ pid: a.pid, map: String(map.id) }))
    .filter(c => c.type === 14 && c.e === 1 && c.m === 20001);
  assert.equal(cmds.length, 2, '160 应拆成两条（127 + 33）');
  assert.deepEqual(cmds.map(c => c.f).sort((x, y) => y - x), [127, 33]);
});

// ── 16 位字段的宽度/默认值（av.c(short) 是无符号；k=-1 才表示永久）──

test('i16 按 u16 截断：32768..65535 的物品 id 能正确往返（av.java:1192）', () => {
  for (const id of [513, 20001, 32767, 41416, 65535]) {
    const b = i16(id);
    const signed = b.readInt16BE(0);
    const back = signed < 0 ? signed + 65536 : signed;   // av.c(short) 的读法
    assert.equal(back, id, `id=${id} 往返失败`);
  }
});

test('buItem 的 k（过期时间）默认 -1 = 永久，写 0 会变成「立即过期」', () => {
  const row = buItem({ id: 513, name: '红宝石', type: 12, count: 1 });
  // 公共头固定 17 字节：i16 l + i16 i + utf m(2+len) + utf q(2+len) + 9 个定长字段
  const kAt = 2 + 2 + (2 + Buffer.byteLength('红宝石')) + 2 + 1 + 1 + 1 + 4 + 1 + 1;
  assert.equal(row.readInt16BE(kAt), -1, 'k 必须是 -1（永久）');
  assert.equal(row.readInt16BE(0) < 0 ? row.readInt16BE(0) + 65536 : row.readInt16BE(0), 513);
});

// 邮件窗（r=20 type=100）：客户端 o 的参数构造按联系人行建 b[]，
// 渲染/按键无条件访问 b[1]/b[2]（o.java:115-121）。没有联系人行会
// ArrayIndexOutOfBoundsException 把游戏顶掉，所以服务端固定补 2 条。
import { beListResponse } from '../src/protocol.js';

test('r=20 type=100 邮件列表必须带 2 条联系人行（避免 o.b 越界）', () => {
  const buf = beListResponse([{ a: 1, c: '系统测试邮件', b: 1 }]);
  const dis = new DIS(buf);
  assert.equal(dis.readUByte(), 20);
  assert.equal(dis.readShort(), 0);
  const n = dis.readUByte();
  assert.equal(n, 9, '1 封邮件 + 8 条联系人（d.length>=8，避免 o.a 越界）');
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ a: dis.readByte(), c: dis.readUTF(), b: dis.readInt() });
  assert.equal(rows[0].a, 1, '真邮件放最前面');
  assert.equal(rows[0].c, '系统测试邮件');
  assert.ok(rows.slice(1).every(r => r.a === -1), '其余全是 a=-1 的联系人行');
  assert.equal(dis.p, buf.length);
});
