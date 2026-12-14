// 好友 / 公会 / 国家：最小数据模型。
//
// 玩家字段：friends:[pid], guildId, nationId
// 全局集合：liveops.state.guilds / nations
// 好友先做「直接添加/删除」（原版申请/审批流程未逆向完整）。
import { liveops } from './liveopsStore.js';
import { spendGold, grantGold, goldOf } from './economy.js';
import * as push from './push.js';

/**
 * 长线事件 → 客户端定向通知（r13 bit1024，见 push.js）。
 * 公会科技/国家战争原本只有 HTTP API，玩家在游戏里完全看不见结果；
 * 这里把已验证可用的通知通道接上。推送失败不影响业务，整体吞异常。
 */
function announce(pids, text, name) {
  for (const pid of new Set((pids || []).map(String))) {
    try { push.notify(pid, text, { name }); } catch { /* 忽略 */ }
  }
}

// ── 公会科技定义 ────────────────────────────────────────────────────
// 每项 0..10 级，研究立即扣公会资金 + 个人贡献并生效（不排队）。
export const GUILD_TECH_DEFS = Object.freeze({
  attack: {
    key: 'attack', name: '攻击强化', maxLevel: 10,
    baseCost: 500, baseContribution: 10, perLevel: 0.01, unit: '%',
  },
  defense: {
    key: 'defense', name: '防御强化', maxLevel: 10,
    baseCost: 500, baseContribution: 10, perLevel: 0.01, unit: '%',
  },
  hp: {
    key: 'hp', name: '生命强化', maxLevel: 10,
    baseCost: 600, baseContribution: 12, perLevel: 0.02, unit: '%',
  },
  expBonus: {
    key: 'expBonus', name: '经验加成', maxLevel: 10,
    baseCost: 800, baseContribution: 15, perLevel: 0.01, unit: '%',
  },
  goldBonus: {
    key: 'goldBonus', name: '金币加成', maxLevel: 10,
    baseCost: 800, baseContribution: 15, perLevel: 0.01, unit: '%',
  },
  memberCap: {
    key: 'memberCap', name: '成员上限', maxLevel: 10,
    baseCost: 1000, baseContribution: 20, perLevel: 5, unit: '人', flat: true,
  },
});

export function guildTechDefs() {
  return Object.values(GUILD_TECH_DEFS).map(d => ({ ...d }));
}

function techCostFor(def, currentLevel) {
  return {
    funds: Math.floor(def.baseCost * (currentLevel + 1)),
    contribution: Math.floor(def.baseContribution * (currentLevel + 1)),
  };
}

export function guildTechBonus(guild, key) {
  const def = GUILD_TECH_DEFS[key];
  if (!def || !guild) return 0;
  const level = Math.max(0, Math.min(def.maxLevel, Number(guild.tech?.[key]) || 0));
  return level * def.perLevel;
}

/** 老数据没有这些字段，读写前统一补齐。 */
function syncGuild(g) {
  if (!g || typeof g !== 'object') return g;
  g.members = Array.isArray(g.members) ? g.members : [];
  g.memberRanks = g.memberRanks && typeof g.memberRanks === 'object' ? g.memberRanks : {};
  g.level = Math.max(1, Math.trunc(Number(g.level) || 1));
  g.exp = Math.max(0, Math.trunc(Number(g.exp) || 0));
  g.funds = Math.max(0, Math.trunc(Number(g.funds) || 0));
  g.tech = g.tech && typeof g.tech === 'object' ? g.tech : {};
  for (const key of Object.keys(GUILD_TECH_DEFS)) {
    g.tech[key] = Math.max(0, Math.min(GUILD_TECH_DEFS[key].maxLevel, Math.trunc(Number(g.tech[key]) || 0)));
  }
  g.warehouse = g.warehouse && typeof g.warehouse === 'object' ? g.warehouse : {};
  g.donation = g.donation && typeof g.donation === 'object' ? g.donation : {};
  g.announcement = String(g.announcement ?? '');
  return g;
}

function guildRankOf(g, pid) {
  if (!g) return null;
  if (String(g.leaderPid) === String(pid)) return 'leader';
  return g.memberRanks?.[String(pid)] || null;
}

function canManageGuild(g, pid) {
  const r = guildRankOf(g, pid);
  return r === 'leader' || r === 'officer';
}

function guildMemberCap(g) {
  syncGuild(g);
  return 100 + Math.floor(guildTechBonus(g, 'memberCap'));
}

function warehouseRows(g) {
  return Object.entries(g.warehouse || {})
    .map(([defId, count]) => ({ defId: Number(defId), count: Math.max(0, Math.trunc(Number(count) || 0)) }))
    .filter(x => x.count > 0)
    .sort((a, b) => a.defId - b.defId);
}

function friends(player) {
  if (!Array.isArray(player.friends)) player.friends = [];
  return player.friends;
}

export function listFriends(player) {
  return friends(player).map(String);
}

export function addFriend(player, pid) {
  const id = String(pid ?? '');
  if (!id || id === String(player.id)) return { ok: false, reason: 'bad_pid' };
  const list = friends(player);
  if (list.includes(id)) return { ok: true, duplicate: true, friends: [...list] };
  if (list.length >= 100) return { ok: false, reason: 'friend_limit' };
  list.push(id);
  return { ok: true, friends: [...list] };
}

export function removeFriend(player, pid) {
  const list = friends(player);
  const i = list.indexOf(String(pid ?? ''));
  if (i < 0) return { ok: false, reason: 'not_friend' };
  list.splice(i, 1);
  return { ok: true, friends: [...list] };
}

function reqBox(player) {
  if (!Array.isArray(player.friendRequestsIn)) player.friendRequestsIn = [];
  if (!Array.isArray(player.friendRequestsOut)) player.friendRequestsOut = [];
  return player;
}

/** 好友申请：双方各记一份，接受后才进入 friends。 */
export function requestFriend(from, to) {
  if (!from || !to) return { ok: false, reason: 'bad_player' };
  if (String(from.id) === String(to.id)) return { ok: false, reason: 'self' };
  if (listFriends(from).includes(String(to.id))) return { ok: true, duplicate: true };
  reqBox(from); reqBox(to);
  if (!from.friendRequestsOut.includes(String(to.id))) from.friendRequestsOut.push(String(to.id));
  if (!to.friendRequestsIn.includes(String(from.id))) to.friendRequestsIn.push(String(from.id));
  return { ok: true, pending: true };
}

export function acceptFriend(player, fromPid) {
  reqBox(player);
  const id = String(fromPid ?? '');
  if (!player.friendRequestsIn.includes(id)) return { ok: false, reason: 'no_request' };
  player.friendRequestsIn = player.friendRequestsIn.filter(x => x !== id);
  if (!listFriends(player).includes(id)) friends(player).push(id);
  return { ok: true, friends: [...friends(player)] };
}

