// 活动系统 + 客户端动作分发。
//
// 客户端 r=91 → `ai.a(byte[],Vector)` 构造 `cq` 窗口（标题 Activity / Date / Title，
// 证据：game-strings.json 823/840/841，bi.java:8142）。窗口条目来自服务端：
//   - 点「Event Details」→ `r=91&aid=<行.a>&op=1/2`
//     （ai.java:1696；>=10000 走 op=2，其余 op=1）
//   - 点「Enter event map」→ `ce type4`（ce.java:600，o=4），
//     字段 e=行.f、f=行.g、m=行.e（目标 id；cq.java:78 / bi.java:16714）
//
// 所以服务端按 type4 的 m（目标 id）在活动/任务命名空间分发，
// 不再把 e 当动作码；活动/任务的接取/领奖走心跳命令队列，而不是只依赖 /api。
import * as items from './items.js';
import { applyExp } from './level.js';
import { grantGold, goldOf } from './economy.js';
import * as quests from './quests.js';
import * as mailbox from './mail.js';
import * as auction from './auction.js';
import * as shop from './shop.js';
import * as push from './push.js';
import * as social from './social.js';
import * as skills from './skills.js';
import * as attr from './attr.js';
import { ID as ATTR_ID } from './powers.js';

/** 兼容上一版自造动作码；真实客户端走 type4 的 m（目标 id），不再依赖这些码。 */
export const ACTION = {
  QUEST_ACCEPT: 1,
  QUEST_CLAIM: 2,
  MAIL_READ: 3,
  MAIL_CLAIM: 4,
  AUCTION_BUY: 5,
  AUCTION_CANCEL: 6,
  GUILD_JOIN: 7,
  NATION_JOIN: 8,
  ACTIVITY_CLAIM: 9,
};

// 内置活动：内容表为空时活动窗口也有可点的东西。
// ★ 活动 id 必须 >= 10000：客户端 ai.n(id) 用这个阈值区分「活动」与普通条目
//   （decompiled/ai.java:1692、cq.java:99）。低于 10000 只会显示 Event Details。
const BUILTIN = [
  {
    id: 10001, name: '荒野试炼', title: '荒野试炼', date: '常驻',
    desc: '在荒村外击败 5 只怪物，领取冒险补给。',
    details: '活动期间击败任意 5 只怪物即可领取：金币 100、金创药 x2。',
    minLevel: 1, repeatable: true,
    action: { command: 4, arg: 10001 },
    reward: { exp: 120, gold: 100, items: [{ defId: 20001, count: 2 }] },
  },
  {
    id: 10002, name: '每日补给', title: '每日补给', date: '每日',
    desc: '每天上线即可领取一份补给。',
    details: '每日补给：金币 50。',
    minLevel: 1, repeatable: true,
    action: { command: 4, arg: 10002 },
    reward: { gold: 50, items: [{ defId: 20002, count: 1 }] },
  },
];

let DEFS = new Map(BUILTIN.map(a => [a.id, { ...a }]));

export function setActivityDefs(list = []) {
  DEFS = new Map(BUILTIN.map(a => [a.id, { ...a }]));
  for (const raw of Array.isArray(list) ? list : []) {
    const id = Number(raw?.id ?? 0);
    if (!id) continue;
    DEFS.set(id, { ...DEFS.get(id), ...raw, id });
  }
  return DEFS.size;
}

export function activityDef(id) {
  return DEFS.get(Number(id)) || null;
}

export function allActivityDefs() {
  return [...DEFS.values()];
}

function box(player = {}) {
  if (!player.activities || typeof player.activities !== 'object') player.activities = {};
  return player.activities;
}

export function stateOf(player, id) {
  return box(player)[String(id)] || null;
}

export function isOpen(def, now = Date.now()) {
  if (!def) return false;
  if (def.startsAt != null && now < Number(def.startsAt)) return false;
  if (def.endsAt != null && now > Number(def.endsAt)) return false;
  return true;
}

