import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleHeartbeat } from '../src/handlers.js';
import * as wedding from '../src/wedding.js';
import * as push from '../src/push.js';
import * as chat from '../src/chat.js';
import { unpackText } from '../src/protocol.js';

wedding.setPlayerResolver(id => accounts.findPlayer(id));

// 客户端聊天框 &msg= 内的婚姻入口；不再依赖 Web /companion。
// #marry/#propose <角色名>、#accept <角色名>、#reject <角色名>。

function makePlayer(tag) {
  const acc = accounts.findOrCreate(`marry-chat-${tag}-${Math.random().toString(36).slice(2, 6)}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `婚姻${tag}${Math.random().toString(36).slice(2, 6)}`, {});
  assert.equal(made.ok, true);
  return made.player;
}

// 心跳响应尾部现在会带聊天/命令段（ai.k → ai.u @ ai.java:4463），
// 所以通知要从响应体里取，而不是从队列里取（队列已被响应消费）。
function textsOf(buf) {
  let o = 0;
  assert.equal(buf[o], 12);
  o += 5;                                   // head + tick
  const nEnt = buf.readInt16BE(o); o += 2;
  assert.equal(nEnt, 0, '心跳实体列表为空');
  const blobLen = buf.readInt16BE(o); o += 2 + blobLen;
  if (o >= buf.length) return [];
  const n = buf[o]; o += 1;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    o += 1;                                 // channel
    o += 4;                                 // pid
    const nameLen = buf.readUInt16BE(o); o += 2 + nameLen;
    const len = buf[o]; o += 1;
    out.push(unpackText(buf.subarray(o, o + len)));
    o += len;
  }
  return out;
}

test('聊天 #marry / #accept：求婚、通知、结婚都走客户端聊天', () => {
  const a = makePlayer('A');
  const b = makePlayer('B');
  push.drain(String(a.id));
  push.drain(String(b.id));

  const sent = handleHeartbeat({ pid: String(a.id), map: '1', msg: `#marry ${b.name}` });
  assert.ok(sent);
  const sentText = textsOf(sent).join('\n');
  assert.match(sentText, /已向 .* 求婚/);
  const incoming = wedding.proposalsFor(String(b.id)).incoming;
  assert.equal(incoming.length, 1, 'B 应收到求婚');
  assert.equal(incoming[0].fromPid, String(a.id));
  assert.match(sentText, /已向 .* 求婚/);
  // B 的提示在下一次心跳尾部下发
  const bNotice = textsOf(handleHeartbeat({ pid: String(b.id), map: '1' })).join('\n');
  assert.match(bNotice, /向你求婚.*#accept/);

  const accepted = handleHeartbeat({ pid: String(b.id), map: '1', msg: `#accept ${a.name}` });
  assert.ok(accepted);
  assert.equal(wedding.marriageOf(String(a.id))?.spousePid, String(b.id));
  assert.equal(wedding.marriageOf(String(b.id))?.spousePid, String(a.id));
  const aNotice = textsOf(handleHeartbeat({ pid: String(a.id), map: '1' })).join('\n');
  assert.match(aNotice, /接受了你的求婚/);
  assert.equal(wedding.proposalsFor(String(b.id)).incoming.length, 0);

  // 命令不能进世界频道
  const world = chat.historyOf('chat:global', 20).map(x => x.text).join('\n');
  assert.ok(!world.includes('#marry'), '婚姻命令不应广播到世界频道');
});

test('聊天 #reject：拒绝后不结婚；#marry 找不到角色给提示', () => {
  const c = makePlayer('C');
  const d = makePlayer('D');
  push.drain(String(c.id));
  push.drain(String(d.id));

  handleHeartbeat({ pid: String(c.id), map: '1', msg: `#propose ${d.name}` });
  assert.equal(wedding.proposalsFor(String(d.id)).incoming.length, 1);
  handleHeartbeat({ pid: String(d.id), map: '1', msg: `#reject ${c.name}` });
  assert.equal(wedding.marriageOf(String(c.id)), null);
  assert.equal(wedding.marriageOf(String(d.id)), null);
  const cNotice = textsOf(handleHeartbeat({ pid: String(c.id), map: '1' })).join('\n');
  assert.match(cNotice, /拒绝了求婚/);

  const missing = handleHeartbeat({ pid: String(c.id), map: '1', msg: '#marry 不存在的人' });
  assert.match(textsOf(missing).join('\n'), /找不到角色/);
});