// 任务系统：接取 / 进度 / 完成 / 领奖。
//
// 任务定义先内置一组（原服任务表未恢复），字段与 r107/新 API 对齐：
//   { id, name, desc, type:'kill'|'collect', targetDefIds:[], count,
//     reward:{ exp, gold, items:[{defId,count}] } }
// 玩家状态存在 player.quests: { [id]: { state:'active'|'done'|'claimed', progress, acceptedAt } }
import * as items from './items.js';
import * as skills from './skills.js';
import { applyExp } from './level.js';
import { grantGold, findLedgerByRef, goldOf } from './economy.js';
import * as push from './push.js';

const BUILTIN = [
  {
    id: 1001, name: '初次狩猎', type: 'kill', count: 3,
    desc: '击败 3 只荒野狼/山贼', targetDefIds: [5001, 5002, 5101],
    reward: { exp: 100, gold: 50, items: [{ defId: 20001, count: 2 }] },
  },
  {
    id: 1002, name: '山贼清剿', type: 'kill', count: 2,
    desc: '击败 2 只山贼', targetDefIds: [5101],
    reward: { exp: 150, gold: 80, items: [{ defId: 10090, count: 1 }] },
  },
  {
    id: 1003, name: '备药', type: 'collect', count: 5,
    desc: '收集 5 瓶金创药', targetDefIds: [20001],
    reward: { exp: 80, gold: 120, items: [] },
  },
  {
    id: 1004, name: '野猪威胁', type: 'kill', count: 2,
    desc: '击败 2 只野猪', targetDefIds: [5201, 5202],
    reward: { exp: 200, gold: 100, items: [{ defId: 20002, count: 2 }] },
  },
];

let DEFS = new Map(BUILTIN.map(q => [q.id, { ...q }]));

export function setQuestDefs(list = []) {
  DEFS = new Map(BUILTIN.map(q => [q.id, { ...q }]));
  for (const raw of list) {
    const id = Number(raw?.id ?? 0);
    if (!id) continue;
    DEFS.set(id, { ...DEFS.get(id), ...raw, id });
  }
  return DEFS.size;
}

export function questDef(id) {
  return DEFS.get(Number(id)) || null;
}

export function allQuestDefs() {
  return [...DEFS.values()];
}

function states(player = {}) {
  if (!player.quests || typeof player.quests !== 'object') player.quests = {};
  return player.quests;
}

export function stateOf(player, id) {
  return states(player)[String(id)] || null;
}

export function listQuests(player = {}) {
  const s = states(player);
  return allQuestDefs().map(def => {
    const st = s[String(def.id)] || { state: 'available', progress: 0 };
    return {
      ...def,
      state: st.state,
      progress: Number(st.progress) || 0,
      acceptedAt: st.acceptedAt ?? null,
      claimedAt: st.claimedAt ?? null,
    };
  });
}

export function accept(player, id) {
  const def = questDef(id);
  if (!def) return { ok: false, reason: 'unknown_quest' };
  const s = states(player);
  const key = String(def.id);
  const cur = s[key];

  // 等级门槛
  const level = Math.max(1, Number(player?.level ?? 1) || 1);
  const minLevel = Math.max(1, Number(def.minLevel ?? 1) || 1);
  if (level < minLevel) return { ok: false, reason: 'level_too_low', level, minLevel };

  // 前置任务必须先领取（done 未领仍算未满足）
  const missing = (Array.isArray(def.prerequisites) ? def.prerequisites : [])
    .map(Number)
    .filter(n => n > 0)
    .filter(pid => s[String(pid)]?.state !== 'claimed');
  if (missing.length) {
    return { ok: false, reason: 'prerequisites_not_met', prerequisites: missing };
  }

  if (cur) {
    // 进行中 / 待领取：重复接取
    if (cur.state === 'active' || cur.state === 'done') {
      return { ok: false, reason: 'already_taken', state: cur.state };
    }
    // 已领取：只有 repeatable 才能重新接
    if (cur.state === 'claimed' && !def.repeatable) {
      return { ok: false, reason: 'already_taken', state: cur.state };
    }
  }

  // repeatable 重接时保留累计领取次数（用于奖励幂等 ref）
  const claims = Math.max(0, Number(cur?.claims) || 0);
  s[key] = { state: 'active', progress: 0, acceptedAt: Date.now(), claims };
  // ★ 让老客户端自己完成「接任务」的状态迁移：ce type12/e=82/m=2 → az.a(2,id)
  //   （ce.java:1163 / az.java:350-400），客户端把 def 放进 aj 并置位、刷新 UI。
  //   服务端仍是权威，这里只是把状态镜像给它，避免玩家接了任务却在客户端看不见。
  push.mission(player.id, def.id, 2);
  return { ok: true, quest: { ...def, state: 'active', progress: 0 } };
}

