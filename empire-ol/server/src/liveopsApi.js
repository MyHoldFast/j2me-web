// 运营系统 JSON API：商店 / 任务 / 邮件 / 好友 / 公会 / 国家 / 宠物 /
// 竞技场 / 拍卖 / 宝石 / 账号找回 / 工单 / GM 后台。
//
// 与 J2ME 的 /m/h 协议并存：老客户端走 handler，新 Web/WS/后台走这里。
// 鉴权：Bearer token；玩家只能操作自己 uid 下的角色，admin/cs 可越权。
import { liveops } from './liveopsStore.js';
import { issueResetCode, consumeResetCode, RESET_TTL_MS } from './recovery.js';
import { world } from './world.js';
import * as items from './items.js';
import * as shop from './shop.js';
import * as quests from './quests.js';
import * as mailbox from './mail.js';
import * as social from './social.js';
import * as pets from './pets.js';
import * as arena from './arena.js';
import * as auction from './auction.js';
import * as gems from './gems.js';
import * as wedding from './wedding.js';
import * as skills from './skills.js';
import * as gm from './gm.js';
import * as push from './push.js';
import * as chat from './chat.js';
import { playerFor } from './handlers.js';
import { goldOf, ledgerTail, spendGold, economySummary } from './economy.js';

function mapOf(body = {}) {
  return world.getMap(Number.parseInt(body.map ?? '1', 10) || 1);
}

function savePlayer(accounts, p, extra = {}) {
  if (!p) return null;
  items.syncPlayerRows(p);
  return accounts.updatePlayer(p.id, {
    gold: goldOf(p), goldLedger: p.goldLedger,
    bag: p.bag, worn: p.worn, inventory: p.inventory, equipment: p.equipment,
    hp: p.hp, mp: p.mp,
    quests: p.quests, mail: p.mail, pets: p.pets, activePetId: p.activePetId,
    friends: p.friends, guildId: p.guildId ?? null, nationId: p.nationId ?? null,
    gems: p.gems, ...extra,
  });
}

function publicMailRow(m) {
  return {
    id: m.id, from: m.from, title: m.title, at: m.at,
    read: m.read, claimed: m.claimed, hasAttachments: m.hasAttachments,
    items: m.items, gold: m.gold,
  };
}

function ticketRow(t) {
  return { ...t };
}