export function declineFriend(player, fromPid) {
  reqBox(player);
  const id = String(fromPid ?? '');
  const before = player.friendRequestsIn.length;
  player.friendRequestsIn = player.friendRequestsIn.filter(x => x !== id);
  return { ok: before !== player.friendRequestsIn.length };
}

export function listFriendRequests(player) {
  reqBox(player);
  return { incoming: [...player.friendRequestsIn], outgoing: [...player.friendRequestsOut] };
}

function nextGuildId() {
  return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}
function nextNationId() {
  return `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

// 客户端 bv.bG 是 **int**（bx.java:881 readInt），且 bv.l() 要求 bG>0 && bI>1
// （bx.java:89）。liveops 的国家 id 是 `n_xxx` 字符串，直接推给客户端会被
// av.a(String,0) 解析成 0 → 永远「你没有国家！」。这里给每个国家分配一个
// 稳定自增的数字 id，协议层/推送层统一用它。
function nextNationNumId() {
  const n = Math.max(0, Number(liveops.state.nationSeq) || 0) + 1;
  liveops.state.nationSeq = n;
  return n;
}

export function nationNumId(nation) {
  if (!nation) return 0;
  const cur = Math.trunc(Number(nation.numId) || 0);
  if (cur > 0) return cur;
  const n = nextNationNumId();
  nation.numId = n;
  liveops.save();
  return n;
}

export function nationByNumId(num) {
  const want = Math.trunc(Number(num) || 0);
  if (want <= 0) return null;
  return Object.values(liveops.state.nations).find(x => nationNumId(x) === want) || null;
}

export function listGuilds() {
  return Object.values(liveops.state.guilds);
}

export function guildOf(player) {
  return player.guildId ? liveops.state.guilds[player.guildId] || null : null;
}

export function createGuild(player, name, { joinMode = 'open' } = {}) {
  const n = String(name || '').trim().slice(0, 24);
  if (!n) return { ok: false, reason: 'bad_name' };
  if (player.guildId) return { ok: false, reason: 'already_in_guild' };
  if (Object.values(liveops.state.guilds).some(g => g.name === n)) return { ok: false, reason: 'name_taken' };
  const guild = {
    id: nextGuildId(), name: n, leaderPid: String(player.id),
    members: [String(player.id)],
    memberRanks: { [String(player.id)]: 'leader' },
    joinMode: joinMode === 'approval' ? 'approval' : 'open',
    applicants: [],
    level: 1,
    exp: 0,
    funds: 0,
    tech: Object.fromEntries(Object.keys(GUILD_TECH_DEFS).map(k => [k, 0])),
    warehouse: {},
    donation: {},
    announcement: '',
    createdAt: Date.now(),
  };
  liveops.state.guilds[guild.id] = guild;
  player.guildId = guild.id;
  liveops.audit({ actor: String(player.id), action: 'guild_create', pid: player.id, detail: { guildId: guild.id, name: n } });
  liveops.save();
  return { ok: true, guild };
}

export function setGuildJoinMode(player, mode) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  if (String(g.leaderPid) !== String(player.id)) return { ok: false, reason: 'not_leader' };
  g.joinMode = mode === 'approval' ? 'approval' : 'open';
  liveops.save();
  return { ok: true, joinMode: g.joinMode };
}

export function applyGuild(player, guildId) {
  const g = liveops.state.guilds[String(guildId)];
  if (!g) return { ok: false, reason: 'not_found' };
  if (player.guildId && player.guildId !== g.id) return { ok: false, reason: 'already_in_guild' };
  g.applicants ||= [];
  if (!g.applicants.includes(String(player.id))) g.applicants.push(String(player.id));
  liveops.save();
  return { ok: true, pending: true, guildId: g.id };
}

export function approveGuild(player, guildId, targetPid) {
  const g = liveops.state.guilds[String(guildId)];
  if (!g) return { ok: false, reason: 'not_found' };
  const rank = g.memberRanks?.[String(player.id)] || (String(g.leaderPid) === String(player.id) ? 'leader' : null);
  if (rank !== 'leader' && rank !== 'officer') return { ok: false, reason: 'no_permission' };
  const id = String(targetPid);
  if (!(g.applicants || []).includes(id)) return { ok: false, reason: 'no_application' };
  syncGuild(g);
  if (g.members.length >= guildMemberCap(g)) return { ok: false, reason: 'guild_full' };
  g.applicants = g.applicants.filter(x => x !== id);
  if (!g.members.includes(id)) g.members.push(id);
  g.memberRanks ||= {};
  g.memberRanks[id] = 'member';
  liveops.save();
  return { ok: true, guild: g };
}

export function setGuildRank(player, targetPid, rank) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  if (String(g.leaderPid) !== String(player.id)) return { ok: false, reason: 'not_leader' };
  const r = ['officer', 'member'].includes(rank) ? rank : 'member';
  const id = String(targetPid);
  if (!g.members.includes(id)) return { ok: false, reason: 'not_member' };
  g.memberRanks ||= {};
  g.memberRanks[id] = r;
  liveops.save();
  return { ok: true, rank: r };
}

export function joinGuild(player, guildId, { force = false } = {}) {
  const g = liveops.state.guilds[String(guildId)];
  if (!g) return { ok: false, reason: 'not_found' };
  if (player.guildId && player.guildId !== g.id) return { ok: false, reason: 'already_in_guild' };
  if (g.joinMode === 'approval' && !force) return applyGuild(player, g.id);
  syncGuild(g);
  if (!g.members.includes(String(player.id))) {
    if (g.members.length >= guildMemberCap(g)) return { ok: false, reason: 'guild_full' };
    g.members.push(String(player.id));
  }
  g.memberRanks ||= {};
  if (!g.memberRanks[String(player.id)]) g.memberRanks[String(player.id)] = 'member';
  player.guildId = g.id;
  liveops.save();
  return { ok: true, guild: g };
}

export function leaveGuild(player) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  g.members = g.members.filter(x => String(x) !== String(player.id));
  if (g.memberRanks) delete g.memberRanks[String(player.id)];
  if (String(g.leaderPid) === String(player.id)) {
    const next = g.members[0] ?? null;
    g.leaderPid = next;
    if (next && g.memberRanks) g.memberRanks[String(next)] = 'leader';
  }
  player.guildId = null;
  liveops.save();
  return { ok: true, guildId: g.id };
}

// ── 公会科技 / 捐献 / 仓库 / 公告 / 成员管理 ──────────────────────
export function guildInfo(player) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const pid = String(player.id);
  const contribution = Math.max(0, Math.trunc(Number(g.donation[pid]) || 0));
  return {
    ok: true,
    guild: {
      id: g.id,
      name: g.name,
      leaderPid: g.leaderPid,
      level: g.level,
      exp: g.exp,
      funds: g.funds,
      joinMode: g.joinMode,
      announcement: g.announcement,
      members: [...g.members],
      memberRanks: { ...g.memberRanks },
      memberCap: guildMemberCap(g),
      tech: { ...g.tech },
      techTree: guildTechDefs().map(def => {
        const level = g.tech[def.key] || 0;
        return {
          ...def,
          level,
          maxed: level >= def.maxLevel,
          nextCost: level >= def.maxLevel ? null : techCostFor(def, level),
          bonus: guildTechBonus(g, def.key),
        };
      }),
      warehouse: warehouseRows(g),
      donation: { ...g.donation },
      myContribution: contribution,
      myRank: guildRankOf(g, pid),
    },
  };
}

/**
 * 研究公会科技：立即扣公会资金与操作者个人贡献，等级立刻生效。
 * 只有会长/副会长可以研究；levels 可为多级，超出上限按剩余等级截断。
 */
export function researchTech(player, key, levels = 1) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const pid = String(player.id);
  if (!canManageGuild(g, pid)) return { ok: false, reason: 'no_permission' };
  const def = GUILD_TECH_DEFS[String(key)];
  if (!def) return { ok: false, reason: 'bad_tech' };
  const current = Math.max(0, Number(g.tech[key]) || 0);
  if (current >= def.maxLevel) return { ok: false, reason: 'max_level' };
  let n = Math.max(1, Math.trunc(Number(levels) || 1));
  n = Math.min(n, def.maxLevel - current);
  let needFunds = 0;
  let needContribution = 0;
  for (let i = 0; i < n; i += 1) {
    const c = techCostFor(def, current + i);
    needFunds += c.funds;
    needContribution += c.contribution;
  }
  if (g.funds < needFunds) {
    return { ok: false, reason: 'insufficient_funds', needFunds, funds: g.funds };
  }
  const contribution = Math.max(0, Math.trunc(Number(g.donation[pid]) || 0));
  if (contribution < needContribution) {
    return {
      ok: false, reason: 'insufficient_contribution',
      needContribution, contribution,
    };
  }
  g.funds -= needFunds;
  g.donation[pid] = contribution - needContribution;
  g.tech[key] = current + n;
  announce(g.members, `公会科技「${def.name || key}」升到 ${g.tech[key]} 级`, '公会');
  liveops.audit({
    actor: pid, action: 'guild_research', pid,
    detail: { guildId: g.id, tech: key, from: current, to: g.tech[key], needFunds, needContribution },
  });
  liveops.save();
  return {
    ok: true,
    guildId: g.id,
    tech: key,
    level: g.tech[key],
    levels: n,
    cost: { funds: needFunds, contribution: needContribution },
    funds: g.funds,
    contribution: g.donation[pid],
    bonus: guildTechBonus(g, key),
  };
}

/** 成员捐献金币：扣个人金币 → 公会资金 + 个人贡献。 */
export function donate(player, gold) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const amount = Math.max(0, Math.trunc(Number(gold) || 0));
  if (!amount) return { ok: false, reason: 'bad_amount' };
  const pay = spendGold(player, amount, {
    reason: 'guild_donate',
    ref: `guild_donate:${g.id}:${String(player.id)}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
  });
  if (!pay.ok) return { ok: false, reason: pay.reason || 'insufficient_gold', gold: goldOf(player) };
  const pid = String(player.id);
  g.funds += amount;
  g.donation[pid] = Math.max(0, Math.trunc(Number(g.donation[pid]) || 0)) + amount;
  liveops.audit({
    actor: pid, action: 'guild_donate', pid,
    detail: { guildId: g.id, gold: amount, funds: g.funds },
  });
  liveops.save();
  return {
    ok: true,
    guildId: g.id,
    donated: amount,
    funds: g.funds,
    contribution: g.donation[pid],
    gold: goldOf(player),
  };
}

