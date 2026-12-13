// 结婚 / 婚礼 / 祝福（r=50 + xwedding_* + xhome_bless，PROTOCOL §32）。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as wedding from '../src/wedding.js';
import * as economy from '../src/economy.js';
import * as push from '../src/push.js';
import { accounts, playerFor, handleMarriage, handleMainLogin } from '../src/handlers.js';
import { world } from '../src/world.js';
import { dispatchXCommand } from '../src/xcommands.js';

function makePlayer(tag, gold = 0) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const made = accounts.createPlayer(`uid-${t}`, `婚${t.slice(-6)}`, {});
  assert.equal(made.ok, true);
  playerFor(made.player.id, world.getMap(1));
  if (gold) economy.grantGold(made.player, gold, { reason: 'test' });
  return made.player;
}

function reset() {
  wedding.clearAll();
  push.clear();
  wedding.setPlayerResolver(id => accounts.findPlayer(id));
}

function drainText(pid) {
  return push.drain(pid, 50).map(x => x.text);
}

test('结婚：双向关系 + 登录/结婚时推送 xalter_coupleid/name', () => {
  reset();
  const a = makePlayer('wa');
  const b = makePlayer('wb');
  const r = wedding.marry({ hostPid: a.id, spousePid: b.id, style: 1099 });
  assert.equal(r.ok, true);
  assert.equal(wedding.marriageOf(a.id).spousePid, String(b.id));
  assert.equal(wedding.marriageOf(b.id).spousePid, String(a.id));

  const ta = drainText(a.id);
  assert.ok(ta.some(x => x === `xalter_coupleid ${b.id}`), `应推配偶 id：${ta}`);
  assert.ok(ta.some(x => x.startsWith('xalter_couplename ')), '应推配偶名字');

  // 登录时重推（离线期间队列为空）
  push.clear(a.id);
  handleMainLogin({ pid: String(a.id), map: '1' });
  const login = drainText(a.id);
  assert.ok(login.some(x => x === `xalter_coupleid ${b.id}`), 'r65 登录重推配偶');
});

test('婚礼申请：已婚玩家扣 399 金主持，列表出现该时段；重复申请拒绝', () => {
  reset();
  const a = makePlayer('ha', 1000);
  const b = makePlayer('hb');
  assert.equal(wedding.marry({ hostPid: a.id, spousePid: b.id }).ok, true);

  const r = wedding.apply(a, { style: 1099, slot: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.hosted, true);
  assert.equal(economy.goldOf(a), 601, '扣除 399 金');
  assert.ok(wedding.slotRows(1099, { mode: 2 }).some(x => x.d === 3 && x.c === 1));
  assert.equal(wedding.slotRows(1099, { mode: 3 }).length, 20, '申请列表固定 20 个时段');

  const again = wedding.apply(a, { style: 1099, slot: 4 });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already_scheduled');

  const single = makePlayer('hs');
  const no = wedding.apply(single, { style: 1099, slot: 5 });
  assert.equal(no.ok, false);
  assert.equal(no.reason, 'not_married');
});

test('祝福：加入婚礼 → 祝福计数、重复祝福拒绝、本人不能祝福自己', () => {
  reset();
  const a = makePlayer('ba', 1000);
  const b = makePlayer('bb');
  const guest = makePlayer('bg');
  const other = makePlayer('bo');
  assert.equal(wedding.marry({ hostPid: a.id, spousePid: b.id }).ok, true);
  const hosted = wedding.apply(a, { style: 2099, slot: 1 });
  assert.equal(hosted.ok, true);

  const joined = wedding.apply(guest, { style: 2099, slot: 1 });
  assert.equal(joined.ok, true);
  assert.equal(joined.joined, true);

  const one = wedding.bless(guest.id, hosted.weddingId);
  assert.equal(one.ok, true);
  assert.equal(one.count, 1);
  assert.equal(wedding.bless(guest.id, hosted.weddingId).reason, 'already_blessed');
  assert.equal(wedding.bless(a.id, hosted.weddingId).reason, 'own_wedding');

  // 另一个玩家祝福
  assert.equal(wedding.bless(other.id, hosted.weddingId).count, 2);

  const summary = wedding.summaryOf(a.id);
  assert.equal(summary.blessings, 2);
  assert.ok(summary.seconds > 0, '距开始还有时间');

  const rows = wedding.blessingRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].a, hosted.weddingId);
  assert.equal(rows[0].d, 2);
});

