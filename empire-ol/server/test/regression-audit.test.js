// 12-13 回归调研：把「反编译字节码证据」固化成断言，防止再退回错误假设。
// 覆盖三个已证实的断层：
//   1) 聊天/文本裸字节段是 av.c 打包流（≈UTF-16BE），不是 UTF-8（av.java:722/753）
//   2) r13 bit1024 的载荷布局（ai.n case 1024 → ai.u @ ai.java:5336/4812）
//   3) 竞技场配对不能靠心跳推 head=35（ai.k @ ai.java:4438 只接受 head==12）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accounts, playerFor, handleMove, handleHeartbeat, handleMap,
} from '../src/handlers.js';
import { packText, unpackText } from '../src/protocol.js';
import { world } from '../src/world.js';

const map = world.getMap(1);

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold: 100, level: 10 });
  return { pid: String(p.id), player: playerFor(p.id, map) };
}

// ── 1. 文本打包：与 av.b/av.c 逐条对齐 ──────────────────────────────

test('packText 与 av.c 同形：每字符 2 字节大端，ASCII 也占两字节', () => {
  // av.java:786 「(byArray[j] & 0x80) != 0 → 0x00, byte」
  assert.deepEqual([...packText('A')], [0x00, 0x41]);
  // 你 U+4F60 / 好 U+597D —— av.c 的 3 字节 UTF-8 分支还原出的正是码点大端
  assert.deepEqual([...packText('你')], [0x4f, 0x60]);
  assert.equal(packText('你好').length, 4);
  assert.equal(packText('').length, 0);
});

test('packText ↔ unpackText 往返（unpackText 是 av.b 的复刻）', () => {
  for (const s of ['Hello', '你好世界', '王者帝国 KING·OL 12:30', '混合 ok 了 ✓']) {
    assert.equal(unpackText(packText(s)), s, `往返失败: ${s}`);
  }
});

test('av.b 的两条特殊规则：0xFEFF 填充被跳过、奇数长度丢尾字节', () => {
  // (n3,n4)==(0xFE,0xFF) → continue（av.java:729）
  assert.equal(unpackText(Buffer.from([0xfe, 0xff, 0x00, 0x41])), 'A');
  // (n & 1) == 1 → n ^= 1（av.java:725）：最后一字节被忽略
  assert.equal(unpackText(Buffer.from([0x00, 0x41, 0x00])), 'A');
});

test('packText 不产出奇数长度（截断由调用方落在偶数边界）', () => {
  for (const s of ['a', 'ab', '了', '一了', '王者帝国大陆']) {
    assert.equal(packText(s).length % 2, 0, s);
  }
});

test('代理对按原版截断（av.c 遇 4 字节 UTF-8 引导 break）', () => {
  const packed = packText('ab😀cd');
  assert.equal(unpackText(packed), 'ab', '非 BMP 之后的内容按原版行为丢弃');
});

test('直接把 UTF-8 当聊天段会被客户端解成乱码（回归反例）', () => {
  const wrong = Buffer.from('Ab', 'utf8');           // 旧实现发的是这个
  assert.notEqual(unpackText(wrong), 'Ab', 'UTF-8 裸字节经 av.b 不再是原文');
  assert.equal(unpackText(wrong), '\u4162');          // 0x41,0x62 → 3 字节分支 → U+4162
});

// ── 2. r13 bit1024 聊天段：走打包流 ────────────────────────────────

test('r13 bit1024 的聊天内容是 av.c 打包流，不是 UTF-8', () => {
  const a = newPlayer('chat-a');
  const b = newPlayer('chat-b');
  const text = '有人在吗';
  handleMap({ pid: a.pid, map: String(map.id) });        // 首次全量段（建立 baSynced）
  handleHeartbeat({ pid: b.pid, map: String(map.id), msg: text, type: '0' });

  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  assert.equal(buf[0], 13, '响应头是 13');

  const packed = packText(text);
  const utf8 = Buffer.from(text, 'utf8');
  assert.ok(buf.includes(packed), '段内应出现打包后的字节');
  assert.ok(!buf.includes(utf8), '不得再出现裸 UTF-8 字节');
});

test('竞技场配对给双方各排一条定向推送（push.notify，不经 head=35）', () => {
  const a = newPlayer('notify-a');
  const b = newPlayer('notify-b');
  handleMap({ pid: a.pid, map: String(map.id) });        // 先过首次全量段
  handleMove({ pid: a.pid, map: String(map.id), cmd: 'xapplymatch' });
  handleMove({ pid: b.pid, map: String(map.id), cmd: 'xapplymatch' });

  const hb = handleHeartbeat({ pid: a.pid, map: String(map.id) });
  assert.equal(hb[0], 12, '心跳响应保持 head=12（ai.k 会丢弃其它 head）');
  // 通知在心跳尾部（ai.k → ai.u @ ai.java:4463），不等换图/下一次 r13。
  assert.ok(hb.includes(Buffer.from('ARENA', 'utf8')), '通知发件人名 ARENA');
  assert.ok(hb.includes(packText('匹配成功')), '通知正文以打包流下发');

  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '1024' });
  assert.equal(buf[0], 13, 'r13 仍然返回 head=13');
});
