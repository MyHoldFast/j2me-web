// 客户端 `&cmd=` / `&msg=` 命令通道。
//
// 原始 J2ME 端大量按钮不是 r= 请求，而是把一行文本塞进 r=15/r=12 的 `&cmd=`：
//   ai.f(string) → ai.a(false, 8, null, string, ...) → `&cmd=<URLEncoder>`
//   （decompiled/ai.java:6098-6125）
// 命令名来自 t4 字符串表（如 357 xrelationadd friend、364 xcountrycreate、
// 365 xcountrymodify taxRate、747 xnewmail），以及客户端写死的 x* 字面量
// （xachievereward / xapplymatch / xread_mail / xjoinworldwar / xsettitle ...）。
//
// 旧实现只把 cmd 写进 lastMove 日志，服务端等于没有反应。这里建立路由表。
import * as social from './social.js';
import * as mailbox from './mail.js';
import * as arena from './arena.js';
import * as quests from './quests.js';
import * as activities from './activities.js';
import * as pets from './pets.js';
import * as wedding from './wedding.js';
import * as economy from './economy.js';
import * as team from './team.js';
import * as farm from './farm.js';
import * as items from './items.js';
import { homeOf, SPA_ITEMS, claimSpaItem } from './home.js';
import * as push from './push.js';

/** URL 解码：客户端用 URLEncoder，空格会变成 '+'。 */
export function decodeCmdText(raw) {
  const text = String(raw ?? '');
  if (!text) return '';
  const plus = text.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(plus).trim();
  } catch {
    return plus.trim();
  }
}

/** "xcountrymodify taxRate 0.1" → { name:'xcountrymodify', args:['taxRate','0.1'] } */
export function parseXCommand(raw) {
  const text = decodeCmdText(raw);
  if (!text) return null;
  const [name, ...args] = text.split(/\s+/);
  if (!/^x[a-z_]/i.test(name)) return null;
  return { name: name.toLowerCase(), args, text };
}

function num(v) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

function nationOf(player) {
  return social.nationOf ? social.nationOf(player) : null;
}

function callIf(fn, ...args) {
  if (typeof fn !== 'function') return { ok: false, reason: 'unsupported' };
  try {
    return fn(...args);
  } catch (e) {
    return { ok: false, reason: 'error', error: String(e?.message || e) };
  }
}

/**
 * 执行一条 x* 命令。
 * @param {object} player 已解析的玩家对象（playerFor 的结果）
 * @param {string} raw    r15/r12 的 cmd 原文
 * @param {object} deps   { resolvePlayer(pid), enterMap(pid,mapId), renamePet, bindEmail }
 * @returns {{handled:boolean,name:string,args:string[],result:object}}
 */
