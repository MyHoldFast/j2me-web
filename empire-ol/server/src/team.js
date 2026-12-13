// 队伍（原客户端协议，12-14 补齐）。
//
// 客户端协议（反编译证据）：
//   邀请：ce type37 `l=<自己>, m=<目标 pid>`（bi.java:16057 → ce.c(int,int) @ ce.java:520）。
//   接受：客户端请求窗回调发 ce type4 `e=0, f=(byte)<邀请者>, l=<邀请者>, m=<邀请者>`
//         （bi.java:5384-5388 → ce.b(byte,byte,int,int) @ ce.java:600，o=4）。
//         l/m 相同、f 是 m 的低 8 位；请求来自被邀请者，所以执行者用 query pid。
//   离队：ce type36 `l=<自己>, m=<队长 pid>`（bi.java:13736 → ce.java:560）。
//   请求下发：r=12 心跳响应的命令块里发 ce type37 `l=<邀请者>, m=<被邀请者>`
//         （ai.java:4463 → ce.b(ce) 塞进 ce.d，客户端请求列表可见）。
//
// 队伍归属在客户端用 bx.bF 表达（ai.java:696-712）：
//   未组队 bF=-1；队长 bF=自己；队员 bF=队长。我们把它落到 player.teamLeader，
//   并由 bit8 的 bx 列表下发（见 handlers mapSegmentPayload 'bx1'）。

const MAX_MEMBERS = 5;
const INVITE_TTL_MS = 60_000;

/** 内存中的邀请：toPid -> Map(fromPid -> {at, lastSent})。 */
const invites = new Map();

const key = (v) => String(v ?? '0');
const num = (v) => Number.parseInt(v ?? '', 10) || 0;

export function resetTeamState() {
  invites.clear();
}

function inbox(pid) {
  const k = key(pid);
  let m = invites.get(k);
  if (!m) { m = new Map(); invites.set(k, m); }
  return m;
}

function purgeInvites(now = Date.now()) {
  for (const [to, m] of invites) {
    for (const [from, v] of m) {
      if (now - v.at > INVITE_TTL_MS) m.delete(from);
    }
    if (m.size === 0) invites.delete(to);
  }
}

export function leaderOf(player) {
  const n = num(player?.teamLeader);
  return n > 0 ? n : 0;
}

export function isLeader(player) {
  return leaderOf(player) > 0 && leaderOf(player) === num(player?.id);
}

export function inTeam(player) {
  return leaderOf(player) > 0;
}

/** bx.bF：-1 = 未组队，否则队长 pid。 */
export function bFOf(player) {
  const l = leaderOf(player);
  return l > 0 ? l : -1;
}

/** 组队成员（含队长）；players 传 accounts.state.players。 */
export function membersOf(players = [], leaderPid) {
  const l = num(leaderPid);
  if (!l) return [];
  return (players || []).filter(p => leaderOf(p) === l);
}

export function countOf(players = [], leaderPid) {
  return membersOf(players, leaderPid).length;
}

/**
 * 邀请入队。返回 {ok, reason?}。
 * 这里不做“在线/同图”硬校验（由 handler 决定是否下发），只维护请求状态。
 */
export function invite(from, toPid, { players = [], now = Date.now() } = {}) {
  if (!from || !num(from.id)) return { ok: false, reason: 'bad_from' };
  const to = num(toPid);
  if (!to) return { ok: false, reason: 'bad_target' };
  if (to === num(from.id)) return { ok: false, reason: 'self' };
  const target = (players || []).find(p => num(p.id) === to);
  if (!target) return { ok: false, reason: 'not_found' };
  if (inTeam(from) || inTeam(target)) return { ok: false, reason: 'already_in_team' };
  const leader = leaderOf(from) || num(from.id);
  if (countOf(players, leader) >= MAX_MEMBERS) return { ok: false, reason: 'team_full' };
  purgeInvites(now);
  inbox(to).set(key(from.id), { at: now, lastSent: 0 });
  return { ok: true, fromPid: num(from.id), toPid: to };
}

