// r=12 心跳里的 ce 命令队列：type 4 绝对坐标 / type 12 字段布局。
//
// 证据：
//   压缩流 ce.c/ce.d @ ce.java:159/226；反序列化 ce.b(byte[]) @ ce.java:2184。
//   type 4 构造 ce.b(byte e, byte f, int pid, int m) @ ce.java:570（o=4），
//     序列化 [0]=4 [1..4]=l [5..8]=m [9]=e [10]=f [11]=g（ce.java:2762 的 case 14 同构）。
//     客户端执行 ce.java:1137-1147 → 实体 bx.b(e,f) @ bx.java:583：bp=e, bq=f, br=bs=*24。
//   type 12 序列化 ce.java:2391：e=[9], i=[10..11], l=[1..4], m=[5..8]。
//
// ★ 真机抓包（/tmp/empire-capture/requests.jsonl）里 r=12 的 d 只有 4 种 type：
//   1/2/4/12/50；其中 type4 样本 `0400000013 00002329 03 04 00`，
//   即 l=19、m=9001、e=3、f=4 —— 证明 type 4 带的是**格坐标 (e,f)**，
//   以前 `moveCommandsOf` 只认 1/2，这个绝对坐标被整条丢弃（服务端会把玩家拉回去）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accounts, handleHeartbeat, playerFor, resetPlayerPosition,
} from '../src/handlers.js';
import { world } from '../src/world.js';
import { decodeCommandQueue } from '../src/commands.js';

const MAP = '1';

/** 把真机记录的 8 字节记录（type+[5..11]）换成指定 pid 的队列头 */
function queue(pid, ...recordHex) {
  const head = Buffer.alloc(4);
  head.writeInt32BE(Number(pid) || 0, 0);
  return head.toString('hex') + recordHex.join('');
}

// 真机抓包原样记录
const REC_ABS_POS = '0400002329030400'; // type4: m=9001, e=3, f=4
const REC_TYPE12 = '0c00450945200000'; // type12: m=4524357, e=32, i=0

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const p = accounts.createPlayer(`uid-${t}`, `位${t.slice(-6)}`, {}).player;
  playerFor(p.id, world.getMap(1));
  resetPlayerPosition(p.id);
  return p;
}

test('真机样本解码：type4 带格坐标，type12 字段按 ce.java:2391 落位', () => {
  const q4 = decodeCommandQueue(queue(19, REC_ABS_POS)).commands[0];
  assert.equal(q4.type, 4);
  assert.equal(q4.mapped, true);
  assert.deepEqual(
    { l: q4.fields.l, m: q4.fields.m, e: q4.fields.e, f: q4.fields.f, g: q4.fields.g },
    { l: 19, m: 9001, e: 3, f: 4, g: 0 },
  );

  const q12 = decodeCommandQueue(queue(19, REC_TYPE12)).commands[0];
  assert.equal(q12.type, 12);
  assert.equal(q12.mapped, true, 'type12 以前是 unmapped，字段全丢');
  assert.deepEqual(
    { l: q12.fields.l, m: q12.fields.m, e: q12.fields.e, i: q12.fields.i },
    { l: 19, m: 4524357, e: 32, i: 0 },
  );
});

test('type 5 不在线上格式里：解码器保持 unmapped，不臆造字段', () => {
  // ce.i()/ce.b(byte[]) 的 switch 都没有 case 5（ce.java:2474 / 2184）。
  // 抓包里看到的 "5" 是 type14 命令的 e 字段（使用复活道具）。
  const c = decodeCommandQueue(queue(19, '0500000000000000')).commands[0];
  assert.equal(c.type, 5);
  assert.equal(c.mapped, false, '没有证据的 type 不允许编布局');
  assert.deepEqual(c.fields, {});
});

test('心跳 type4：服务端跟随客户端绝对格坐标（不再被拉回）', () => {
  const p = newPlayer('hb-abs');
  const map = world.getMap(1);
  const before = map.lastMove?.moved || null;
  const r = handleHeartbeat({ r: '12', pid: String(p.id), map: MAP, d: queue(p.id, REC_ABS_POS) });
  assert.equal(r[0], 12, '心跳响应头仍是 12');
  const moved = map.lastMove?.moved;
  assert.ok(moved, 'type4 必须被当成移动批次应用');
  assert.equal(moved.x, 3 * 24, 'x = e*24');
  assert.equal(moved.y, 4 * 24, 'y = f*24');
  assert.ok(moved.steps >= 1);
  assert.ok(before === null || before !== moved);
});

test('心跳：移动 + 绝对坐标混合（客户端压缩流 e5 + type4 记录）', () => {
  const p = newPlayer('hb-mix');
  const map = world.getMap(1);
  // 0xE5 = ce.c 对 type1 的压缩（0xE0|dir），dir=0 → x+1
  const d = queue(p.id, 'e5', REC_ABS_POS);
  handleHeartbeat({ r: '12', pid: String(p.id), map: MAP, d });
  const moved = map.lastMove?.moved;
  assert.ok(moved);
  assert.equal(moved.x, 3 * 24, '绝对坐标覆盖同批移动结果');
  assert.equal(moved.y, 4 * 24);
});

test('心跳：队列 pid 与请求 pid 不一致时，type4 绝对坐标也不生效', () => {
  const a = newPlayer('hb-mism-a');
  const b = newPlayer('hb-mism-b');
  const map = world.getMap(1);
  const d = queue(b.id, REC_ABS_POS); // 队列头是 b
  const before = map.lastMove?.moved;
  handleHeartbeat({ r: '12', pid: String(a.id), map: MAP, d });
  // 不一致时不会写 lastMove（引用保持不变），也就不会应用绝对坐标
  assert.equal(map.lastMove?.moved, before, 'pid 不一致必须整包丢弃（防越权改位置）');
});

test('type12 命令参与心跳队列但不会被误当成移动', () => {
  const p = newPlayer('hb-t12');
  const map = world.getMap(1);
  const decoded = decodeCommandQueue(queue(p.id, REC_TYPE12));
  assert.equal(decoded.commands.length, 1);
  assert.equal(decoded.commands[0].type, 12);

  const before = map.lastMove?.moved;
  const r = handleHeartbeat({ r: '12', pid: String(p.id), map: MAP, d: queue(p.id, REC_TYPE12) });
  assert.equal(r[0], 12);
  assert.equal(map.lastMove?.moved, before, 'type12 不是移动命令，不应写移动批次');
});