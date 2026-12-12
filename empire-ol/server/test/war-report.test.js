// r=27 国家战争窗口（ai.r(byte[],StringBuffer) @ ai.java:3961-4015）。
//
// 客户端读取顺序：
//   u8 head → i16 status → u8 mode → i16 n
//   mode 1: n × (i32 a, UTF b, i16 c, i16 i)    标题「War state」列 国家名/国力/兵力
//   mode 2/3: n × 3×UTF                          「See fighting」/「Information base」
// ★ 以前把 r=33 的战利品塞进 mode1（国家名位置显示物品名），语义完全错位；
//   现在 mode1 来自 social.warRows()，mode2/3 没有内容就回空列表（客户端 size<=0 不弹窗）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleBattleReport } from '../src/handlers.js';
import * as social from '../src/social.js';
import { liveops } from '../src/liveopsStore.js';

function parseR27(buf) {
  let p = 0;
  const head = buf.readUInt8(p++);
  const status = buf.readInt16BE(p); p += 2;
  if (status < 0) {
    const len = buf.readUInt16BE(p); p += 2;
    const msg = buf.subarray(p, p + len).toString('utf8'); p += len;
    return { head, status, msg, mode: null, rows: [], consumed: p };
  }
  const mode = buf.readUInt8(p++);
  const n = buf.readInt16BE(p); p += 2;
  const rows = [];
  for (let i = 0; i < n; i++) {
    if (mode === 1) {
      const a = buf.readInt32BE(p); p += 4;
      const len = buf.readUInt16BE(p); p += 2;
      const b = buf.subarray(p, p + len).toString('utf8'); p += len;
      const c = buf.readInt16BE(p); p += 2;
      const ii = buf.readInt16BE(p); p += 2;
      rows.push({ a, b, c, i: ii });
    } else {
      const u = [];
      for (let k = 0; k < 3; k++) {
        const len = buf.readUInt16BE(p); p += 2;
        u.push(buf.subarray(p, p + len).toString('utf8')); p += len;
      }
      rows.push(u);
    }
  }
  return { head, status, mode, rows, consumed: p };
}

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return accounts.createPlayer(`uid-${t}`, `战${t.slice(-6)}`, {}).player;
}

test('r=27 type=1 无战争：mode=1 空列表，字节消费完', () => {
  const b = handleBattleReport({ type: '1' });
  const got = parseR27(b);
  assert.equal(got.head, 27);
  assert.equal(got.status, 0);
  assert.equal(got.mode, 1);
  assert.equal(got.rows.length, 0);
  assert.equal(got.consumed, b.length);
});

test('r=27 type=1 有战争：按交战方返回国家名/国库/兵力（不再是战利品）', () => {
  const a = newPlayer('war-a');
  const b = newPlayer('war-b');
  const na = social.createNation(a, `甲${Date.now() % 100000}`);
  const nb = social.createNation(b, `乙${Date.now() % 100000}`);
  assert.equal(na.ok, true);
  assert.equal(nb.ok, true);
  liveops.state.nations[String(na.nation.id)].treasury = 500;
  const war = social.declareWar(a, nb.nation.id, 300);
  assert.equal(war.ok, true, JSON.stringify(war));

  const buf = handleBattleReport({ type: '1' });
  const got = parseR27(buf);
  assert.equal(got.mode, 1);
  assert.equal(got.consumed, buf.length);
  assert.ok(got.rows.length >= 2, '攻守双方各一行（可能含其它测试的战争）');
  const names = got.rows.map(r => r.b);
  assert.ok(names.includes(na.nation.name));
  assert.ok(names.includes(nb.nation.name));
  // 窗口 129 只显示三列（bi.java:12031 只有「返回」），行首 a 不参与交互，
  // social 的国家 id 是字符串，Number() 后为 0 也不影响渲染。
  const mine = got.rows.filter(r => r.b === na.nation.name || r.b === nb.nation.name);
  assert.equal(mine.length, 2);
  for (const r of mine) {
    assert.ok(r.c >= 0, '国力（国库）');
    assert.equal(r.i, 300, '兵力 = 战争储备');
  }

  // 结算后本场不再出现在「战争状态」里
  social.settleWar(war.war.id, na.nation.id);
  const after = parseR27(handleBattleReport({ type: '1' }));
  assert.equal(after.rows.some(r => r.b === na.nation.name), false);
  assert.equal(after.rows.some(r => r.b === nb.nation.name), false);
});

test('r=27 type=2/3：空列表但 mode 原样回传，客户端不弹窗', () => {
  for (const type of ['2', '3']) {
    const b = handleBattleReport({ type });
    const got = parseR27(b);
    assert.equal(got.mode, Number(type));
    assert.equal(got.rows.length, 0);
    assert.equal(got.consumed, b.length);
  }
});