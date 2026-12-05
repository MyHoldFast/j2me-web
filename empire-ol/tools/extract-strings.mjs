#!/usr/bin/env node
// 从 J2ME JAR 的 /t4 /t5 资源提取完整字符串表。
// 证据：bs.java `bs.a(String)` 读法 + bi.java:6177 `bs.a = bs.b("/t4")`
// 格式：[i32 count][UTF-8 modified × count]
// 用法: node tools/extract-strings.mjs <jar> <out.json>
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , jarPath, outPath] = process.argv;
if (!jarPath || !outPath) {
  console.error('usage: node extract-strings.mjs <jar> <out.json>');
  process.exit(2);
}

function readEntries(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString();
    const lNameLen = buf.readUInt16LE(lho + 26);
    const lExtraLen = buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(lho + 30 + lNameLen + lExtraLen, lho + 30 + lNameLen + lExtraLen + csize);
    entries.push({ name, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// Java DataInputStream.readUTF: [u16 byteLen][modified UTF-8 bytes]
function readUTF(buf, offset) {
  if (offset + 2 > buf.length) return null;
  const len = buf.readUInt16BE(offset);
  if (offset + 2 + len > buf.length) return null;
  // 简化：直接按 UTF-8 解码（J2ME 字符串表通常是普通中文/英文）
  const s = buf.subarray(offset + 2, offset + 2 + len).toString('utf8');
  return { value: s, next: offset + 2 + len };
}

// bs.b(String) 格式（bs.java:62-82 + t4/t5 实际字节）：
// [u16 dataStart][u16 offsets × (dataStart-2)/2][u16 count @ dataStart-2][ modified UTF × count ]
// dataStart = 第一个 u16（t4=68），它既是字符串数据起点，也是 offset 表长度基数
function parseTable(buf) {
  if (buf.length < 6) return null;
  const dataStart = buf.readUInt16BE(0);
  if (dataStart < 4 || dataStart > buf.length) return null;
  const offsetCount = (dataStart - 2) >> 1;
  const offsets = [];
  for (let i = 0; i < offsetCount; i++) offsets.push(buf.readUInt16BE(2 + i * 2));
  const countPos = dataStart - 2;
  const count = buf.readUInt16BE(countPos);
  let p = dataStart;
  const out = [];
  for (let i = 0; i < count; i++) {
    const r = readUTF(buf, p);
    if (!r) break;
    out.push(r.value);
    p = r.next;
  }
  return { dataStart, offsetCount, offsets, count, parsed: out.length, bytesUsed: p, strings: out };
}

const entries = readEntries(fs.readFileSync(jarPath));
const result = {};
for (const name of ['t4', 't5']) {
  const e = entries.find(x => x.name === name);
  if (!e) { console.error(`missing ${name}`); continue; }
  // bs.b(String) 直接把资源当 DataInputStream 读，所以第 4 字节就是 count
  const t = parseTable(e.data);
  result[name] = { size: e.data.length, ...t };
  console.log(`${name}: size=${e.data.length} count=${t?.count} parsed=${t?.parsed} bytesUsed=${t?.bytesUsed}`);
}
fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(`written -> ${outPath}`);
