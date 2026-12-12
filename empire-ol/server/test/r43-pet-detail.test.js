// r=43 宠物/角色详情：逐字节复刻 ai.a(dis,true,false) @ ai.java:3632-3712。
//
// 读取顺序（注意 al/am/an 是读取到 ai 的**静态字段**，但仍要按顺序消费）：
//   i32 id(>0) UTF name u8 u8 u8 aI u8 bw UTF aJ
//   i32 W X i16 as aK u8 j i32 b k l
//   i16 N O S R Q P
//   u8 aL aM aN aO aP aQ
//   i16 aT aU aV aZ aY aX aW
//   i32 c e g d f h
//   UTF al am an
//   u8 aR aS i32 U i16 V i16 aq[4]
//   技能：u8 n + n×(u8 + bzRecord（ai.q @3541）)
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handlePetDetail } from '../src/handlers.js';
import { petDetailResponse } from '../src/protocol.js';
import { world } from '../src/world.js';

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

function parseR43(b) {
  let p = 0;
  const head = b.readUInt8(p++);
  const status = b.readInt16BE(p); p += 2;
  if (status < 0) {
    const n = b.readUInt16BE(p); p += 2;
    const msg = b.subarray(p, p + n).toString('utf8'); p += n;
    return { head, status, msg, entity: null, consumed: p };
  }
  const r = reader(b, p);
  const id = r.i32();
  if (id <= 0) return { head, status, entity: null, consumed: r.pos };
  const e = { id, name: r.utf() };
  e.bzLow = r.u8(); e.bzHigh = r.u8();
  e.aI = r.u8(); e.bw = r.u8();
  e.aJ = r.utf();
  e.W = r.i32(); e.X = r.i32();
  e.as = r.i16(); e.aK = r.i16();
  e.j = r.u8();
  e.b = r.i32(); e.k = r.i32(); e.l = r.i32();
  e.N = r.i16(); e.O = r.i16(); e.S = r.i16();
  e.R = r.i16(); e.Q = r.i16(); e.P = r.i16();
  e.aL = r.u8(); e.aM = r.u8(); e.aN = r.u8();
  e.aO = r.u8(); e.aP = r.u8(); e.aQ = r.u8();
  e.aT = r.i16(); e.aU = r.i16(); e.aV = r.i16(); e.aZ = r.i16();
  e.aY = r.i16(); e.aX = r.i16(); e.aW = r.i16();
  e.c = r.i32(); e.e = r.i32(); e.g = r.i32();
  e.d = r.i32(); e.f = r.i32(); e.h = r.i32();
  e.al = r.utf(); e.am = r.utf(); e.an = r.utf();
  e.aR = r.u8(); e.aS = r.u8();
  e.U = r.i32(); e.V = r.i16();
  e.aq = [r.i16(), r.i16(), r.i16(), r.i16()];
  const nSkills = r.u8();
  e.skills = [];
  for (let i = 0; i < nSkills; i++) {
    const w = r.u8();
    // bzRecord 全字段
    const bz = {
      a: r.i16(), b: r.u8(), c: r.u8(), d: r.utf(), e2: r.utf(),
      o: r.i16(), f: r.u8(), g: r.u8(), h: r.u8(), i: r.u8(),
      j: r.u8(), k: r.u8(), l: r.u8(), n: r.u8(),
      p: r.i16(), m: r.u8(), q: r.u8(), rr: r.i16(),
      s: r.u8(), t: r.u8(), u: r.i16(), v: r.u8(),
    };
    e.skills.push({ w, bz });
  }
  return { head, status, entity: e, consumed: r.pos, skills: nSkills };
}

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return accounts.createPlayer(`uid-${t}`, `宠${t.slice(-6)}`, {}).player;
}

test('r=43 构造实体：全部字段落位，consumed===total', () => {
  const e = {
    id: 55, name: '小白', bzLow: 0x12, bzHigh: 0x34,
    aI: 7, level: 9, aJ: 'aJ文本',
    W: 111, X: 222, as: 1, aK: 2, j: 3,
    b: 4, k: 5, l: 6,
    N: 7, O: 8, S: 9, R: 10, Q: 11, P: 12,
    aL: 13, aM: 14, aN: 15, aO: 16, aP: 17, aQ: 18,
    aT: 19, aU: 20, aV: 21, aZ: 22, aY: 23, aX: 24, aW: 25,
    c: 26, e: 27, g: 28, d: 29, f: 30, h: 31,
    al: 'al文本', am: 'am文本', an: 'an文本',
    aR: 32, aS: 33, U: 44, V: 55,
    aq0: 1, aq1: 2, aq2: 3, aq3: 4,
  };
  const b = petDetailResponse(e);
  const got = parseR43(b);
  assert.equal(got.head, 43);
  assert.equal(got.status, 0);
  assert.equal(got.consumed, b.length, '整包恰好消费完');
  const g = got.entity;
  assert.deepEqual(
    { id: g.id, name: g.name, bz: (g.bzHigh << 8) | g.bzLow, aI: g.aI, bw: g.bw, aJ: g.aJ },
    { id: 55, name: '小白', bz: 0x3412, aI: 7, bw: 9, aJ: 'aJ文本' },
  );
  assert.deepEqual(
    { W: g.W, X: g.X, as: g.as, aK: g.aK, j: g.j, b: g.b, k: g.k, l: g.l },
    { W: 111, X: 222, as: 1, aK: 2, j: 3, b: 4, k: 5, l: 6 },
  );
  assert.deepEqual(
    [g.N, g.O, g.S, g.R, g.Q, g.P],
    [7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(
    [g.aL, g.aM, g.aN, g.aO, g.aP, g.aQ],
    [13, 14, 15, 16, 17, 18],
  );
  assert.deepEqual(
    [g.aT, g.aU, g.aV, g.aZ, g.aY, g.aX, g.aW],
    [19, 20, 21, 22, 23, 24, 25],
  );
  assert.deepEqual(
    [g.c, g.e, g.g, g.d, g.f, g.h],
    [26, 27, 28, 29, 30, 31],
  );
  assert.deepEqual([g.al, g.am, g.an], ['al文本', 'am文本', 'an文本']);
  assert.deepEqual([g.aR, g.aS, g.U, g.V], [32, 33, 44, 55]);
  assert.deepEqual(g.aq, [1, 2, 3, 4]);
  assert.equal(got.skills, 0, '服务端暂不挂技能');
});

test('r=43 空 id：客户端 ai.a 返回 null，只消费到头', () => {
  const b = petDetailResponse({ id: 0 });
  const got = parseR43(b);
  assert.equal(got.entity, null);
  assert.equal(got.consumed, 7, 'head + i16 status + i32 id（读完 id<=0 才返回 null）');
});

test('handlePetDetail 真实链路：head=43、字段可解析、字节消费完', () => {
  const p = newPlayer('pet');
  playerFor(p.id, world.getMap(1));
  const b = handlePetDetail({ r: '43', pid: String(p.id), map: '1' });
  const got = parseR43(b);
  assert.equal(got.head, 43);
  assert.equal(got.consumed, b.length);
  assert.ok(got.entity && got.entity.id > 0);
});