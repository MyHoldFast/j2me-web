// r=56 / r=55：Top 菜单的分类表与排行榜行（12-13 语义修正）。
//
// 客户端解析器复刻（要求逐字节消费完）：
//   r=56: ai.e(byte[]) @ ai.java:4129
//         [u8 56][i16 count][(u8 code, UTF name) × count]
//   r=55: ai.C(byte[],Vector) @ ai.java:5561
//         [u8 55][i16 status][i16 count][(i32 id, UTF name, i32 value) × count]
//
// 以前 r=56 回 256 条 UI 文案、r=55 回「已学技能」：Top 菜单会变成 256 条乱分类，
// 点进去看到自己的技能——假接通。这里把两端锁死。
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStringTable, handleRankList, accounts } from '../src/handlers.js';
import { CATEGORIES, categoryEntries, rowsOf } from '../src/rankings.js';
import { rankRowsResponse } from '../src/protocol.js';

/** 复刻 ai.e(byte[])：分类表 */
function parseR56(buf) {
  let p = 0;
  const head = buf[p++];
  const count = buf.readInt16BE(p); p += 2;
  assert.ok(count >= 0, 'count 负数在客户端是错误消息分支');
  const rows = [];
  for (let i = 0; i < count; i++) {
    const code = buf[p++];
    const len = buf.readUInt16BE(p); p += 2;
    const name = buf.subarray(p, p + len).toString('utf8'); p += len;
    rows.push({ code, name });
  }
  return { head, count, rows, consumed: p };
}

/** 复刻 ai.C(byte[],Vector)：排行榜一页 */
function parseR55(buf) {
  let p = 0;
  const head = buf[p++];
  const status = buf.readInt16BE(p); p += 2;
  assert.ok(status >= 0, 'status 负数在客户端是错误消息分支');
  const count = buf.readInt16BE(p); p += 2;
  const rows = [];
  for (let i = 0; i < count; i++) {
    const id = buf.readInt32BE(p); p += 4;
    const len = buf.readUInt16BE(p); p += 2;
    const name = buf.subarray(p, p + len).toString('utf8'); p += len;
    const value = buf.readInt32BE(p); p += 4;
    rows.push({ id, name, value });
  }
  return { head, status, count, rows, consumed: p };
}

function makePlayer(tag, patch = {}) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const made = accounts.createPlayer(`uid-${t}`, `榜${t.slice(-6)}`, {});
  assert.equal(made.ok, true);
  Object.assign(made.player, patch);
  return made.player;
}

// ── r=56：分类表 ──────────────────────────────────────────────────

test('r=56 字段序 = [56][i16 count][(u8 code, UTF name)]，且逐字节消费完', () => {
  const buf = handleStringTable();
  const got = parseR56(buf);
  assert.equal(got.head, 56);
  assert.equal(got.count, CATEGORIES.length);
  assert.equal(got.consumed, buf.length, '必须恰好消费完，不能多读也不能少读');
  assert.deepEqual(got.rows, CATEGORIES.map(c => ({ code: c.code, name: c.name })));
  // code 是 u8，必须唯一且非 0（0 之外都可用，但重复会让 ai.g(name) 反查歧义）
  const codes = got.rows.map(r => r.code);
  assert.equal(new Set(codes).size, codes.length, '分类 code 不能重复');
  assert.ok(codes.every(c => c > 0 && c < 256), 'code 必须落在 u8 正区间（i8 读出来也不能 ≤0）');
});

test('r=56 的 categoryEntries 直接可被 stringTableResponse 编码', () => {
  assert.deepEqual(categoryEntries(), [[1, '等级榜'], [2, '战力榜'], [3, '金币榜'], [4, '竞技场榜']]);
});

// ── r=55：排行榜行 ────────────────────────────────────────────────