export function handleLiveOpsApi(req, res, pathname, config = {}, deps = {}) {
  const { accounts, json, readJson, tokenOf, sessionTokens, requireAdmin } = deps;
  if (!pathname.startsWith('/api/')) return false;
  // 拍卖领域层通过注入解析器获取玩家对象（退款/结算需要），避免依赖 accounts。
  auction.setPlayerResolver(pid => accounts.findPlayer(pid));
  wedding.setPlayerResolver(pid => accounts.findPlayer(pid));
  // 已由 httpApi 处理的路径不再进入（auth / me / presence / admin/players / admin/broadcast）
  const handled = [
    '/api/auth/login', '/api/auth/logout', '/api/me', '/api/presence',
    '/api/admin/players', '/api/admin/broadcast',
  ];
  if (handled.includes(pathname)) return false;

  const method = req.method || 'GET';
  const url = new URL(req.url, 'http://localhost');
  const q = url.searchParams;

  const session = () => sessionTokens.verify(tokenOf(req));
  const isAdmin = () => {
    const rec = session();
    return !!rec && (rec.role === 'admin' || rec.role === 'cs');
  };
  const fail = (status, error, extra = {}) => {
    json(req, res, config, status, { ok: false, error, ...extra });
    return true;
  };
  const ok = (obj = {}) => {
    json(req, res, config, 200, { ok: true, ...obj });
    return true;
  };

  // 玩家作用域：token 必须属于该 pid 的账号（admin/cs 例外）。
  const ownPlayer = (pidRaw) => {
    const rec = session();
    if (!rec) return { error: [401, '未登录或 token 已失效'] };
    const pid = Number.parseInt(pidRaw ?? '', 10) || 0;
    const p = pid ? accounts.findPlayer(pid) : null;
    if (!p) return { error: [404, '角色不存在'] };
    if (rec.role !== 'admin' && rec.role !== 'cs' && String(rec.uid) !== String(p.uid)) {
      return { error: [403, '无权操作该角色'] };
    }
    const account = accounts.findAccountByUid(p.uid);
    if (account?.banned && rec.role !== 'admin' && rec.role !== 'cs') {
      return { error: [403, account.banReason || '账号已被封禁'] };
    }
    return { rec, pid: String(pid), player: p };
  };

  const send = (result) => {
    if (result?.error) return fail(result.error[0], result.error[1]);
    return ok(result);
  };

  const bodyOr = async (fn) => {
    try {
      const body = await readJson(req);
      return fn(body);
    } catch (e) {
      return fail(e?.code === 'TOO_LARGE' ? 413 : 400, e?.code === 'TOO_LARGE' ? '请求体过大' : '请求格式错误');
    }
  };

  // ── 只读 ─────────────────────────────────────────────────────────
  if (method === 'GET' && pathname === '/api/shop') {
    const pid = q.get('pid');
    let p = null;
    if (pid) {
      const r = ownPlayer(pid);
      if (r.error) return send(r);
      p = r.player;
    }
    const m = world.getMap(Number.parseInt(q.get('map') || '1', 10) || 1);
    return ok({ shop: shop.listShop(m, p).map(({ raw, ...rest }) => rest) });
  }

  if (method === 'GET' && pathname === '/api/quests') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    return ok({ quests: quests.listQuests(r.player) });
  }

  if (method === 'GET' && pathname === '/api/mail') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    return ok({ mail: mailbox.list(r.player).map(publicMailRow) });
  }

  if (method === 'GET' && pathname === '/api/friends') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const rows = social.listFriends(r.player)
      .map(id => accounts.findPlayer(id))
      .filter(Boolean)
      .map(p => ({ id: Number(p.id), name: p.name, level: Number(p.level ?? 1) }));
    return ok({ friends: rows, requests: social.listFriendRequests(r.player) });
  }

  if (method === 'GET' && pathname === '/api/guilds') {
    return ok({ guilds: social.listGuilds() });
  }

  if (method === 'GET' && pathname === '/api/nations') {
    return ok({ nations: social.listNations() });
  }

  if (method === 'GET' && pathname === '/api/skills') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const learned = skills.learnedOf(r.player);
    return ok({
      learned: learned.map(s => ({ ...s, def: skills.skillDef(s.id) })),
      slots: skills.slotsOf(r.player),
      defs: skills.allSkillDefs(),
    });
  }

  if (method === 'GET' && pathname === '/api/pets') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const p = r.player;
    return ok({
      pets: pets.list(p),
      activePetId: p.activePetId ?? null,
      defs: pets.petDefs(),
    });
  }

  if (method === 'GET' && pathname === '/api/arena') {
    const pid = q.get('pid');
    const limit = Number.parseInt(q.get('limit') || '50', 10) || 50;
    const rank = arena.rankRows(accounts.state.players || [], limit);
    let me = null;
    if (pid) {
      const r = ownPlayer(pid);
      if (r.error) return send(r);
      const idx = rank.findIndex(x => String(x.id) === String(pid));
      me = { pid: String(pid), rank: idx >= 0 ? idx + 1 : null, queued: !!arena.queued(pid) };
    }
    return ok({ queue: arena.queueStats(), rank, me, season: arena.season() });
  }

  if (method === 'GET' && pathname === '/api/rank') {
    const limit = Number.parseInt(q.get('limit') || '50', 10) || 50;
    return ok({ rank: arena.rankRows(accounts.state.players || [], limit) });
  }

  if (method === 'GET' && pathname === '/api/auction') {
    return ok({ auctions: auction.list({ status: q.get('status') || 'open' }) });
  }

  if (method === 'GET' && pathname === '/api/gems') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    return ok({ gems: gems.list(r.player) });
  }

  if (method === 'GET' && pathname === '/api/chat/history') {
    const rec = session();
    if (!rec) return fail(401, '未登录或 token 已失效');
    const channel = String(q.get('channel') || 'chat:global');
    if (!/^chat:[A-Za-z0-9_:-]{1,64}$/.test(channel)) return fail(400, '不支持的聊天频道');
    const limit = Number.parseInt(q.get('limit') || '50', 10) || 50;
    return ok({ channel, messages: chat.historyOf(channel, limit) });
  }

  if (method === 'GET' && pathname === '/api/ledger') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const limit = Number.parseInt(q.get('limit') || '50', 10) || 50;
    return ok({ gold: goldOf(r.player), ledger: ledgerTail(r.player, limit) });
  }

  if (method === 'GET' && pathname === '/api/economy/summary') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    return ok({ summary: economySummary(r.player) });
  }

  if (method === 'GET' && pathname === '/api/tickets') {
    const rec = session();
    if (!rec) return fail(401, '未登录或 token 已失效');
    const isStaff = rec.role === 'admin' || rec.role === 'cs';
    if (!isStaff) {
      // 普通玩家只能看到自己 uid 下所有角色的工单。
      const minePids = new Set(accounts.playersOf(rec.uid).map(p => String(p.id)));
      const rows = gm.listTickets({ status: q.get('status') || null })
        .filter(t => minePids.has(String(t.pid)));
      return ok({ tickets: rows.map(ticketRow) });
    }
    return ok({ tickets: gm.listTickets({ pid: q.get('pid') || null, status: q.get('status') || null }).map(ticketRow) });
  }

  // ── 账号找回 ─────────────────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/auth/forgot') {
    return bodyOr(body => {
      const un = String(body.un ?? body.username ?? '').trim();
      const acc = un ? accounts.findByName(un) : null;
      // 无论账号是否存在都回 ok，避免账号枚举；账号存在时生成一次性验证码。
      if (acc) {
        const issued = issueResetCode(un);
        const show = process.env.EMPIRE_SHOW_RESET_CODE === '1';
        return ok({ sent: true, expiresInSec: Math.floor(RESET_TTL_MS / 1000), ...(show ? { code: issued.code } : {}) });
      }
      return ok({ sent: true, expiresInSec: Math.floor(RESET_TTL_MS / 1000) });
    });
  }

  if (method === 'POST' && pathname === '/api/auth/reset') {
    return bodyOr(body => {
      const un = String(body.un ?? body.username ?? '').trim();
      const code = String(body.code ?? '').trim();
      const pwd = String(body.pwd ?? body.password ?? '');
      if (!un || !code || !pwd) return fail(400, '账号、验证码、新密码不能为空');
      if (!consumeResetCode(un, code)) return fail(400, '验证码错误、已过期或已使用');
      const acc = accounts.findByName(un);
      if (!acc) return fail(404, '账号不存在');
      const r = accounts.resetPassword(un, pwd);
      if (!r.ok) return fail(400, r.error || '重置失败');
      return ok({ reset: true });
    });
  }

  // ── 账号管理（设备 / 改密 / 改名 / 删角）───────────────────────────
  if (method === 'GET' && pathname === '/api/auth/sessions') {
    const rec = session();
    if (!rec) return fail(401, '未登录或 token 已失效');
    return ok({ sessions: sessionTokens.listUid(rec.uid) });
  }

  if (method === 'POST' && pathname === '/api/auth/sessions/revoke-all') {
    const rec = session();
    if (!rec) return fail(401, '未登录或 token 已失效');
    const n = sessionTokens.revokeUid(rec.uid);
    return ok({ revoked: n });
  }

  if (method === 'POST' && pathname === '/api/account/password') {
    return bodyOr(body => {
      const rec = session();
      if (!rec) return fail(401, '未登录或 token 已失效');
      const un = String(body.un ?? rec.un ?? '').trim();
      if (!un) return fail(400, '缺少账号');
      if (rec.role !== 'admin' && un !== rec.un) return fail(403, '无权修改该账号');
      const r = accounts.changePassword(un, String(body.oldPwd ?? ''), String(body.newPwd ?? ''));
      return r.ok ? ok({ changed: true }) : fail(400, r.error || '改密失败', { code: r.code });
    });
  }

  if (method === 'POST' && pathname === '/api/account/rename') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = accounts.renamePlayer(r.pid, body.name);
      return res.ok ? ok({ player: { id: Number(res.player.id), name: res.player.name } }) : fail(400, res.error || '改名失败');
    });
  }

  if (method === 'POST' && pathname === '/api/account/delete') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      accounts.removePlayer(r.pid);
      return ok({ deleted: true, pid: r.pid });
    });
  }

  // ── 商店 ─────────────────────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/shop/buy') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      if (!p) return fail(404, '角色不存在');
      const res = shop.buy(p, mapOf(body), {
        defId: body.defId, count: body.count, ref: body.ref ?? null,
      });
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res, gold: goldOf(p) }) : fail(400, res.reason || '购买失败', { gold: goldOf(p) });
    });
  }

  if (method === 'POST' && pathname === '/api/shop/sell') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      if (!p) return fail(404, '角色不存在');
      const res = shop.sell(p, mapOf(body), {
        defId: body.defId, count: body.count, ref: body.ref ?? null,
      });
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res, gold: goldOf(p) }) : fail(400, res.reason || '出售失败', { gold: goldOf(p) });
    });
  }

  // ── 任务 ─────────────────────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/quests/accept') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = quests.accept(p, body.id);
      savePlayer(accounts, p);
      return res.ok ? ok({ quest: res.quest }) : fail(400, res.reason || '接取失败');
    });
  }

  if (method === 'POST' && pathname === '/api/quests/claim') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = quests.claim(p, body.id);
      savePlayer(accounts, p, { level: p.level, exp: p.exp, expMax: p.expMax });
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '领取失败');
    });
  }

  // ── 邮件 ─────────────────────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/mail/read') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const m = mailbox.read(r.player, body.id);
      savePlayer(accounts, r.player);
      return m ? ok({ mail: publicMailRow(mailbox.list(r.player).find(x => String(x.id) === String(body.id))) }) : fail(404, '邮件不存在');
    });
  }

  if (method === 'POST' && pathname === '/api/mail/claim') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = mailbox.claim(p, body.id);
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '领取失败');
    });
  }

  if (method === 'POST' && pathname === '/api/mail/claim-all') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = mailbox.claimAll(p);
      savePlayer(accounts, p);
      return ok({ result: res });
    });
  }

  if (method === 'POST' && pathname === '/api/mail/send') {
    return bodyOr(body => {
      const rec = session();
      if (!rec) return fail(401, '未登录或 token 已失效');
      const toPid = Number.parseInt(body.toPid ?? body.pid ?? '', 10) || 0;
      const target = toPid ? accounts.findPlayer(toPid) : null;
      if (!target) return fail(404, '收件角色不存在');
      const fromPid = body.fromPid != null ? Number.parseInt(body.fromPid, 10) || 0 : 0;
      const admin = rec.role === 'admin' || rec.role === 'cs';
      let sender = null;
      if (fromPid) {
        sender = accounts.findPlayer(fromPid);
        if (!sender || (!admin && String(sender.uid) !== String(rec.uid))) return fail(403, '无权以该角色发信');
      }
      const wantsGold = Number(body.gold) > 0;
      const wantsItems = Array.isArray(body.items) && body.items.length > 0;
      if (!admin && (wantsGold || wantsItems)) {
        if (!sender) return fail(400, '玩家邮件需要指定 fromPid');
        if (wantsGold) {
          const pay = spendGold(sender, Number(body.gold), {
            reason: 'mail_send', ref: `mail_send:${Date.now()}`,
          });
          if (!pay.ok) return fail(400, pay.reason || '金币不足');
        }
        if (wantsItems) {
          for (const it of body.items) {
            const row = items.findInBagByDefId(sender, Number(it.defId));
            if (!row || Number(row.count) < Number(it.count || 1)) return fail(400, '附件物品不足');
          }
          for (const it of body.items) {
            const row = items.findInBagByDefId(sender, Number(it.defId));
            items.removeItem(sender, row.uid, Number(it.count || 1));
          }
        }
        savePlayer(accounts, sender);
      }
      const m = mailbox.send(target, {
        fromPid: sender?.id ?? null,
        fromName: String(body.fromName ?? sender?.name ?? (admin ? '系统' : rec.un ?? '')),
        title: body.title, body: body.body, gold: body.gold, attachments: body.items,
      });
      savePlayer(accounts, target);
      return ok({ mail: mailbox.list(target).find(x => String(x.id) === String(m.id)) });
    });
  }

  // ── 好友 / 公会 / 国家 ───────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/friends/add') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.addFriend(r.player, target.id);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ friends: res.friends }) : fail(400, res.reason || '添加失败');
    });
  }

  if (method === 'POST' && pathname === '/api/friends/remove') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.removeFriend(r.player, body.targetPid);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ friends: res.friends }) : fail(400, res.reason || '删除失败');
    });
  }

  if (method === 'POST' && pathname === '/api/friends/request') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.requestFriend(r.player, target);
      savePlayer(accounts, r.player);
      savePlayer(accounts, target);
      return res.ok ? ok({ pending: true }) : fail(400, res.reason || '申请失败');
    });
  }

  if (method === 'POST' && pathname === '/api/friends/accept') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const from = accounts.findPlayer(body.fromPid);
      if (!from) return fail(404, '申请角色不存在');
      const res = social.acceptFriend(r.player, from.id);
      if (res.ok) social.addFriend(from, r.pid);
      if (from.friendRequestsOut) {
        from.friendRequestsOut = from.friendRequestsOut.filter(x => String(x) !== String(r.pid));
      }
      savePlayer(accounts, r.player);
      savePlayer(accounts, from);
      return res.ok ? ok({ friends: res.friends }) : fail(400, res.reason || '接受失败');
    });
  }

  if (method === 'POST' && pathname === '/api/friends/decline') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.declineFriend(r.player, body.fromPid);
      savePlayer(accounts, r.player);
      return ok({ declined: res.ok });
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/create') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.createGuild(r.player, body.name);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ guild: res.guild }) : fail(400, res.reason || '创建失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/join') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.joinGuild(r.player, body.guildId);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ guild: res.guild }) : fail(400, res.reason || '加入失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/leave') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.leaveGuild(r.player);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ guildId: res.guildId }) : fail(400, res.reason || '退出失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/apply') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.applyGuild(r.player, body.guildId);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ pending: true }) : fail(400, res.reason || '申请失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/approve') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '申请角色不存在');
      const res = social.approveGuild(r.player, body.guildId ?? r.player.guildId, target.id);
      if (res.ok) {
        target.guildId = res.guild.id;
        savePlayer(accounts, target);
      }
      savePlayer(accounts, r.player);
      return res.ok ? ok({ guild: res.guild }) : fail(400, res.reason || '审批失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/rank') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.setGuildRank(r.player, body.targetPid, body.rank);
      return res.ok ? ok({ rank: res.rank }) : fail(400, res.reason || '设置失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/mode') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.setGuildJoinMode(r.player, body.mode);
      return res.ok ? ok({ joinMode: res.joinMode }) : fail(400, res.reason || '设置失败');
    });
  }

  // ── 公会科技 / 捐献 / 仓库 / 公告 / 成员管理 ─────────────────────
  if (method === 'GET' && pathname === '/api/guilds/info') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const res = social.guildInfo(r.player);
    return res.ok ? ok({ guild: res.guild }) : fail(400, res.reason || '未加入公会');
  }

  if (method === 'GET' && pathname === '/api/guilds/tech') {
    return ok({ tech: social.guildTechDefs() });
  }

  if (method === 'GET' && pathname === '/api/guilds/contributions') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const res = social.contributionRank(r.player, q.get('limit'));
    return res.ok ? ok({ rows: res.rows }) : fail(400, res.reason || '未加入公会');
  }

  if (method === 'POST' && pathname === '/api/guilds/research') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.researchTech(r.player, body.key, body.levels);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '研究失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/donate') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.donate(r.player, body.gold);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '捐献失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/warehouse/deposit') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      if (!p) return fail(404, '角色不存在');
      const defId = Number(body.defId) || 0;
      const count = Math.max(1, Math.trunc(Number(body.count) || 1));
      const row = items.findInBagByDefId(p, defId);
      if (!row || Number(row.count) < count) return fail(400, '物品不足');
      if (!items.removeItem(p, row.uid, count)) return fail(400, '扣除物品失败');
      items.syncPlayerRows(p);
      const res = social.warehouseDeposit(p, defId, count);
      if (!res.ok) {
        items.addItem(p, defId, count);
        items.syncPlayerRows(p);
      }
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '存入失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/warehouse/withdraw') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      if (!p) return fail(404, '角色不存在');
      const res = social.warehouseWithdraw(p, body.defId, body.count);
      if (res.ok) {
        items.addItem(p, res.defId, res.count);
        items.syncPlayerRows(p);
      }
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '取出失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/announcement') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.setAnnouncement(r.player, body.text);
      return res.ok ? ok({ announcement: res.announcement }) : fail(400, res.reason || '设置失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/kick') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.kickMember(r.player, target.id);
      if (res.ok) {
        target.guildId = null;
        savePlayer(accounts, target);
      }
      return res.ok ? ok({ kicked: res.kicked, members: res.members }) : fail(400, res.reason || '踢人失败');
    });
  }

  if (method === 'POST' && pathname === '/api/guilds/transfer') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.transferGuild(r.player, target.id);
      return res.ok ? ok({ leaderPid: res.leaderPid, memberRanks: res.memberRanks }) : fail(400, res.reason || '转让失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/create') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.createNation(r.player, body.name);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ nation: res.nation }) : fail(400, res.reason || '创建失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/join') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.joinNation(r.player, body.nationId);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ nation: res.nation }) : fail(400, res.reason || '加入失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/leave') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.leaveNation(r.player);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ nationId: res.nationId }) : fail(400, res.reason || '退出失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/apply') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.applyNation(r.player, body.nationId);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ pending: true }) : fail(400, res.reason || '申请失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/approve') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '申请角色不存在');
      const res = social.approveNation(r.player, body.nationId ?? r.player.nationId, target.id);
      if (res.ok) {
        target.nationId = res.nation.id;
        savePlayer(accounts, target);
      }
      savePlayer(accounts, r.player);
      return res.ok ? ok({ nation: res.nation }) : fail(400, res.reason || '审批失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/invite') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.inviteNation(r.player, target.id);
      savePlayer(accounts, r.player);
      // 被邀请者下一次心跳会收到 ce type41，客户端自动发 xcountryacceptinvite
      return res.ok ? ok({ nationId: res.nationId, targetPid: String(target.id) })
        : fail(400, res.reason || '邀请失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/kick') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.kickNationMember(r.player, target.id, { targetPlayer: target });
      if (res.ok) {
        target.nationId = null;
        savePlayer(accounts, target);
        try { push.control(target.id, 'xreset_country 0'); } catch { /* ignore */ }
      }
      savePlayer(accounts, r.player);
      return res.ok ? ok({ nationId: res.nationId, kicked: res.kicked, members: res.members })
        : fail(400, res.reason || '踢人失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/tax') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.setNationTax(r.player, body.rate);
      return res.ok ? ok({ taxRate: res.taxRate }) : fail(400, res.reason || '设置失败');
    });
  }

  // ── 国家：国库 / 官职 / 外交 / 战争 ─────────────────────────────
  if (method === 'GET' && pathname === '/api/nations/info') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    const res = social.nationInfo(r.player);
    return res.ok ? ok({ nation: res.nation }) : fail(400, res.reason || '未加入国家');
  }

  if (method === 'GET' && pathname === '/api/nations/treasury') {
    const nationId = q.get('nationId');
    let id = nationId;
    if (!id) {
      const r = ownPlayer(q.get('pid'));
      if (r.error) return send(r);
      const n = social.nationOf(r.player);
      if (!n) return fail(400, '未加入国家');
      id = n.id;
    }
    const res = social.treasuryInfo(id);
    return res.ok ? ok({ treasury: res.treasury, taxRate: res.taxRate, ledger: res.ledger }) : fail(404, '国家不存在');
  }

  if (method === 'POST' && pathname === '/api/nations/treasury/grant') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const target = accounts.findPlayer(body.targetPid ?? body.pid);
      if (!target) return fail(404, '目标角色不存在');
      const res = social.grantTreasury(r.player, target, body.amount, { reason: body.reason ?? 'nation_grant' });
      savePlayer(accounts, target);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '发放失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/nations/officers/appoint') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.appointOfficer(r.player, body.targetPid, body.role);
      return res.ok ? ok({ officers: res.officers }) : fail(400, res.reason || '任命失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/officers/remove') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.removeOfficer(r.player, body.targetPid);
      return res.ok ? ok({ officers: res.officers }) : fail(400, res.reason || '免职失败');
    });
  }

  if (method === 'POST' && pathname === '/api/nations/relation') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.setRelation(r.player, body.targetNationId, body.relation);
      return res.ok ? ok({ relation: res.relation, from: res.from, to: res.to }) : fail(400, res.reason || '设置失败');
    });
  }

  if (method === 'GET' && pathname === '/api/nations/wars') {
    return ok({ wars: social.warList({ now: Number(q.get('now')) || Date.now() }) });
  }

  if (method === 'GET' && pathname === '/api/nations/war') {
    const war = social.warInfo(q.get('id'), { now: Number(q.get('now')) || Date.now() });
    return war ? ok({ war }) : fail(404, '战争不存在');
  }

  if (method === 'POST' && pathname === '/api/nations/war/declare') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = social.declareWar(r.player, body.targetNationId, body.reserveGold, {
        now: Number(body.now) || Date.now(),
      });
      return res.ok ? ok({ war: res.war, treasury: res.treasury }) : fail(400, res.reason || '宣战失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/nations/war/settle') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const war = social.warInfo(body.warId, { now: Number(body.now) || Date.now() });
      if (!war) return fail(404, '战争不存在');
      const mine = social.nationOf(r.player);
      if (!mine || ![String(war.attackerNationId), String(war.defenderNationId)].includes(String(mine.id))) {
        return fail(403, '无权结算该战争');
      }
      const rank = social.nationRank(r.player);
      if (rank !== 'leader' && rank !== 'general' && r.rec?.role !== 'admin') {
        return fail(403, '需要国王或将军权限');
      }
      const res = social.settleWar(body.warId, body.winnerNationId, { now: Number(body.now) || Date.now() });
      return res.ok ? ok({ war: res.war, payout: res.payout }) : fail(400, res.reason || '结算失败', res);
    });
  }

  // ── 宠物 / 竞技场 / 拍卖 / 宝石 ─────────────────────────────────
  if (method === 'POST' && pathname === '/api/skills/learn') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const def = skills.skillDef(body.id);
      if (!def) return fail(404, '技能不存在');
      if (skills.knowsSkill(r.player, def.id)) return fail(400, '已学会');
      if ((Number(r.player.level ?? 1) || 1) < Number(def.reqLevel ?? 1)) return fail(400, `需要等级 ${def.reqLevel}`);
      if (Number(def.reqJob) && Number(r.player.klass ?? 0) !== Number(def.reqJob)) return fail(400, '职业不符');
      if (!Array.isArray(r.player.skills)) r.player.skills = [];
      r.player.skills.push({ id: def.id, value: 1 });
      savePlayer(accounts, r.player);
      return ok({ learned: { id: def.id, level: 1 } });
    });
  }

  if (method === 'POST' && pathname === '/api/skills/slot') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = skills.setSlot(r.player, body.index, body.skillId);
      if (res.ok) savePlayer(accounts, r.player);
      return res.ok ? ok({ slots: res.slots }) : fail(400, res.reason || '设置失败');
    });
  }

  if (method === 'POST' && pathname === '/api/pets/adopt') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = pets.adopt(r.player, body.defId, body.name);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ pet: res.pet }) : fail(400, res.reason || '领养失败');
    });
  }

  if (method === 'POST' && pathname === '/api/pets/active') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = pets.setActive(r.player, body.petId);
      savePlayer(accounts, r.player);
      return res.ok ? ok({ pet: res.pet }) : fail(400, res.reason || '设置失败');
    });
  }

  if (method === 'POST' && pathname === '/api/pets/combine') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = pets.combine(r.player, body.pet1, body.pet2, body.type ?? 1);
      if (res.ok) savePlayer(accounts, r.player);
      return res.ok ? ok({ result: res, pets: pets.list(r.player) }) : fail(400, res.reason || '融合失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/pets/fusion/remove') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = pets.removeFusion(r.player, body.petId, body.slot);
      if (res.ok) savePlayer(accounts, r.player);
      return res.ok ? ok({ result: res, pets: pets.list(r.player) }) : fail(400, res.reason || '拆解失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/pets/feed') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = pets.feed(p, body.petId, { gold: body.gold });
      savePlayer(accounts, p);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '喂养失败');
    });
  }

  if (method === 'POST' && pathname === '/api/arena/queue') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      arena.enqueue(r.pid, Number(r.player.level ?? 1) || 1, Number(r.player.arenaPoints ?? 0) || 0);
      const match = arena.tryMatch(r.pid);
      return ok({
        matched: !!match,
        opponent: match ? match.opponent : null,
        queued: arena.queued(r.pid),
      });
    });
  }

  if (method === 'POST' && pathname === '/api/arena/leave') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      arena.dequeue(r.pid);
      return ok({ queued: null });
    });
  }

  if (method === 'POST' && pathname === '/api/auction/sell') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = auction.sell(p, {
        defId: body.defId, count: body.count, price: body.price,
        mode: body.mode, startPrice: body.startPrice, buyoutPrice: body.buyoutPrice,
        minIncrement: body.minIncrement, endAt: body.endAt, durationMs: body.durationMs,
      });
      savePlayer(accounts, p);
      return res.ok ? ok({ listing: res.listing }) : fail(400, res.reason || '上架失败');
    });
  }

  if (method === 'POST' && pathname === '/api/auction/buy') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const listing = auction.list({ status: 'open' }).find(a => String(a.id) === String(body.listingId));
      if (!listing) return fail(404, '挂单不存在或已成交');
      const seller = accounts.findPlayer(listing.sellerPid);
      const buyer = playerFor(r.pid, mapOf(body));
      const res = auction.buy(buyer, seller, body.listingId);
      savePlayer(accounts, buyer);
      savePlayer(accounts, seller);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '购买失败');
    });
  }

  if (method === 'POST' && pathname === '/api/auction/cancel') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const p = playerFor(r.pid, mapOf(body));
      const res = auction.cancel(p, body.listingId);
      savePlayer(accounts, p);
      return res.ok ? ok({ listing: res.listing }) : fail(400, res.reason || '撤单失败');
    });
  }

  if (method === 'POST' && pathname === '/api/auction/bid') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const buyer = playerFor(r.pid, mapOf(body));
      if (!buyer) return fail(404, '角色不存在');
      const listing = auction.list({ status: 'all' }).find(a => String(a.id) === String(body.listingId));
      if (!listing) return fail(404, '挂单不存在');
      const res = auction.bid(buyer, body.listingId, body.amount, { now: Number(body.now) || Date.now() });
      savePlayer(accounts, buyer);
      const seller = accounts.findPlayer(listing.sellerPid);
      if (seller) savePlayer(accounts, seller);
      if (res.refundedPid) {
        const prev = accounts.findPlayer(res.refundedPid);
        if (prev) savePlayer(accounts, prev);
      }
      return res.ok ? ok({ result: res, gold: goldOf(buyer) }) : fail(400, res.reason || '出价失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/auction/buyout') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const buyer = playerFor(r.pid, mapOf(body));
      if (!buyer) return fail(404, '角色不存在');
      const listing = auction.list({ status: 'all' }).find(a => String(a.id) === String(body.listingId));
      if (!listing) return fail(404, '挂单不存在');
      const res = auction.buyout(buyer, body.listingId, { now: Number(body.now) || Date.now() });
      savePlayer(accounts, buyer);
      const seller = accounts.findPlayer(listing.sellerPid);
      if (seller) savePlayer(accounts, seller);
      if (res.refundedPid) {
        const prev = accounts.findPlayer(res.refundedPid);
        if (prev) savePlayer(accounts, prev);
      }
      return res.ok ? ok({ result: res, gold: goldOf(buyer) }) : fail(400, res.reason || '一口价失败', res);
    });
  }

  if (method === 'GET' && pathname === '/api/auction/history') {
    return ok({ bids: auction.bidHistory(q.get('listingId')) });
  }

  if (method === 'POST' && pathname === '/api/auction/settle-expired') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = auction.settleExpired(Number(body.now) || Date.now());
      const pids = new Set();
      for (const row of res.settled) {
        if (row.sellerPid) pids.add(String(row.sellerPid));
        if (row.buyerPid) pids.add(String(row.buyerPid));
      }
      for (const pid of pids) {
        const p = accounts.findPlayer(pid);
        if (p) savePlayer(accounts, p);
      }
      return ok({ settled: res.settled });
    });
  }

  // ── 结婚 / 婚礼 / 祝福 ─────────────────────────────────────────
  if (method === 'GET' && pathname === '/api/weddings') {
    const pid = q.get('pid');
    return ok({
      weddings: wedding.list(),
      marriage: pid ? wedding.marriageOf(pid) : null,
      summary: pid ? wedding.summaryOf(pid) : null,
      stats: wedding.stats(),
    });
  }

  // ── 婚姻后台 API（玩家入口在客户端聊天 #marry/#accept/#reject）──
  if (method === 'GET' && pathname === '/api/marriages') {
    const r = ownPlayer(q.get('pid'));
    if (r.error) return send(r);
    return ok({
      marriage: wedding.marriageOf(r.pid),
      proposals: wedding.proposalsFor(r.pid),
    });
  }

  if (method === 'POST' && pathname === '/api/marriages/propose') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.propose(r.pid, body.targetPid, { style: body.style });
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '求婚失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/marriages/accept') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.acceptProposal(r.pid, body.fromPid);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '接受失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/marriages/reject') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.rejectProposal(r.pid, body.fromPid);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '拒绝失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/marriages/divorce') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.divorce(r.pid, { actor: r.pid });
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '离婚失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/weddings/apply') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.apply(r.player, { style: body.style, slot: body.slot });
      if (res.ok) savePlayer(accounts, r.player);
      return res.ok ? ok({ result: res, gold: goldOf(r.player) }) : fail(400, res.reason || '申请失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/weddings/bless') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.bless(r.pid, body.weddingId);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '祝福失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/weddings/invite') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = wedding.invite(r.pid, body.targetPid);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '邀请失败', res);
    });
  }

  if (method === 'POST' && /^\/api\/weddings\/(ready|start|vows|candy|restart)$/.test(pathname)) {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const op = pathname.split('/').pop();
      const res = wedding[op](r.pid);
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '操作失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/weddings/marry') {
    if (!isAdmin()) return fail(403, '需要管理员权限');
    return bodyOr(body => {
      const res = wedding.marry({
        hostPid: body.hostPid, spousePid: body.spousePid,
        style: body.style, startAt: body.startAt, actor: session()?.uid || 'admin',
      });
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '结婚失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/weddings/divorce') {
    if (!isAdmin()) return fail(403, '需要管理员权限');
    return bodyOr(body => {
      const res = wedding.divorce(body.pid, { actor: session()?.uid || 'admin' });
      return res.ok ? ok({ result: res }) : fail(400, res.reason || '离婚失败', res);
    });
  }

  if (method === 'POST' && pathname === '/api/gems/combine') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = gems.combine(r.player, { type: body.type, level: body.level });
      savePlayer(accounts, r.player);
      return res.ok ? ok({ result: res, gems: gems.list(r.player) }) : fail(400, res.reason || '合成失败');
    });
  }

  // ── 工单（玩家）─────────────────────────────────────────────────
  if (method === 'POST' && pathname === '/api/tickets/create') {
    return bodyOr(body => {
      const r = ownPlayer(body.pid);
      if (r.error) return send(r);
      const res = gm.createTicket(r.pid, { title: body.title, body: body.body, actor: r.pid });
      return res.ok ? ok({ ticket: res.ticket }) : fail(400, res.reason || '提交失败');
    });
  }

  if (method === 'POST' && pathname === '/api/tickets/reply') {
    return bodyOr(body => {
      const rec = session();
      if (!rec) return fail(401, '未登录或 token 已失效');
      const t = gm.listTickets().find(x => String(x.id) === String(body.id));
      if (!t) return fail(404, '工单不存在');
      const mine = rec.role !== 'admin' && rec.role !== 'cs';
      if (mine) {
        const minePids = new Set(accounts.playersOf(rec.uid).map(p => String(p.id)));
        if (!minePids.has(String(t.pid))) return fail(403, '无权回复该工单');
      }
      const res = gm.replyTicket(body.id, { text: body.text, by: mine ? 'player' : 'gm' });
      return res.ok ? ok({ ticket: res.ticket }) : fail(400, res.reason || '回复失败');
    });
  }

  // ── GM / 客服 ───────────────────────────────────────────────────
  if (pathname.startsWith('/api/admin/')) {
    if (!isAdmin()) return fail(403, '需要管理员权限');

    if (method === 'GET' && pathname === '/api/admin/overview') {
      return ok({
        players: accounts.stats().players,
        online: deps.presence?.onlineCount?.() ?? 0,
        liveops: liveops.stats(),
        content: world.contentStats(),
        chat: chat.stats(),
        gold: (accounts.state.players || []).reduce((n, p) => n + goldOf(p), 0),
      });
    }

    if (method === 'GET' && pathname === '/api/admin/player') {
      const p = accounts.findPlayer(q.get('pid'));
      if (!p) return fail(404, '角色不存在');
      const acc = accounts.findAccountByUid(p.uid);
      return ok({
        player: p, account: acc ? { uid: acc.uid, banned: !!acc.banned, banReason: acc.banReason, role: acc.role } : null,
        ledger: ledgerTail(p, 20),
        snapshots: gm.listSnapshots(p.id),
      });
    }

    if (method === 'POST' && pathname === '/api/admin/ban') {
      return bodyOr(body => {
        const res = gm.setBanned(body.pid, !!body.banned, String(body.reason ?? ''), session()?.un ?? 'admin');
        return res.ok ? ok({ result: res }) : fail(400, res.reason || '操作失败');
      });
    }

    if (method === 'POST' && pathname === '/api/admin/mute') {
      return bodyOr(body => {
        const pid = String(body.pid ?? '');
        if (!accounts.findPlayer(pid)) return fail(404, '角色不存在');
        if (body.unmute) {
          const done = chat.unmute(pid, session()?.un ?? 'admin');
          return ok({ muted: false, changed: done });
        }
        const r = chat.mute(pid, body.seconds ?? 600, session()?.un ?? 'admin');
        return ok({ muted: true, until: r.until });
      });
    }

    if (method === 'POST' && pathname === '/api/admin/grant') {
      return bodyOr(body => {
        const gold = Number(body.gold) || 0;
        const threshold = Number(process.env.EMPIRE_GM_APPROVAL_THRESHOLD) || 0;
        if (threshold > 0 && gold >= threshold && !body.skipApproval) {
          const rec = {
            id: `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            action: 'grant',
            payload: { pid: body.pid, gold, items: body.items, reason: body.reason ?? 'gm_grant' },
            requestedBy: session()?.un ?? 'admin',
            status: 'pending',
            at: Date.now(),
          };
          liveops.state.approvals.push(rec);
          if (liveops.state.approvals.length > 200) liveops.state.approvals.splice(0, liveops.state.approvals.length - 200);
          liveops.audit({ actor: rec.requestedBy, action: 'grant_request', pid: body.pid, detail: { approvalId: rec.id, gold } });
          liveops.save();
          return ok({ pending: true, approvalId: rec.id, threshold });
        }
        const res = gm.grant(body.pid, {
          gold, items: body.items, reason: body.reason ?? 'gm_grant',
        }, session()?.un ?? 'admin');
        return res.ok ? ok({ result: res }) : fail(400, res.reason || '发放失败');
      });
    }

    if (method === 'GET' && pathname === '/api/admin/approvals') {
      return ok({ approvals: (liveops.state.approvals || []).slice(-50).reverse() });
    }

    if (method === 'POST' && pathname === '/api/admin/approvals/approve') {
      return bodyOr(body => {
        const rec = (liveops.state.approvals || []).find(x => x.id === body.id);
        if (!rec) return fail(404, '审批单不存在');
        if (rec.status !== 'pending') return fail(400, `审批单状态 ${rec.status}`);
        const actor = session()?.un ?? 'admin';
        if (actor === rec.requestedBy && !body.allowSelfApprove) {
          return fail(400, '需要另一名管理员复核');
        }
        const res = gm.grant(rec.payload.pid, {
          gold: rec.payload.gold, items: rec.payload.items, reason: rec.payload.reason,
        }, actor);
        if (!res.ok) return fail(400, res.reason || '发放失败');
        rec.status = 'approved';
        rec.approvedBy = actor;
        rec.approvedAt = Date.now();
        liveops.audit({ actor, action: 'grant_approve', pid: rec.payload.pid, detail: { approvalId: rec.id } });
        liveops.save();
        return ok({ result: res, approvalId: rec.id });
      });
    }

    if (method === 'POST' && pathname === '/api/admin/approvals/reject') {
      return bodyOr(body => {
        const rec = (liveops.state.approvals || []).find(x => x.id === body.id);
        if (!rec) return fail(404, '审批单不存在');
        if (rec.status !== 'pending') return fail(400, `审批单状态 ${rec.status}`);
        rec.status = 'rejected';
        rec.rejectedBy = session()?.un ?? 'admin';
        rec.rejectedAt = Date.now();
        liveops.audit({ actor: rec.rejectedBy, action: 'grant_reject', pid: rec.payload.pid, detail: { approvalId: rec.id } });
        liveops.save();
        return ok({ approvalId: rec.id });
      });
    }

    if (method === 'POST' && pathname === '/api/admin/mail') {
      return bodyOr(body => {
        const res = gm.sendMail(body.pid, {
          title: body.title, body: body.body, gold: body.gold,
          items: body.items, fromName: body.fromName ?? '客服',
        }, session()?.un ?? 'admin');
        return res.ok ? ok({ result: res }) : fail(400, res.reason || '发送失败');
      });
    }

    if (method === 'POST' && pathname === '/api/admin/snapshot') {
      return bodyOr(body => {
        const snap = gm.snapshotPlayer(body.pid, session()?.un ?? 'admin');
        return snap ? ok({ snapshot: { id: snap.id, at: snap.at } }) : fail(404, '角色不存在');
      });
    }

    if (method === 'GET' && pathname === '/api/admin/snapshots') {
      return ok({ snapshots: gm.listSnapshots(q.get('pid')) });
    }

    if (method === 'POST' && pathname === '/api/admin/rollback') {
      return bodyOr(body => {
        const res = gm.rollbackPlayer(body.pid, body.snapshotId, session()?.un ?? 'admin');
        return res.ok ? ok({ result: { snapshotId: res.snapshotId } }) : fail(400, res.reason || '回滚失败');
      });
    }

    if (method === 'GET' && pathname === '/api/admin/tickets') {
      return ok({ tickets: gm.listTickets({ pid: q.get('pid') || null, status: q.get('status') || null }) });
    }

    if (method === 'POST' && pathname === '/api/admin/tickets/reply') {
      return bodyOr(body => {
        const res = gm.replyTicket(body.id, { text: body.text, by: 'gm' });
        return res.ok ? ok({ ticket: res.ticket }) : fail(400, res.reason || '回复失败');
      });
    }

    if (method === 'POST' && pathname === '/api/admin/tickets/close') {
      return bodyOr(body => {
        const res = gm.closeTicket(body.id, 'gm');
        return res.ok ? ok({ ticket: res.ticket }) : fail(400, res.reason || '关闭失败');
      });
    }

    if (method === 'POST' && pathname === '/api/admin/season/start') {
      return bodyOr(body => {
        const s = arena.startSeason({
          name: body.name, durationDays: body.durationDays ?? 30,
        });
        if (body.resetPoints) {
          for (const p of accounts.state.players || []) {
            accounts.updatePlayer(p.id, { arenaPoints: 0 });
          }
        }
        return ok({ season: s, resetPoints: !!body.resetPoints });
      });
    }

    if (method === 'GET' && pathname === '/api/admin/season/history') {
      return ok({
        season: arena.season(),
        history: (liveops.state.seasonHistory || []).slice(-12).reverse(),
      });
    }

    if (method === 'GET' && pathname === '/api/admin/audit') {
      const limit = Math.max(1, Math.min(500, Number.parseInt(q.get('limit') || '100', 10) || 100));
      return ok({ audit: liveops.state.audit.slice(-limit).reverse() });
    }
  }

  return false;
}