export function dispatchXCommand(player, raw, deps = {}) {
  const parsed = parseXCommand(raw);
  if (!parsed) return { handled: false, name: '', args: [], result: { ok: false, reason: 'not_x_command' } };
  const { name, args, text } = parsed;
  if (!player) return { handled: true, name, args, result: { ok: false, reason: 'player_missing' } };

  let result = { ok: false, reason: 'unknown_command' };

  switch (name) {
    // ── 队伍：客户端聊天/菜单命令（xteam invite|accept|leave|list）──
    // 原客户端邀请走 ce type37、接受走 ce type4（见 team.js）；
    // 这里额外提供一条聊天可见通道，便于客户端里直接操作/排查。
    case 'xteam': {
      const sub = String(args[0] ?? '').toLowerCase();
      const players = Array.isArray(deps.players) ? deps.players : [];
      const findTarget = (v) => {
        if (!v) return null;
        const n = num(v);
        if (n) return (deps.resolvePlayer && deps.resolvePlayer(n)) || players.find(p => Number(p.id) === n) || null;
        return players.find(p => String(p.name ?? '') === String(v)) || null;
      };
      if (sub === 'invite') {
        const target = findTarget(args[1]);
        if (!target) { result = { ok: false, reason: 'target_missing' }; break; }
        result = team.invite(player, target.id, { players });
        if (result.ok) {
          result.target = { id: Number(target.id), name: target.name ?? '' };
          try { push.notify(target.id, `${player.name ?? '玩家'} 邀请你组队，聊天输入 xteam accept 接受`, { name: '队伍' }); } catch { /* ignore */ }
        }
      } else if (sub === 'accept') {
        const explicit = num(args[1]);
        const pending = team.pendingFor(player.id);
        const inviter = explicit || (pending[0]?.fromPid ?? 0);
        result = team.accept(player, inviter, { players });
        if (result.ok) {
          for (const p of result.changed) deps.persistTeam?.(p);
          try { push.notify(player.id, '你已加入队伍', { name: '队伍' }); } catch { /* ignore */ }
          const leader = deps.resolvePlayer?.(result.leader);
          if (leader) { try { push.notify(leader.id, `${player.name ?? '玩家'} 已加入队伍`, { name: '队伍' }); } catch { /* ignore */ } }
        }
        result.inviter = inviter;
      } else if (sub === 'leave') {
        result = team.leave(player, { players });
        if (result.ok) for (const p of result.changed) deps.persistTeam?.(p);
      } else if (sub === 'list') {
        const leader = team.leaderOf(player);
        result = {
          ok: true,
          leader,
          members: leader ? team.membersOf(players, leader).map(p => ({ id: Number(p.id), name: p.name ?? '' })) : [],
          pending: team.pendingFor(player.id).map(v => ({ fromPid: v.fromPid })),
        };
      } else {
        result = { ok: false, reason: 'usage', usage: 'xteam invite <pid|name> | accept [pid] | leave | list' };
      }
      break;
    }

    // ── 三币种兑换：360/361/362（bi.java:18908-18912，窗口 66/67/68）
    //    客户端只发金额，汇率由服务端决定（见 economy.EXCHANGE_RATES），
    //    结果通过 xalter_money1/2/3 增量回推（bi.java:19506-19525）。
    case 'xexchangemoney1to2':
    case 'xexchangemoney1to3':
    case 'xexchangemoney2to3': {
      const kind = name.slice('xexchangemoney'.length);
      result = economy.exchange(player, kind, num(args[0]));
      break;
    }
    // ── 好友/关系：357 xrelationadd friend <pid> / 358 enemy / 359 xrelationdel <pid>
    case 'xrelationadd': {
      const kind = (args[0] || 'friend').toLowerCase();
      const target = deps.resolvePlayer ? deps.resolvePlayer(num(args[1] ?? args[0])) : null;
      if (!target) { result = { ok: false, reason: 'target_missing' }; break; }
      result = kind === 'friend'
        ? social.requestFriend(player, target)
        : { ok: false, reason: 'unsupported_relation', kind };
      break;
    }
    case 'xrelationdel': {
      const targetPid = num(args[0] ?? args[1]);
      result = social.removeFriend(player, targetPid);
      break;
    }

    // ── 国家：364/365/367/368/369/370/355/356/353/354
    case 'xcountrycreate':
      result = social.createNation(player, args.join(' ') || `国家${Date.now()}`);
      break;
    case 'xcountryjoin':
      result = social.joinNation(player, num(args[0]));
      break;
    case 'xcountryleave':
      result = social.leaveNation(player);
      break;
    case 'xcountryaccept': {
      const n = nationOf(player);
      if (!n) { result = { ok: false, reason: 'not_in_nation' }; break; }
      result = social.approveNation(player, n.id, num(args[0]));
      break;
    }
    case 'xcountrykick':
    case 'xk': {
      // `xk <pid>` 是 xcountrykick 的短别名（客户端菜单 av.d(356) 发的是长名）。
      const targetId = num(args[0]);
      const target = deps.resolvePlayer ? deps.resolvePlayer(targetId) : null;
      result = social.kickNationMember(player, targetId, { targetPlayer: target });
      break;
    }
    case 'xcountryacceptinvite':
    case 'xi': {
      // bi.java:5401：参数是邀请者 pid。
      // ★ 客户端「请求列表」窗口是死代码，玩家实际要在聊天框里手打命令，
      //   所以给一个短别名 `xi <邀请者pid>`（手机键盘输入长命令太痛苦）。
      result = social.acceptNationInvite(player, num(args[0]));
      break;
    }
    case 'xcountryinvite': {
      // 服务端主动邀请（客户端 UI 走 ce type41，见 handlers）
      result = social.inviteNation(player, num(args[0]));
      break;
    }
    case 'xcountrydismiss':
      result = callIf(social.dismissNation, player);
      break;
    case 'xcountrymodify': {
      const what = String(args[0] || '').toLowerCase();
      if (what === 'taxrate') result = social.setNationTax(player, Number(args[1]) || 0);
      else if (what === 'msg') result = callIf(social.setNationMessage, player, args.slice(1).join(' '));
      else if (what === 'enterfee') result = callIf(social.setNationEnterFee, player, num(args[1]));
      else result = { ok: false, reason: 'unsupported_modify', what };
      break;
    }
    case 'xcountryupgraderank':
      result = callIf(social.appointOfficer, player, num(args[0]), args[1] || 'officer');
      break;
    case 'xcountrydegraderank':
      result = callIf(social.removeOfficer, player, num(args[0]));
      break;
    case 'xcountrybuild': {
      // 客户端：xcountrybuild <槽位> <建筑类型> [true]（bi.java:12681/18223）
      const slot = num(args[0]);
      const type = num(args[1]);
      result = social.buildNationBuilding(player, type, 1, { slot });
      break;
    }
    case 'xcountryupgrade':
      // 客户端：xcountryupgrade <槽位> [true]（bi.java:12709/18327）
      result = social.upgradeNationBuilding(player, num(args[0]), { slot: num(args[0]) });
      break;
    case 'xcountrybuilingremove':
      // 客户端：xcountrybuilingremove <槽位>（bi.java:1382）
      result = social.removeNationBuilding(player, num(args[0]), { slot: num(args[0]) });
      break;
    case 'xopencountry':
      result = { ok: true, nation: nationOf(player) ? social.listNations().find(x => x.id === nationOf(player).id) : null };
      break;

    // ── 公会/捐献
    case 'xcontribute': {
      const amount = num(args[0]);
      result = callIf(social.donate, player, amount) || { ok: false, reason: 'unsupported' };
      break;
    }
    case 'xguildcreate':
      result = social.createGuild(player, args.join(' ') || `公会${Date.now()}`);
      break;
    case 'xguildjoin':
      result = social.joinGuild(player, num(args[0]));
      break;
    case 'xguildleave':
      result = social.leaveGuild(player);
      break;

    // ── 货币兑换（360/361/362）：三币种尚未落地，明确回失败
    case 'xexchangemoney1to2':
    case 'xexchangemoney1to3':
    case 'xexchangemoney2to3':
      result = callIf(economy.exchange, player, name, num(args[0]));
      if (!result.ok && result.reason === 'unsupported') result = { ok: false, reason: 'unsupported_currency', name };
      break;

    // ── 邮件
    case 'xread_mail': {
      // bi.java:9957：邮件窗 s==0 时发 `xread_mail <id>`，原服在读取时一并发附件。
      // 客户端拿到的是协议里的 i32 id（toProtocolRow 的稳定数字），不是内部
      // `mail_xxx` 字符串 id，所以这里两种都要能解析。
      const raw = String(args[0] ?? '');
      let mail = mailbox.read(player, raw);
      if (!mail) {
        const n = Number.parseInt(raw, 10) || 0;
        mail = mailbox.list(player).find(m => {
          const row = mailbox.toProtocolRow(m);
          return Number(row.a) === n;
        }) || null;
      }
      const claim = mail ? mailbox.claim(player, mail.id) : { ok: false, reason: 'not_found' };
      result = { ok: !!mail, claimed: !!claim.ok, gold: claim.gold ?? 0, items: claim.items ?? [] };
      break;
    }
    case 'xnewmail':
      result = { ok: true, unread: mailbox.list(player).filter(m => !m.claimedAt && !m.readAt).length };
      break;

    // ── 结婚/婚礼/祝福（PROTOCOL §32）────────────────────────────
    case 'xhome_bless':
      result = wedding.bless(player.id, num(args[0]));
      break;
    case 'xwedding_apply':
      result = wedding.apply(player, { style: num(args[0]), slot: num(args[1]) });
      break;
    case 'xwedding_invite':
      result = wedding.invite(player.id, num(args[0]));
      break;
    case 'xwedding_ready':
      result = wedding.ready(player.id);
      break;
    case 'xwedding_start':
      result = wedding.start(player.id);
      break;
    case 'xwedding_vows':
      result = wedding.vows(player.id);
      break;
    case 'xwedding_candy':
      result = wedding.candy(player.id);
      break;
    case 'xwedding_restart':
      result = wedding.restart(player.id);
      break;

    // ── 宠物融合（r=44 预览 + xcombinepet 提交 + xdeletecombinepet 拆解）──
    case 'xcombinepet':
      // 参数是「槽位/宠物 id + bu.v() 融合值」，id 可能是数字串，不能先 parseInt。
      result = pets.combine(player, String(args[0] ?? ''), String(args[2] ?? ''), 1, {
        alt1: String(args[1] ?? ''), alt2: String(args[3] ?? ''),
      });
      break;
    case 'xdeletecombinepet':
      result = pets.removeFusion(player, String(args[0] ?? ''), num(args[1]));
      break;

    // ── 成就/任务领奖：11829 `xachievereward <id> <state>`
    case 'xachievereward': {
      const id = num(args[0]);
      const q = quests.questDef(id);
      if (q) result = quests.claim(player, id);
      else if (activities.activityDef(id)) result = activities.claim(player, id);
      else result = { ok: false, reason: 'unknown_reward', id };
      break;
    }

    // ── 农场（最小闭环）：创建/拆除/生产/收获
    case 'xfarmcreate': {
      result = farm.create(player, num(args[0]) || 1);
      break;
    }
    case 'xfarmdelete': {
      result = farm.remove(player);
      break;
    }
    case 'xfarmproduce': {
      result = farm.produce(player, num(args[0]), { workers: num(args[1]) || 1 });
      break;
    }
    case 'xfarmharvest': {
      result = farm.harvest(player, num(args[0]));
      break;
    }
    case 'xfarmupgrade':
    case 'xfarmguarder':
    case 'xfarmsteal': {
      result = { ok: false, reason: 'unsupported', command: name };
      break;
    }

    // ── 家园/温泉（bi.java:9111/9082）
    case 'xhome_upgrade1':
    case 'xhome_upgrade2': {
      const h = homeOf(player);
      if (!h) { result = { ok: false, reason: 'no_player' }; break; }
      if (name === 'xhome_upgrade1') h.warehouseLevel = Number(h.warehouseLevel || 1) + 1;
      else h.spaLevel = Number(h.spaLevel || 1) + 1;
      result = {
        ok: true,
        warehouseLevel: h.warehouseLevel, spaLevel: h.spaLevel,
      };
      break;
    }
    case 'xhome_get_item': {
      result = claimSpaItem(player, num(args[0]), items.addItem);
      break;
    }

    // ── 竞技场报名
    case 'xapplymatch': {
      arena.enqueue(player.id, Number(player.level ?? 1) || 1, Number(player.arenaPoints ?? 0) || 0);
      const match = arena.tryMatch(player.id);
      if (match && deps.onArenaMatch) deps.onArenaMatch(player, match);
      result = match
        ? { ok: true, matched: true, opponent: match.opponent }
        : { ok: true, matched: false, queued: arena.queued(player.id) };
      break;
    }
    case 'xjoinworldwar':
      // 原版「参战」；当前用 declareWar 作为服务端侧入口（目标国 + 储备金）。
      result = callIf(social.declareWar, player, num(args[0]), num(args[1]));
      break;

    // ── 其它按钮
    case 'xsettitle':
      player.title = args.join(' ').slice(0, 20);
      result = { ok: true, title: player.title };
      break;
    case 'xenter':
      result = deps.enterMap ? deps.enterMap(player, num(args[0])) : { ok: false, reason: 'unsupported' };
      break;
    case 'xpetname': {
      const pet = pets.activeOf(player);
      const petName = args.join(' ').slice(0, 16);
      if (!pet) { result = { ok: false, reason: 'no_active_pet' }; break; }
      pet.name = petName;
      result = { ok: true, petId: pet.id, name: petName };
      break;
    }
    case 'xbind_email':
      result = deps.bindEmail ? deps.bindEmail(player, args.join(' ')) : { ok: false, reason: 'unsupported' };
      break;
    case 'xinfo':
    case 'xfullupdate':
      result = { ok: true, player: player.id };
      break;
    case 'xreset':
    case 'xreset_country':
      result = { ok: false, reason: 'admin_only', name };
      break;
    default:
      result = { ok: false, reason: 'unknown_command', name };
  }

  return { handled: true, name, args, text, result };
}