/**
 * 仓库只做库存记账：{defId,count} 纯数据，物品扣除/发放由调用方负责。
 */
export function warehouseDeposit(player, defId, count = 1) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const id = Number(defId) || 0;
  const n = Math.max(1, Math.trunc(Number(count) || 1));
  if (!id) return { ok: false, reason: 'bad_item' };
  const key = String(id);
  g.warehouse[key] = Math.max(0, Math.trunc(Number(g.warehouse[key]) || 0)) + n;
  liveops.audit({
    actor: String(player.id), action: 'guild_warehouse_deposit', pid: player.id,
    detail: { guildId: g.id, defId: id, count: n },
  });
  liveops.save();
  return { ok: true, guildId: g.id, defId: id, count: n, total: g.warehouse[key], warehouse: warehouseRows(g) };
}

export function warehouseWithdraw(player, defId, count = 1) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const id = Number(defId) || 0;
  const n = Math.max(1, Math.trunc(Number(count) || 1));
  if (!id) return { ok: false, reason: 'bad_item' };
  const key = String(id);
  const have = Math.max(0, Math.trunc(Number(g.warehouse[key]) || 0));
  if (have < n) return { ok: false, reason: 'not_enough_stock', stock: have };
  g.warehouse[key] = have - n;
  if (g.warehouse[key] <= 0) delete g.warehouse[key];
  liveops.audit({
    actor: String(player.id), action: 'guild_warehouse_withdraw', pid: player.id,
    detail: { guildId: g.id, defId: id, count: n },
  });
  liveops.save();
  return { ok: true, guildId: g.id, defId: id, count: n, total: have - n, warehouse: warehouseRows(g) };
}

export function setAnnouncement(player, text) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  if (!canManageGuild(g, String(player.id))) return { ok: false, reason: 'no_permission' };
  g.announcement = String(text ?? '').trim().slice(0, 200);
  liveops.audit({
    actor: String(player.id), action: 'guild_announcement', pid: player.id,
    detail: { guildId: g.id, length: g.announcement.length },
  });
  liveops.save();
  return { ok: true, guildId: g.id, announcement: g.announcement };
}

/** 会长/副会长踢人；副会长不能踢副会长或会长。 */
export function kickMember(player, targetPid) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const actor = String(player.id);
  const id = String(targetPid ?? '');
  if (!id) return { ok: false, reason: 'bad_pid' };
  if (id === actor) return { ok: false, reason: 'cannot_kick_self' };
  if (!g.members.includes(id)) return { ok: false, reason: 'not_member' };
  if (!canManageGuild(g, actor)) return { ok: false, reason: 'no_permission' };
  if (id === String(g.leaderPid)) return { ok: false, reason: 'cannot_kick_leader' };
  const actorRank = guildRankOf(g, actor);
  if (actorRank === 'officer' && guildRankOf(g, id) === 'officer') {
    return { ok: false, reason: 'no_permission' };
  }
  g.members = g.members.filter(x => String(x) !== id);
  delete g.memberRanks[id];
  liveops.audit({ actor, action: 'guild_kick', pid: id, detail: { guildId: g.id } });
  liveops.save();
  return { ok: true, guildId: g.id, kicked: id, members: [...g.members], guild: g };
}

