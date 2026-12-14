// 家园/温泉：r=51 type=1/2、r=52 温泉物品、xhome_upgrade*/xhome_get_item。
// 客户端入口证据：bi.java:9026/9075/9082（ai.a(byte), ai.I）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleHomeInfo, handleRank52 } from '../src/handlers.js';
import { dispatchXCommand } from '../src/xcommands.js';
import { world } from '../src/world.js';
import { homeOf, SPA_ITEMS } from '../src/home.js';

function newPlayer(tag = 'home') {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const acc = accounts.createPlayer(`uid-${t}`, `家${t.slice(-6)}`, {}).player;
  playerFor(acc.id, world.getMap(1));
  return acc;
}

function reader(buf, offset) {
  let p = offset;
  return {
    get pos() { return p; },
    u8() { return buf[p++]; },
    i16() { const v = buf.readInt16BE(p); p += 2; return v; },
    i32() { const v = buf.readInt32BE(p); p += 4; return v; },
    utf() { const n = buf.readUInt16BE(p); p += 2; const s = buf.toString('utf8', p, p + n); p += n; return s; },
  };
}

test('r=51 type=2 温泉：bt 布局（k/a/b/c/d/j/e/f/g/h/i）完全消费', () => {
  const p = newPlayer('spa');
  const b = handleHomeInfo({ pid: String(p.id), type: '2' });
  assert.equal(b[0], 51);
  assert.equal(b.readInt16BE(1), 0);
  const r = reader(b, 3);
  assert.equal(r.i16(), 2, 'k=2 → Home Spa（bt.k）');
  assert.equal(r.u8(), 0, 'a');
  assert.equal(r.u8(), 2, 'b = 当前等级+1（bt.a 显示 b-1）');
  assert.equal(r.i32(), 60, 'c = 升级分钟');
  assert.equal(r.i32(), SPA_ITEMS[0].id, 'd = 需求物品 id');
  assert.equal(r.utf(), SPA_ITEMS[0].name, 'j = 需求物品名');
  r.i32(); r.i32(); r.i32(); r.i32(); r.i32();
  assert.equal(r.pos, b.length, 'r51 字节完全消费');
});

test('r=52：有 pid 时回温泉可领物品列表', () => {
  const p = newPlayer('spaitems');
  const b = handleRank52({ pid: String(p.id) });
  assert.equal(b[0], 52);
  assert.equal(b.readInt16BE(1), 0);
  const n = b.readInt32BE(3);
  assert.equal(n, SPA_ITEMS.length);
  const r = reader(b, 7);
  const rows = [];
  for (let i = 0; i < n; i++) rows.push([r.i32(), r.utf()]);
  assert.deepEqual(rows, SPA_ITEMS.map(x => [x.id, x.name]));
});

test('xhome_upgrade2 提升温泉等级；xhome_get_item 每日只领一次', () => {
  const p = newPlayer('spacmd');
  const deps = { resolvePlayer: id => accounts.findPlayer(id), players: accounts.state.players || [] };
  const up = dispatchXCommand(p, 'xhome_upgrade2', deps);
  assert.equal(up.result.ok, true);
  assert.equal(homeOf(p).spaLevel, 2);
  assert.equal(handleHomeInfo({ pid: String(p.id), type: '2' }).readUInt8(6), 3,
    'b = 2+1');

  const first = dispatchXCommand(p, `xhome_get_item ${SPA_ITEMS[0].id}`, deps);
  assert.equal(first.result.ok, true);
  assert.equal(first.result.defId, SPA_ITEMS[0].id);
  assert.ok((p.bag || []).some(row => Number(row.defId) === SPA_ITEMS[0].id),
    '物品进背包');
  const again = dispatchXCommand(p, `xhome_get_item ${SPA_ITEMS[0].id}`, deps);
  assert.equal(again.result.ok, false);
  assert.equal(again.result.reason, 'already_today');
});