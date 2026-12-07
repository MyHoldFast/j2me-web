#!/usr/bin/env node
// 用 Java 客户端的解析逻辑反向验证服务端响应字节是否完全对得上。
// 模拟 DataInputStream 的 readByte/readShort/readInt/readUTF，
// 严格按 decompiled/ai.java 的字段顺序读，最后要求「字节恰好消费完」。
// 用法: node tools/verify-response.mjs
import { createServer } from 'node:http';

const BASE = process.env.EMPIRE_SERVER || 'http://127.0.0.1:18790';

class DIS {
  constructor(buf) { this.b = buf; this.p = 0; }
  readByte() { if (this.p >= this.b.length) throw new Error(`readByte 越界 @${this.p}/${this.b.length}`); return this.b.readInt8(this.p++); }
  readUByte() { if (this.p >= this.b.length) throw new Error(`readUByte 越界 @${this.p}`); return this.b.readUInt8(this.p++); }
  readShort() { if (this.p + 2 > this.b.length) throw new Error(`readShort 越界 @${this.p}/${this.b.length}`); const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  readInt() { if (this.p + 4 > this.b.length) throw new Error(`readInt 越界 @${this.p}/${this.b.length}`); const v = this.b.readInt32BE(this.p); this.p += 4; return v; }
  readBoolean() { return this.readByte() !== 0; }
  readUTF() {
    const n = this.b.readUInt16BE(this.p); this.p += 2;
    if (this.p + n > this.b.length) throw new Error(`readUTF 越界 @${this.p}+${n}/${this.b.length}`);
    const s = this.b.subarray(this.p, this.p + n).toString('utf8');
    this.p += n;
    return s;
  }
  available() { return this.b.length - this.p; }
}

// ai.f(byte[]) @ ai.java:4210 —— r60 登录响应
function parseLogin(buf) {
  const d = new DIS(buf);
  const type = d.readUByte();
  if (type !== 60) throw new Error(`type 应为 60，实际 ${type}`);
  const status = d.readShort();
  if (status < 0) return { status, error: d.readUTF(), consumed: d.p, total: buf.length };
  const out = {
    status,
    uid: d.readUTF(), key: d.readUTF(),
    aT: d.readUTF(), aU: d.readUTF(), aV: d.readUTF(),
  };
  out.bp = d.readUByte(); out.bo = d.readUByte();
  out.bq = d.readUByte();
  if (out.bq !== 0) out.S = d.readUTF();
  // 段1 ai.d(dis)：服务器列表（bx）
  out.bxList = [];
  const sc = d.readUByte();
  for (let i = 0; i < sc; i++) {
    out.bxList.push({ id: d.readInt(), name: d.readUTF(), a: d.readInt(), b: d.readInt(), c: d.readInt(), d: d.readUByte(), e: d.readUByte(), f: d.readUByte() });
  }
  // 段2 ai.e(dis)：线路对象（i）—— bi.b() case 60 用 av.a(av.aY).d 当连接地址
  out.zones = [];
  const rc = d.readUByte();
  for (let i = 0; i < rc; i++) {
    const z = { id: d.readUByte(), name: d.readUTF(), addr: d.readUTF(), alt: d.readUTF(), load: d.readUByte() };
    if (!z.addr.startsWith('http://') || !z.addr.endsWith('/m/h?')) {
      throw new Error(`线路地址格式不对：${z.addr}（必须 http:// 开头、/m/h? 结尾）`);
    }
    out.zones.push(z);
  }
  out.ba = d.readUByte();
  out.bZ = d.readInt();
  const n3 = d.readUByte();
  if (n3 === 1) { out.ac = d.readUTF(); out.ad = d.readUTF(); }
  out.au = d.readUTF(); out.av = d.readUTF();
  out.kv = {};
  const kc = d.readUByte();
  for (let i = 0; i < kc; i++) { const k = d.readUTF(); out.kv[k] = d.readUTF(); }
  const tc = d.readUByte();
  out.tail = [];
  for (let i = 0; i < tc; i++) out.tail.push({ a: d.readUByte(), b: d.readInt() });
  out.consumed = d.p; out.total = buf.length;
  return out;
}

// ai.o(byte[]) @ ai.java:5611 —— r59 网络配置/区服表
// [u8 59][u8 count>0][ (UTF name, UTF addr, UTF extra) × count ]，返回 1 才算成功
function parseServerList(buf) {
  const d = new DIS(buf);
  const type = d.readUByte();
  if (type !== 59) throw new Error(`type 应为 59，实际 ${type}`);
  const count = d.readUByte();
  if (count <= 0) throw new Error(`count=${count}，ai.o 会判定失败`);
  const zones = [];
  for (let i = 0; i < count; i++) zones.push({ name: d.readUTF(), addr: d.readUTF(), extra: d.readUTF() });
  return { count, zones, ok: 1, consumed: d.p, total: buf.length };
}

// ai.j(byte[]) @ ai.java:4395 —— r65 主登录
function parseMainLogin(buf) {
  const d = new DIS(buf);
  const type = d.readUByte();
  if (type !== 65) throw new Error(`type 应为 65，实际 ${type}`);
  const status = d.readShort();
  const r = { type, status, consumed: d.p, total: buf.length };
  if (status < 0) r.error = d.readUTF();
  return r;
}

// ai.k(byte[]) @ ai.java:4432 —— r12 心跳
function parseHeartbeat(buf) {
  const d = new DIS(buf);
  const type = d.readUByte();
  if (type !== 12) throw new Error(`ai.k 要求 type==12，实际 ${type}`);
  const out = { tick: d.readInt() };
  const ec = d.readShort();
  out.entities = ec;
  if (ec > 0) throw new Error(`实体列表非空(${ec})，本校验器未实现 bx 解析`);
  const cmdLen = d.readShort();
  out.cmdLen = cmdLen;
  if (cmdLen > 0) throw new Error(`命令数据非空(${cmdLen})`);
  // ai.u(dis): available<=0 直接返回
  out.tailSkipped = d.available() === 0;
  out.consumed = d.p; out.total = buf.length;
  return out;
}

// ai.e(byte[]) @ ai.java:4129 —— r56 字符串表
function parseStringTable(buf) {
  const d = new DIS(buf);
  d.readUByte();           // type
  const count = d.readShort();
  const entries = [];
  for (let i = 0; i < count; i++) entries.push({ idx: d.readUByte(), val: d.readUTF() });
  return { count, parsed: entries.length, first: entries[0], consumed: d.p, total: buf.length };
}

// ai.n(byte[]) @ ai.java:5068 —— r13 地图（只校验头部 + flags）
function parseMap(buf) {
  const d = new DIS(buf);
  const type = d.readUByte();
  if (type !== 13) throw new Error(`type 应为 13，实际 ${type}`);
  const out = { x: d.readInt(), mapId: d.readInt(), bi: d.readInt(), bk: d.readInt(), n4: d.readInt(), n5: d.readInt(), n6: d.readInt(), flags: d.readInt() };
  const bits = [];
  for (let j = 0; j < 32; j++) { const n8 = out.flags & (1 << j); if (n8) bits.push(n8); }
  out.flagBits = bits;
  // bit 2 = 玩家（ai.n(DataInputStream)，长结构）；bit 8 = NPC 列表
  if (bits.includes(2)) {
    out.player = { id: d.readInt() };
    // 按 ai.n(DataInputStream) 顺序跳过剩余字段到 bL
    for (let i = 0; i < 5; i++) d.readShort();       // N,O,R,S,Q
    out.player.x = d.readShort();                     // P
    d.readInt();                                      // U
    d.readShort(); d.readShort(); d.readShort();      // V, as, at
    d.readByte();                                     // bw
    for (let i = 0; i < 5; i++) d.readInt();          // W,X,J,K,L
    d.readInt();                                      // M
    for (let i = 0; i < 4; i++) d.readShort();        // aq[4]
    d.readInt();                                      // aF
    d.readByte();                                     // bI
    for (let i = 0; i < 4; i++) d.readInt();          // ar,aA,aE,aF
    d.readByte();                                     // Y
    d.readInt(); d.readInt();                         // Z, aa
    d.readByte();                                     // ac
    d.readInt(); d.readInt();                         // ad, ae
    d.readByte(); d.readByte(); d.readByte();         // an, ao, I
    d.readByte(); d.readByte(); d.readByte();         // 3 unused
    d.readInt(); d.readInt();                         // aB, aG
    out.player.name = d.readUTF();                    // aH
    out.player.skins = d.readInt();                   // bL：<=0 表示 null
  }
  if (bits.includes(8)) {
    const nc = d.readUByte();
    out.npcs = nc;
    for (let i = 0; i < nc; i++) {
      // az.a(dis, true) 的 31 个字段
      d.readShort(); const name = d.readUTF(); d.readUTF();
      d.readInt(); d.readUTF(); d.readByte(); d.readByte(); d.readInt();
      d.readUTF(); d.readByte(); d.readByte(); d.readInt(); d.readUTF();
      d.readByte(); d.readByte();
      d.readShort(); d.readUTF(); d.readUTF(); d.readByte(); d.readByte();
      d.readShort(); d.readUTF(); d.readByte(); d.readByte(); d.readByte();
      d.readInt(); d.readInt(); d.readInt(); d.readInt(); d.readInt(); d.readInt();
      if (i === 0) out.firstNpc = name;
    }
  }
  // ── 其余段：严格按 ai.n 的 bit 升序逐段消费（字段顺序与 protocol.js 构造器一一对应）──
  const has = n => bits.includes(n);
  for (const v of bits) {
    if (v === 2 || v === 8) continue;              // bit1 玩家 / bit3 NPC 已解析
    if (process.env.VERIFY_DEBUG) console.error(`[seg bit${Math.log2(v)} value${v}] @${d.p}/${buf.length}`);
    switch (v) {
      case 16: skipInventory(d); break;            // bit4 背包
      case 256: skipBx1(d); break;                 // bit8 其他玩家实体
      case 512: skipBx2(d); break;                 // bit9 其他玩家名字/等级
      case 2048: case 4096: skipCo(d); break;      // bit11/12 场景
      case 8192: case 16384: skipBa(d); break;     // bit13/14 ba 物件（NPC+怪物）
      case 32: case 1024: d.readUByte(); break;    // bit5/10 聊天
      case 32768: d.readUByte(); break;            // bit15 tex
      case 65536: skipMonsterGroups(d); break;     // bit16 怪物组
      case 131072: skipMonsterDefs(d); break;      // bit17 怪物定义
      case 262144: d.readUByte(); break;           // bit18 spx
      case 524288: skipFra(d); break;              // bit19 装饰帧
      case 1048576: skipRes(d); break;             // bit20 地面瓦片 PNG
      case 2097152: case 4194304: d.readUByte(); break; // bit21/22 公告/技能
      case 8388608: case 67108864: d.readInt(); break;  // bit23/26 timer/time
      case 16777216: break;                        // bit24 flag：无载荷
      case 33554432: d.readUByte(); break;         // bit25 monster
      default: break;
    }
  }
  out.consumed = d.p; out.total = buf.length;
  return out;
}

function skipInventory(d) {
  const n = d.readUByte();
  for (let i = 0; i < n; i++) skipBu(d);
}
function skipBu(d) {
  d.readShort(); d.readShort(); d.readUTF(); d.readUTF();       // l i m q
  d.readUByte();                                                 // s
  const type = d.readUByte();                                    // r
  d.readUByte(); d.readInt(); d.readUByte(); d.readUByte(); d.readShort(); // p B j A k
  if (type === 28) { d.readUByte(); return; }                    // case5
  if (type === 29 || type === 30 || type === 31 || type === 35) { // case4
    d.readUByte(); d.readShort(); d.readUByte(); d.readShort();
    d.readUByte(); d.readUByte(); d.readUByte();
    return;
  }
  d.readUByte(); d.readShort(); d.readUByte(); d.readShort();    // D E F G
  if (type === 27) d.readUByte();                                // case3 U
  d.readInt(); d.readUByte(); d.readUByte();                     // n o t
  for (let k = 0; k < 6; k++) d.readShort();                     // u v w x y z
  d.readUByte(); d.readShort(); d.readUByte(); d.readShort();    // H I J K
  d.readUByte(); d.readUByte(); d.readUByte(); d.readUByte(); d.readShort(); // b R c d e
  const f = d.readShort();
  if (f > 0) { d.readUByte(); d.readUTF(); }                     // g h
  d.readShort(); d.readUByte(); d.readShort();                   // ag ah ai
  const isCase1 = (type >= 12 && type <= 25) || type === 36;
  if (type === 27 || isCase1) { d.readUByte(); d.readShort(); d.readShort(); d.readUByte(); }
  else d.readShort();                                            // case2 独有 P
}
function skipBx1(d) {
  const n = d.readShort() & 0xffff;   // u16
  for (let i = 0; i < n; i++) {
    d.readInt(); d.readInt();                 // bk bF
    d.readUByte(); d.readUByte();             // bp bq
    d.readInt(); d.readInt(); d.readInt();    // bz bA by
    d.readUByte(); d.readUByte();             // look bn
    d.readInt(); d.readInt();                 // bB bC
    d.readUByte(); d.readUByte(); d.readUByte();
    d.readInt();                              // skins
  }
}
function skipBx2(d) {
  const n = d.readShort() & 0xffff;
  for (let i = 0; i < n; i++) {
    d.readInt(); d.readUTF(); d.readUTF(); d.readUByte();
    d.readInt(); d.readUTF(); d.readUByte(); d.readUByte(); d.readInt();
  }
}
function skipCo(d) {
  const id = d.readInt();
  if (id === 0) return;
  d.readUByte();                          // af
  d.readUTF();                            // 场景名（ai.n 先读一次）
  d.readInt();
  d.readUTF(); d.readUTF();               // co.a：d + 未用
  const layers = d.readUByte();
  const w = d.readUByte();
  const h = d.readUByte();
  const q = d.readUByte();
  d.p += q * 8;
  d.p += layers * w * h;                  // M[layers][h][w] 每格 1 字节
  const tiles = d.readUByte();
  d.readUByte();                          // G
  d.p += tiles * 5;                       // H(1) I(1) n(1) k(2)
  const nTable = d.readUByte();
  d.p += nTable * 2;                      // N[][3] 实际写 2 字节
  const props = d.readUByte();
  d.p += props * 5;                       // ap：i16 id + 3×u8
}
function skipBa(d) {
  const n = d.readShort();
  for (let i = 0; i < n; i++) {
    d.readShort(); d.readUTF(); d.readUByte(); d.readUByte(); d.readUByte();
    d.readUByte(); d.readShort(); d.readUByte(); d.readUByte(); d.readUByte();
    d.readUByte(); d.readUByte(); d.readUByte(); d.readUByte(); d.readUByte();
    d.readUTF();
    let c = d.readUByte();                       // actions
    for (let k = 0; k < c; k++) { d.readShort(); d.readUTF(); d.readShort(); d.readShort(); d.readShort(); d.readUByte(); }
    c = d.readUByte();                           // options
    for (let k = 0; k < c; k++) { d.readShort(); d.readUTF(); d.readShort(); d.readUByte(); }
    c = d.readUByte();                           // extra
    for (let k = 0; k < c; k++) { d.readShort(); d.readUTF(); d.readShort(); d.readUByte(); }
    d.readUTF(); d.readUTF(); d.readUTF();       // e f g
    d.readUByte();                               // H
  }
}
function skipMonsterGroups(d) {
  const n = d.readUByte();
  for (let i = 0; i < n; i++) {
    d.readShort(); d.readUByte();
    const m = d.readUByte();
    d.p += m * 3;                                // 成员 i16 + u8
  }
}
function skipMonsterDefs(d) {
  const n = d.readUByte();
  for (let i = 0; i < n; i++) {
    d.readShort(); d.readUTF(); d.readInt(); d.readInt();
    d.readUByte(); d.readUByte(); d.readUByte(); d.readUByte(); d.readUByte();
    d.readInt(); d.readShort(); d.readShort(); d.readUByte();
    d.p += 15 * 2;                               // 15 个战斗 short
    d.p += 4 * 4;                                // 4×(i16 au + u8 av + u8 aw)
    d.readUByte(); d.readUByte(); d.readShort(); // ay az C
  }
  d.readUByte();                                 // bz 外观表（服务端写 0）
}
function skipFra(d) {
  let n = d.readUByte();
  let i = 0;
  while (i < n) {
    d.readShort(); i++;                          // 资源 id
    const mask = d.readShort(); i++;             // 帧位图
    if (mask > 0) {
      for (let b = 1; b <= 10; b++) {
        if ((mask & (1 << b)) === 0) continue;
        const len = d.readShort();
        if (len > 0) d.p += len;
      }
    }
  }
  n = d.readUByte();                             // 第二段 co.v/co.u
  for (let k = 0; k < n; k++) {
    d.readShort();
    let len = d.readUByte();
    if (len > 0) d.p += len;
    len = d.readShort();
    if (len > 0) d.p += len;
  }
}
function skipRes(d) {
  let n = d.readUByte();
  let i = 0;
  while (i < n) {
    d.readShort(); i++;                          // id
    const m1 = d.readShort(); i++;               // j=0..11
    const m2 = d.readShort(); i++;               // j=12..23
    for (let j = 0; j < 24; j++) {
      const mask = j < 12 ? m1 : m2;
      if ((mask & (1 << (j % 12))) === 0) continue;
      if (j === 0) { const len = d.readShort(); if (len > 0) d.p += len; }
      else { const len = d.readUByte(); if (len > 0) d.p += len; }
    }
  }
}

// 客户端实际用 GET（ay.java:134 setRequestMethod("GET")），
// 所以校验也必须用 GET —— 之前用 POST 测，掩盖了 GET query 解析的 bug。
async function post(cmd) {
  const res = await fetch(`${BASE}/m/h?${cmd}`, { method: 'GET' });
  return Buffer.from(await res.arrayBuffer());
}

const checks = [
  ['r=59&v=55663&lan=0&scc=&hs=N73', parseServerList],
  ['r=60&un=t&pwd=1', parseLogin],
  ['r=65', parseMainLogin],
  ['r=12', parseHeartbeat],
  ['r=56', parseStringTable],
  ['r=13', parseMap],
];

let fail = 0;
for (const [cmd, parser] of checks) {
  try {
    const buf = await post(cmd);
    const r = parser(buf);
    const exact = r.consumed === r.total;
    if (!exact) fail++;
    console.log(`${exact ? '✓' : '✗'} ${cmd.padEnd(18)} ${r.total}B consumed=${r.consumed} ${JSON.stringify(r).slice(0, 160)}`);
  } catch (e) {
    fail++;
    console.log(`✗ ${cmd.padEnd(18)} ${e.message}`);
  }
}
console.log(fail === 0 ? '\n全部响应字节与客户端解析逻辑完全对齐' : `\n${fail} 项不匹配`);
process.exit(fail === 0 ? 0 : 1);
