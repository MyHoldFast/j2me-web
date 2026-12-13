#!/usr/bin/env node
// 把 JAR 里残留的原作品牌 / 商标 / 厂商资源替换成 branding/branding.json 定义的品牌。
//
// 覆盖四层：
//   1) META-INF/MANIFEST.MF —— MIDlet-Name / Vendor / Description，删掉原厂付费与推广地址
//   2) t1/t2/t4/t5 文本表   —— 逐条应用 legacy.replacements（lakoo / Empire / ©2009…）
//   3) class 常量池          —— 重建 CONSTANT_Utf8，替换 UI 文案里的品牌词
//   4) 图片资源             —— title/title.png、logo/*.png、icon.png
//
// 用法：
//   node tools/apply-branding.mjs <in.jar> <out.jar>
//   BRAND_CONFIG=/path/to/custom.json node tools/apply-branding.mjs in.jar out.jar
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readEntries, writeJar, parseTable, buildTable, parseArray, buildArray,
} from './localize.mjs';
import { branding, applyBrandText, REPO_ROOT } from '../server/src/branding.js';

const [, , inArg, outArg] = process.argv;
if (!inArg || !outArg) {
  console.error('usage: node tools/apply-branding.mjs <in.jar> <out.jar>');
  process.exit(2);
}

const assetPath = key => {
  const rel = branding.assets?.[key];
  if (!rel) throw new Error(`branding.assets.${key} 未配置`);
  const abs = path.resolve(REPO_ROOT, rel);
  if (!fs.existsSync(abs)) throw new Error(`品牌资源不存在: ${abs}（先运行 node branding/render-assets.mjs）`);
  return abs;
};

function pngSize(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file} 不是 PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

// ---- 1) MANIFEST ----
function patchManifest(entry) {
  const text = entry.data.toString('utf8');
  const lines = text.split(/\r?\n/).filter(Boolean);
  const client = branding.client;
  const product = branding.product;
  const keep = [];
  const removed = [];
  for (const line of lines) {
    const key = line.slice(0, line.indexOf(':')).trim();
    if (key === 'lakoo' || key === 'lakoo2' || key === 'MIDlet-Install-Notify') {
      removed.push(key);
      continue;
    }
    if (key === 'MIDlet-Vendor') { keep.push(`MIDlet-Vendor: ${client.vendor}`); continue; }
    if (key === 'MIDlet-Name') { keep.push(`MIDlet-Name: ${client.midletName}`); continue; }
    if (key === 'MIDlet-Description') { keep.push(`MIDlet-Description: ${client.description}`); continue; }
    if (key === 'MIDlet-1') { keep.push(`MIDlet-1: ${client.midletName}, /icon.png, mi.MainMidlet`); continue; }
    if (key === 'MIDlet-Delete-Confirm') {
      keep.push(`MIDlet-Delete-Confirm: ${product.fullNameEn} (${product.website})`);
      continue;
    }
    keep.push(line);
  }
  entry.data = Buffer.from(`${keep.join('\r\n')}\r\n`, 'utf8');
  return { removed, changed: true };
}

// ---- 2) t1/t2（Array）与 t4/t5（Table）----
const TEXT_TABLES = {
  t1: 'a', t2: 'a', t4: 'b', t5: 'b',
};

function patchTextTable(entry, fmt) {
  const original = fmt === 'a' ? parseArray(entry.data) : parseTable(entry.data);
  let changed = 0;
  const next = original.map(s => {
    const v = applyBrandText(s);
    if (v !== s) changed++;
    return v;
  });
  if (changed) entry.data = fmt === 'a' ? buildArray(next) : buildTable(next);
  return changed;
}

