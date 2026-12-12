// r=30/36 回合包：字段序必须与 ai.m(byte[]) @ ai.java:4835-4877 一致。
//
// 客户端读取顺序：
//   u8 head → u8 round(写入 bi.z.f) → i32 bid → i16 seconds(av.c)
//   → u8 phase(写入 bi.z.c / ai.aA) → ai.o：i16 n + n×12B + n×UTF
//   → u8 固定丢弃 → ai.u：u8 count + count×(u8,i32,UTF,u8,bytes)
//
// 相位取值来自客户端引擎 cr.a(...) @ cr.java:160-181（javap 已核对）：
//   3=双方都无可用单位、2=一方、1=另一方、4=回合≥30、5=继续。
//   所以 12 不是合法相位；本轮数、计时为 0 也会让回合制逻辑错位。
import test from 'node:test';
import assert from 'node:assert/strict';
import { battleActionResponse, battleRoundResponse } from '../src/protocol.js';
import { accounts, handleBattleAction } from '../src/handlers.js';
import { world } from '../src/world.js';

/** 复刻 ai.m(byte[]) @ ai.java:4835 */
function parseBattleRound(buf) {
  let p = 0;
  const head = buf.readUInt8(p++);
  const round = buf.readUInt8(p++);
  const bid = buf.readInt32BE(p); p += 4;
  const seconds = buf.readInt16BE(p); p += 2;
  const phase = buf.readUInt8(p++);
  const n = buf.readInt16BE(p); p += 2;
  const records = [];
  for (let i = 0; i < n; i++) { records.push(buf.subarray(p, p + 12).toString('hex')); p += 12; }
  const labels = [];
  for (let i = 0; i < n; i++) {
    const len = buf.readUInt16BE(p); p += 2;
    labels.push(buf.subarray(p, p + len).toString('utf8')); p += len;
  }
  const extra = buf.readUInt8(p++);
  const chatCount = buf.readUInt8(p++);
  const chats = [];
  for (let i = 0; i < chatCount; i++) {
    const ch = buf.readUInt8(p++);
    const pid = buf.readInt32BE(p); p += 4;
    const len = buf.readUInt16BE(p); p += 2;
    const name = buf.subarray(p, p + len).toString('utf8'); p += len;
    const raw = buf.readUInt8(p++);
    p += raw;
    chats.push({ ch, pid, name });
  }
  return { head, round, bid, seconds, phase, records, labels, extra, chats, consumed: p };
}

test('无会话兜底：回显 rnd/bid、相位 5、30s，且字节恰好消费完', () => {
  const b = battleActionResponse({ head: 36, round: 7, bid: 99, seconds: 30, phase: 5 });
  const got = parseBattleRound(b);
  assert.equal(got.head, 36, 'r=36 轮询必须回 head=36');
  assert.equal(got.round, 7, '回合数必须回显请求 rnd（不能是 0）');
  assert.equal(got.bid, 99, 'bid 必须回显');
  assert.equal(got.seconds, 30, '计时不能是 0（否则立刻超时）');
  assert.equal(got.phase, 5, '相位必须是引擎约定的 1..5，5=继续');
  assert.notEqual(got.phase, 12, '12 不是合法相位');
  assert.equal(got.records.length, 0);
  assert.equal(got.consumed, b.length, '字节恰好消费完');
});

test('handleBattleAction r=36：真实会话包 head 回 36，相位在 1..5，字节消费完', () => {
  const t = `br-${Date.now()}`;
  const p = accounts.createPlayer(`uid-${t}`, `战${t.slice(-6)}`, {}).player;
  const b = handleBattleAction({ r: '36', pid: String(p.id), map: '1', rnd: '3', bid: '7' });
  const got = parseBattleRound(b);
  assert.equal(got.head, 36);
  assert.equal(got.consumed, b.length);
  assert.ok(got.phase >= 1 && got.phase <= 5, `相位越界：${got.phase}`);
  assert.ok(got.seconds > 0, '计时必须为正');
  assert.ok(world.getMap(1), '地图存在');
});

test('battleRoundResponse 也接受 head 覆盖（r=36 复用同一布局）', () => {
  const b = battleRoundResponse({ head: 36, round: 2, bid: 3, seconds: 30, aA: 5, records: [] });
  const got = parseBattleRound(b);
  assert.equal(got.head, 36);
  assert.equal(got.round, 2);
  assert.equal(got.bid, 3);
  assert.equal(got.consumed, b.length);
});