/** 是否有待下发的邀请；返回 [{fromPid, at}]。 */
export function pendingFor(pid, now = Date.now()) {
  purgeInvites(now);
  const m = invites.get(key(pid));
  if (!m) return [];
  return [...m.entries()].map(([from, v]) => ({ fromPid: num(from), at: v.at, lastSent: v.lastSent }));
}

export function markInviteSent(toPid, fromPid, now = Date.now()) {
  const m = invites.get(key(toPid));
  const v = m?.get(key(fromPid));
  if (v) v.lastSent = now;
}

export function clearInvites(pid) {
  invites.delete(key(pid));
}

/** 接受邀请：邀请者所在队伍，被邀请者并入。 */
export function accept(invitee, inviterPid, { players = [], now = Date.now() } = {}) {
  const from = num(inviterPid);
  if (!invitee || !num(invitee.id)) return { ok: false, reason: 'bad_player' };
  const inviter = (players || []).find(p => num(p.id) === from);
  if (!inviter) return { ok: false, reason: 'inviter_missing' };
  if (inTeam(invitee)) return { ok: false, reason: 'already_in_team' };
  const leader = leaderOf(inviter) || from;
  if (countOf(players, leader) >= MAX_MEMBERS) return { ok: false, reason: 'team_full' };
  // 队长若尚未组队，把自己设为队长
  const changed = [];
  if (!inTeam(inviter)) { inviter.teamLeader = from; changed.push(inviter); }
  invitee.teamLeader = leader;
  changed.push(invitee);
  clearInvites(num(invitee.id));
  return { ok: true, leader, changed };
}

/** 离队；队长离队 = 解散。 */
export function leave(player, { players = [] } = {}) {
  if (!player || !num(player.id)) return { ok: false, reason: 'bad_player' };
  const self = num(player.id);
  const leader = leaderOf(player);
  if (!leader) return { ok: false, reason: 'not_in_team' };
  const changed = [];
  if (leader === self) {
    for (const p of players || []) {
      if (leaderOf(p) === self) { p.teamLeader = null; changed.push(p); }
    }
  } else {
    player.teamLeader = null;
    changed.push(player);
  }
  clearInvites(self);
  return { ok: true, disbanded: leader === self, changed };
}

/**
 * 处理心跳队列里的队伍命令。
 * @returns {{changed:boolean, results:Array}}
 */
export function applyCommands(player, commands = [], { players = [], now = Date.now() } = {}) {
  if (!player) return { changed: false, results: [] };
  const results = [];
  let changed = false;
  for (const cmd of commands || []) {
    const f = cmd?.fields || {};
    // 接受邀请：ce type4 e=0, l=m=邀请者, f=m 的低 8 位
    if (isAcceptCommand(cmd)) {
      const inviterPid = num(cmd.fields?.m ?? cmd.l);
      const res = accept(player, inviterPid, { players, now });
      results.push({ action: 'team_accept', ...res });
      if (res.ok) changed = true;
      continue;
    }
    // 离队：ce type36
    if (Number(cmd?.type) === 36) {
      const res = leave(player, { players });
      results.push({ action: 'team_leave', ...res });
      if (res.ok) changed = true;
    }
  }
  return { changed, results };
}

/** 客户端邀请：ce type33（l=自己，m=目标）。 */
export function isInviteCommand(cmd) {
  return Number(cmd?.type) === 37 && num(cmd.fields?.m) > 0;
}

/**
 * 客户端接受：ce type4 `e=0, l=m=邀请者, f=m 的低 8 位`。
 * 与“进活动地图”的 type4（m=地图 id、e/f=格坐标）区分：
 * 接受时 l===m 且 f 与 m 的低字节一致。
 */
export function isAcceptCommand(cmd) {
  if (Number(cmd?.type) !== 4) return false;
  const f = cmd.fields || {};
  const l = num(cmd.l), m = num(f.m);
  if (!m || l !== m) return false;
  if (Number(f.e) !== 0) return false;
  return (m & 0xff) === (Number(f.f) & 0xff);
}