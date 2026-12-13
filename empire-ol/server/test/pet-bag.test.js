// 宠物栏：玩家宠物必须以 bu(type=27) 进 bit4 背包段，融合窗才有主宠/副宠可选。
//
// 证据链：
//   ai.n @5243 `case 16: ai.c(dis) → am → ai.g.bN`
//   ai.c @2806 → u8 条数 + N×ai.b(dis)
//   ai.b @2667 读 bu；bu.c() @bu.java:143 `return r == 27`（宠物）
//   bd.java:226 融合窗扫 20..49 槽，且只收 `objectArray.c()`
//   bd.java:11446-11465 提交前取 `bu.v()`（bu.java:935：d<<24|c<<16|e）当宠物 id
// 因此 bu.e 必须放 defId，使 v()==defId，服务端 xcombinepet/r=44 才能按 defId 命中。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleMap, petBagRows } from '../src/handlers.js';
import { inventorySegment } from '../src/protocol.js';
import * as pets from '../src/pets.js';

class DIS {
  constructor(buf) { this.b = buf; this.p = 0; }
  u8() { const v = this.b.readUInt8(this.p); this.p += 1; return v; }
  i8() { const v = this.b.readInt8(this.p); this.p += 1; return v; }
  i16() { const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  i32() { const v = this.b.readInt32BE(this.p); this.p += 4; return v; }
  utf() {
    const n = this.b.readUInt16BE(this.p); this.p += 2;
    const s = this.b.subarray(this.p, this.p + n).toString('utf8'); this.p += n; return s;
  }
}

/** 逐字节照抄 ai.b(dis) @ ai.java:2667-2804（case3 = type 27）。 */
function readBu(dis) {
  const bu = {};
  bu.l = dis.i16();
  bu.i = dis.i16();
  bu.m = dis.utf();
  bu.q = dis.utf();
  bu.s = dis.i8();
  bu.r = dis.i8();
  bu.p = dis.i8();
  bu.B = dis.i32();
  bu.j = dis.i8();
  bu.A = dis.i8();
  bu.k = dis.i16();
  assert.equal(bu.r, 27, '本测试只解 case3（宠物）');
  bu.D = dis.i8(); bu.E = dis.i16();
  bu.F = dis.i8(); bu.G = dis.i16();
  bu.U = dis.i8();
  bu.n = dis.i32(); bu.o = dis.i8(); bu.t = dis.i8();
  bu.u = dis.i16(); bu.v = dis.i16(); bu.w = dis.i16();
  bu.x = dis.i16(); bu.y = dis.i16(); bu.z = dis.i16();
  bu.H = dis.i8(); bu.I = dis.i16();
  bu.J = dis.i8(); bu.K = dis.i16();
  bu.b = dis.i8(); bu.R = dis.i8();
  bu.c = dis.i8(); bu.d = dis.i8(); bu.e = dis.i16();
  // ★ case3 到 e 就结束，直接读 L/M/N/O（ai.java:2724-2755），
  //   没有 f/g/h 与 ag/ah/ai —— 那 4 组字段只有 case1/case2 才有。
  bu.L = dis.i8(); bu.M = dis.i16(); bu.N = dis.i16(); bu.O = dis.i8();
  return bu;
}

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  return accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
}

test('petBagRows：宠物 → bu(type=27, 槽 20..49, v()=defId)', () => {
  const p = newPlayer('petbag');
  assert.equal(pets.adopt(p, 9001, '荒野幼狼').ok, true);
  assert.equal(pets.adopt(p, 9002, '小山贼').ok, true);

  const rows = petBagRows(p);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.slot), [20, 21]);
  assert.deepEqual(rows.map(r => r.type), [27, 27]);
  assert.deepEqual(rows.map(r => r.e), [9001, 9002]);
  assert.deepEqual(rows.map(r => r.name), ['荒野幼狼', '小山贼']);
});

test('petBagRows：避开已占用的道具槽（am.a 不覆盖，20/21 是地图宝石）', () => {
  const p = newPlayer('petbag-skip');
  assert.equal(pets.adopt(p, 9001, '荒野幼狼').ok, true);
  assert.equal(pets.adopt(p, 9002, '小山贼').ok, true);
  const rows = petBagRows(p, [20, 21]);
  assert.deepEqual(rows.map(r => r.slot), [22, 23], '石头占 20/21，宠物顺延');
});

test('bit4 背包段逐字节可被客户端 ai.b 解出两只宠物', () => {
  const p = newPlayer('petwire');
  assert.equal(pets.adopt(p, 9001, '荒野幼狼').ok, true);
  assert.equal(pets.adopt(p, 9002, '小山贼').ok, true);

  const buf = inventorySegment(petBagRows(p));
  const dis = new DIS(buf);
  const n = dis.u8();
  assert.equal(n, 2, 'u8 条数 = 2');
  const list = [readBu(dis), readBu(dis)];
  assert.equal(dis.p, buf.length, `字节必须恰好消费完：${dis.p}/${buf.length}`);

  for (const bu of list) {
    assert.equal(bu.r, 27, 'bu.c() 要求 r==27');
    assert.ok(bu.i >= 20 && bu.i <= 49, `宠物槽必须在 20..49：${bu.i}`);
    assert.equal(Math.trunc(bu.t), 1, '等级 byte');
    // bu.v() @bu.java:935 → 客户端提交 xcombinepet 时用的宠物 id
    const v = ((bu.d << 24) | (bu.c << 16) | (bu.e & 0xffff)) >>> 0;
    assert.ok(v === 9001 || v === 9002, `v() 必须是 defId，实际 ${v}`);
  }
  assert.deepEqual(list.map(bu => bu.m), ['荒野幼狼', '小山贼']);
});

test('r13 首次全量段里真的带上了宠物 bu', () => {
  const p = newPlayer('petmap');
  assert.equal(pets.adopt(p, 9001, '荒野幼狼').ok, true);
  const buf = handleMap({ r: '13', pid: String(p.id), map: '1', b: '0', t: '1' });
  assert.equal(buf[0], 13);
  assert.ok(buf.includes(Buffer.from('荒野幼狼', 'utf8')), 'bit4 段应含宠物名');
  // 地图模板背包占 20/21（红宝石/绿宝石），宠物必须顺延到 22 之后
  const rows = petBagRows(p, [20, 21, 0]);
  assert.deepEqual(rows.map(r => r.slot), [22], '单只宠物 → 槽 22');
});