/** 转让会长：仅会长可操作，目标必须是本会成员。 */
export function transferGuild(player, targetPid) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const actor = String(player.id);
  const id = String(targetPid ?? '');
  if (String(g.leaderPid) !== actor) return { ok: false, reason: 'not_leader' };
  if (!id || id === actor) return { ok: false, reason: 'bad_target' };
  if (!g.members.includes(id)) return { ok: false, reason: 'not_member' };
  g.leaderPid = id;
  g.memberRanks[id] = 'leader';
  g.memberRanks[actor] = 'member';
  liveops.audit({ actor, action: 'guild_transfer', pid: id, detail: { guildId: g.id } });
  liveops.save();
  return { ok: true, guildId: g.id, leaderPid: id, memberRanks: { ...g.memberRanks } };
}

export function contributionRank(player, limit = 50) {
  const g = guildOf(player);
  if (!g) return { ok: false, reason: 'not_in_guild' };
  syncGuild(g);
  const max = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 50)));
  const rows = g.members
    .map(pid => ({
      pid: String(pid),
      contribution: Math.max(0, Math.trunc(Number(g.donation[String(pid)]) || 0)),
      guildRank: guildRankOf(g, pid),
    }))
    .sort((a, b) => b.contribution - a.contribution || a.pid.localeCompare(b.pid))
    .slice(0, max)
    .map((row, i) => ({ ...row, rank: i + 1 }));
  return { ok: true, guildId: g.id, rows };
}

export function listNations() {
  return Object.values(liveops.state.nations);
}

export function nationOf(player) {
  return player.nationId ? liveops.state.nations[player.nationId] || null : null;
}

// ── 国家：国库 / 官职 / 外交 / 战争 ────────────────────────────────
export const DIPLOMACY_RELATIONS = Object.freeze(['neutral', 'ally', 'hostile']);
export const NATION_OFFICER_ROLES = Object.freeze(['chancellor', 'general', 'officer']);

/**
 * 国家建筑（不是公会科技）。
 *
 * 证据：game-strings.json 725-744 是「王宫/民居/武器店/…/魔法研究所/…」，
 * 733 = Magic Research、1129 = Provide scientific and technological research；
 * 客户端 `xcountrybuild` / `xcountryupgrade` / `xcountrybuilingremove`
 * （bi.java:1382 / 12681 / 12709 / 18327）就是国家建筑窗口发出的命令。
 * 这里的 id 直接使用客户端建筑类型字节；未列出的 id 按通用建筑处理。
 */
export const NATION_BUILDINGS = Object.freeze({
  // 键 = 客户端 ck.r[] 的建筑类型字节（不是服务端自增 id）。
  // ck.java:556-557: r={51,52,53,54,55,56,57,58,59,60,62,64,65,66,68,70,72}
  51: { key: 'palace', name: '王宫', maxLevel: 10, baseCost: 1000 },
  52: { key: 'house', name: '民居', maxLevel: 10, baseCost: 500 },
  53: { key: 'weapon', name: '武器店', maxLevel: 10, baseCost: 800 },
  54: { key: 'armor', name: '防具店', maxLevel: 10, baseCost: 800 },
  55: { key: 'item', name: '道具店', maxLevel: 10, baseCost: 800 },
  56: { key: 'pet', name: '宠物训练所', maxLevel: 10, baseCost: 900 },
  57: { key: 'warrior', name: '战士训练所', maxLevel: 10, baseCost: 900 },
  58: { key: 'knight', name: '骑士训练所', maxLevel: 10, baseCost: 900 },
  59: { key: 'magic', name: '魔法研究所', maxLevel: 10, baseCost: 1200, research: true },
  60: { key: 'hunter', name: '猎人训练所', maxLevel: 10, baseCost: 900 },
  62: { key: 'shaman', name: '萨满训练所', maxLevel: 10, baseCost: 900 },
  64: { key: 'timber', name: '伐木场', maxLevel: 10, baseCost: 500 },
  65: { key: 'stone', name: '石料厂', maxLevel: 10, baseCost: 500 },
  66: { key: 'iron', name: '铁矿厂', maxLevel: 10, baseCost: 500 },
  68: { key: 'barracks', name: '军营', maxLevel: 10, baseCost: 1000 },
  70: { key: 'alchemy', name: '炼金术士', maxLevel: 10, baseCost: 1000 },
  72: { key: 'altar', name: '祭坛', maxLevel: 10, baseCost: 1000, research: true },
});

// 客户端建筑窗只显示前 15 个槽位（ck.java:558 s=15）；类型顺序必须与 ck.r[] 一致。
export const BUILDING_SLOTS = Object.freeze([51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 62, 64, 65, 66, 68, 70, 72]);

export function buildingTypeOfSlot(slot) {
  const i = Math.trunc(Number(slot) || 0);
  return BUILDING_SLOTS[i] || 0;
}

export function buildingSlotOfType(type) {
  const i = BUILDING_SLOTS.indexOf(Math.trunc(Number(type) || 0));
  return i < 0 ? -1 : i;
}

export function nationBuildingDef(id) {
  const key = String(Math.trunc(Number(id) || 0));
  return NATION_BUILDINGS[key] || { key: `building_${key}`, name: `建筑${key}`, maxLevel: 10, baseCost: 500 };
}

export function nationBuildings(nation) {
  if (!nation) return [];
  syncNation(nation);
  return Object.values(nation.buildings).map(b => ({
    ...b,
    slot: buildingSlotOfType(b.id),
    def: nationBuildingDef(b.id),
  }));
}

/**
 * 客户端 r=83&type=2 的 M[]：每行 [type, nextLevel, gold, silver, copper,
 * iron, wood, stone, timeSeconds, reqType, reqLevel]（ai.java:3715）。
 * 客户端 ck.c(type, level) 直接按前两项查表显示升级需求。
 */
export function buildingRequirements(nation) {
  if (!nation) return [];
  syncNation(nation);
  return BUILDING_SLOTS.map((type, slot) => {
    const def = nationBuildingDef(type);
    const level = Math.max(0, Math.trunc(Number(nation.buildings[type]?.level) || 0)) + 1;
    const cost = def.baseCost * Math.max(1, level);
    return {
      slot, type, level,
      gold: Math.floor(cost / 10000),
      silver: Math.floor((cost % 10000) / 100),
      copper: cost % 100,
      iron: 0, wood: 0, stone: 0,
      time: 60 * Math.max(1, level),
      reqType: 0, reqLevel: 0,
    };
  });
}
export const WAR_PREP_MS = 24 * 60 * 60 * 1000;
export const WAR_BATTLE_MS = 60 * 60 * 1000;

function syncNation(n) {
  if (!n || typeof n !== 'object') return n;
  n.members = Array.isArray(n.members) ? n.members : [];
  n.memberRanks = n.memberRanks && typeof n.memberRanks === 'object' ? n.memberRanks : {};
  n.treasury = Math.max(0, Math.trunc(Number(n.treasury) || 0));
  n.taxRate = Math.max(0, Math.min(0.5, Number(n.taxRate) || 0));
  n.buildings = n.buildings && typeof n.buildings === 'object' ? n.buildings : {};
  n.diplomacy = n.diplomacy && typeof n.diplomacy === 'object' ? n.diplomacy : {};
  n.war = n.war && typeof n.war === 'object' ? n.war : null;
  n.treasuryLedger = Array.isArray(n.treasuryLedger) ? n.treasuryLedger : [];
  n.officers = (Array.isArray(n.officers) ? n.officers : [])
    .map(entry => {
      if (entry && typeof entry === 'object') {
        return { pid: String(entry.pid ?? entry.id ?? ''), role: String(entry.role || 'officer') };
      }
      return { pid: String(entry ?? ''), role: 'officer' };
    })
    .filter(o => o.pid && NATION_OFFICER_ROLES.includes(o.role));
  return n;
}