export function eligible(player, def) {
  const level = Number(player?.level ?? 1) || 1;
  if (def.minLevel != null && level < Number(def.minLevel)) return false;
  if (def.maxLevel != null && level > Number(def.maxLevel)) return false;
  return isOpen(def);
}

export function listForPlayer(player = {}, now = Date.now()) {
  return allActivityDefs().map(def => {
    const st = stateOf(player, def.id) || { state: 'available' };
    return {
      ...def,
      state: st.state,
      claimedAt: st.claimedAt ?? null,
      startedAt: st.startedAt ?? null,
      open: isOpen(def, now),
      eligible: eligible(player, def),
    };
  });
}

/** 领取活动奖励（幂等 ref=activity:<id>）。 */
export function claim(player, id) {
  const def = activityDef(id);
  if (!def) return { ok: false, reason: 'unknown_activity' };
  if (!eligible(player, def)) return { ok: false, reason: 'not_eligible' };
  const st = box(player)[String(def.id)] || (box(player)[String(def.id)] = { state: 'available' });
  if (st.state === 'claimed' && !def.repeatable) return { ok: false, reason: 'already_claimed' };

  const reward = def.reward || {};
  const lv = applyExp(player, Number(reward.exp) || 0);
  player.level = lv.level; player.exp = lv.exp; player.expMax = lv.expMax;
  if (Number(reward.gold) > 0) {
    grantGold(player, Number(reward.gold), { reason: 'activity_reward', ref: `activity:${def.id}` });
  }
  for (const it of reward.items || []) items.addItem(player, it.defId, it.count);
  for (const skillId of reward.skills || []) {
    if (!skills.knowsSkill(player, skillId)) {
      if (!Array.isArray(player.skills)) player.skills = [];
      player.skills.push({ id: Number(skillId), value: 1 });
    }
  }
  items.syncPlayerRows(player);
  st.state = 'claimed';
  st.claimedAt = Date.now();
  return {
    ok: true, reward, level: lv.level, exp: lv.exp, gold: goldOf(player),
  };
}

/** 进入活动（记录 startedAt；真正的玩法由地图/战斗承载）。 */
export function enter(player, id) {
  const def = activityDef(id);
  if (!def) return { ok: false, reason: 'unknown_activity' };
  if (!eligible(player, def)) return { ok: false, reason: 'not_eligible' };
  const st = box(player)[String(def.id)] || (box(player)[String(def.id)] = { state: 'available' });
  st.state = 'started';
  st.startedAt = Date.now();
  return { ok: true, activity: { ...def, state: st.state, startedAt: st.startedAt } };
}

/**
 * 按 id 执行「自然动作」：
 *   - 任务是 available → 接取，done → 领奖；
 *   - 活动是可领 → 领奖，否则进入活动。
 */
export function actById(player, id) {
  const n = Number(id) || 0;
  const q = quests.questDef(n);
  if (q) {
    const st = quests.stateOf(player, n);
    if (!st || st.state === 'available') return { kind: 'quest', ...quests.accept(player, n) };
    if (st.state === 'done') return { kind: 'quest', ...quests.claim(player, n) };
    return { kind: 'quest', ok: false, reason: 'in_progress', state: st.state };
  }
  const a = activityDef(n);
  if (a) {
    const st = stateOf(player, n);
    if (st?.state === 'claimed' && !a.repeatable) return { kind: 'activity', ok: false, reason: 'already_claimed' };
    // 有奖励且当前可参加/可重复领取 → 直接领；否则进入活动。
    const claimable = a.reward && (!st || st.state === 'available'
      || (a.repeatable && st.state === 'claimed'));
    if (st?.state === 'done' || claimable) return { kind: 'activity', ...claim(player, n) };
    return { kind: 'activity', ...enter(player, n) };
  }
  return { ok: false, reason: 'unknown_target', id: n };
}

/** 拍卖行列表序号 → listing（客户端 au.a 是数字）。 */
function listingByIndex(index, sellerPid = null) {
  const open = auction.list({ status: 'open' })
    .filter(a => sellerPid == null || String(a.sellerPid) === String(sellerPid));
  const n = Number(index) || 0;
  return open[n - 1] || open.find(a => String(a.id) === String(index)) || null;
}

