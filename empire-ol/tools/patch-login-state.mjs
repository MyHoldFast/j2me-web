#!/usr/bin/env node
// patch bi.class：把 r=60 成功后的 `return 8`（进「选择服务器」）改成 `return 15`（直接进游戏）。
//
// 为什么需要（证据 bi.b(byte[]) case 60 @ bi.java:7186）：
//   if (bi.be && type==60 && av.a(av.aY) != null) {
//       if (av.j != 1) bi.a = av.a(av.aY).d;
//       return 15;                    // 进游戏
//   }
//   if (type == 66) return 38;
//   return 8;                        // 否则进状态 8
//
//   而 `bi.be` 在进入 Game Login 状态时被显式置 false（bi.java:3448 `bi.be = false`），
//   所以正常永远走 return 8。而状态 8（选服界面）只建了列表（case 1），
//   按键回调 a(bj,int) 里没有 case 24 的处理分支 —— 选中服务器后什么都不发生，
//   界面就此卡死。
//
// 改法：字节码里这段是
//     2616: bipush 38    (10 26)
//     2618: ireturn      (AC)
//     2619: bipush 8     (10 08)   ← 改这一处
//     2621: ireturn      (AC)
//   把 0x08 改成 0x0F（15）。指令长度不变，不需重算偏移。
//   bi.a 未被覆盖时保持 patch 后的本地地址，所以能直连本地服务端。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [, , inJar, outJar] = process.argv;
if (!inJar || !outJar) {
  console.error('usage: node tools/patch-login-state.mjs <in.jar> <out.jar>');
  process.exit(2);
}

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
    entries.push({ name, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}

function writeJar(entries, out) {
  const chunks = [], central = [];
  let offset = 0;
  const dosTime = 0x5800, dosDate = 0x5a21;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const payload = zlib.deflateRawSync(e.data, { level: 9 });
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(e.data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, payload);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10); c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(payload.length, 20);
    c.writeUInt32LE(e.data.length, 24); c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12); eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(out, Buffer.concat([...chunks, ...central, eocd]));
}

// 目标字节序列：bipush 38; ireturn; bipush 8; ireturn
const PATTERN = Buffer.from([0x10, 0x26, 0xAC, 0x10, 0x08, 0xAC]);
const REPLACE = Buffer.from([0x10, 0x26, 0xAC, 0x10, 0x0F, 0xAC]);  // 8 → 15

const buf = fs.readFileSync(inJar);
const entries = readEntries(buf);
const bi = entries.find(e => e.name === 'bi.class');
if (!bi) throw new Error('JAR 里没有 bi.class');

const data = bi.data;
const hits = [];
let from = 0;
while (true) {
  const i = data.indexOf(PATTERN, from);
  if (i < 0) break;
  hits.push(i);
  from = i + 1;
}
if (hits.length !== 1) {
  throw new Error(`期望恰好 1 处匹配，实际 ${hits.length} 处 @ ${hits.join(',')}，拒绝改动`);
}

REPLACE.copy(data, hits[0]);
bi.data = data;
writeJar(entries, outJar);
console.log(`patched bi.class @offset ${hits[0]}: bipush 8 → bipush 15`);
console.log('  r=60 成功后直接 return 15（游戏主界面），跳过状态 8 选服死界面');
console.log(`输出: ${path.resolve(outJar)}`);