function nationRankOf(n, pid) {
  if (!n) return null;
  if (String(n.leaderPid) === String(pid)) return 'leader';
  const off = (n.officers || []).find(o => String(o.pid) === String(pid));
  if (off) return off.role;
  return n.memberRanks?.[String(pid)] || null;
}

export function nationRank(player) {
  const n = nationOf(player);
  return n ? nationRankOf(syncNation(n), player.id) : null;
}

// 客户端官阶字节：4=国王、3=将军/官员、1=国民（0=无国家）。
// 证据：bi.java:18377 只有 bI==3/4 能拆建筑；bx.java:89 bv.l() 要求 bG>0 && bI>1。
export function nationRankCode(player) {
  const rank = nationRank(player);
  if (!rank) return 0;
  if (rank === 'leader') return 4;
  if (rank === 'chancellor' || rank === 'general' || rank === 'officer') return 3;
  return 1;
}

function canDiplomacy(n, pid) {
  const r = nationRankOf(n, pid);
  return r === 'leader' || r === 'chancellor' || r === 'general';
}

function canLeadWar(n, pid) {
  const r = nationRankOf(n, pid);
  return r === 'leader' || r === 'general';
}

function recordTreasury(n, { delta, reason, actor = null, ref = null }) {
  n.treasuryLedger ||= [];
  const entry = {
    id: `nt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    delta: Math.trunc(Number(delta) || 0),
    balance: n.treasury,
    reason: String(reason || ''),
    actor: actor == null ? null : String(actor),
    ref: ref == null ? null : String(ref),
  };
  n.treasuryLedger.push(entry);
  if (n.treasuryLedger.length > 500) n.treasuryLedger.splice(0, n.treasuryLedger.length - 500);
  return entry;
}

/** 交易税入口：玩家所属国家税率；无国家返回 0。 */
export function nationTaxFor(player) {
  const n = nationOf(player);
  if (!n) return 0;
  return syncNation(n).taxRate;
}

/** 收税入国库（拍卖/交易调用）。 */
export function collectTax(nationId, amount) {
  const n = liveops.state.nations[String(nationId)];
  if (!n) return { ok: false, reason: 'not_found' };
  syncNation(n);
  const amt = Math.max(0, Math.trunc(Number(amount) || 0));
  if (amt > 0) {
    n.treasury += amt;
    recordTreasury(n, { delta: amt, reason: 'tax', actor: 'system', ref: `tax:${Date.now().toString(36)}` });
  }
  liveops.save();
  return { ok: true, nationId: n.id, amount: amt, treasury: n.treasury };
}

export function treasuryInfo(nationId) {
  const n = liveops.state.nations[String(nationId)];
  if (!n) return { ok: false, reason: 'not_found' };
  syncNation(n);
  return {
    ok: true,
    nationId: n.id,
    treasury: n.treasury,
    taxRate: n.taxRate,
    ledger: n.treasuryLedger.slice(-50).map(e => ({ ...e })),
  };
}

export function grantTreasury(actor, target, amount, { reason = 'nation_grant', ref = null } = {}) {
  const n = nationOf(actor);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (!target) return { ok: false, reason: 'target_missing' };
  const rank = nationRankOf(n, actor.id);
  if (rank !== 'leader' && rank !== 'chancellor') return { ok: false, reason: 'no_permission' };
  if (!n.members.includes(String(target.id))) return { ok: false, reason: 'target_not_member' };
  const amt = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!amt) return { ok: false, reason: 'bad_amount' };
  if (n.treasury < amt) return { ok: false, reason: 'insufficient_treasury', treasury: n.treasury };
  n.treasury -= amt;
  const entry = recordTreasury(n, {
    delta: -amt, reason, actor: String(actor.id), ref,
  });
  grantGold(target, amt, { reason: `nation_${reason}`, ref: ref ?? `nation_grant:${entry.id}` });
  liveops.audit({
    actor: String(actor.id), action: 'nation_grant', pid: target.id,
    detail: { nationId: n.id, amount: amt, treasury: n.treasury },
  });
  liveops.save();
  return { ok: true, nationId: n.id, amount: amt, treasury: n.treasury, targetPid: String(target.id) };
}

export function appointOfficer(actor, targetPid, role) {
  const n = nationOf(actor);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (String(n.leaderPid) !== String(actor.id)) return { ok: false, reason: 'not_leader' };
  const id = String(targetPid ?? '');
  const r = String(role || '');
  if (!id) return { ok: false, reason: 'bad_pid' };
  if (!NATION_OFFICER_ROLES.includes(r)) return { ok: false, reason: 'bad_role' };
  if (!n.members.includes(id)) return { ok: false, reason: 'not_member' };
  if (id === String(n.leaderPid)) return { ok: false, reason: 'cannot_appoint_leader' };
  n.officers = n.officers.filter(o => String(o.pid) !== id);
  n.officers.push({ pid: id, role: r });
  n.memberRanks[id] = r;
  liveops.audit({ actor: String(actor.id), action: 'nation_appoint', pid: id, detail: { nationId: n.id, role: r } });
  liveops.save();
  return { ok: true, nationId: n.id, officers: n.officers.map(o => ({ ...o })), targetPid: id, role: r };
}

export function removeOfficer(actor, targetPid) {
  const n = nationOf(actor);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (String(n.leaderPid) !== String(actor.id)) return { ok: false, reason: 'not_leader' };
  const id = String(targetPid ?? '');
  const before = n.officers.length;
  n.officers = n.officers.filter(o => String(o.pid) !== id);
  if (n.officers.length === before) return { ok: false, reason: 'not_officer' };
  if (n.memberRanks[id] && n.memberRanks[id] !== 'leader') n.memberRanks[id] = 'member';
  liveops.audit({ actor: String(actor.id), action: 'nation_remove_officer', pid: id, detail: { nationId: n.id } });
  liveops.save();
  return { ok: true, nationId: n.id, officers: n.officers.map(o => ({ ...o })), targetPid: id };
}

/** 外交关系双向写入：两个国家的关系表同时更新。 */
export function setRelation(actor, targetNationId, relation) {
  const a = nationOf(actor);
  if (!a) return { ok: false, reason: 'not_in_nation' };
  syncNation(a);
  if (!canDiplomacy(a, actor.id)) return { ok: false, reason: 'no_permission' };
  const rel = String(relation || '');
  if (!DIPLOMACY_RELATIONS.includes(rel)) return { ok: false, reason: 'bad_relation' };
  const b = liveops.state.nations[String(targetNationId)];
  if (!b) return { ok: false, reason: 'target_not_found' };
  if (String(b.id) === String(a.id)) return { ok: false, reason: 'same_nation' };
  syncNation(b);
  a.diplomacy[String(b.id)] = rel;
  b.diplomacy[String(a.id)] = rel;
  liveops.audit({
    actor: String(actor.id), action: 'nation_diplomacy', pid: actor.id,
    detail: { from: a.id, to: b.id, relation: rel },
  });
  liveops.save();
  return { ok: true, from: a.id, to: b.id, relation: rel, diplomacy: { ...a.diplomacy } };
}

export function relationOf(nationId, targetNationId) {
  const n = liveops.state.nations[String(nationId)];
  if (!n) return null;
  syncNation(n);
  return n.diplomacy[String(targetNationId)] || 'neutral';
}

function warStore() {
  if (!Array.isArray(liveops.state.wars)) liveops.state.wars = [];
  return liveops.state.wars;
}

function warReportStore() {
  if (!Array.isArray(liveops.state.warReports)) liveops.state.warReports = [];
  return liveops.state.warReports;
}

function syncNationWar(war) {
  const a = liveops.state.nations[war.attackerNationId];
  const d = liveops.state.nations[war.defenderNationId];
  const state = war.state;
  if (a) {
    syncNation(a);
    a.war = { warId: war.id, opponentNationId: d?.id ?? war.defenderNationId, state, winnerNationId: war.winnerNationId ?? null };
  }
  if (d) {
    syncNation(d);
    d.war = { warId: war.id, opponentNationId: a?.id ?? war.attackerNationId, state, winnerNationId: war.winnerNationId ?? null };
  }
}

/**
 * 推进战争时间线（可注入 now）：pending → prep → battle。
 * 结算必须显式调用 settleWar；宣战后没有取消入口。
 */
export function advanceWars(now = Date.now()) {
  const at = Number(now) || Date.now();
  for (const war of warStore()) {
    if (war.state === 'settled') continue;
    if (war.state === 'pending' && at >= Number(war.createdAt || 0)) {
      war.state = 'prep';
      war.prepStartedAt ??= Number(war.createdAt || at);
    }
    if (war.state === 'prep' && at >= Number(war.prepEndsAt || 0)) {
      war.state = 'battle';
      war.battleStartedAt ??= Number(war.prepEndsAt || at);
    }
    syncNationWar(war);
  }
  return warStore();
}

export function declareWar(actor, targetNationId, reserveGold, { now = Date.now() } = {}) {
  const at = Number(now) || Date.now();
  const a = nationOf(actor);
  if (!a) return { ok: false, reason: 'not_in_nation' };
  syncNation(a);
  if (!canLeadWar(a, actor.id)) return { ok: false, reason: 'no_permission' };
  const d = liveops.state.nations[String(targetNationId)];
  if (!d) return { ok: false, reason: 'target_not_found' };
  if (String(d.id) === String(a.id)) return { ok: false, reason: 'same_nation' };
  syncNation(d);
  const reserve = Math.max(0, Math.trunc(Number(reserveGold) || 0));
  if (!reserve) return { ok: false, reason: 'bad_reserve' };
  if (a.treasury < reserve) return { ok: false, reason: 'insufficient_treasury', treasury: a.treasury };
  const active = warStore().find(w => w.state !== 'settled' && (
    (String(w.attackerNationId) === String(a.id) && String(w.defenderNationId) === String(d.id))
    || (String(w.attackerNationId) === String(d.id) && String(w.defenderNationId) === String(a.id))
  ));
  if (active) return { ok: false, reason: 'already_at_war', warId: active.id };
  const id = `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  a.treasury -= reserve;
  recordTreasury(a, { delta: -reserve, reason: 'war_reserve', actor: String(actor.id), ref: `war:${id}` });
  const war = {
    id,
    attackerNationId: a.id,
    defenderNationId: d.id,
    reserveGold: reserve,
    state: 'pending',
    createdAt: at,
    prepStartedAt: null,
    prepEndsAt: at + WAR_PREP_MS,
    battleStartedAt: null,
    battleEndsAt: at + WAR_PREP_MS + WAR_BATTLE_MS,
    winnerNationId: null,
    settledAt: null,
    report: null,
  };
  warStore().push(war);
  syncNationWar(war);
  liveops.audit({
    actor: String(actor.id), action: 'nation_declare_war', pid: actor.id,
    detail: { warId: id, attacker: a.id, defender: d.id, reserve },
  });
  liveops.save();
  return { ok: true, war: { ...war }, treasury: a.treasury };
}

export function settleWar(warId, winnerNationId, { now = Date.now() } = {}) {
  const at = Number(now) || Date.now();
  const war = warStore().find(w => String(w.id) === String(warId));
  if (!war) return { ok: false, reason: 'not_found' };
  if (war.state === 'settled') return { ok: false, reason: 'already_settled', war: { ...war } };
  const winner = String(winnerNationId);
  if (winner !== String(war.attackerNationId) && winner !== String(war.defenderNationId)) {
    return { ok: false, reason: 'bad_winner' };
  }
  const loser = winner === String(war.attackerNationId) ? war.defenderNationId : war.attackerNationId;
  const wn = liveops.state.nations[winner];
  if (!wn) return { ok: false, reason: 'winner_not_found' };
  syncNation(wn);
  advanceWars(at);
  const payout = Math.max(0, Math.trunc(Number(war.reserveGold) || 0));
  wn.treasury += payout;
  recordTreasury(wn, { delta: payout, reason: 'war_settle', actor: 'system', ref: `war:${war.id}` });
  war.state = 'settled';
  war.winnerNationId = winner;
  war.settledAt = at;
  war.report = {
    warId: war.id,
    attackerNationId: war.attackerNationId,
    defenderNationId: war.defenderNationId,
    winnerNationId: winner,
    loserNationId: String(loser),
    reserveGold: payout,
    createdAt: war.createdAt,
    settledAt: at,
    durationMs: Math.max(0, at - Number(war.createdAt || at)),
  };
  const reports = warReportStore();
  reports.push({ ...war.report });
  if (reports.length > 200) reports.splice(0, reports.length - 200);
  syncNationWar(war);
  // ★ 结果落到游戏内：原版没有国战窗口，先用 r13 定向通知把胜/负送到两端，
  //   详细战报仍可从 /api 或 r83/r84/r85 取。
  announce(wn.members, `国战 #${war.id} 获胜，${payout} 金币并入国库`, '国战');
  announce(liveops.state.nations[String(loser)]?.members,
    `国战 #${war.id} 失利，储备金 ${payout} 金币被对方夺取`, '国战');
  liveops.audit({
    actor: 'system', action: 'nation_settle_war', pid: null,
    detail: { warId: war.id, winner, loser, payout },
  });
  liveops.save();
  return { ok: true, war: { ...war }, payout, treasury: wn.treasury };
}

export function warList({ now = Date.now() } = {}) {
  advanceWars(now);
  return warStore().map(w => ({ ...w }));
}

export function warInfo(warId, { now = Date.now() } = {}) {
  advanceWars(now);
  const war = warStore().find(w => String(w.id) === String(warId));
  return war ? { ...war } : null;
}

/** r=27 type=1 的「国家战争状态」行：每个交战方一行（名称/国库/投入兵力）。 */
export function warRows({ now = Date.now() } = {}) {
  advanceWars(now);
  const rows = [];
  for (const w of warStore()) {
    if (w.state === 'settled') continue;
    for (const id of [w.attackerNationId, w.defenderNationId]) {
      const n = liveops.state.nations[String(id)];
      if (!n) continue;
      syncNation(n);
      rows.push({
        nationId: Number(n.id) || 0,
        name: n.name || '',
        treasury: Number(n.treasury) || 0,
        troops: Math.max(0, Number(w.reserveGold) || 0),
        warId: w.id,
        state: w.state,
      });
    }
  }
  return rows;
}

export function nationInfo(player) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  return {
    ok: true,
    nation: {
      id: n.id,
      name: n.name,
      leaderPid: n.leaderPid,
      taxRate: n.taxRate,
      treasury: n.treasury,
      members: [...n.members],
      memberRanks: { ...n.memberRanks },
      officers: n.officers.map(o => ({ ...o })),
      diplomacy: { ...n.diplomacy },
      war: n.war ? { ...n.war } : null,
      myRank: nationRankOf(n, player.id),
      treasuryLedger: n.treasuryLedger.slice(-20).map(e => ({ ...e })),
    },
  };
}