/**
 * 处理心跳命令队列里的动作命令。
 *
 * 原客户端真实语义（反编译证据）：
 *   - 活动窗「Enter event map」→ ce type4（ce.java:600，o=4），
 *     字段 e=行.f、f=行.g、m=行.e（目标 id；cq.java:78 / bi.java:16714）。
 *   - 技能学习 → ce type15 e=3（ce.java:1290+），j=技能 id、f=目标等级。
 *   - 商店购买 → ce type15 e=6（ce.java:1395+），j=物品 id、f=数量。
 *   - 背包同步 → ce type14（ce.java:1484+），e=动作、f=数量、g=槽位、m=物品 id。
 *
 * type4 的 e/f 在客户端还会被当作实体参数（ce.java:1137），所以服务端只按
 * m（目标 id）在活动/任务命名空间里分发，不把 e 当动作码。
 */
export function dispatchCommands(player, commands = [], deps = {}) {
  if (!player) return [];
  const results = [];
  for (const cmd of commands || []) {
    const type = Number(cmd?.type);
    const f = cmd?.fields || {};
    let result = null;

    if (type === 4) {
      const target = Number(f.m ?? 0) || 0;
      const gx = Number(f.e ?? 0) || 0;
      const gy = Number(f.f ?? 0) || 0;
      // 「Enter event map」= ce type4：(e,f)=格坐标、m=目标地图 id
      // （cq.java:151 / bi.java:16714；执行时 bx.b(e,f) 设 bp/bq）。
      // 先按地图解析；不是地图时才回落到活动/任务目标 id。
      // ★ 农场：m = 0x20000000|owner（bi.java:19201 `co.d(pid)`），
      //   不是普通地图 id，必须走 enterFarm。
      if ((target & 0x20000000) && typeof deps.enterFarm === 'function') {
        result = deps.enterFarm(player, target & 0x1fffffff);
      } else if (target && typeof deps.isMap === 'function' && deps.isMap(target)) {
        result = deps.enterMap ? deps.enterMap(player, target, gx, gy) : null;
      } else if (target && (quests.questDef(target) || activityDef(target))) {
        // 原版活动入口：m 是行里的目标 id。
        result = actById(player, target);
      } else if (!target) {
        // 兼容上一版自造动作码（仅 m 为空时；真实客户端不会走这里）。
        result = legacyAction(player, Number(f.e), Number(f.f ?? f.j ?? 0), deps);
      }
    } else if (type === 15) {
      // ★ 客户端在发这条之前已经本地扣了三币、本地加了物品（ce.java:1446-1471），
      //   所以整个处理放进静默作用域：只落服务端账本，不回推 xalter_money* / ce type14，
      //   否则会双扣 + 双加一件。
      const code = Number(f.e);
      const id = Number(f.j ?? 0) || 0;
      const amount = Math.max(1, Number(f.f) || 1);
      result = push.inSilence(player.id, () => {
        // e=3 学/升级技能：客户端已按 bz 的 V/W/X/Y 成本本地扣费（ce.java:1300-1360）
        if (code === 3) return learnSkill(player, id, amount);
        // e=6 按商店定义买（ai.d(id) 的 as/at/au 三段价，ce.java:1416-1470）
        if (code === 6) {
          const map = deps.map || null;
          return map ? shop.buy(player, map, { defId: id, count: amount })
            : { ok: false, reason: 'no_map' };
        }
        // e=1 商店货架购买（ce.java:1255-1290）：
        //   `ai.c(this.j)` = 商店商品向量 t 的**下标**，不是 defId；
        //   i = 商店 id（ai.M），f = 数量。真机样本 ce15：
        //   e=1 f=1 g=1 i=1001 j=2 → 买 shop 1001 货架第 3 件（交易卡 46581）。
        //   老样本（j 直接是 defId）保留兜底。
        if (code === 1) {
          const map = deps.map || null;
          if (!map) return { ok: false, reason: 'no_map' };
          const rows = Array.isArray(map.shopItems) ? map.shopItems : [];
          const shopId = Number(f.i ?? 0) || 0;
          const idx = Number(f.j ?? 0);
          let defId = 0;
          if (shopId && Number.isInteger(idx) && idx >= 0 && idx < rows.length) {
            defId = Number(rows[idx].id ?? rows[idx].defId) || 0;
          }
          if (!defId && rows.some(r => Number(r.id ?? r.defId) === Number(id))) defId = id;
          if (!defId) return null;
          return shop.buy(player, map, { defId, count: amount });
        }
        // e=4 升级/加点（ce.java:1366-1404）：
        //   `bv.e(j)` 取已学技能 bz → 校验 → `bz.c(entity)` 算花费（按等级三角：
        //   (o/b)*(b+1)*b/2）→ 调整 attr 78（技能点）+ 三币。
        //   客户端本地已扣，服务端用 skills.upgradeSkill 镜像一次（技能点模型见
        //   skills.js；两者都是「扣技能点升一级」，具体倍率待真机 e=4 样本再对齐）。
        if (code === 4) {
          const id4 = Number(f.j ?? 0) || 0;
          if (!id4) return null;
          return skills.upgradeSkill(player, id4);
        }
        // e=2 卖背包物品（ce.java:1280-1294：j 是**背包槽位**，不是 defId，
        // 卖出后按 bu.B × 数量加钱；客户端同样先本地记账再上报）
        if (code === 2) {
          const map = deps.map || null;
          const row = (player.bag || [])[Number(f.j ?? 0) || 0];
          if (!map || !row) return null;
          return shop.sell(player, map, { defId: Number(row.defId), count: amount });
        }
        return null;
      });
    } else if (type === 12) {
      // ★ 客户端接/交任务：`az.a(mask,id)` 先在本地入 aj，再发
      //   ce type12/e=82（m=mask, i=questId）给服务端。
      //   证据：az.java:351-408（bit1=接、bit3=交）、ce.java:1155-1166。
      //   以前这里不处理 type12 → 客户端提示“已接受”，服务端 quests 仍是空。
      const code = Number(f.e ?? 0) || 0;
      const id = Number(f.i ?? 0) || 0;
      const mask = Number(f.m ?? 0) || 0;
      const entity = Number(f.l ?? 0) || 0;
      if (code === 82 && id > 0 && (!entity || entity === Number(player.id))) {
        if (mask & 2) result = quests.accept(player, id);
        else if (mask & 8) result = quests.claim(player, id);
      }
    } else if (type === 14) {
      // 同理：type14 是客户端本地背包变更的事后上报
      result = push.inSilence(player.id, () => syncItemCommand(player, f));
    }

    if (result) results.push({ type, ...result });
  }
  return results;
}

