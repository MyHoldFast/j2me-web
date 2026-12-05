#!/usr/bin/env node
// 把 J2ME JAR 里的服务器地址常量 patch 成本地地址。
// 只改 CONSTANT_Utf8 的字节内容（同长度替换或用 \0 填充），不改字节码结构。
//
// 用法:
//   EMPIRE_SERVER_HOST=127.0.0.1 EMPIRE_SERVER_PORT=18790 \
//   node tools/patch-jar.mjs <输入jar> <输出jar>
//
// 原理: av.g[] 与 bi.a 是 URL 常量。客户端逻辑里有 "http://" + av.e[n] 的拼接，
// 所以 av.e[] 的元素应是 "host:port/m/h?" 形式（不带 http://）。
// 这里把所有 URL 常量统一替换为 http://<host>:<port>/m/h?，
// 保留尾部 \0 填充以维持 constant_pool 长度不变（class 文件格式要求）。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const [, , inArg, outArg] = process.argv;
if (!inArg || !outArg) {
  console.error('usage: EMPIRE_SERVER_HOST=... EMPIRE_SERVER_PORT=... node patch-jar.mjs <in.jar> <out.jar>');
  process.exit(2);
}
const HOST = process.env.EMPIRE_SERVER_HOST || '127.0.0.1';
const PORT = process.env.EMPIRE_SERVER_PORT || '18790';
const NEW_URL = `http://${HOST}:${PORT}/m/h?`;
console.log(`目标地址: ${NEW_URL} (${Buffer.byteLength(NEW_URL)} 字节)`);

// ---- ZIP 读写（保留原压缩方式）----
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
    const usize = buf.readUInt32LE(p + 24);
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
    entries.push({ name, method, data, csize, usize });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function writeJar(entries, out) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const dosTime = 0x5800, dosDate = 0x5a21; // 固定时间戳，保证可复现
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

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}

// ---- 遍历 CONSTANT_Utf8 并原地替换 ----
// 常量池项长度可以改变：class 内部对常量的引用全部是 cp_index，不是字节偏移。
// 做法：逐项重建 constant_pool，遇到目标 URL 就写入新值（可长可短），其余原样复制。
function patchClassUtf8(bytes, url) {
  if (bytes.readUInt32BE(0) !== 0xcafebabe) return bytes;
  const n = bytes.readUInt16BE(8);
  const out = [Buffer.from(bytes.subarray(0, 10))];
  let p = 10, changed = 0;
  // 两种形态都要覆盖：
  //   1) 带协议  http://host:port/m/h?      （av.g[] 等）
  //   2) 裸地址  host:port/m/h?             （av.e[]，客户端自己拼 "http://" + av.e[n]）
  // 只匹配第 1 种是漏 patch 的根因：av.e[] 会一直指向旧端口 → 客户端连错服务。
  const URL_RE = /^https?:\/\/(?:\d{1,3}(?:\.\d{1,3}){3}|[a-zA-Z][\w.-]*):\d{1,5}\/m\/h\?$/;
  const BARE_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-zA-Z][\w.-]*):\d{1,5}\/m\/h\?$/;
  const BARE_URL = url.replace(/^https?:\/\//, '');
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      const start = p + 3;
      const val = bytes.subarray(start, start + len).toString('utf8');
      if (URL_RE.test(val) || BARE_RE.test(val)) {
        const nb = Buffer.from(BARE_RE.test(val) ? BARE_URL : url, 'utf8');
        const hdr = Buffer.alloc(3);
        hdr[0] = 1;
        hdr.writeUInt16LE(0, 1); // 占位，下面按 BE 写
        hdr.writeUInt16BE(nb.length, 1);
        out.push(hdr, nb);
        changed++;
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
    else throw new Error(`unknown cp tag ${tag}`);
  }
  out.push(Buffer.from(bytes.subarray(p)));
  return changed ? Buffer.concat(out) : bytes;
}

const buf = fs.readFileSync(inArg);
const entries = readEntries(buf);
let total = 0;
for (const e of entries) {
  if (!e.name.endsWith('.class')) continue;
  const patched = patchClassUtf8(e.data, NEW_URL);
  if (patched !== e.data) {
    const count = (patched.length - e.data.length);
    console.log(`patched ${e.name}: 常量池重建 (${count >= 0 ? '+' : ''}${count} 字节)`);
    e.data = patched;
    total++;
  }
}
writeJar(entries, outArg);
console.log(`完成: ${total} 处 URL -> ${NEW_URL}`);
console.log(`输出: ${path.resolve(outArg)}`);
