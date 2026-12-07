#!/usr/bin/env node
// patch ai.class 的心跳方法 Q()：让「队列里有移动指令」时立刻发 r=12，而不是等 10 秒。
//
// 为什么需要（证据）：
//   ai.Q() @ ai.java:5919（反编译）：
//     if (aL.c()) return 0;                                  // 有请求在飞
//     if (av.j == 1 && ce.a.isEmpty() && now < bi.f) return 0;
//     if (av.j != 1 && now < bi.f) return 0;                 // ← av.j 恒为 2
//     ...
//     bi.f = now + 10000;                                    // 10 秒心跳
//     String string2 = ce.a(true);                           // 取走移动队列
//   av.j 在反编译代码里只会被赋 2（av.java:33 默认 2，bi.java 732/1442/3678/3766/3806 赋 2），
//   所以第一条「队列非空就立刻发」的分支是死代码 → 玩家移动最多延迟 10 秒才上传。
//   ★ 后果：服务端要等 10 秒才知道玩家走过哪里，碰撞开战要么漏、要么在玩家早已走开后
//     才在路径中段触发（实测 pos=13,2 对怪物家坐标 (8,2) 仍触发）。
//
// 改法（class 版本 45，无 StackMap，等长替换即可）：
//   1) 第一段 `getstatic av.j; iconst_1; if_icmpne L` 全部改成 NOP：
//      这样第一个 if 变成 `if (ce.a.isEmpty() && now < bi.f) return 0;`
//   2) 第二段 `getstatic av.j; iconst_1; if_icmpeq L` 改成 `goto L`：
//      队列非空时直接越过「等心跳间隔」的检查，立刻发送。
//   两处都保持栈平衡，不改常量池、不改代码长度。
//
// 用法: node tools/patch-auto-send.mjs <输入jar> <输出jar>
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , inJar, outJar] = process.argv;
if (!inJar || !outJar) {
  console.error('usage: node patch-auto-send.mjs <in.jar> <out.jar>');
  process.exit(2);
}

// ---------- ZIP ----------
function readEntries(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('EOCD missing');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(lho + 26);
    const lExtraLen = buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(lho + 30 + lNameLen + lExtraLen, lho + 30 + lNameLen + lExtraLen + csize);
    entries.push({
      name, method, crc: buf.readUInt32LE(p + 16),
      data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeJar(entries, out) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const dosTime = 0x5800, dosDate = 0x5a21;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const payload = e.method === 0 ? e.data : zlib.deflateRawSync(e.data, { level: 9 });
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, payload);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(e.method, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(payload.length, 20);
    cen.writeUInt32LE(e.data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + payload.length;
  }
  const cenBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(out, Buffer.concat([...chunks, cenBuf, eocd]));
}

// ---------- 字节码模式 ----------
// s1: B2 ?? ?? 04 A0 ?? ??                      (getstatic av.j; iconst_1; if_icmpne)
//     B2 ?? ?? B6 ?? ?? 99 ?? ??                 (getstatic ce.a; isEmpty; ifeq)
//     B8 ?? ?? B2 ?? ?? 94 9C ?? ??              (now; bi.f; lcmp; ifge)
//     03 AC                                      (iconst_0; ireturn)
// s2: B2 ?? ?? 04 9F ?? ??                      (getstatic av.j; iconst_1; if_icmpeq)
const S1 = [
  0xB2, null, null, 0x04, 0xA0, null, null,
  0xB2, null, null, 0xB6, null, null, 0x99, null, null,
  0xB8, null, null, 0xB2, null, null, 0x94, 0x9C, null, null,
  0x03, 0xAC,
];
const S2 = [0xB2, null, null, 0x04, 0x9F, null, null];

function matchAt(buf, at, pat) {
  if (at + pat.length > buf.length) return false;
  for (let i = 0; i < pat.length; i++) {
    if (pat[i] !== null && buf[at + i] !== pat[i]) return false;
  }
  return true;
}

function findPattern(buf) {
  const hits = [];
  const total = S1.length + S2.length;
  for (let i = 0; i + total <= buf.length; i++) {
    if (!matchAt(buf, i, S1)) continue;
    if (!matchAt(buf, i + S1.length, S2)) continue;
    hits.push(i);
  }
  return hits;
}

// 已打过补丁的标记：7 个 NOP + ce.a.isEmpty() + ... + goto
const PATCHED = [
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xB2, null, null, 0xB6, null, null, 0x99, null, null,
  0xB8, null, null, 0xB2, null, null, 0x94, 0x9C, null, null,
  0x03, 0xAC, 0xA7,
];

function patchClass(data) {
  const hits = findPattern(data);
  if (hits.length === 0) {
    // 幂等：已经 patch 过的 JAR 再跑一次不该报错（microemu.sh 对任意 JAR 都会尝试）
    for (let i = 0; i + PATCHED.length <= data.length; i++) {
      if (matchAt(data, i, PATCHED)) return { data, already: true };
    }
    throw new Error('Q() 模式未命中，且不像已打过补丁，拒绝盲改');
  }
  if (hits.length !== 1) {
    throw new Error(`Q() 模式命中 ${hits.length} 次（期望 1），拒绝盲改`);
  }
  const s1 = hits[0];
  const s2 = s1 + S1.length;
  const out = Buffer.from(data);
  // 1) 去掉 av.j 判断：7 字节 NOP
  out.fill(0x00, s1, s1 + 7);
  // 2) 第二段改成 goto 原目标：原 if_icmpeq 在 s2+4，操作数在 s2+5
  const off = out.readInt16BE(s2 + 5);
  const newOff = off + 4;          // goto 位于 s2（比原分支早 4 字节）
  out[s2] = 0xA7;
  out.writeInt16BE(newOff, s2 + 1);
  out.fill(0x00, s2 + 3, s2 + 7);
  return { data: out, already: false };
}

// ---------- main ----------
const entries = readEntries(fs.readFileSync(inJar));
const ai = entries.find(e => e.name === 'ai.class');
if (!ai) throw new Error('jar 里没有 ai.class');
const res = patchClass(ai.data);
ai.data = res.data;
writeJar(entries, outJar);
console.log(res.already
  ? 'ai.class Q() 已是“移动立即发送”版本，无需重复 patch'
  : '已 patch ai.class Q()：移动队列非空时立即发送 r=12');