/** 上一版 9 个扩展动作码，仅在 type4 没有 m 时兼容。 */
function legacyAction(player, code, arg, deps) {
  switch (code) {
    case ACTION.QUEST_ACCEPT: return quests.accept(player, arg);
    case ACTION.QUEST_CLAIM: return quests.claim(player, arg);
    case ACTION.MAIL_READ: return mailbox.read(player, arg) ? { ok: true } : { ok: false, reason: 'not_found' };
    case ACTION.MAIL_CLAIM: return mailbox.claim(player, mailbox.list(player)[arg - 1]?.id ?? arg);
    case ACTION.AUCTION_BUY: {
      const listing = listingByIndex(arg);
      const seller = listing && deps.resolvePlayer ? deps.resolvePlayer(listing.sellerPid) : null;
      const r = listing && seller ? auction.buy(player, seller, listing.id) : { ok: false, reason: 'not_found' };
      if (r?.ok && seller && deps.persist) deps.persist(seller);
      return r;
    }
    case ACTION.AUCTION_CANCEL: {
      const listing = listingByIndex(arg, player.id);
      return listing ? auction.cancel(player, listing.id) : { ok: false, reason: 'not_found' };
    }
    case ACTION.GUILD_JOIN: {
      const g = social.listGuilds()[arg - 1];
      return g ? social.joinGuild(player, g.id) : { ok: false, reason: 'not_found' };
    }
    case ACTION.NATION_JOIN: {
      const n = social.listNations()[arg - 1];
      return n ? social.joinNation(player, n.id) : { ok: false, reason: 'not_found' };
    }
    case ACTION.ACTIVITY_CLAIM: return claim(player, arg);
    default: return { ok: false, reason: 'unknown_action', code };
  }
}