test('仪式：invite/ready/start/vows/candy 推送客户端命令', () => {
  reset();
  const a = makePlayer('ca', 1000);
  const b = makePlayer('cb');
  const guest = makePlayer('cg');
  wedding.marry({ hostPid: a.id, spousePid: b.id });
  const hosted = wedding.apply(a, { style: 1099, slot: 2 });

  assert.equal(wedding.invite(a.id, guest.id).ok, true);
  assert.ok(drainText(guest.id).some(x => x.includes('婚礼邀请')), '被邀请者收到提示');

  push.clear(a.id);
  assert.equal(wedding.ready(guest.id).ok, true);
  assert.ok(drainText(a.id).some(x => x === 'xalter_wedding_ready 1'), '主持人收到准备人数');

  push.clear(a.id);
  assert.equal(wedding.start(a.id).ok, true);
  assert.ok(drainText(a.id).some(x => x === 'xalter_wedding_state 0'), '开始婚礼推状态 0');

  push.clear(a.id);
  assert.equal(wedding.vows(a.id).ok, true);
  assert.ok(drainText(a.id).some(x => x === 'xalter_wedding_state 1'), '宣誓推状态 1');

  assert.equal(wedding.start(guest.id).reason, 'no_wedding');
  assert.equal(wedding.candy(a.id).ok, true);
  assert.equal(hosted.weddingId > 0, true);
});

test('离婚：双向清除并推 xalter_coupleid 0', () => {
  reset();
  const a = makePlayer('da');
  const b = makePlayer('db');
  wedding.marry({ hostPid: a.id, spousePid: b.id });
  push.clear(a.id);
  push.clear(b.id);
  const r = wedding.divorce(a.id);
  assert.equal(r.ok, true);
  assert.equal(wedding.marriageOf(a.id), null);
  assert.equal(wedding.marriageOf(b.id), null);
  for (const pid of [a.id, b.id]) {
    const texts = drainText(pid);
    assert.ok(texts.includes('xalter_coupleid 0'), `应清空配偶：${texts}`);
  }
});

test('xcommands：xhome_bless / xwedding_apply 走真实状态', () => {
  reset();
  const a = makePlayer('xa', 1000);
  const b = makePlayer('xb');
  const guest = makePlayer('xg');
  wedding.marry({ hostPid: a.id, spousePid: b.id });

  const apply = dispatchXCommand(a, 'xwedding_apply 1099 6');
  assert.equal(apply.handled, true);
  assert.equal(apply.result.ok, true);
  assert.equal(apply.result.hosted, true);

  const bless = dispatchXCommand(guest, `xhome_bless ${apply.result.weddingId}`);
  assert.equal(bless.handled, true);
  assert.equal(bless.result.ok, true);
  assert.equal(bless.result.count, 1);
});

// ── r=50 逐字节复刻（ai.f/g/h）──────────────────────────────────────
function reader(b, start = 0) {
  let p = start;
  return {
    get pos() { return p; },
    u8() { return b.readUInt8(p++); },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    i32() { const v = b.readInt32BE(p); p += 4; return v; },
    utf() { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; },
  };
}

