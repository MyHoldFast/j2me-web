// 等级经验：数据来自官方资料库的「角色升级经验一览表」。
//
// 数据来源（可复现）：
//   GET https://www.fooapp.com/empire/library/data/exp/
//   该页是助手 App 内置的资料库之一，索引在
//   https://www.fooapp.com/empire/library/library.json → data/exp/
//   抓下来解析成 src/data/exp-table.json（1..65 级，原表就到这里）。
//
// 为什么用外部表而不是公式：
//   原表前 20 级是平滑二次曲线（160/400/720/1120…差值 +240/+320…），
//   但 41/42/43 级出现跳变（244816 / 348400 / 443040，41→42 只 +10%，
//   42→43 却 +61%），明显是分段手填。拟合公式一定对不上，直接存表最准。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TABLE_FILE = path.join(HERE, 'data', 'exp-table.json');

let TABLE = {};

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(TABLE_FILE, 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      const lv = Number(k);
      const exp = Number(v);
      if (Number.isFinite(lv) && lv > 0 && Number.isFinite(exp) && exp > 0) out[lv] = exp;
    }
    return out;
  } catch {
    return {};
  }
}

TABLE = load();

export function hasTable() {
  return Object.keys(TABLE).length > 0;
}

export function maxTableLevel() {
  const keys = Object.keys(TABLE).map(Number);
  return keys.length ? Math.max(...keys) : 0;
}

/**
 * 当前等级升到下一级所需经验。
 * 表外（>65）按最后一档的 1.2 倍增长外推——原表 41~50 段的平均增速也在 1.2 附近。
 */
export function expToNext(level) {
  const lv = Math.max(1, Number(level) || 1);
  if (TABLE[lv]) return TABLE[lv];
  const maxLv = maxTableLevel();
  if (!maxLv) return 100 + lv * 50;   // 表缺失时的兜底（旧公式）
  let v = TABLE[maxLv];
  for (let l = maxLv + 1; l <= lv; l += 1) v = Math.round(v * 1.2);
  return v;
}

/** 表内曲线（调试/文档用） */
export function expTable() {
  return { ...TABLE };
}

/**
 * 加经验并结算升级（可连升多级）。
 * @param {{level:number, exp:number, expMax?:number}} p
 * @param {number} gain
 * @returns {{level:number, exp:number, expMax:number, levelUps:number}}
 */
export function applyExp(p = {}, gain = 0) {
  let level = Math.max(1, Number(p.level ?? 1) || 1);
  let exp = Math.max(0, Number(p.exp ?? 0) || 0) + Math.max(0, Number(gain) || 0);
  let levelUps = 0;
  // 防御性上限：一次最多连升 20 级，避免异常经验导致死循环
  while (levelUps < 20 && exp >= expToNext(level)) {
    exp -= expToNext(level);
    level += 1;
    levelUps += 1;
  }
  return { level, exp, expMax: expToNext(level), levelUps };
}
