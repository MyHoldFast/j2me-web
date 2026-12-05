#!/usr/bin/env node
// 扫描 JAR 中 class 常量池里的 URL / 主机地址，输出可 patch 的位置。
// 用法: node tools/scan-urls.mjs [jar路径]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const jar = process.argv[2] || path.resolve('empireonli_fzakjph5.jar');

// 最小 ZIP 中央目录解析
function readEntries(buf) {
  const entries = [];
  let off = 0;
  // 找 EOCD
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
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    entries.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// CONSTANT_Utf8 = 1: u1 tag + u2 len + bytes
// 返回 {value, offsetOfBytes}  offsetOfBytes 指向 class 文件内的绝对位置
function scanUtf8(bytes) {
  const out = [];
  if (bytes.readUInt32BE(0) !== 0xcafebabe) return out;
  const n = bytes.readUInt16BE(8);
  let p = 10;
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      const start = p + 3;
      const val = bytes.subarray(start, start + len).toString('utf8');
      out.push({ value: val, cpIndex: i, offset: start, len });
      p = start + len;
    } else if (tag === 3 || tag === 4) p += 5;
    else if (tag === 5 || tag === 6) { p += 9; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) p += 3;
    else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) p += 5;
    else if (tag === 15) p += 4;
    else throw new Error(`unknown cp tag ${tag} at ${p}`);
  }
  return out;
}

const buf = fs.readFileSync(jar);
const entries = readEntries(buf);
const findings = [];
for (const e of entries) {
  if (!e.name.endsWith('.class')) continue;
  for (const c of scanUtf8(e.data)) {
    if (/https?:\/\/|:\d{2,5}\/|lakoo|fooapp|\/m\/h\?/.test(c.value)) {
      findings.push({ class: e.name, cpIndex: c.cpIndex, offset: c.offset, len: c.len, value: c.value });
    }
  }
}
console.log(JSON.stringify({ jar, totalClasses: entries.filter(e => e.name.endsWith('.class')).length, findings }, null, 2));
