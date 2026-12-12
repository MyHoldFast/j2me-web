// r=45 雇佣兵列表：逐字节复刻 ai.e(byte[],Vector) @ ai.java:2262-2340。
//
// 结构：
//   u8 head → i16 status → u8 丢弃 → u8 count
//   count × bv：
//     bk(i32) ba(i32) bj(u8) bl(UTF) bv(u8) bu(u8) bt(u8) bw(u8)
//     bz(i32) by(i32) U(i32) V(i16) aC(i32) aD(i16) i(i32) j(u8)
//     k l s t u m n o p q r (i32×11) v w (i16×2)
//     x y z A B (i32×5) aa(i32) aj ag ah ai (i32×4) al(u8) ak(UTF)
//     丢弃(i32) → bz[]：u8 n + n×bzRecord → aq[]：u8 n + n×i32
//   bzRecord (ai.q @ ai.java:3541)：
//     a(i16) b(u8) c(u8) d(UTF) e(UTF) o(i16) f..l(u8×7) n(u8)
//     p(i16) m(u8) q(u8) r(i16) s(u8) t(u8) u(i16) v(u8)
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleMercenary } from '../src/handlers.js';
import { bvListResponse, bvEntity } from '../src/protocol.js';
import { world } from '../src/world.js';

function reader(b, start = 0) {
  let p = start;
  return {
    get pos() { return p; },
    u8() { return b.readUInt8(p++); },
    i8() { return b.readInt8(p++); },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    i32() { const v = b.readInt32BE(p); p += 4; return v; },
    utf() { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; },
  };
}

/** 复刻 ai.q(DataInputStream) @ ai.java:3541（bz 技能记录） */
function readBz(r) {
  return {
    a: r.i16(), b: r.u8(), c: r.u8(), d: r.utf(), e: r.utf(),
    o: r.i16(), f: r.u8(), g: r.u8(), h: r.u8(), i: r.u8(),
    j: r.u8(), k: r.u8(), l: r.u8(), n: r.u8(),
    p: r.i16(), m: r.u8(), q: r.u8(), r: r.i16(),
    s: r.u8(), t: r.u8(), u: r.i16(), v: r.u8(),
  };
}

/** 复刻 ai.e(byte[],Vector) 的完整读取 */
function parseR45(b) {
  let p = 0;
  const head = b.readUInt8(p++);
  const status = b.readInt16BE(p); p += 2;
  if (status < 0) {
    const n = b.readUInt16BE(p); p += 2;
    const msg = b.subarray(p, p + n).toString('utf8'); p += n;
    return { head, status, msg, rows: [], consumed: p };
  }
  p += 1; // 未使用的 u8
  const count = b.readUInt8(p++);
  const r = reader(b, p);
  const rows = [];
  for (let k = 0; k < count; k++) {
    const row = {};
    row.bk = r.i32(); row.ba = r.i32(); row.bj = r.i8(); row.bl = r.utf();
    row.bv = r.u8(); row.bu = r.u8(); row.bt = r.u8(); row.bw = r.u8();
    row.bz = r.i32(); row.by = r.i32(); row.U = r.i32();
    row.V = r.i16(); row.aC = r.i32(); row.aD = r.i16();
    row.i = r.i32(); row.j = r.u8();
    for (const f of ['k', 'l', 's', 't', 'u', 'm', 'n', 'o', 'p', 'q', 'r']) row[f] = r.i32();
    row.v = r.i16(); row.w = r.i16();
    for (const f of ['x', 'y', 'z', 'A', 'B']) row[f] = r.i32();
    row.aa = r.i32(); row.aj = r.i32(); row.ag = r.i32(); row.ah = r.i32(); row.ai = r.i32();
    row.al = r.u8(); row.ak = r.utf(); r.i32();
    const nBz = r.i8();
    row.skills = [];
    for (let s = 0; s < (nBz > 0 ? nBz : 0); s++) row.skills.push(readBz(r));
    const nAq = r.i8();
    row.aq = [];
    for (let s = 0; s < (nAq > 0 ? nAq : 0); s++) row.aq.push(r.i32());
    rows.push(row);
  }
  return { head, status, rows, consumed: r.pos };
}

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return accounts.createPlayer(`uid-${t}`, `佣${t.slice(-6)}`, {}).player;
}

test('r=45 空列表：head=45、status=0、count=0，字节消费完', () => {
  const b = bvListResponse(45, []);
  const got = parseR45(b);
  assert.equal(got.head, 45);
  assert.equal(got.status, 0);
  assert.equal(got.rows.length, 0);
  assert.equal(got.consumed, b.length);
});

test('r=45 行字段全对齐：bv 完整字段 + bz[]/aq[] 尾部计数', () => {
  const b = bvListResponse(45, [{
    id: 77, ba: 9, bj: 2, name: '雇佣兵甲', race: 1, klass: 3, gender: 1, level: 12,
    bz: 100, by: 200, hp: 321, mp: 45, maxHp: 400, maxMp: 80,
    i: 1, j: 2, k: 3, l: 4, s: 5, t: 6, u: 7, m: 8, n: 9, o: 10, p: 11, q: 12, r: 13,
    v: 14, w: 15, x: 16, y: 17, z: 18, A: 19, B: 20,
    aj: 21, ag: 22, ah: 23, ai: 24, al: 25, ak: 'ak-text',
  }]);
  const got = parseR45(b);
  assert.equal(got.consumed, b.length, '整包必须恰好消费完');
  const row = got.rows[0];
  assert.deepEqual(
    {
      bk: row.bk, ba: row.ba, bj: row.bj, bl: row.bl, bv: row.bv, bu: row.bu,
      bt: row.bt, bw: row.bw, bz: row.bz, by: row.by,
    },
    { bk: 77, ba: 9, bj: 2, bl: '雇佣兵甲', bv: 1, bu: 3, bt: 1, bw: 12, bz: 100, by: 200 },
  );
  assert.deepEqual(
    { U: row.U, V: row.V, aC: row.aC, aD: row.aD },
    { U: 321, V: 45, aC: 400, aD: 80 },
  );
  assert.equal(row.al, 25);
  assert.equal(row.ak, 'ak-text');
  assert.deepEqual(row.skills, [], 'bz[] 条数 0');
  assert.deepEqual(row.aq, [], 'aq[] 条数 0');
  assert.equal(row.ai, 24);
});

test('handleMercenary 把好友渲染成 r=45 行（真实链路）', () => {
  const a = newPlayer('merc-a');
  const b = newPlayer('merc-b');
  playerFor(b.id, world.getMap(1));
  a.friends = [String(b.id)];
  accounts.updatePlayer(a.id, { friends: a.friends });

  const buf = handleMercenary({ r: '45', pid: String(a.id), map: '1' });
  const got = parseR45(buf);
  assert.equal(got.head, 45);
  assert.equal(got.consumed, buf.length);
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0].bk, Number(b.id));
  assert.equal(got.rows[0].bl, b.name);
  assert.ok(got.rows[0].bw >= 1, '等级');
});

test('bvEntity 尾部固定两个 0 计数，避免客户端 EOF', () => {
  const raw = bvEntity({ id: 1, name: 'x' });
  const got = parseR45(Buffer.concat([Buffer.from([45, 0, 0, 0, 1]), raw]));
  assert.equal(got.consumed, 5 + raw.length);
  assert.deepEqual(got.rows[0].skills, []);
});