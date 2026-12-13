#!/usr/bin/env node
// 把 branding/assets/*.svg 渲染成客户端/站点需要的 PNG。
//
// 依赖一个 Chromium（Chrome / Chromium / Edge 均可）。用无头模式按精确视口截图，
// 这样 SVG 里的中文字体、渐变和透明背景都能正确落到 PNG。
//
// 用法：
//   node branding/render-assets.mjs
//   CHROME_BIN=/path/to/chrome node branding/render-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(HERE, 'assets');

const CANDIDATES = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'google-chrome',
  'chromium',
  'chromium-browser',
  'msedge',
].filter(Boolean);

function findChrome() {
  for (const bin of CANDIDATES) {
    if (bin.includes(path.sep) && fs.existsSync(bin)) return bin;
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (!r.error && r.status === 0) return bin;
  }
  return null;
}

const TARGETS = [
  { svg: 'title-screen.svg',   png: 'title-screen.png',   width: 240, height: 320, transparent: false },
  { svg: 'client-icon.svg',    png: 'client-icon.png',    width: 48,  height: 48,  transparent: false },
  { svg: 'client-logo.svg',    png: 'client-logo.png',    width: 79,  height: 112, transparent: true },
  { svg: 'client-wordmark.svg', png: 'client-wordmark.png', width: 120, height: 63, transparent: true },
  { svg: 'logo-mark.svg',      png: 'logo-mark-512.png',  width: 512, height: 512, transparent: true },
  { svg: 'logo-wordmark.svg',  png: 'logo-wordmark-720.png', width: 720, height: 180, transparent: true },
  // 客户端 /BG.png：130×130，原版是 “Handler's Mod by dzebb” 水印，必须换成自有标识。
  { svg: 'background.svg',      png: 'background.png',     width: 130, height: 130, transparent: true },
];

const chrome = findChrome();
if (!chrome) {
  console.error('找不到 Chromium/Chrome。请安装 Chrome，或用 CHROME_BIN 指定可执行文件。');
  process.exit(1);
}

let failed = 0;

for (const t of TARGETS) {
  const src = path.join(ASSETS, t.svg);
  const out = path.join(ASSETS, t.png);
  if (!fs.existsSync(src)) {
    console.error(`缺少 ${t.svg}`);
    failed++;
    continue;
  }
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--virtual-time-budget=1500',
    `--window-size=${t.width},${t.height}`,
    `--default-background-color=${t.transparent ? '00000000' : '0f1116ff'}`,
    `--screenshot=${out}`,
    pathToFileURL(src).href,
  ];
  const r = spawnSync(chrome, args, { encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(out)) {
    console.error(`渲染失败 ${t.svg}: ${r.stderr || r.stdout || `exit ${r.status}`}`);
    failed++;
  } else {
    const bytes = fs.statSync(out).size;
    console.log(`✓ ${t.png} (${t.width}×${t.height}, ${bytes} B)`);
  }
}

if (failed) {
  console.error(`\n${failed} 个资源渲染失败。`);
  process.exit(1);
}
console.log(`\n品牌资源已输出到 ${ASSETS}`);
