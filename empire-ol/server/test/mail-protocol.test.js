// 邮件列表行（be）与 id 宽度对拍（12-13 复核）。
// 证据：
//   bi.b `case 20` + `ai.bg == 100` → `ai.x(byte[],Vector)` @ ai.java:4613-4632：
//     行 = `[u8 a][utf c][i32 b]`；`a` 是**有符号字节**（255 → -1 会被当特殊分隔项），
//     列表里 `b > 0` 显示 "(N Unread)"（bi.java:7246-7250）。
//   回读 id：`xread_mail <id>`（bi.java:9957）、`xalteropenmail <id>`（bi.java:19276）都是整数解析。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleInventory } from '../src/handlers.js';
import * as mail from '../src/mail.js';

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  return { pid: String(p.id), player: accounts.findPlayer(p.id) };
}

/** ai.x(byte[], Vector) 复刻 */
function parseBeList(buf) {
  assert.equal(buf[0], 20, '响应头 20');
  assert.equal(buf.readInt16BE(1), 0, 'status>=0');
  let p = 3;
  const n = buf.readUInt8(p); p += 1;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = buf.readInt8(p); p += 1;                       // ★ 有符号字节
    const len = buf.readUInt16BE(p); p += 2;
    const c = buf.subarray(p, p + len).toString('utf8'); p += len;
    const b = buf.readInt32BE(p); p += 4;
    rows.push({ a, c, b });
  }
  assert.equal(p, buf.length, `字节必须恰好消费完：${p}/${buf.length}`);
  return rows;
}

test('邮件 id 落在 1..254（be.a 是 i8，255 会变 -1）', () => {
  const a = newPlayer('mail-id');
  for (let i = 0; i < 3; i++) {
    mail.send(a.player, { title: `信${i}`, body: 'x' });
  }
  const rows = mail.protocolRows(a.player).map(mail.toProtocolRow ? (m => m) : (m => m));
  const ids = rows.map(r => r.a);
  assert.deepEqual([...new Set(ids)].length, 3, '三封信 id 互不相同');
  for (const id of ids) {
    assert.ok(id >= 1 && id <= 254, `id 必须落在 1..254，实际 ${id}`);
    assert.notEqual(id, 255, '255 在客户端是 -1（特殊项）');
  }
});

test('列表行 `b` 是未读标记（读信后归 0）', () => {
  const a = newPlayer('mail-unread');
  const m = mail.send(a.player, { title: '未读信', body: '正文' });
  let [row] = parseBeList(handleInventory({ pid: a.pid, type: '100' })).filter(r => r.a === Math.min(254, Number(m.id)));
  assert.ok(row, `列表里应有 id=${m.id} 的信`);
  assert.equal(row.b, 1, '未读 → b=1（客户端显示 "N Unread"）');
  assert.equal(row.c, '未读信', 'c 是标题');

  mail.read(a.player, m.id);
  accounts.updatePlayer(a.pid, { mail: a.player.mail });
  [row] = parseBeList(handleInventory({ pid: a.pid, type: '100' })).filter(r => r.a === Number(m.id));
  assert.equal(row.b, 0, '已读 → b=0');
});

test('用 u8 id 回读命中同一封信；历史字符串 id 仍可解析', () => {
  const a = newPlayer('mail-read');
  const m = mail.send(a.player, { title: '可读性', body: 'x' });
  const id = Number(m.id);
  assert.ok(id <= 254);

  const hit = mail.read(a.player, id);
  assert.equal(hit?.title, '可读性', '整数 id 必须命中');

  // 模拟旧存档：字符串 id
  a.player.mail.push({ id: 'mail_abc_7', title: '旧信', body: '', at: Date.now(), items: [], gold: 0 });
  const legacy = mail.read(a.player, 'mail_abc_7');
  assert.equal(legacy?.title, '旧信', '字符串 id 仍然命中（numericId 兼容）');
});