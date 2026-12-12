// r=91 op=2/3：活动选项列表与提交（客户端「Vote」/「Event Details」）。
//
// 证据：
//   bi.java:6774  a(ah)：stringArray[0]=av.d(961)（取消，id=-1），其余=ah.j[..]；
//                  selected id 来自 ah.i[..]（op=2 的 (i,j) 对）。
//   bi.java:1335  f(s,int)：选完后发 `ai.d(aid, 3) + "&arg=" + 选项 id`。
//   bi.java:8163  case 91 → 模式 3 只读 a(i16)、d(UTF)、k(UTF)，k 用
//                 av.d(962)="Vote" 弹框（bi.java:8170-8172）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleSkillInfo } from '../src/handlers.js';
import * as activities from '../src/activities.js';

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return accounts.createPlayer(`uid-${t}`, `票${t.slice(-6)}`, {}).player;
}

function reader(b, start = 0) {
  let p = start;
  return {
    get pos() { return p; },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    u8() { return b.readUInt8(p++); },
    utf() { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; },
  };
}

/** 复刻 ai.a(byte[],Vector) @ ai.java:1702 的 mode 2 */
function parseMode2(b) {
  const head = b[0];
  const status = b.readInt16BE(1);
  const r = reader(b, 3);
  const a = r.i16();
  const d = r.utf();
  const n = r.u8();
  const entries = [];
  for (let i = 0; i < n; i++) entries.push({ i: r.i16(), j: r.utf() });
  return { head, status, a, d, entries, consumed: r.pos };
}

/** 复刻 ai.a 的 mode 3 */
function parseMode3(b) {
  const head = b[0];
  const status = b.readInt16BE(1);
  const r = reader(b, 3);
  const a = r.i16();
  const d = r.utf();
  const k = r.utf();
  return { head, status, a, d, k, consumed: r.pos };
}

test('op=2 返回选项 (i,j) 列表；op=3 提交并回 Vote 消息', () => {
  activities.setActivityDefs([{
    id: 20001, name: '比武大会', desc: '投票选地图', open: true,
    options: [{ id: 11, label: '沙漠' }, { id: 12, label: '雪原' }],
  }]);
  const p = newPlayer('opt');

  const b2 = handleSkillInfo({ pid: String(p.id), op: '2', aid: '20001', map: '1' });
  const two = parseMode2(b2);
  assert.equal(two.head, 91);
  assert.equal(two.status, 2);
  assert.equal(two.consumed, b2.length, 'mode2 字节完全消费');
  assert.equal(two.a, 20001);
  assert.deepEqual(two.entries, [{ i: 11, j: '沙漠' }, { i: 12, j: '雪原' }]);

  const b3 = handleSkillInfo({ pid: String(p.id), op: '3', aid: '20001', arg: '12', map: '1' });
  const three = parseMode3(b3);
  assert.equal(three.head, 91);
  assert.equal(three.status, 3);
  assert.equal(three.consumed, b3.length, 'mode3 字节完全消费');
  assert.equal(three.a, 20001);
  assert.ok(three.k.includes('雪原'), `消息应含所选标签：${three.k}`);
  assert.equal(p.activities['20001'].vote, 12, '服务端记录选择');

  // arg=-1（取消项 av.d(961)）→ 清掉选择
  const cancel = parseMode3(handleSkillInfo({
    pid: String(p.id), op: '3', aid: '20001', arg: '-1', map: '1',
  }));
  assert.equal(cancel.status, 3);
  assert.ok(cancel.k.includes('取消'));
  assert.equal(p.activities['20001'].vote, undefined);
});

test('op=3 非法选项/未知活动：回「操作失败」且不写状态', () => {
  activities.setActivityDefs([{
    id: 20002, name: '活动', open: true, options: [{ id: 1, label: 'A' }],
  }]);
  const p = newPlayer('opt-bad');
  const bad = parseMode3(handleSkillInfo({
    pid: String(p.id), op: '3', aid: '20002', arg: '9', map: '1',
  }));
  assert.equal(bad.status, 3);
  assert.equal(bad.k, '操作失败');
  assert.equal(p.activities?.['20002']?.vote, undefined);

  const unknown = parseMode3(handleSkillInfo({
    pid: String(p.id), op: '3', aid: '29999', arg: '1', map: '1',
  }));
  assert.equal(unknown.status, 3);
  assert.equal(unknown.k, '操作失败');
});
test('op=1（id<10000）：只回 a + d 文本，字节恰好消费完', () => {
  // bi.java:8163 case 91：mode 1 → 只读 a(i16)+d(UTF)，用于 cq.d() 刷新描述。
  activities.setActivityDefs([{ id: 3001, name: '小活动', desc: '活动说明', open: true }]);
  const p = newPlayer('r91op1');
  const b = handleSkillInfo({ pid: String(p.id), op: '1', aid: '3001', map: '1' });
  assert.equal(b[0], 91);
  assert.equal(b.readInt16BE(1), 1, 'mode=1');
  const r = reader(b, 3);
  assert.equal(r.i16(), 3001);
  assert.equal(r.utf(), '活动说明');
  assert.equal(r.pos, b.length, 'mode1 字节完全消费');
});
