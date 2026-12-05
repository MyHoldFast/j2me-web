#!/usr/bin/env node
// patch av.class 的 <clinit>：把 av.d / av.e 从 null 改成预置的单元素数组。
//
// 为什么需要（证据）：
//   - av.d[]/av.e[] 是「区服名 / 区服地址」对，av.g() @ av.java:887 从 RMS "mmo2" 读
//   - 首次启动 RMS 为空 → av.d/av.e 保持 null
//   - 登录时 bi.java:3678 `av.a(av.d, av.aX)` 返回 -1 → 报 "Choose the wrong area"
//   - 所以必须预置，否则永远进不了游戏
//
// 改法：<clinit> 里原指令是
//   20: aconst_null           (0x01)
//   21: putstatic #247        (0xB3 0x00 0xF7)   → d = null
//   24: aconst_null
//   25: putstatic #248        → e = null
// 替换成 new String[]{...}。class 内部引用全是 cp_index，常量池只能追加，
// 所以追加常量不影响既有索引；<clinit> 是直线代码无跳转，插入后无需重算偏移。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [, , inJar, outJar, hostArg, portArg] = process.argv;
if (!inJar || !outJar) {
  console.error('usage: node patch-av-static.mjs <in.jar> <out.jar> [host] [port]');
  process.exit(2);
}
const HOST = hostArg || process.env.EMPIRE_SERVER_HOST || 'host.docker.internal';
const PORT = portArg || process.env.EMPIRE_SERVER_PORT || '18790';
const SERVER_ADDR = `${HOST}:${PORT}/m/h?`;   // av.e 元素不带 http://（客户端会自己拼）
const ZONE_NAME = 'Local';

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