export function createNation(player, name, { joinMode = 'open', taxRate = 0 } = {}) {
  const n = String(name || '').trim().slice(0, 24);
  if (!n) return { ok: false, reason: 'bad_name' };
  if (player.nationId) return { ok: false, reason: 'already_in_nation' };
  if (Object.values(liveops.state.nations).some(x => x.name === n)) return { ok: false, reason: 'name_taken' };
  const nation = {
    id: nextNationId(), name: n, leaderPid: String(player.id),
    numId: nextNationNumId(),
    members: [String(player.id)],
    officers: [],
    memberRanks: { [String(player.id)]: 'leader' },
    joinMode: joinMode === 'approval' ? 'approval' : 'open',
    applicants: [],
    taxRate: Math.max(0, Math.min(0.5, Number(taxRate) || 0)),
    treasury: 0,
    treasuryLedger: [],
    buildings: {},
    diplomacy: {},
    war: null,
    createdAt: Date.now(),
  };
  liveops.state.nations[nation.id] = nation;
  player.nationId = nation.id;
  liveops.audit({ actor: String(player.id), action: 'nation_create', pid: player.id, detail: { nationId: nation.id, name: n } });
  liveops.save();
  return { ok: true, nation };
}

export function setNationTax(player, rate) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  if (String(n.leaderPid) !== String(player.id)) return { ok: false, reason: 'not_leader' };
  n.taxRate = Math.max(0, Math.min(0.5, Number(rate) || 0));
  liveops.save();
  return { ok: true, taxRate: n.taxRate };
}