// ---- 3) class 常量池 ----
// 统一替换品牌词。裸 "lakoo" 是旧 WAP 支付渠道键（本项目不做充值），
// 替换成当前品牌不会影响主流程；留着反而是可被检索到的原作品牌。
const BRAND_CONSTANT_RE = /Empire|lakoo|拉阔|帝国|©2009|©2011|Pinoyden|HUI 2\.02|More Handler App|211\.147\.250\.193|gmp\.i139\.cn|10\.0\.0\.172|lkt\/bbs|Handler's Mod|dzebb|mzoneph|ykhandler/;

function patchClassUtf8(bytes) {
  if (bytes.readUInt32BE(0) !== 0xcafebabe) return { data: bytes, changed: 0 };
  const n = bytes.readUInt16BE(8);
  const out = [Buffer.from(bytes.subarray(0, 10))];
  let p = 10, changed = 0;
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      const start = p + 3;
      const val = bytes.subarray(start, start + len).toString('utf8');
      if (BRAND_CONSTANT_RE.test(val)) {
        const next = applyBrandText(val);
        if (next !== val) {
          const nb = Buffer.from(next, 'utf8');
          const hdr = Buffer.alloc(3);
          hdr[0] = 1;
          hdr.writeUInt16BE(nb.length, 1);
          out.push(hdr, nb);
          changed++;
          p = start + len;
          continue;
        }
      }
      out.push(Buffer.from(bytes.subarray(p, start + len)));
      p = start + len;
    } else if (tag === 3 || tag === 4) { out.push(Buffer.from(bytes.subarray(p, p + 5))); p += 5; }
    else if (tag === 5 || tag === 6) { out.push(Buffer.from(bytes.subarray(p, p + 9))); p += 9; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) { out.push(Buffer.from(bytes.subarray(p, p + 3))); p += 3; }
    else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) { out.push(Buffer.from(bytes.subarray(p, p + 5))); p += 5; }
    else if (tag === 15) { out.push(Buffer.from(bytes.subarray(p, p + 4))); p += 4; }
    else throw new Error(`unknown constant pool tag ${tag}`);
  }
  out.push(Buffer.from(bytes.subarray(p)));
  return changed ? { data: Buffer.concat(out), changed } : { data: bytes, changed: 0 };
}

// ---- 4) 图片 ----
const IMAGE_SLOTS = [
  { entry: 'title/title.png', asset: 'titleScreen', width: 240, height: 320 },
  { entry: 'icon.png', asset: 'clientIcon', width: 48, height: 48 },
  { entry: 'logo/0.png', asset: 'clientLogo', width: 79, height: 112 },
  { entry: 'logo/1.png', asset: 'clientWordmark', width: 120, height: 63 },
  // 原版启动水印 “Handler's Mod by dzebb”，不能留在客户端里。
  { entry: 'BG.png', asset: 'background', width: 130, height: 130 },
];

// ---- 5) 残留品牌检查 ----
// 只要还有一个可被检索到的旧品牌词，就不产出 JAR：避免“看起来换了、实际还有”的回归。
const FORBIDDEN = [
  ['lakoo', /lakoo/i],
  ['拉阔', /拉阔/],
  ['Empire', /Empire/],
  ['帝国', /帝国/],
  ['©2009', /©2009/],
  ['©2011', /©2011/],
  ['Pinoyden', /Pinoyden/i],
  ['HUI 2.02', /HUI 2\.02/],
  ['More Handler App', /More Handler App/],
  ['dzebb', /dzebb/i],
  ['mzoneph', /mzoneph/i],
  ['ykhandler', /ykhandler/i],
  ['211.147.250.193', /211\.147\.250\.193/],
  ['gmp.i139.cn', /gmp\.i139\.cn/],
  ['lkt/bbs', /lkt\/bbs/],
];