/** type15 e=3：客户端本地扣费后回传的学习/升级动作，服务端补齐技能表。 */
function learnSkill(player, skillId, level = 1) {
  if (!skillId) return { ok: false, reason: 'bad_skill' };
  if (typeof skills.learnSkill === 'function') return skills.learnSkill(player, skillId, level);
  if (!skills.knowsSkill(player, skillId)) {
    if (!Array.isArray(player.skills)) player.skills = [];
    player.skills.push({ id: Number(skillId), value: Math.max(1, Number(level) || 1) });
    return { ok: true, skillId: Number(skillId), level: Math.max(1, Number(level) || 1) };
  }
  return { ok: false, reason: 'already_known' };
}

/**
 * type14：客户端本地已经改了背包，这里把结果镜像到服务端。
 * 只处理语义明确的三个动作，其它返回 null（不臆断，等真机抓包）。
 */
function syncItemCommand(player, f = {}) {
  const code = Number(f.e) || 0;
  const amount = Number(f.f) || 0;
  const slot = Number(f.g) || 0;
  const defId = Number(f.m) || 0;

  if (code === 1 || code === 12) {
    if (defId > 0 && amount > 0) {
      items.addItem(player, defId, amount);
      items.syncPlayerRows(player);
      return { ok: true, kind: 'item_add', defId, count: amount };
    }
    if (defId > 0 && amount < 0) {
      const row = items.findInBagByDefId(player, defId);
      if (row && items.removeItem(player, row.uid, -amount)) {
        items.syncPlayerRows(player);
        return { ok: true, kind: 'item_remove', defId, count: -amount };
      }
      return { ok: false, reason: 'not_enough_items' };
    }
  }
  if (code === 2) {
    const row = (player.bag || [])[slot];
    if (row && items.removeItem(player, row.uid, Number(row.count) || 1)) {
      items.syncPlayerRows(player);
      return { ok: true, kind: 'item_drop', defId: row.defId };
    }
    return { ok: false, reason: 'not_found' };
  }
  // e=5：使用复活道具（客户端 av.d(113)「使用复活道具」，bi.java:6520/13302）。
  // 客户端执行 case 5 什么都不做（ce.java:1484-1503 的 `case 5: GOTO lbl652`），
  // 必须由服务端生效：物品带 attr 92 = 复活百分比（am.java:71-79 只找 D/F==92）。
  if (code === 5) {
    const row = (player.bag || [])[slot] || (defId ? items.findInBagByDefId(player, defId) : null);
    if (!row) return { ok: false, reason: 'not_found' };
    const def = items.catalogDef(row.defId) || {};
    const hit = [[def.attr1Id, def.attr1Val], [def.attr2Id, def.attr2Val]]
      .find(([id]) => Number(id) === ATTR_ID.REVIVE_AFTER_BATTLE);
    if (!hit) return null;
    const pct = Math.max(1, Number(hit[1]) || 1);
    if (!attr.revive(player, pct)) return { ok: false, reason: 'not_dead' };
    if (!items.removeItem(player, row.uid, 1)) return { ok: false, reason: 'remove_failed' };
    items.syncPlayerRows(player);
    return { ok: true, kind: 'item_revive', defId: Number(row.defId), hp: Number(player.hp) || 0 };
  }
  if (code === 9) {
    const row = (player.bag || [])[slot];
    if (!row) return { ok: false, reason: 'not_found' };
    if (amount > 0) items.addItem(player, row.defId, amount);
    else if (amount < 0 && !items.removeItem(player, row.uid, -amount)) return { ok: false, reason: 'not_enough_items' };
    items.syncPlayerRows(player);
    return { ok: true, kind: 'item_count', defId: row.defId, count: Number(row.count) || 0 };
  }
  return null;
}

