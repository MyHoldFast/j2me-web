#!/usr/bin/env node
// 游戏文案多语言化：t4/t5 提取 → 翻译 JSON → 重打包进 JAR
//
// 格式依据（实测验证）：
//   bs.b(String) @ bs.java:62-82 读 /t4 和 /t5：
//     u16 dataStart → 用它算 (dataStart-2)>>1 个 offset 占位 → u16 count → count 个 UTF
//   offsets 表读完就丢，不参与解析，所以重打包只需 4 字节头：
//     dataStart=4 → offsetCount=1 → 循环不执行 → u16 count @偏移2 → 数据 @偏移4
//
// 逻辑安全（已核对）：
//   208 处 `equals(av.d(n))` 的比较两边都来自 t4/t5（同源），翻译不会破坏判断。
//   0 处「字面量 vs av.d」的危险比较。
//
// 用法：
//   node tools/localize.mjs --extract zh.json      导出骨架（含英文原文，供翻译）
//   node tools/localize.mjs --stats                统计覆盖率
//   node tools/localize.mjs --apply zh.json out.jar [in.jar]   应用译文重打包
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DEFAULT_SRC = process.env.EMPIRE_SRC_JAR
  || '/Users/huangqinchao/Downloads/empireonli_fzakjph5.jar';

