// 验证 patch 后 class 常量池里的 URL 语义正确（尾随 NUL 是否在字符串内）
// 这是协议链路的第一道关卡：若 J2ME 把 NUL 当 URL 字符，patch 方案就得改。
import fs from 'node:fs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

const jarPath = process.argv[2] || '/tmp/empire-patched.jar';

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

function utf8Constants(bytes) {
  const out = [];
  const n = bytes.readUInt16BE(8);
  let p = 10;
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      const start = p + 3;
      out.push({ len, raw: bytes.subarray(start, start + len), value: bytes.subarray(start, start + len).toString('utf8') });
      p = start + len;
    } else if (tag === 3 || tag === 4) p += 5;
    else if (tag === 5 || tag === 6) { p += 9; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) p += 3;
    else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) p += 5;
    else if (tag === 15) p += 4;
    else throw new Error(`tag ${tag}`);
  }
  return out;
}

const entries = readEntries(fs.readFileSync(jarPath));
const urls = [];
for (const e of entries.filter(x => x.name === 'av.class' || x.name === 'bi.class')) {
  for (const c of utf8Constants(e.data)) {
    if (c.value.startsWith('http://127.0.0.1')) urls.push({ class: e.name, ...c });
  }
}

assert.ok(urls.length >= 6, `期望 >=6 个本地 URL，实际 ${urls.length}`);
for (const u of urls) {
  const effective = u.value.replace(/\0+$/, '');
  console.log(`${u.class} len=${u.len} value=${JSON.stringify(u.value)} effective=${effective}`);
  assert.equal(effective, 'http://127.0.0.1:8090/m/h?');
}
console.log('OK: 所有 URL 常量的有效字符串都指向本地服务');
