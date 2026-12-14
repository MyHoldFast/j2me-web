import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleMainLogin, handleMove, pushNationInfo } from '../src/handlers.js';
import * as social from '../src/social.js';
import * as push from '../src/push.js';

// 客户端国家状态只认三条服务端命令（bi.java:19475-19505）：
//   xalter_countryid / xalter_countryname / xalter_countryrank，没国家用 xreset_country。
// 之前登录不推送 → ai.g.bG=0 → 国家管理/建筑窗一直弹「你没有国家！」。

function makePlayer(tag) {
  const acc = accounts.findOrCreate(`np-${tag}-${Math.random().toString(36).slice(2, 6)}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `国推${tag}${Math.random().toString(36).slice(2, 5)}`, {});
  assert.equal(made.ok, true);
  return made.player;
}

function texts(pid) {
  return push.drain(String(pid), 50).map(x => x.text);
}

test('登录推送国家身份：无国家 xreset_country；有国家 id/name/rank=4', () => {
  const p = makePlayer('A');
  texts(p.id);                                   // 清掉历史队列

  handleMainLogin({ pid: String(p.id), map: '1' });
  // 必须带参数：bi.b(String) 开头 `if (arr.length < 2) return;`（bi.java:19239），
  // 单 token 命令会被客户端整条丢弃（真机踩过：踢人后客户端国家还在）。
  assert.ok(texts(p.id).includes('xreset_country 0'), '无国家时必须清空客户端国家状态');

  assert.equal(social.createNation(p, '测试国').ok, true);
  handleMainLogin({ pid: String(p.id), map: '1' });
  const t = texts(p.id);
  const numId = social.nationNumId(social.nationOf(p));
  assert.ok(numId > 0, '数字国家 id 必须 >0（bv.l() 要求 bG>0）');
  assert.ok(t.includes(`xalter_countryid ${numId}`), `countryid: ${t.join('|')}`);
  assert.ok(t.includes('xalter_countryname 测试国'), 'countryname 去掉空格');
  assert.ok(t.includes('xalter_countryrank 4'), '国王 = 4（bi.java:18377 才允许拆建筑）');
});

test('客户端 xcountrycreate 之后立即补推国家身份', () => {
  const p = makePlayer('B');
  texts(p.id);
  const r = handleMove({ pid: String(p.id), map: '1', cmd: 'xcountrycreate 推送国' });
  assert.ok(r, 'r=15 动作上报应返回响应');
  const t = texts(p.id);
  const n = social.nationOf(p);
  assert.ok(n, '国家应已创建');
  assert.ok(t.includes(`xalter_countryid ${social.nationNumId(n)}`), `countryid: ${t.join('|')}`);
  assert.ok(t.includes('xalter_countryname 推送国'));
  assert.ok(t.includes('xalter_countryrank 4'));
  assert.equal(pushNationInfo(p), true);
});
test('bit1 玩家实体带国家官阶（bI），否则 bv.l() 永远认为没国家', async () => {
  const { playerEntity } = await import('../src/protocol.js');
  // 偏移：id4 + 属性10 + P2 + U4 + V/as/at 6 + bw1 + W/X/J/K/L 20 + M4 + aq8 + aF4 = 63
  assert.equal(playerEntity({ id: 1, nationRank: 4 })[63], 4, '国王 = 4');
  assert.equal(playerEntity({ id: 1, nationRank: 3 })[63], 3, '官员 = 3');
  assert.equal(playerEntity({ id: 1 })[63], 0, '无国家 = 0');
});