function writeJar(entries, out) {
  const chunks = [], central = [];
  let offset = 0;
  const dosTime = 0x5800, dosDate = 0x5a21;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const payload = zlib.deflateRawSync(e.data, { level: 9 });
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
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
    c.writeUInt16LE(8, 10);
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

// ---------- class 解析 ----------
const CP_SIZES = { 3: 5, 4: 5, 5: 9, 6: 9, 7: 3, 8: 3, 9: 5, 10: 5, 11: 5, 12: 5, 15: 4, 16: 3, 17: 5, 18: 5, 19: 3, 20: 3 };

function parseConstantPool(b) {
  const count = b.readUInt16BE(8);
  const items = [];   // {index, tag, offset, size, value?}
  let p = 10;
  for (let i = 1; i < count; i++) {
    const tag = b[p];
    let size;
    if (tag === 1) size = 3 + b.readUInt16BE(p + 1);
    else if (tag === 5 || tag === 6) { size = 9; }
    else size = CP_SIZES[tag];
    if (!size) throw new Error(`unknown cp tag ${tag} @${p}`);
    const item = { index: i, tag, offset: p, size };
    if (tag === 1) item.value = b.subarray(p + 3, p + size).toString('utf8');
    items.push(item);
    p += size;
    if (tag === 5 || tag === 6) i++;  // long/double 占两格
  }
  return { count, items, end: p };
}

function utf8Item(str) {
  const data = Buffer.from(str, 'utf8');
  const b = Buffer.alloc(3 + data.length);
  b[0] = 1;
  b.writeUInt16BE(data.length, 1);
  data.copy(b, 3);
  return b;
}
function stringItem(utf8Index) {
  const b = Buffer.alloc(3); b[0] = 8; b.writeUInt16BE(utf8Index, 1); return b;
}

function patchAvClass(bytes) {
  const { count, items, end: cpEnd } = parseConstantPool(bytes);
  const findUtf8 = (s) => items.find(i => i.tag === 1 && i.value === s);
  const findFieldPutStatic = (name) => {
    // 找 Fieldref → 需要 NameAndType → 简化为：用 javap 已知的 #247/#248
    return null;
  };

  // 追加两个字符串常量
  const extra = [];
  let nextIndex = count;
  const addString = (s) => {
    if (findUtf8(s)) {
      const u = findUtf8(s);
      const strItem = items.find(i => i.tag === 8 && bytes.readUInt16BE(i.offset + 1) === u.index);
      if (strItem) return strItem.index;
    }
    const utf8Idx = nextIndex++;
    extra.push(utf8Item(s));
    const strIdx = nextIndex++;
    extra.push(stringItem(utf8Idx));
    return strIdx;
  };
  const idxZone = addString(ZONE_NAME);
  const idxAddr = addString(SERVER_ADDR);

  // java/lang/String 的 Class 项（已存在则复用）
  const utfString = findUtf8('java/lang/String');
  if (!utfString) throw new Error('java/lang/String 常量不存在');
  let classStringIdx = items.find(i => i.tag === 7 && bytes.readUInt16BE(i.offset + 1) === utfString.index)?.index;
  if (!classStringIdx) {
    classStringIdx = nextIndex++;
    const b = Buffer.alloc(3); b[0] = 7; b.writeUInt16BE(utfString.index, 1); extra.push(b);
  }

  const ldcFor = (idx) => idx <= 255
    ? Buffer.from([0x12, idx])
    : Buffer.from([0x13, (idx >> 8) & 0xff, idx & 0xff]);

  // 生成 new String[]{v} 的字节码
  const makeArray = (valueIdx, putstaticRef) => {
    const put = Buffer.from([0xB3, (putstaticRef >> 8) & 0xff, putstaticRef & 0xff]);
    return Buffer.concat([
      Buffer.from([0x04]),                                     // iconst_1
      Buffer.from([0xBD, (classStringIdx >> 8) & 0xff, classStringIdx & 0xff]), // anewarray
      Buffer.from([0x59]),                                     // dup
      Buffer.from([0x03]),                                     // iconst_0
      ldcFor(valueIdx),                                        // ldc
      Buffer.from([0x53]),                                     // aastore
      put,
    ]);
  };

  // 找 <clinit> 方法（name "<clinit>"，desc "()V"）
  // 注意：static initializer 不由 NameAndType 引用，所以不需要查 CONSTANT_NameAndType
  const utfClinit = findUtf8('<clinit>');
  const utfVoidV = findUtf8('()V');
  if (!utfClinit || !utfVoidV) throw new Error('找不到 <clinit> 常量');

  // 遍历 methods 找 <clinit>
  let p = cpEnd;
  p += 6;                                  // access_flags + this_class + super_class
  const ifaceCount = bytes.readUInt16BE(p); p += 2 + ifaceCount * 2;
  const fieldCount = bytes.readUInt16BE(p); p += 2;
  for (let i = 0; i < fieldCount; i++) {
    p += 6;
    const ac = bytes.readUInt16BE(p); p += 2;
    for (let a = 0; a < ac; a++) { const len = bytes.readUInt32BE(p + 2); p += 6 + len; }
  }
  const methodCount = bytes.readUInt16BE(p); p += 2;
  let target = null;
  for (let i = 0; i < methodCount; i++) {
    const mStart = p;
    const access = bytes.readUInt16BE(p);
    const nameIdx = bytes.readUInt16BE(p + 2);
    const descIdx = bytes.readUInt16BE(p + 4);
    p += 6;
    const attrCount = bytes.readUInt16BE(p); p += 2;
    const attrs = [];
    for (let a = 0; a < attrCount; a++) {
      const aStart = p;
      const aNameIdx = bytes.readUInt16BE(p);
      const aLen = bytes.readUInt32BE(p + 2);
      attrs.push({ aStart, aNameIdx, aLen, dataStart: p + 6 });
      p += 6 + aLen;
    }
    if (nameIdx === utfClinit.index && descIdx === utfVoidV.index) {
      target = { mStart, attrs, mEnd: p };
      break;
    }
  }
  if (!target) throw new Error('methods 里找不到 <clinit>');

  const utfCode = findUtf8('Code');
  const codeAttr = target.attrs.find(a => a.aNameIdx === utfCode.index);
  if (!codeAttr) throw new Error('<clinit> 没有 Code 属性');

  const code = bytes.subarray(codeAttr.dataStart, codeAttr.dataStart + codeAttr.aLen);
  const maxStack = code.readUInt16BE(0);
  const maxLocals = code.readUInt16BE(2);
  const codeLen = code.readUInt32BE(4);
  const codeStart = codeAttr.dataStart + 8;
  const body = bytes.subarray(codeStart, codeStart + codeLen);

  // 校验期望的原始字节：aconst_null; putstatic #247; aconst_null; putstatic #248
  const patD = Buffer.from([0x01, 0xB3, 0x00, 0xF7]);
  const patE = Buffer.from([0x01, 0xB3, 0x00, 0xF8]);
  const posD = body.indexOf(patD);
  const posE = body.indexOf(patE);
  if (posD < 0 || posE < 0) {
    throw new Error(`av.class 结构与预期不符（d@${posD} e@${posE}），拒绝改动`);
  }
  if (posE !== posD + 4) throw new Error('d/e 初始化不连续，需要人工处理');

  const newD = makeArray(idxZone, 0x00F7);
  const newE = makeArray(idxAddr, 0x00F8);
  const replaced = Buffer.concat([
    body.subarray(0, posD),
    newD,
    newE,
    body.subarray(posD + 8),
  ]);
  const newMaxStack = Math.max(maxStack, 4);

  // 重建 Code 属性
  const codeTail = code.subarray(8 + codeLen);  // exception_table + attributes
  const excLen = codeLen === 0 ? 0 : (() => {
    // exception_table_length 紧跟 code[]
    if (codeTail.length < 2) return 0;
    const n = codeTail.readUInt16BE(0);
    return 2 + n * 8;
  })();
  const tailKeep = codeTail.subarray(excLen);   // attributes 原样保留

  const newCodeBody = Buffer.alloc(8);
  newCodeBody.writeUInt16BE(newMaxStack, 0);
  newCodeBody.writeUInt16BE(maxLocals, 2);
  newCodeBody.writeUInt32BE(replaced.length, 4);

  const newCodeAttrLen = 8 + replaced.length + excLen + tailKeep.length;
  const newCodeAttrHdr = Buffer.alloc(6);
  newCodeAttrHdr.writeUInt16BE(codeAttr.aNameIdx, 0);
  newCodeAttrHdr.writeUInt32BE(newCodeAttrLen, 2);

  // 重组：cp 前段 + 追加常量 + cp 后所有内容（替换 <clinit> Code 属性）
  const beforeCpEnd = bytes.subarray(0, 8);
  const cpBody = bytes.subarray(10, cpEnd);
  const newCount = count + extra.length;
  const cpCountBuf = Buffer.alloc(2);
  cpCountBuf.writeUInt16BE(newCount, 0);

  const afterCp = bytes.subarray(cpEnd);
  // 在 afterCp 里替换 Code 属性内容
  const relCodeAttrDataStart = codeAttr.dataStart - cpEnd;
  const relCodeAttrEnd = codeAttr.dataStart + codeAttr.aLen - cpEnd;
  const rebuiltAfter = Buffer.concat([
    afterCp.subarray(0, relCodeAttrDataStart),
    newCodeBody, replaced, codeTail.subarray(0, excLen), tailKeep,
    afterCp.subarray(relCodeAttrEnd),
  ]);

  // 注意：<clinit> 的 Code 属性 header（6 字节）在 dataStart 之前，需要改长度
  const hdrStartRel = codeAttr.aStart - cpEnd;
  const rebuiltFinal = Buffer.concat([
    afterCp.subarray(0, hdrStartRel),
    newCodeAttrHdr,
    afterCp.subarray(hdrStartRel + 6, relCodeAttrDataStart),
    newCodeBody, replaced, codeTail.subarray(0, excLen), tailKeep,
    afterCp.subarray(relCodeAttrEnd),
  ]);

  return {
    result: Buffer.concat([
      beforeCpEnd,
      cpCountBuf,
      cpBody,
      Buffer.concat(extra),
      rebuiltFinal,
    ]),
    info: { idxZone, idxAddr, classStringIdx, posD, codeLen: replaced.length, maxStack: newMaxStack },
  };
}

const buf = fs.readFileSync(inJar);
const entries = readEntries(buf);
const av = entries.find(e => e.name === 'av.class');
if (!av) throw new Error('JAR 里没有 av.class');
const { result, info } = patchAvClass(av.data);
av.data = result;
writeJar(entries, outJar);
console.log('patched av.class <clinit>:');
console.log(`  av.d = new String[]{${JSON.stringify(ZONE_NAME)}}   (cp#${info.idxZone})`);
console.log(`  av.e = new String[]{${JSON.stringify(SERVER_ADDR)}}  (cp#${info.idxAddr})`);
console.log(`  aconst_null 位置 ${info.posD}, 新 code 长度 ${info.codeLen}, max_stack ${info.maxStack}`);
console.log(`输出: ${path.resolve(outJar)}`);
