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
  out.consumed = d.p; out.total = buf.length;
  return out;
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