test('r=50 type=1：ai.f 布局，字节恰好消费完', () => {
  reset();
  const a = makePlayer('m1', 1000);
  const b = makePlayer('m1b');
  const g = makePlayer('m1g');
  wedding.marry({ hostPid: a.id, spousePid: b.id });
  const w = wedding.apply(a, { style: 2099, slot: 0 });
  wedding.bless(g.id, w.weddingId);

  const buf = handleMarriage({ pid: String(a.id), type: '1' });
  const r = reader(buf);
  assert.equal(r.u8(), 50);
  assert.equal(r.i16(), 0);
  assert.equal(r.u8(), 0);
  assert.equal(r.i16(), 1, '祝福数');
  assert.ok(r.i16() > 0, '距开始秒数');
  assert.equal(r.pos, buf.length);
});

test('r=50 type=0/2/3：ai.h/ai.g 布局，字节恰好消费完', () => {
  reset();
  const a = makePlayer('m2', 1000);
  const b = makePlayer('m2b');
  wedding.marry({ hostPid: a.id, spousePid: b.id });
  wedding.apply(a, { style: 1099, slot: 7 });

  const b0 = handleMarriage({ pid: String(a.id), type: '0' });
  let r = reader(b0);
  assert.equal(r.u8(), 50);
  const n0 = r.i16();
  assert.equal(n0, 1);
  assert.equal(r.u8(), 0);
  for (let i = 0; i < n0; i++) {
    r.i32(); r.utf(); r.utf(); r.i16();
  }
  assert.equal(r.pos, b0.length, 'type0 消费完');

  for (const type of ['2', '3']) {
    const buf = handleMarriage({ pid: String(a.id), type, mapid: '1099' });
    r = reader(buf);
    assert.equal(r.u8(), 50);
    const n = r.i16();
    assert.ok(n > 0, `type${type} 有行`);
    assert.equal(r.u8(), 0);
    r.i32();
    for (let i = 0; i < n; i++) {
      r.i32(); r.i32(); r.utf(); r.i32(); r.utf(); r.u8(); r.u8(); r.utf();
    }
    assert.equal(r.pos, buf.length, `type${type} 消费完`);
    if (type === '3') assert.equal(n, 20, '申请列表 20 个时段');
    if (type === '2') assert.equal(n, 1, '婚礼列表只有已占用时段');
  }
});

test('Web 求婚：propose → accept 建立婚姻；reject 清理请求', () => {
  reset();
  const a = makePlayer('pa');
  const b = makePlayer('pb');
  const c = makePlayer('pc');

  const p1 = wedding.propose(a.id, b.id, { style: 1099 });
  assert.equal(p1.ok, true);
  assert.equal(wedding.propose(a.id, b.id).reason, 'already_pending');
  assert.equal(wedding.marriageOf(a.id), null, '求婚不直接建立婚姻');

  const inbox = wedding.proposalsFor(b.id);
  assert.equal(inbox.incoming.length, 1);
  assert.equal(inbox.incoming[0].fromPid, String(a.id));

  const accepted = wedding.acceptProposal(b.id, a.id);
  assert.equal(accepted.ok, true);
  assert.equal(wedding.marriageOf(a.id).spousePid, String(b.id));
  assert.equal(wedding.proposalsFor(b.id).incoming.length, 0, '接受后清空请求');

  const p2 = wedding.propose(c.id, a.id);
  assert.equal(p2.ok, false);
  assert.equal(p2.reason, 'target_married');

  // 另一对：拒绝
  const d = makePlayer('pd');
  const p3 = wedding.propose(d.id, c.id);
  assert.equal(p3.ok, true);
  assert.equal(wedding.rejectProposal(c.id, d.id).ok, true);
  assert.equal(wedding.proposalsFor(c.id).incoming.length, 0);
  assert.equal(wedding.marriageOf(d.id), null);
});

test('登录时提示待处理求婚', () => {
  reset();
  const a = makePlayer('na');
  const b = makePlayer('nb');
  wedding.propose(a.id, b.id);
  push.clear(b.id);
  handleMainLogin({ pid: String(b.id), map: '1' });
  assert.ok(drainText(b.id).some(x => x.includes('求婚请求')), '登录提示待处理求婚');
});