// ---------- ZIP ----------
export function readEntries(buf) {
  const entries = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('EOCD not found');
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
    entries.push({ name, method, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}

export function writeJar(entries, out) {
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

// ---------- t4/t5 ----------
export function parseTable(buf) {
  let p = 0;
  const dataStart = buf.readUInt16BE(p); p += 2;
  const offsetCount = (dataStart - 2) >> 1;
  for (let i = 1; i < offsetCount; i++) p += 2;
  const count = buf.readUInt16BE(p); p += 2;
  const out = [];
  for (let i = 0; i < count; i++) {
    const len = buf.readUInt16BE(p); p += 2;
    out.push(buf.subarray(p, p + len).toString('utf8')); p += len;
  }
  return out;
}

export function buildTable(strings) {
  const parts = [];
  const head = Buffer.alloc(4);
  head.writeUInt16BE(4, 0);            // dataStart=4 → offsetCount=1 → 无 offset 表
  head.writeUInt16BE(strings.length, 2);
  parts.push(head);
  for (const s of strings) {
    const b = Buffer.from(s, 'utf8');
    const l = Buffer.alloc(2); l.writeUInt16BE(b.length, 0);
    parts.push(l, b);
  }
  return Buffer.concat(parts);
}

// ---------- bs.a(String) 格式（t1/t2）：[i32 count][UTF × count] ----------
// 依据 bs.java:13-42 / bs.java:44-60（a(String) 与 a(String,int) 同格式）
// Java DataInputStream.readUTF 就是 u16 长度 + UTF-8 字节（无 NUL/代理对时与标准 UTF-8 一致）
export function parseArray(buf) {
  let p = 0;
  const count = buf.readInt32BE(p); p += 4;
  const out = [];
  for (let i = 0; i < count; i++) {
    const len = buf.readUInt16BE(p); p += 2;
    out.push(buf.subarray(p, p + len).toString('utf8')); p += len;
  }
  return out;
}

export function buildArray(strings) {
  const parts = [];
  const head = Buffer.alloc(4);
  head.writeInt32BE(strings.length, 0);
  parts.push(head);
  for (const s of strings) {
    const b = Buffer.from(s, 'utf8');
    const l = Buffer.alloc(2); l.writeUInt16BE(b.length, 0);
    parts.push(l, b);
  }
  return Buffer.concat(parts);
}

// 各资源的读取格式：t4/t5 → bs.b（Table），t1/t2 → bs.a（Array），game/gd → 原文→译文 映射
const RES = {
  t4: { fmt: 'b' },
  t5: { fmt: 'b' },
  t1: { fmt: 'a' },   // 种族/职业描述 + 新手提示（创建人物界面长文案）
  t2: { fmt: 'a' },   // 属性说明（状态加点界面长文案）
  'game/gd': { fmt: 'gd', cfg: 'gd' },  // 小游戏文案（外科手术式替换）；配置键名 'gd'
};

// gd 外科手术式替换：只改 [u16 len][text] 条目，二进制区原样保留，最后修 n2 偏移。
// 依据：文件头 [u16 n2=bc段边界]，bc 段内唯一绝对偏移就是 n2；其余均为长度前缀自描述。
// 幂等：找不到原文就跳过（已应用过的情况）。
export function replaceGdStrings(data, map) {
  const keys = Object.keys(map);
  // 定位：候选位置必须满足 u16(前缀) == 文本字节数（防 'Round ' ⊂ 'Round no:  ' 假匹配）
  const findValid = (buf, key, from) => {
    const kb = Buffer.from(key, 'utf8');
    let idx = from;
    for (;;) {
      idx = buf.indexOf(kb, idx);
      if (idx < 0) return -1;
      if (idx >= 2 && buf.readUInt16BE(idx - 2) === kb.length) return idx;
      idx += 1;
    }
  };
  const firstOff = k => findValid(data, k, 0);
  const sorted = keys.filter(k => firstOff(k) >= 0).sort((x, y) => firstOff(x) - firstOff(y));
  let cursor = 0;
  const hits = [];   // { prefixOff, oldLen, newText }
  for (const old of sorted) {
    const idx = findValid(data, old, cursor);
    if (idx < 0) continue;                      // 已应用过或不存在 → 跳过
    const prefixOff = idx - 2;
    const oldLen = data.readUInt16BE(prefixOff);
    hits.push({ prefixOff, oldLen, newText: map[old] });
    cursor = idx + oldLen;
  }
  const parts = [];
  let pos = 0;
  let delta = 0;
  const BC_BOUNDARY = data.readUInt16BE(0);     // n2 = bc 段边界
  for (const h of hits) {
    parts.push(data.subarray(pos, h.prefixOff));
    const nb = Buffer.from(h.newText, 'utf8');
    const head = Buffer.alloc(2);
    head.writeUInt16BE(nb.length, 0);
    parts.push(head, nb);
    if (h.prefixOff < BC_BOUNDARY) delta += nb.length - h.oldLen;
    pos = h.prefixOff + 2 + h.oldLen;
  }
  parts.push(data.subarray(pos));
  const out = Buffer.concat(parts);
  out.writeUInt16BE(BC_BOUNDARY + delta, 0);    // ★ 修正 bc 段长度标记
  return { data: out, replaced: hits.length, total: keys.length, delta };
}
const parseBy = (fmt, buf) => fmt === 'b' ? parseTable(buf) : parseArray(buf);
const buildBy = (fmt, strings) => fmt === 'b' ? buildTable(strings) : buildArray(strings);

// ---------- 命令（仅直接调用本脚本时执行；被 import 时跳过）----------
import { pathToFileURL } from 'node:url';
const invokedDirectly = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {

const [, , mode, a1, a2, a3] = process.argv;

if (mode === '--extract') {
  const out = a1 || path.join(ROOT, 'analysis/i18n-zh.json');
  const src = a3 || DEFAULT_SRC;
  const entries = readEntries(fs.readFileSync(src));
  const tables = {};
  for (const [key, { fmt }] of Object.entries(RES)) {
    const e = entries.find(x => x.name === key);
    tables[key] = e ? parseBy(fmt, e.data) : [];
  }

  const skeleton = {
    _meta: {
      note: '把 zh 的值改成中文即可；没有提供译文的索引会保留英文原文。gd 为 {原文:译文} 映射，需手工维护。',
      format: '{"t4": {"<索引>": "<译文>"}, "t5": {...}, "t1": {...}, "t2": {...}, "gd": {"<原文>": "<译文>"}}',
      total: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
      safe: '已核对：208 处 equals(av.d(n)) 均为同源比较，翻译不会破坏逻辑判断；t1/t2 仅作展示文案',
    },
    t4: {}, t5: {}, t1: {}, t2: {},
  };
  for (const [k, v] of Object.entries(tables)) v.forEach((s, i) => { skeleton[k][i] = s; });
  fs.writeFileSync(out, JSON.stringify(skeleton, null, 1));
  console.log(`导出 ${out}`);
  for (const [k, v] of Object.entries(tables)) console.log(`  ${k} ${v.length} 条`);
  console.log('  把值改成中文后执行 --apply');
}

else if (mode === '--stats') {
  const file = a1 || path.join(ROOT, 'analysis/i18n-zh.json');
  const src = a2 || DEFAULT_SRC;
  const entries = readEntries(fs.readFileSync(src));
  const orig = {};
  for (const [key, { fmt }] of Object.entries(RES)) {
    const e = entries.find(x => x.name === key);
    orig[key] = e ? parseBy(fmt, e.data) : [];
  }
  const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [k, { fmt }] of Object.entries(RES)) {
    if (fmt === 'gd') {
      const { replaced, total } = replaceGdStrings(entries.find(x => x.name === k).data, tr[RES[k].cfg ?? k] || {});
      console.log(`${k}: 可替换 ${replaced}/${total} 条（已应用过的会显示减少，属正常）`);
      continue;
    }
    let done = 0, total = orig[k].length;
    for (let i = 0; i < total; i++) {
      const v = tr[k]?.[i];
      if (v && v !== orig[k][i]) done++;
    }
    console.log(`${k}: 已翻译 ${done}/${total} (${(done / total * 100).toFixed(1)}%)`);
  }
}

else if (mode === '--apply') {
  const trFile = a1 || path.join(ROOT, 'analysis/i18n-zh.json');
  const outJar = a2 || path.join(ROOT, 'build/empire-zh.jar');
  const srcJar = a3 || DEFAULT_SRC;
  const tr = JSON.parse(fs.readFileSync(trFile, 'utf8'));

  const entries = readEntries(fs.readFileSync(srcJar));
  let changed = 0;
  for (const [key, { fmt }] of Object.entries(RES)) {
    const e = entries.find(x => x.name === key);
    if (!e) throw new Error(`JAR 里没有 ${key}`);
    if (fmt === 'gd') {
      const r = replaceGdStrings(e.data, tr[RES[key].cfg ?? key] || {});
      e.data = r.data;
      changed += r.replaced;
      console.log(`${key}: 替换 ${r.replaced}/${r.total} 条（未命中的已应用过，幂等）`);
      continue;
    }
    const orig = parseBy(fmt, e.data);
    const next = orig.map((s, i) => {
      const v = tr[key]?.[i];
      if (v != null && v !== '' && v !== s) { changed++; return v; }
      return s;
    });
    e.data = buildBy(fmt, next);
    console.log(`${key}: ${orig.length} 条，替换 ${next.filter((s, i) => s !== orig[i]).length} 条`);
  }
  fs.mkdirSync(path.dirname(outJar), { recursive: true });
  writeJar(entries, outJar);
  console.log(`输出 ${outJar}（共替换 ${changed} 条）`);
}

else {
  console.log(`用法:
  node tools/localize.mjs --extract [out.json] [--src jar]
  node tools/localize.mjs --stats   [in.json] [--src jar]
  node tools/localize.mjs --apply   [in.json] [out.jar] [src.jar]`);
  process.exit(2);
}

} // invokedDirectly