function canManageBuildings(n, pid) {
  const rank = nationRankOf(n, pid);
  return rank === 'leader' || rank === 'chancellor' || rank === 'officer';
}

function resolveBuildingType(id, slot) {
  const n = Math.trunc(Number(id) || 0);
  if (NATION_BUILDINGS[n]) return n;
  if (slot != null) {
    const t = buildingTypeOfSlot(slot);
    if (t) return t;
  }
  // 兼容旧调用：0..16 当槽位，映射到 ck.r[] 的建筑类型
  if (n >= 0 && n < BUILDING_SLOTS.length) return BUILDING_SLOTS[n];
  return 0;
}

/** xcountrybuild <slot> <type> true（bi.java:12681/18223） */
export function buildNationBuilding(player, id, level = 1, { slot = null } = {}) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (!canManageBuildings(n, player.id)) return { ok: false, reason: 'no_permission' };
  const type = resolveBuildingType(id, slot);
  const bid = String(type);
  if (!type) return { ok: false, reason: 'bad_building' };
  if (n.buildings[bid]) return upgradeNationBuilding(player, type);
  const def = nationBuildingDef(bid);
  const lv = Math.max(1, Math.min(def.maxLevel, Math.trunc(Number(level) || 1)));
  const cost = def.baseCost * lv;
  if (n.treasury < cost) return { ok: false, reason: 'not_enough_treasury', cost, treasury: n.treasury };
  n.treasury -= cost;
  recordTreasury(n, { delta: -cost, reason: 'nation_build', actor: player.id, ref: bid });
  n.buildings[bid] = { id: bid, slot: buildingSlotOfType(type), level: lv, key: def.key, name: def.name, updatedAt: Date.now() };
  liveops.audit({ actor: String(player.id), action: 'nation_build', pid: player.id, detail: { nationId: n.id, building: bid, level: lv, cost } });
  liveops.save();
  return { ok: true, building: { ...n.buildings[bid] }, cost, buildings: nationBuildings(n) };
}

/** xcountryupgrade <slot> true（bi.java:12709/18327） */
export function upgradeNationBuilding(player, id, { slot = null } = {}) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (!canManageBuildings(n, player.id)) return { ok: false, reason: 'no_permission' };
  const type = resolveBuildingType(id, slot);
  const bid = String(type);
  const b = n.buildings[bid];
  if (!b) return { ok: false, reason: 'not_built' };
  const def = nationBuildingDef(bid);
  const next = Math.max(1, Math.trunc(Number(b.level) || 0)) + 1;
  if (next > def.maxLevel) return { ok: false, reason: 'max_level', level: b.level, maxLevel: def.maxLevel };
  const cost = def.baseCost * next;
  if (n.treasury < cost) return { ok: false, reason: 'not_enough_treasury', cost, treasury: n.treasury };
  n.treasury -= cost;
  recordTreasury(n, { delta: -cost, reason: 'nation_upgrade', actor: player.id, ref: bid });
  b.level = next;
  b.updatedAt = Date.now();
  liveops.audit({ actor: String(player.id), action: 'nation_upgrade', pid: player.id, detail: { nationId: n.id, building: bid, level: next, cost } });
  liveops.save();
  return { ok: true, building: { ...b }, cost, buildings: nationBuildings(n) };
}

/** xcountrybuilingremove <slot>（bi.java:1382） */
export function removeNationBuilding(player, id, { slot = null } = {}) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  syncNation(n);
  if (!canManageBuildings(n, player.id)) return { ok: false, reason: 'no_permission' };
  const type = resolveBuildingType(id, slot);
  const bid = String(type);
  const b = n.buildings[bid];
  if (!b) return { ok: false, reason: 'not_built' };
  const def = nationBuildingDef(bid);
  const refund = Math.max(0, Math.floor(def.baseCost * Math.max(0, Number(b.level) || 0) / 2));
  delete n.buildings[bid];
  n.treasury += refund;
  recordTreasury(n, { delta: refund, reason: 'nation_building_remove', actor: player.id, ref: bid });
  liveops.audit({ actor: String(player.id), action: 'nation_building_remove', pid: player.id, detail: { nationId: n.id, building: bid, refund } });
  liveops.save();
  return { ok: true, removed: bid, refund, buildings: nationBuildings(n) };
}

