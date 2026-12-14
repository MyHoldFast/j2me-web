// 国家邀请/踢人：ce type41（客户端 bi.java:16202/16009）→
// 心跳下发 ce41 → 客户端发 xcountryacceptinvite <邀请者>；踢人 xcountrykick。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleHeartbeat } from '../src/handlers.js';
import { dispatchXCommand } from '../src/xcommands.js';
import * as social from '../src/social.js';
import { decodeCommandQueue } from '../src/commands.js';
import { world } from '../src/world.js';
import { packText } from '../src/protocol.js';
import { pushNationInfo } from '../src/handlers.js';

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const acc = accounts.createPlayer(`uid-${t}`, `国${t.slice(-6)}`, {}).player;
  playerFor(acc.id, world.getMap(1));
  return acc;
}

function type41Hex(fromPid, toPid) {
  const b = Buffer.alloc(12);
  b.writeInt32BE(Number(fromPid) >>> 0, 0);   // 共享 l
  b[4] = 41;
  b.writeInt32BE(Number(toPid) >>> 0, 5);     // m
  return b.toString('hex');
}

test('ce type41 解码：l=邀请者，m=被邀请者', () => {
  const q = decodeCommandQueue(type41Hex(101, 202));
  assert.equal(q.commands[0].type, 41);
  assert.equal(q.commands[0].fields.l, 101);
  assert.equal(q.commands[0].fields.m, 202);
});

test('邀请 → 心跳下发 ce41 → xcountryacceptinvite 入国', () => {
  const leader = newPlayer('leader');
  const target = newPlayer('target');
  const created = social.createNation(leader, `国${Date.now()}`);
  assert.equal(created.ok, true);

  // 邀请者客户端发 ce type41（r=12 的 d）
  handleHeartbeat({ pid: String(leader.id), map: '1', d: type41Hex(leader.id, target.id), t: '1' });

  // 被邀请者下一次心跳的命令块里应有 ce type41
  const hb = handleHeartbeat({ pid: String(target.id), map: '1', d: '', t: '2' });
  const body = hb.subarray(4);
  const at = body.indexOf(Buffer.from([41]));
  assert.ok(at >= 0, '心跳命令块包含 ce type41');
  assert.equal(body.readInt32BE(at - 4), Number(leader.id), '共享 l = 邀请者 pid');
  // ★ 客户端请求列表窗口是死代码（q() 无调用点），必须同时在心跳尾部
  //   发聊天通知，告诉玩家用客户端命令接受。
  assert.ok(hb.includes(packText(`xi ${leader.id}`)), '心跳尾部带短命令接受提示');

  // 客户端执行 ce41 → xcountryacceptinvite <邀请者>
  const deps = { resolvePlayer: id => accounts.findPlayer(id), players: accounts.state.players || [] };
  const res = dispatchXCommand(target, `xi ${leader.id}`, deps);
  assert.equal(res.result.ok, true, JSON.stringify(res.result));
  assert.equal(String(target.nationId), String(created.nation.id));
  assert.ok(social.nationOf(target), '入国成功');
});

test('xcountrykick：只有 leader/officer 能踢；不能踢 leader', () => {
  const leader = newPlayer('kleader');
  const member = newPlayer('kmember');
  const outsider = newPlayer('kout');
  const created = social.createNation(leader, `踢${Date.now()}`);
  const n = created.nation;
  n.members.push(String(member.id));
  n.memberRanks[String(member.id)] = 'member';
  member.nationId = n.id;
  const deps = { resolvePlayer: id => accounts.findPlayer(id), players: accounts.state.players || [] };

  assert.equal(dispatchXCommand(outsider, `xcountrykick ${member.id}`, deps).result.reason,
    'not_in_nation');
  assert.equal(dispatchXCommand(leader, `xcountrykick ${leader.id}`, deps).result.reason,
    'cannot_kick_leader');

  const kicked = dispatchXCommand(leader, `xk ${member.id}`, deps);
  assert.equal(kicked.result.ok, true, JSON.stringify(kicked.result));
  assert.deepEqual(kicked.result.members, [String(leader.id)]);
  assert.equal(social.nationOf(member), null, '被踢者 nationId 已清');
});
test('接受后 pushNationInfo 走心跳尾部（xalter_countryid，不必等换图）', () => {
  const leader = newPlayer('nl');
  const member = newPlayer('nm');
  const created = social.createNation(leader, `推${Date.now()}`);
  const n = created.nation;
  n.members.push(String(member.id));
  n.memberRanks[String(member.id)] = 'member';
  member.nationId = n.id;
  assert.equal(pushNationInfo(member), true);
  const hb = handleHeartbeat({ pid: String(member.id), map: '1', d: '', t: '3' });
  assert.ok(hb.includes(packText('xalter_countryid')), '国家 id 命令已随心跳下发');
  assert.ok(hb.includes(packText('xalter_countryname')), '国家名命令已随心跳下发');
});