/** 战斗胜利时按怪物定义 id 推进击杀任务。 */
/**
 * 任务进度变动 → 推 `ce type12 / e=99`（客户端按目标 id 自增 `az2.s`，
 * ai.java:785-838），这样任务窗里的 "x任务名 目标(当前/需求)" 会实时跳。
 * 目标 id 取第一目标（击杀/收集=defId，对话=npcId，到访=mapId）。
 */
function noteProgress(player, def, delta) {
  const target = Number((def.targetDefIds || [])[0]) || Number(def.npcId) || Number(def.mapId) || 0;
  if (target && delta) push.questProgress(player.id, target, delta);
}

export function onKill(player, defIds = []) {
  // 同组可能有多只同名怪：按出现次数推进，而不是「有命中就 +1」。
  const counts = new Map();
  for (const raw of defIds) {
    const id = Number(raw);
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  if (!counts.size) return [];
  const s = states(player);
  const changed = [];
  for (const def of allQuestDefs()) {
    if (def.type !== 'kill') continue;
    const st = s[String(def.id)];
    if (!st || st.state !== 'active') continue;
    const hits = (def.targetDefIds || [])
      .reduce((n, id) => n + (counts.get(Number(id)) || 0), 0);
    if (!hits) continue;
    st.progress = Math.min(def.count, (Number(st.progress) || 0) + hits);
    noteProgress(player, def, hits);
    if (st.progress >= def.count) st.state = 'done';
    changed.push({ id: def.id, progress: st.progress, state: st.state });
  }
  return changed;
}

/** 获得物品时推进收集任务。 */
export function onItemGain(player, defId, count = 1) {
  const s = states(player);
  const changed = [];
  for (const def of allQuestDefs()) {
    if (def.type !== 'collect') continue;
    if (!(def.targetDefIds || []).map(Number).includes(Number(defId))) continue;
    const st = s[String(def.id)];
    if (!st || st.state !== 'active') continue;
    st.progress = Math.min(def.count, (Number(st.progress) || 0) + Math.max(1, Number(count) || 1));
    noteProgress(player, def, Math.max(1, Number(count) || 1));
    if (st.progress >= def.count) st.state = 'done';
    changed.push({ id: def.id, progress: st.progress, state: st.state });
  }
  return changed;
}

/** 与 NPC 对话时推进 talk 任务（按 targetDefIds 里的 npc id 匹配）。 */
export function onTalk(player, npcId) {
  const id = Number(npcId) || 0;
  if (!id) return [];
  const s = states(player);
  const changed = [];
  for (const def of allQuestDefs()) {
    if (def.type !== 'talk') continue;
    if (!(def.targetDefIds || []).map(Number).includes(id)) continue;
    const st = s[String(def.id)];
    if (!st || st.state !== 'active') continue;
    st.progress = Math.min(def.count, (Number(st.progress) || 0) + 1);
    noteProgress(player, def, 1);
    if (st.progress >= def.count) st.state = 'done';
    changed.push({ id: def.id, progress: st.progress, state: st.state });
  }
  return changed;
}

/** 进入地图时推进 visit 任务（按 targetDefIds 里的 map id 匹配）。 */
export function onVisit(player, mapId) {
  const id = Number(mapId) || 0;
  if (!id) return [];
  const s = states(player);
  const changed = [];
  for (const def of allQuestDefs()) {
    if (def.type !== 'visit') continue;
    if (!(def.targetDefIds || []).map(Number).includes(id)) continue;
    const st = s[String(def.id)];
    if (!st || st.state !== 'active') continue;
    st.progress = Math.min(def.count, (Number(st.progress) || 0) + 1);
    noteProgress(player, def, 1);
    if (st.progress >= def.count) st.state = 'done';
    changed.push({ id: def.id, progress: st.progress, state: st.state });
  }
  return changed;
}

/** 自动学会 reward.skills（兼容 id 与 {id} 两种写法，已学会不重复）。 */
function grantSkillRewards(player, reward = {}) {
  const learned = skills.learnedOf(player);
  let changed = false;
  for (const raw of reward.skills || []) {
    const sid = Number(raw && typeof raw === 'object' ? (raw.id ?? raw.skillId) : raw) || 0;
    if (!sid || learned.some(x => x.id === sid)) continue;
    learned.push({ id: sid, value: 1 });
    changed = true;
  }
  if (changed) player.skills = learned;
  return changed;
}

/** claim 成功后自动接续 chainNextId（接不上不影响本次领奖）。 */
function acceptChain(player, chainNextId) {
  const id = Number(chainNextId) || 0;
  if (!id) return null;
  return { id, ...accept(player, id) };
}

/**
 * 领奖：必须 state=done；ref 幂等。
 * 返回 { ok, reason?, reward?, level? }
 */
export function claim(player, id) {
  const def = questDef(id);
  if (!def) return { ok: false, reason: 'unknown_quest' };
  const s = states(player);
  const st = s[String(def.id)];
  if (!st) return { ok: false, reason: 'not_taken' };
  if (st.state === 'claimed') return { ok: false, reason: 'already_claimed' };
  if (st.state !== 'done') return { ok: false, reason: 'not_complete', progress: st.progress, count: def.count };

  // repeatable 每次接取/领取用不同的 ref，允许重复发奖
  const claims = Math.max(0, Number(st.claims) || 0);
  const ref = def.repeatable ? `quest:${def.id}:${claims}` : `quest:${def.id}`;
  if (findLedgerByRef(player, ref)) {
    grantSkillRewards(player, def.reward);
    items.syncPlayerRows(player);
    st.state = 'claimed';
    st.claimedAt = Date.now();
    st.claims = claims + 1;
    const chain = acceptChain(player, def.chainNextId);
    return { ok: true, duplicate: true, reward: def.reward, ...(chain ? { chain } : {}) };
  }

  const reward = def.reward || {};
  const lv = applyExp(player, Number(reward.exp) || 0);
  player.level = lv.level;
  player.exp = lv.exp;
  player.expMax = lv.expMax;
  if (Number(reward.gold) > 0) {
    grantGold(player, Number(reward.gold), { reason: 'quest_reward', ref });
  }
  for (const it of reward.items || []) {
    items.addItem(player, it.defId, it.count);
  }
  grantSkillRewards(player, reward);
  items.syncPlayerRows(player);
  st.state = 'claimed';
  st.claimedAt = Date.now();
  st.claims = claims + 1;
  const chain = acceptChain(player, def.chainNextId);
  // 完成/交付：ce type12/e=82/m=8 → az.a(8,id)（az.java:390-400：置完成位 + ai.E(2)）
  push.mission(player.id, def.id, 8);
  return {
    ok: true,
    reward,
    level: lv.level,
    exp: lv.exp,
    gold: goldOf(player),
    ...(chain ? { chain } : {}),
  };
}
