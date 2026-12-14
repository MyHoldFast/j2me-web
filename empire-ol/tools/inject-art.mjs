#!/usr/bin/env node
// 把农场建筑贴图注入客户端 JAR 的 `/building/` 目录。
//
// 客户端场景物件的贴图加载链路（ar.java:894/960/525）：
//   co.a(ap.b, ap.c) 没有服务端贴图时 → `/building/<id>.spr`
//   .spr 里的帧引用子图 id → 先找 `/building/<id>.fr`，再 `/building/<id>.png`
// 所以只要 JAR 里有这三件套，服务端不必再发 bit19 的 co.u/co.v。
//
// 用法: node tools/inject-art.mjs <input.jar> <output.jar>
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const [, , inArg, outArg] = process.argv;
if (!inArg || !outArg) {
  console.error('usage: node inject-art.mjs <in.jar> <out.jar>');
  process.exit(2);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPRITES = path.join(ROOT, 'server', 'assets', 'sprites');

// ---- ZIP 读写（与 patch-jar.mjs 同实现，保留压缩方式）----
function readEntries(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('EOCD not found');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(lho + 26);
    const lExtraLen = buf.readUInt16LE(lho + 28);
    const dataOff = lho + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataOff, dataOff + csize);
    const data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    entries.push({ name, method, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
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

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(e.method, 10);
    c.writeUInt16LE(dosTime, 12);
    c.writeUInt16LE(dosDate, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(payload.length, 20);
    c.writeUInt32LE(e.data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(out, Buffer.concat([...chunks, ...central, eocd]));
}

// ---- 生成三件套 ----
// .spr 布局（ar.java:711-782）：
//   [帧数=1][key=0][i16 子图id]
//   [动作数=1] + 动作 5 字节 [frameKey=0, 矩形首字节=1, x=0, y=0, layer=0]
//   [状态数=1] + 状态 4 字节 [b0=0, b1=0, p=0, q=0]
//   [调整数=0]
// ★ 状态段必须非空：r.a() 先判 `ar.e == null` 直接 return，边界保持 0 →
//   场景物件整栋不绘制（实机踩过）。
function sprBytes(id) {
  // 动作段：a(711) 先读动作数；a(dis,n) 再读 **部件数**，每个部件 4 字节
  // [frameKey, 矩形首字节, b3, b4]（第 5 个数组槽是内部偏移，不在流里）。
  // 状态段 = [状态数=1] + [n=1][b0][b1][p][q]（b() 读 n 后再读 2+2n 字节）
  return Buffer.from([1, 0, (id >> 8) & 0xff, id & 0xff,
    1, 1, 0, 1, 0, 0,
    1, 1, 0, 0, 0, 0,
    0]);
}
// .fr: [帧数=1][flag=1, x=0, y=0, w, h]（对照 ani/spr/6000.fr = 010100001818）
function frBytes(w, h) {
  return Buffer.from([1, 1, 0, 0, w & 0xff, h & 0xff]);
}

const FARM = [
  [9701, 'farm_pond.png', 32, 32],
  [9702, 'farm_mine.png', 32, 32],
  [9703, 'farm_forest.png', 32, 32],
  [9704, 'farm_field.png', 32, 32],
];

const entries = readEntries(fs.readFileSync(inArg));
const have = new Set(entries.map(e => e.name));
let added = 0;
for (const [id, file, w, h] of FARM) {
  let png;
  try { png = fs.readFileSync(path.join(SPRITES, file)); } catch { continue; }
  for (const [suffix, data] of [
    ['.png', png],
    ['.fr', frBytes(w, h)],
    ['.spr', sprBytes(id)],
  ]) {
    const name = `building/${id}${suffix}`;
    if (have.has(name)) continue;
    entries.push({ name, method: 8, data });
    have.add(name);
    added++;
  }
}
writeJar(entries, outArg);
console.log(`inject-art: +${added} entries -> ${outArg}`);