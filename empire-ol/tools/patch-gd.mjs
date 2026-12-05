#!/usr/bin/env node
// 小游戏文案汉化（thin wrapper）——译文统一放在 analysis/i18n-zh.json 的 "gd" 键。
//
// 核心逻辑已移入 tools/localize.mjs 的 replaceGdStrings()（RES 表 fmt='gd'），
// 与 t1/t2/t4/t5 共用同一条 --apply 命令。本脚本保留用于单独重跑 gd：
//
//   node tools/patch-gd.mjs [in.jar] [out.jar]
//
// gd 格式（依据 ai.d(int) @ ai.java:235-330 两分支解析器，实测验证）：
//   [u16 n2=bc段边界]  ← cd 分支 skip(n2) 定位用；bc 段内唯一绝对偏移
//   bc 段：  [UTF a][u8 n][UTF b×n][u8 n][UTF e×n][二进制字段...]
//   cd 段：  [UTF a][u8 n][UTF c×n 招式][二进制字段...][u8 n][UTF b×n UI]
import fs from 'node:fs';
import path from 'node:path';
import { readEntries, writeJar, replaceGdStrings } from './localize.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CONFIG = path.join(ROOT, 'analysis/i18n-zh.json');
const inJar = process.argv[2] || path.join(ROOT, 'build/empire-zh-local.jar');
const outJar = process.argv[3] || inJar;

const tr = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).gd || {};
if (!Object.keys(tr).length) throw new Error(`${CONFIG} 里没有 gd 译文`);

const entries = readEntries(fs.readFileSync(inJar));
const e = entries.find(x => x.name === 'game/gd');
if (!e) throw new Error('JAR 里没有 game/gd');

const r = replaceGdStrings(e.data, tr);
e.data = r.data;
writeJar(entries, outJar);
console.log(`game/gd: 替换 ${r.replaced}/${r.total} 条（未命中的已应用过，幂等），bc 段增量 ${r.delta}`);
console.log(`输出 ${outJar}`);