// ── 国家邀请（ce type41 / xcountryacceptinvite / xcountrykick）──
// 客户端只有「受邀加入国家」入口（av.d(963)，bi.java:16202/16441），
// 选中后 ce.f(inviter, target)，服务端把 ce type41 推给 target；
// target 客户端执行 bi.java:5401 → `xcountryacceptinvite <邀请者 pid>`。
const nationInvites = new Map();   // targetPid -> { inviterPid, nationId, at, sent }
const NATION_INVITE_TTL = 120_000;

export function inviteNation(player, targetPid) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  const rank = nationRankOf(n, player.id);
  if (rank !== 'leader' && rank !== 'officer') return { ok: false, reason: 'no_permission' };
  const id = String(targetPid || '');
  if (!id || id === String(player.id)) return { ok: false, reason: 'bad_target' };
  if (n.members.map(String).includes(id)) return { ok: false, reason: 'already_member' };
  nationInvites.set(id, { inviterPid: String(player.id), nationId: n.id, at: Date.now(), sent: false });
  // ★ 客户端「请求列表」窗口（bi.java:5407 q()）在本包里没有调用点（死代码），
  //   收到 ce type41 不会有任何可见 UI；所以同时用已验证的聊天通道告诉玩家
  //   怎么接受（聊天里输入客户端自己的命令 xcountryacceptinvite <邀请者pid>）。
  announce([id], `国家「${n.name}」邀请你加入，聊天输入 xi ${player.id} 接受`, '国家');
  return { ok: true, targetPid: id, nationId: n.id, inviterPid: String(player.id) };
}

/** 心跳命令块用：只返回尚未下发过的一条（避免重复触发客户端接受）。 */
export function pendingNationInvites(pid) {
  const id = String(pid || '');
  const inv = nationInvites.get(id);
  if (!inv) return [];
  if (Date.now() - inv.at > NATION_INVITE_TTL) { nationInvites.delete(id); return []; }
  if (inv.sent) return [];
  inv.sent = true;
  return [inv];
}

export function acceptNationInvite(player, inviterPid) {
  const id = String(player?.id || '');
  const inv = nationInvites.get(id);
  if (!inv || String(inv.inviterPid) !== String(inviterPid)) {
    return { ok: false, reason: 'no_invite' };
  }
  const n = liveops.state.nations[String(inv.nationId)];
  if (!n) { nationInvites.delete(id); return { ok: false, reason: 'not_found' }; }
  nationInvites.delete(id);
  if (player.nationId && String(player.nationId) !== String(n.id)) {
    return { ok: false, reason: 'already_in_nation' };
  }
  if (!n.members.map(String).includes(id)) n.members.push(id);
  n.memberRanks ||= {};
  if (!n.memberRanks[id]) n.memberRanks[id] = 'member';
  player.nationId = n.id;
  liveops.audit({ actor: id, action: 'nation_invite_accept', pid: id, detail: { nationId: n.id, inviter: String(inviterPid) } });
  liveops.save();
  announce([id], `已加入国家「${n.name}」`, '国家');
  announce([inviterPid], `${player.name ?? '玩家'} 已接受邀请，加入国家「${n.name}」`, '国家');
  return { ok: true, nation: n };
}

export function kickNationMember(player, targetPid, { targetPlayer = null } = {}) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  const rank = nationRankOf(n, player.id);
  if (rank !== 'leader' && rank !== 'officer') return { ok: false, reason: 'no_permission' };
  const id = String(targetPid || '');
  if (!id) return { ok: false, reason: 'bad_target' };
  if (String(n.leaderPid) === id) return { ok: false, reason: 'cannot_kick_leader' };
  if (!n.members.map(String).includes(id)) return { ok: false, reason: 'not_member' };
  n.members = n.members.filter(x => String(x) !== id);
  if (n.memberRanks) delete n.memberRanks[id];
  if (targetPlayer && String(targetPlayer.nationId) === String(n.id)) targetPlayer.nationId = null;
  liveops.audit({ actor: String(player.id), action: 'nation_kick', pid: id, detail: { nationId: n.id } });
  liveops.save();
  return { ok: true, nationId: n.id, kicked: id, members: [...n.members] };
}

export function applyNation(player, nationId) {
  const n = liveops.state.nations[String(nationId)];
  if (!n) return { ok: false, reason: 'not_found' };
  if (player.nationId && player.nationId !== n.id) return { ok: false, reason: 'already_in_nation' };
  n.applicants ||= [];
  if (!n.applicants.includes(String(player.id))) n.applicants.push(String(player.id));
  liveops.save();
  return { ok: true, pending: true, nationId: n.id };
}

export function approveNation(player, nationId, targetPid) {
  const n = liveops.state.nations[String(nationId)];
  if (!n) return { ok: false, reason: 'not_found' };
  const rank = n.memberRanks?.[String(player.id)] || (String(n.leaderPid) === String(player.id) ? 'leader' : null);
  if (rank !== 'leader' && rank !== 'officer') return { ok: false, reason: 'no_permission' };
  const id = String(targetPid);
  if (!(n.applicants || []).includes(id)) return { ok: false, reason: 'no_application' };
  n.applicants = n.applicants.filter(x => x !== id);
  if (!n.members.includes(id)) n.members.push(id);
  n.memberRanks ||= {};
  n.memberRanks[id] = 'member';
  liveops.save();
  return { ok: true, nation: n };
}

export function joinNation(player, nationId, { force = false } = {}) {
  const n = liveops.state.nations[String(nationId)] || nationByNumId(nationId);
  if (!n) return { ok: false, reason: 'not_found' };
  if (player.nationId && player.nationId !== n.id) return { ok: false, reason: 'already_in_nation' };
  if (n.joinMode === 'approval' && !force) return applyNation(player, n.id);
  if (!n.members.includes(String(player.id))) n.members.push(String(player.id));
  n.memberRanks ||= {};
  if (!n.memberRanks[String(player.id)]) n.memberRanks[String(player.id)] = 'member';
  player.nationId = n.id;
  liveops.save();
  return { ok: true, nation: n };
}

export function leaveNation(player) {
  const n = nationOf(player);
  if (!n) return { ok: false, reason: 'not_in_nation' };
  n.members = n.members.filter(x => String(x) !== String(player.id));
  if (n.memberRanks) delete n.memberRanks[String(player.id)];
  if (String(n.leaderPid) === String(player.id)) {
    const next = n.members[0] ?? null;
    n.leaderPid = next;
    if (next && n.memberRanks) n.memberRanks[String(next)] = 'leader';
  }
  player.nationId = null;
  liveops.save();
  return { ok: true, nationId: n.id };
}
