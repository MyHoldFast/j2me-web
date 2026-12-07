#!/usr/bin/env node
// 把 JAR 里客户端硬编码的英文 UI 文案替换成中文。
//
// 为什么需要客户端 patch：登录/注册界面、地图开场白、任务提示等文案是
// 直接写在 class 常量池里的（对齐 av.d 的服务端字符串表覆盖不到），
// 例如 ai.java:8074 的 "Unknown continent is rising..."、n.java 的 "Widening ID"。
//
// 改法：重建 CONSTANT_Utf8（长度可增可减）。class 内部引用常量全靠 cp_index，
// 不是字节偏移，所以常量变长是安全的；<clinit> 之外的字节码跳转都在方法体内，
// 不受常量池长度变化影响。
//
// 用法: node tools/patch-i18n.mjs <in.jar> <out.jar> [mapping.json]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [, , inArg, outArg, mapArg] = process.argv;
if (!inArg || !outArg) {
  console.error('usage: node tools/patch-i18n.mjs <in.jar> <out.jar> [mapping.json]');
  process.exit(2);
}
const mappingPath = mapArg || path.join(HERE, 'i18n-client.json');
const MAP = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));

// ---------- ZIP ----------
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
  const chunks = [], central = [];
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

// ---------- class 常量池 ----------
// 返回 { bytes, hits: [原文...] }
function patchClassUtf8(bytes) {
  if (bytes.readUInt32BE(0) !== 0xcafebabe) return { bytes, hits: [] };
  const n = bytes.readUInt16BE(8);
  const out = [Buffer.from(bytes.subarray(0, 10))];
  let p = 10;
  const hits = [];
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      const start = p + 3;
      const val = bytes.subarray(start, start + len).toString('utf8');
      if (Object.prototype.hasOwnProperty.call(MAP, val)) {
        const nb = Buffer.from(MAP[val], 'utf8');
        const hdr = Buffer.alloc(3);
        hdr[0] = 1;
        hdr.writeUInt16BE(nb.length, 1);
        out.push(hdr, nb);
        hits.push(val);
        p = start + len;
        continue;
      }
      out.push(Buffer.from(bytes.subarray(p, start + len)));
      p = start + len;
    } else if (tag === 3 || tag === 4) { out.push(Buffer.from(bytes.subarray(p, p + 5))); p += 5; }
    else if (tag === 5 || tag === 6) { out.push(Buffer.from(bytes.subarray(p, p + 9))); p += 9; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) { out.push(Buffer.from(bytes.subarray(p, p + 3))); p += 3; }
    else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) { out.push(Buffer.from(bytes.subarray(p, p + 5))); p += 5; }
    else if (tag === 15) { out.push(Buffer.from(bytes.subarray(p, p + 4))); p += 4; }
    else throw new Error(`unknown cp tag ${tag} @${p}`);
  }
  out.push(Buffer.from(bytes.subarray(p)));
  return { bytes: hits.length ? Buffer.concat(out) : bytes, hits };
}

const buf = fs.readFileSync(inArg);
const entries = readEntries(buf);
let total = 0;
const seen = new Set();
for (const e of entries) {
  if (!e.name.endsWith('.class')) continue;
  const { bytes, hits } = patchClassUtf8(e.data);
  if (hits.length) {
    e.data = bytes;
    total += hits.length;
    hits.forEach(h => seen.add(h));
    console.log(`patched ${e.name}: ${hits.length} 条`);
  }
}
writeJar(entries, outArg);
const missed = Object.keys(MAP).filter(k => !seen.has(k));
console.log(`完成: ${total} 处文案 -> 中文；映射共 ${Object.keys(MAP).length} 条`);
if (missed.length) {
  console.log(`未命中 ${missed.length} 条（可能不在本 jar 或文本已变）:`);
  for (const m of missed) console.log('  -', m.slice(0, 90));
}
console.log(`输出: ${path.resolve(outArg)}`);