test('r=55 字段序 = [55][i16 status][i16 count][(i32 id, UTF name, i32 value)]', () => {
  const buf = rankRowsResponse([
    { id: 7, name: '甲', value: 42 },
    { id: 9, name: '乙', value: 41 },
  ]);
  const got = parseR55(buf);
  assert.equal(got.head, 55);
  assert.equal(got.status, 0);
  assert.equal(got.count, 2);
  assert.deepEqual(got.rows, [{ id: 7, name: '甲', value: 42 }, { id: 9, name: '乙', value: 41 }]);
  assert.equal(got.consumed, buf.length);
});

test('金币榜按金币降序，value 就是金币（客户端只画 name | value）', () => {
  const a = makePlayer('rk-a', { level: 5, gold: 100, maxHp: 50, atk: 5, def: 2 });
  const b = makePlayer('rk-b', { level: 9, gold: 999, maxHp: 90, atk: 9, def: 3 });
  const c = makePlayer('rk-c', { level: 3, gold: 500, maxHp: 30, atk: 3, def: 1 });

  const rows = rowsOf(3, [a, b, c], { page: 0, size: 20 });
  assert.deepEqual(rows.map(r => r.name), [b.name, c.name, a.name], '金币榜降序');
  assert.deepEqual(rows.map(r => r.value), [999, 500, 100]);
});

test('等级榜 / 竞技场榜 / 战力榜各用自己的分数口径', () => {
  const a = makePlayer('rk2-a', { level: 12, gold: 10, arenaPoints: 30, maxHp: 100, atk: 10, def: 10 });
  const b = makePlayer('rk2-b', { level: 20, gold: 10, arenaPoints: 10, maxHp: 100, atk: 10, def: 10 });
  const players = [a, b];

  assert.deepEqual(rowsOf(1, players).map(r => r.value), [20, 12], '等级榜取 level');
  assert.deepEqual(rowsOf(4, players).map(r => r.value), [30, 10], '竞技场榜取 arenaPoints');
  const power = rowsOf(2, players);
  assert.ok(power[0].value > power[1].value, '战力榜按加权战力降序');
  assert.equal(power[0].value, 20 * 100 + 10 * 10 + 10 * 10 + 100);
  // 未知分类回退等级榜（客户端 ai.g 只会给合法 code，但别让异常 code 502）
  assert.deepEqual(rowsOf(250, players).map(r => r.value), [20, 12]);
});

test('分页：客户端 20/页，page=0 取前 20，越界页回空（客户端画 "0 条"）', () => {
  const players = Array.from({ length: 25 }, (_, i) =>
    makePlayer(`rk-page-${i}`, { level: i + 1, gold: i, maxHp: 1, atk: 1, def: 1 }));
  const p0 = rowsOf(3, players, { page: 0, size: 20 });
  const p1 = rowsOf(3, players, { page: 1, size: 20 });
  const p9 = rowsOf(3, players, { page: 9, size: 20 });
  assert.equal(p0.length, 20);
  assert.equal(p1.length, 5);
  assert.equal(p9.length, 0);
});

test('handler 端：r=55 一页能被客户端解析器完全消费，且不再是技能表', () => {
  // 全量测试里 accounts 可能已载入别的用例写的角色，所以不假设自己排第一，
  // 只断言「本角色出现在金币榜里，且 value 就是它的金币」。
  const me = makePlayer('rk-h', { level: 8, gold: 777, maxHp: 80, atk: 8, def: 4 });
  // 定位自己所在的页（全量运行时 accounts 里可能有几百个别的角色）
  const all = rowsOf(3, accounts.state.players, { page: 0, size: 100000 });
  const page = Math.floor(all.findIndex(r => r.id === Number(me.id)) / 20);
  const buf = handleRankList({ r: '55', type: '3', page: String(Math.max(0, page)) });
  const got = parseR55(buf);
  assert.equal(got.head, 55);
  assert.equal(got.consumed, buf.length);
  const mine = got.rows.find(r => r.id === Number(me.id));
  assert.ok(mine, '自己的角色应出现在金币榜首页');
  assert.equal(mine.name, me.name, '行是角色（不是技能名）');
  assert.equal(mine.value, 777, 'value 就是金币');
  assert.ok(got.rows.every(r => typeof r.value === 'number' && r.value >= 0), 'value 是分数');
});