function classUtf8(bytes) {
  const out = [];
  if (bytes.length < 10 || bytes.readUInt32BE(0) !== 0xcafebabe) return out;
  const n = bytes.readUInt16BE(8);
  let p = 10;
  for (let i = 1; i < n; i++) {
    const tag = bytes[p];
    if (tag === 1) {
      const len = bytes.readUInt16BE(p + 1);
      out.push(bytes.subarray(p + 3, p + 3 + len).toString('utf8'));
      p += 3 + len;
    } else if (tag === 3 || tag === 4) p += 5;
    else if (tag === 5 || tag === 6) { p += 9; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) p += 3;
    else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) p += 5;
    else if (tag === 15) p += 4;
    else throw new Error(`unknown constant pool tag ${tag} in class`);
  }
  return out;
}

function checkResidualBrand() {
  const hits = [];
  const check = (where, text) => {
    if (text == null) return;
    for (const [label, re] of FORBIDDEN) {
      if (re.test(String(text))) hits.push(`${where}: ${label}`);
    }
  };
  const manifest = byName.get('META-INF/MANIFEST.MF');
  if (manifest) check('META-INF/MANIFEST.MF', manifest.data.toString('utf8'));
  for (const [name, fmt] of Object.entries(TEXT_TABLES)) {
    const e = byName.get(name);
    if (!e) continue;
    const rows = fmt === 'a' ? parseArray(e.data) : parseTable(e.data);
    rows.forEach((s, i) => check(`${name}[${i}]`, s));
  }
  for (const e of entries) {
    if (!e.name.endsWith('.class')) continue;
    for (const s of classUtf8(e.data)) check(e.name, s);
  }
  if (hits.length) {
    console.error('品牌残留检查失败：');
    for (const h of hits.slice(0, 40)) console.error(`  - ${h}`);
    if (hits.length > 40) console.error(`  ... 还有 ${hits.length - 40} 处`);
    return false;
  }
  console.log('品牌残留检查：通过（无 lakoo / 拉阔 / Empire / 帝国 / dzebb / 旧支付域名）');
  return true;
}

const entries = readEntries(fs.readFileSync(inArg));
const byName = new Map(entries.map(e => [e.name, e]));
const report = { manifest: [], text: {}, classes: [], images: [] };

const manifest = byName.get('META-INF/MANIFEST.MF');
if (manifest) report.manifest.push(...patchManifest(manifest).removed);

for (const [name, fmt] of Object.entries(TEXT_TABLES)) {
  const e = byName.get(name);
  if (!e) continue;
  const changed = patchTextTable(e, fmt);
  if (changed) report.text[name] = changed;
}

for (const e of entries) {
  if (!e.name.endsWith('.class')) continue;
  const r = patchClassUtf8(e.data);
  if (r.changed) {
    e.data = r.data;
    report.classes.push(`${e.name} (${r.changed})`);
  }
}

for (const slot of IMAGE_SLOTS) {
  const src = assetPath(slot.asset);
  const { width, height } = pngSize(src);
  if (width !== slot.width || height !== slot.height) {
    throw new Error(`${slot.asset} 尺寸 ${width}×${height}，JAR 槽位 ${slot.entry} 需要 ${slot.width}×${slot.height}`);
  }
  const e = byName.get(slot.entry);
  if (!e) {
    console.warn(`跳过 ${slot.entry}（JAR 中没有该资源）`);
    continue;
  }
  e.data = fs.readFileSync(src);
  report.images.push(slot.entry);
}

if (!checkResidualBrand()) throw new Error('品牌残留检查失败，未输出 JAR');

fs.mkdirSync(path.dirname(outArg), { recursive: true });
writeJar(entries, outArg);

console.log(`品牌: ${branding.product.name} / ${branding.product.nameEn} (${branding.legal.copyright})`);
if (report.manifest.length) console.log(`manifest: 移除 ${report.manifest.join(', ')}`);
const textEntries = Object.entries(report.text);
if (textEntries.length) console.log(`文案: ${textEntries.map(([k, v]) => `${k}×${v}`).join(', ')}`);
if (report.classes.length) console.log(`class 常量: ${report.classes.join(', ')}`);
if (report.images.length) console.log(`图片: ${report.images.join(', ')}`);
console.log(`输出: ${path.resolve(outArg)}`);
