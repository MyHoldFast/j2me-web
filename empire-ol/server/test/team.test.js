// 队伍链路（12-14）：邀请 ce type50 → r12 下发 ce type37 → 接受 ce type1 f=6
// → bit8 的 bx.bF 表示队长 → 离队 ce type36。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as team from '../src/team.js';
import { accounts, handleHeartbeat } from '../src/handlers.js';
import { sessions } from '../src/sessions.js';
import { dispatchXCommand } from '../src/xcommands.js';

let seq = 0;
function newPlayer(prefix) {
  seq += 1;
  const acc = accounts.findOrCreate(`${prefix}-${Date.now()}-${seq}`, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${seq}`).player;
  sessions.touch(p.id, { mapId: 1, x: 2, y: 2, dir: 0 });
  return p;
}

const i32 = n => Buffer.from([(n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);

/** ce type37 邀请：压缩流 = 4B 共享 l + type + m(4)。 */
function inviteHex(selfPid, targetPid) {
  const b = Buffer.alloc(12);
  i32(selfPid).copy(b, 0);     // 共享 l = 邀请者
  b[4] = 37;                   // type 37
  i32(targetPid).copy(b, 5);   // m = 目标 pid
  return b.toString('hex');
}

/** ce type4 接受邀请：l=m=邀请者, e=0, f=m 的低 8 位。 */
function acceptHex(selfPid) {
  const b = Buffer.alloc(12);
  i32(selfPid).copy(b, 0);     // 共享 l = 邀请者
  b[4] = 4;                    // type 4
  i32(selfPid).copy(b, 5);     // m = 邀请者
  b[9] = 0;                    // e = 0
  b[10] = selfPid & 0xff;      // f = m 的低 8 位
  b[11] = 0;
  return b.toString('hex');
}

/** ce type36 离队：l=self，m=leader。 */
function leaveHex(selfPid, leaderPid) {
  const b = Buffer.alloc(12);
  i32(selfPid).copy(b, 0);
  b[4] = 36;
  i32(leaderPid).copy(b, 5);
  b[9] = 0; b[10] = 0;
  return b.toString('hex');
}

test('队伍：邀请 → r12 下发 ce37 → 接受 → bF 队长归属 → 离队', () => {
  team.resetTeamState();
  const a = newPlayer('teamA');
  const b = newPlayer('teamB');

  const hb = handleHeartbeat({ r: '12', pid: String(a.id), map: '1', d: inviteHex(a.id, b.id) });
  assert.equal(hb[0], 12);
  const pending = team.pendingFor(b.id);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].fromPid, Number(a.id));

  // b 的心跳响应里必须带 ce37（4B l=邀请者 + type + m=被邀请者）
  const resp = handleHeartbeat({ r: '12', pid: String(b.id), map: '1' });
  assert.equal(resp[0], 12);
  const total = resp.readUInt16BE(7);
  const blob = resp.subarray(9, 9 + total);
  assert.ok(blob.length >= 13, '命令块至少一条');
  const chunk = blob.subarray(1, 13);
  assert.equal(chunk[4], 37, 'type37 = 对方邀请入队');
  assert.equal(chunk.readInt32BE(0), Number(a.id), 'l = 邀请者');
  assert.equal(chunk.readInt32BE(5), Number(b.id), 'm = 被邀请者');

  // b 接受：ce type1 f=6，共享 l=邀请者
  handleHeartbeat({ r: '12', pid: String(b.id), map: '1', d: acceptHex(Number(a.id)) });
  const a2 = accounts.findPlayer(a.id);
  const b2 = accounts.findPlayer(b.id);
  assert.equal(team.leaderOf(b2), Number(a.id));
  assert.equal(team.leaderOf(a2), Number(a.id), '邀请者成为队长');
  assert.equal(team.bFOf(b2), Number(a.id), '队员 bx.bF = 队长');
  assert.equal(team.bFOf(a2), Number(a.id), '队长 bx.bF = 自己');
  assert.equal(team.pendingFor(b.id).length, 0, '接受后请求清空');

  // 队员离队
  handleHeartbeat({ r: '12', pid: String(b.id), map: '1', d: leaveHex(Number(b.id), Number(a.id)) });
  assert.equal(team.leaderOf(accounts.findPlayer(b.id)), 0);
  assert.equal(team.leaderOf(accounts.findPlayer(a.id)), Number(a.id), '队长仍在队里');

  // 队长解散
  const c = newPlayer('teamC');
  team.invite(accounts.findPlayer(a.id), c.id, { players: accounts.state.players });
  handleHeartbeat({ r: '12', pid: String(c.id), map: '1', d: acceptHex(Number(a.id)) });
  assert.equal(team.leaderOf(accounts.findPlayer(c.id)), Number(a.id));
  handleHeartbeat({ r: '12', pid: String(a.id), map: '1', d: leaveHex(Number(a.id), Number(a.id)) });
  assert.equal(team.leaderOf(accounts.findPlayer(a.id)), 0);
  assert.equal(team.leaderOf(accounts.findPlayer(c.id)), 0, '队长离队 = 解散');
});

test('队伍：邀请不会触发战斗握手（type50 与怪物组 id 的判别）', () => {
  team.resetTeamState();
  const a = newPlayer('teamD');
  const b = newPlayer('teamE');
  const resp = handleHeartbeat({ r: '12', pid: String(a.id), map: '1', d: inviteHex(a.id, b.id) });
  // 响应头仍是 12，且不包含 ce50 战斗应答（e=2/group）
  assert.equal(resp[0], 12);
  const total = resp.readUInt16BE(7);
  const blob = resp.subarray(9, 9 + total);
  for (let i = 0; i + 12 <= blob.length; i += 1 + blob[i]) {
    if (blob[i] === 0) break;
    const chunk = blob.subarray(i + 1, i + 13);
    assert.notEqual(chunk[4], 50, '邀请不应回 ce50 开战');
  }
  assert.equal(team.pendingFor(b.id).length, 1);
});

test('xteam 聊天命令：invite / accept / list / leave（客户端可见通道）', () => {
  team.resetTeamState();
  const a = newPlayer('teamX1');
  const b = newPlayer('teamX2');
  const players = accounts.state.players;
  const persistTeam = (p) => accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null });
  const deps = { players, persistTeam, resolvePlayer: id => accounts.findPlayer(id) };

  let r = dispatchXCommand(a, `xteam invite ${b.id}`, deps);
  assert.equal(r.handled, true);
  assert.equal(r.result.ok, true);
  assert.equal(team.pendingFor(b.id).length, 1);

  r = dispatchXCommand(b, 'xteam accept', deps);
  assert.equal(r.result.ok, true);
  assert.equal(team.leaderOf(accounts.findPlayer(b.id)), Number(a.id));
  assert.equal(team.bFOf(accounts.findPlayer(a.id)), Number(a.id));

  r = dispatchXCommand(b, 'xteam list', deps);
  assert.equal(r.result.ok, true);
  assert.equal(r.result.leader, Number(a.id));
  assert.deepEqual(r.result.members.map(m => m.id).sort(), [Number(a.id), Number(b.id)].sort());

  r = dispatchXCommand(b, 'xteam leave', deps);
  assert.equal(r.result.ok, true);
  assert.equal(team.leaderOf(accounts.findPlayer(b.id)), 0);
  assert.equal(team.leaderOf(accounts.findPlayer(a.id)), Number(a.id), '队员离队不影响队长');
});
