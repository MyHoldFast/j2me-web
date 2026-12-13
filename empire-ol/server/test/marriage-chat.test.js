import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleHeartbeat } from '../src/handlers.js';
import * as wedding from '../src/wedding.js';
import * as push from '../src/push.js';
import * as chat from '../src/chat.js';

wedding.setPlayerResolver(id => accounts.findPlayer(id));

// 客户端聊天框 &msg= 内的婚姻入口；不再依赖 Web /companion。
// #marry/#propose <角色名>、#accept <角色名>、#reject <角色名>。

function makePlayer(tag) {
  const acc = accounts.findOrCreate(`marry-chat-${tag}-${Math.random().toString(36).slice(2, 6)}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `婚姻${tag}${Math.random().toString(36).slice(2, 6)}`, {});
  assert.equal(made.ok, true);
  return made.player;
}

function notices(pid) {
  return push.drain(String(pid)).map(x => x.text).join('\n');
}

test('聊天 #marry / #accept：求婚、通知、结婚都走客户端聊天', () => {
  const a = makePlayer('A');
  const b = makePlayer('B');
  push.drain(String(a.id));
  push.drain(String(b.id));

  const sent = handleHeartbeat({ pid: String(a.id), map: '1', msg: `#marry ${b.name}` });
  assert.ok(sent);
  const incoming = wedding.proposalsFor(String(b.id)).incoming;
  assert.equal(incoming.length, 1, 'B 应收到求婚');
  assert.equal(incoming[0].fromPid, String(a.id));
  assert.match(notices(a.id), /已向 .* 求婚/);
  assert.match(notices(b.id), /向你求婚.*#accept/);

  const accepted = handleHeartbeat({ pid: String(b.id), map: '1', msg: `#accept ${a.name}` });
  assert.ok(accepted);
  assert.equal(wedding.marriageOf(String(a.id))?.spousePid, String(b.id));
  assert.equal(wedding.marriageOf(String(b.id))?.spousePid, String(a.id));
  assert.match(notices(a.id), /接受了你的求婚/);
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
  assert.match(notices(c.id), /拒绝了求婚/);

  handleHeartbeat({ pid: String(c.id), map: '1', msg: '#marry 不存在的人' });
  assert.match(notices(c.id), /找不到角色/);
});