/**
 * r=91 模式 0 的条目（ah：a/c/b/e/f/g/h）。
 * 只放活动：客户端 cq 窗口标题就是 Activity（game-strings 823/840/841），
 * 任务走 NPC/r107，混进来会把 e（进度数）误当成进入目标 id。
 */
export function r91Rows(player = {}, now = Date.now()) {
  return listForPlayer(player, now)
    .filter(a => a.open)
    .map(a => {
      // 「Enter event map」(cq.java:151) 把 (f,g) 当成 ce type4 的 e/f、e 当成 m
      // 发给服务端（bi.java:16714）→ 服务端按「地图 + 格坐标」处理。
      // 所以 e 必须是**目标地图 id**，f/g 是进入点格坐标；内容没配就发 0，
      // 客户端 `ah.e > 0` 为假时不会显示「进入活动地图」。
      const enterMap = Number(a.enterMap ?? a.mapId ?? a.targetMap ?? a.activityMap ?? 0) || 0;
      const gx = Math.max(0, Math.min(255, Number(a.enterX ?? a.entryX ?? 0) || 0));
      const gy = Math.max(0, Math.min(255, Number(a.enterY ?? a.entryY ?? 0) || 0));
      return {
        a: Number(a.id) & 0x7fff,
        c: a.title || a.name || '',
        b: a.date || (a.state === 'claimed' ? '已完成' : a.state === 'started' ? '进行中' : '可参加'),
        e: enterMap,
        f: gx,
        g: gy,
        h: Number(a.minLevel ?? 1),
        d: a.details || a.desc || '',
        k: a.details || a.desc || '',
      };
    });
}

export function detailOf(id) {
  const q = quests.questDef(id);
  if (q) {
    return {
      a: Number(q.id) & 0x7fff,
      d: q.desc || q.name || '',
      k: q.reward ? `经验${q.reward.exp ?? 0} 金币${q.reward.gold ?? 0}` : '',
      entries: (q.targetDefIds || []).map((defId, i) => ({ i: i + 1, j: String(defId) })),
    };
  }
  const a = activityDef(id);
  if (!a) return null;
  // op=2 的 (i,j) 选项列表：客户端 cq 窗口 164 的「投票/报名」按钮
  // （bi.java:6774 `a(ah)`：stringArray[0]=av.d(961) 取消(-1)，其余=选项标签）。
  const options = Array.isArray(a.options) ? a.options : [];
  return {
    a: Number(a.id) & 0x7fff,
    d: a.desc || a.name || '',
    k: a.details || '',
    entries: options.map((o, i) => ({ i: Number(o.id ?? i + 1) || 0, j: String(o.label ?? o.name ?? '') })),
  };
}

/**
 * r=91 op=3：提交活动选项（客户端「Vote」按钮，bi.java:1335-1345 / f(s,int)）。
 * 请求带 `&arg=<选项 id>`；arg<=0 来自列表第一项 av.d(961)（取消）。
 * 服务端只记录选择（st.vote），并回一条消息由客户端弹框显示。
 */
export function submitOption(player, id, arg) {
  const n = Number(id) || 0;
  const def = activityDef(n);
  if (!def) return { ok: false, reason: 'unknown_activity' };
  const pick = Number(arg) || 0;
  const st = box(player)[String(def.id)] || (box(player)[String(def.id)] = { state: 'available' });
  if (pick <= 0) {
    delete st.vote;
    delete st.votedAt;
    return { ok: true, cancelled: true, message: '已取消选择' };
  }
  const options = Array.isArray(def.options) ? def.options : [];
  const opt = options.find((o, i) => Number(o.id ?? i + 1) === pick);
  if (options.length && !opt) return { ok: false, reason: 'unknown_option' };
  st.vote = pick;
  st.votedAt = Date.now();
  return { ok: true, vote: pick, message: `已选择：${opt ? (opt.label ?? opt.name ?? pick) : pick}` };
}
