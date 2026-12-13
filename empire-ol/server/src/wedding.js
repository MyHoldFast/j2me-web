// 结婚 / 婚礼 / 祝福（r=50 + xwedding_* + xhome_bless）。
//
// 客户端证据：
//   - 婚姻关系由服务端主动推送：`xalter_coupleid <pid>` / `xalter_couplename <name>`
//     = av.d(49)/av.d(50)（game-strings.json），客户端写入 bv.aG/aH
//     （bi.java:19520-19560）。没有这两个推送，婚姻界面拿不到配偶。
//   - r=50 四种模式（bi.java:7908-7960）：
//       type 0 → ai.h：祝福列表 cn { a(i32) b/c(UTF 新人名) d(i16 祝福数) }
//       type 1 → ai.f：本人婚礼 { 已收祝福数, 距开始秒数 }
//       type 2 → ai.g：婚礼列表（aa mode 0）
//       type 3 → ai.g：婚礼申请列表（aa mode 1，20 个时段）
//   - 婚礼操作（bi.java:5740-5775 / 9150-9280）：
//       xwedding_invite <pid> / xwedding_ready / xwedding_start / xwedding_vows /
//       xwedding_candy / xwedding_restart / xwedding_apply <style> <slot>
//     祝福：xhome_bless <cn.a>（bi.java:9273）。
//   - 申请主持婚礼文案明确写「Deduct wedding costs 399 gold」（aa.java:62）。
//
// 本实现边界：
//   - 婚姻关系由管理员/客户端聊天命令创建（#marry/#propose/#accept/#reject，
//     见 handlers.handleMarriageChat）；客户端没有「求婚」按钮，但聊天框可用；
//   - 已婚玩家可以在婚宴列表里选空闲时段主持婚礼（扣 399 金）；
//   - 只做服务端权威状态 + 客户端已有的推送/按钮，不臆造新协议。
import { liveops } from './liveopsStore.js';
import * as push from './push.js';
import { spendGold, goldOf } from './economy.js';

export const WEDDING_COST = 399;
export const WEDDING_DELAY_MS = 10 * 60 * 1000;
export const WEDDING_SLOTS = 20;
export const WEDDING_STYLES = [1099, 2099]; // 1099 中式 / 2099 西式（aa.java:56）

let playerResolver = null;
export function setPlayerResolver(fn) {
  playerResolver = typeof fn === 'function' ? fn : null;
}
function resolvePlayer(pid) {
  if (!playerResolver) return null;
  try { return playerResolver(String(pid)) || null; } catch { return null; }
}

function nextId() {
  const st = liveops.state;
  const n = Math.max(1, Math.trunc(Number(st.weddingSeq) || 0) + 1);
  st.weddingSeq = n;
  return String(n);
}

function marriages() {
  if (!liveops.state.marriages || typeof liveops.state.marriages !== 'object') {
    liveops.state.marriages = {};
  }
  return liveops.state.marriages;
}

function weddings() {
  if (!Array.isArray(liveops.state.weddings)) liveops.state.weddings = [];
  return liveops.state.weddings;
}

// 求婚请求：{ "from:to": { fromPid, toPid, style, at, status } }
// 客户端没有求婚按钮；玩家入口是聊天命令 #marry/#accept/#reject，
// 这里的 propose/acceptProposal 同时供客户端聊天与后台 API 复用。
function proposals() {
  if (!liveops.state.marriageProposals || typeof liveops.state.marriageProposals !== 'object') {
    liveops.state.marriageProposals = {};
  }
  return liveops.state.marriageProposals;
}

function proposalKey(fromPid, toPid) {
  return `${String(fromPid)}:${String(toPid)}`;
}

function weddingById(id) {
  return weddings().find(w => String(w.id) === String(id)) || null;
}

function activeWeddingOf(pid) {
  const id = String(pid ?? '0');
  return weddings().find(w => w.status !== 'done'
    && (String(w.hostPid) === id || String(w.spousePid) === id)) || null;
}

function cleanName(name) {
  // 客户端用空格分词执行 xalter 命令，名字里不能带空格。
  return String(name ?? '').trim().replace(/\s+/g, '_').slice(0, 24);
}

function notify(pid, text) {
  try { push.notify(pid, text, { name: '婚礼' }); } catch { /* 忽略 */ }
}

function control(pid, line) {
  try { push.control(pid, line); } catch { /* 忽略 */ }
}

/** 把配偶 id/名字推给客户端（登录时也会调）。 */
export function pushCouple(pid) {
  const rec = marriages()[String(pid ?? '0')];
  if (!rec) return false;
  control(pid, `xalter_coupleid ${rec.spousePid}`);
  control(pid, `xalter_couplename ${cleanName(rec.spouseName) || '伴侣'}`);
  return true;
}

/**
 * 建立婚姻（管理员/客户端聊天 #accept / 后台 API 调用）。双方都会收到配偶推送。
 * @returns {{ok:boolean, reason?:string, marriage?:object}}
 */
export function marry({ hostPid, spousePid, style = 2099, actor = 'system', now = Date.now() } = {}) {
  const at = Number(now) || Date.now();
  const a = String(hostPid ?? '');
  const b = String(spousePid ?? '');
  if (!a || !b || a === b) return { ok: false, reason: 'bad_pair' };
  const pa = resolvePlayer(a);
  const pb = resolvePlayer(b);
  if (!pa || !pb) return { ok: false, reason: 'player_missing' };
  const m = marriages();
  if (m[a] || m[b]) return { ok: false, reason: 'already_married' };
  // 婚姻关系 ≠ 婚礼：婚礼由已婚玩家在婚宴列表里选时段申请（apply）后才创建。
  const st = Number(style) === 1099 ? 1099 : 2099;
  const rec = {
    hostPid: a, hostName: cleanName(pa.name || `#${a}`),
    spousePid: b, spouseName: cleanName(pb.name || `#${b}`),
    style: st, at,
  };
  m[a] = { hostPid: a, hostName: rec.hostName, spousePid: b, spouseName: rec.spouseName, style: st, at };
  m[b] = { hostPid: b, hostName: rec.spouseName, spousePid: a, spouseName: rec.hostName, style: st, at };
  pushCouple(a);
  pushCouple(b);
  liveops.audit({ actor: String(actor), action: 'marriage_create', pid: a, detail: { spousePid: b, style: st } });
  liveops.save();
  return { ok: true, marriage: { ...m[a] } };
}

/** 离婚：双向清除、婚礼结束、推送清空配偶。 */
export function divorce(pid, { actor = 'system', now = Date.now() } = {}) {
  const id = String(pid ?? '0');
  const m = marriages();
  const rec = m[id];
  if (!rec) return { ok: false, reason: 'not_married' };
  const partner = String(rec.spousePid);
  delete m[id];
  delete m[partner];
  for (const w of weddings()) {
    if (w.status === 'done') continue;
    if ([String(w.hostPid), String(w.spousePid)].includes(id)
      || [String(w.hostPid), String(w.spousePid)].includes(partner)) {
      w.status = 'done';
      w.doneAt = Number(now) || Date.now();
    }
  }
  control(id, 'xalter_coupleid 0');
  control(partner, 'xalter_coupleid 0');
  liveops.audit({ actor: String(actor), action: 'marriage_divorce', pid: id, detail: { spousePid: partner } });
  liveops.save();
  return { ok: true, spousePid: partner };
}

export function marriageOf(pid) {
  return marriages()[String(pid ?? '0')] || null;
}

/** 发起求婚（客户端聊天 #marry / 后台 API）。目标离线也能收到：登录时会提示待处理请求。 */
export function propose(fromPid, toPid, { style = 2099, now = Date.now() } = {}) {
  const from = String(fromPid ?? '');
  const to = String(toPid ?? '');
  if (!from || !to || from === to) return { ok: false, reason: 'bad_pair' };
  const a = resolvePlayer(from);
  const b = resolvePlayer(to);
  if (!a || !b) return { ok: false, reason: 'player_missing' };
  const m = marriages();
  if (m[from]) return { ok: false, reason: 'already_married' };
  if (m[to]) return { ok: false, reason: 'target_married' };
  const p = proposals();
  const key = proposalKey(from, to);
  if (p[key]?.status === 'pending') return { ok: false, reason: 'already_pending' };
  const incoming = Object.values(p).filter(x => x.status === 'pending' && String(x.toPid) === to);
  if (incoming.length >= 5) return { ok: false, reason: 'too_many_pending' };
  const row = {
    fromPid: from, fromName: cleanName(a.name || `#${from}`),
    toPid: to, toName: cleanName(b.name || `#${to}`),
    style: Number(style) === 1099 ? 1099 : 2099,
    at: Number(now) || Date.now(), status: 'pending',
  };
  p[key] = row;
  notify(to, `${row.fromName} 向你求婚，回复 #accept ${row.fromName} 或 #reject ${row.fromName}`);
  liveops.audit({ actor: from, action: 'marriage_propose', pid: from, detail: { to } });
  liveops.save();
  return { ok: true, proposal: { ...row } };
}

export function proposalsFor(pid) {
  const id = String(pid ?? '0');
  const rows = Object.values(proposals()).filter(x => x.status === 'pending');
  return {
    incoming: rows.filter(x => String(x.toPid) === id).map(x => ({ ...x })),
    outgoing: rows.filter(x => String(x.fromPid) === id).map(x => ({ ...x })),
  };
}

export function acceptProposal(pid, fromPid, { now = Date.now() } = {}) {
  const to = String(pid ?? '');
  const from = String(fromPid ?? '');
  const p = proposals();
  const key = proposalKey(from, to);
  const row = p[key];
  if (!row || row.status !== 'pending') return { ok: false, reason: 'not_found' };
  const r = marry({ hostPid: from, spousePid: to, style: row.style, actor: to, now });
  if (!r.ok) return r;
  row.status = 'accepted';
  row.acceptedAt = Number(now) || Date.now();
  // 清理双方其它未处理请求，避免接受后仍能重复接受。
  for (const [k, x] of Object.entries(p)) {
    if (x.status === 'pending' && [String(x.fromPid), String(x.toPid)].some(v => v === from || v === to)) {
      x.status = 'cancelled';
    }
  }
  notify(from, `${cleanName(resolvePlayer(to)?.name || '对方')} 接受了你的求婚`);
  liveops.save();
  return { ok: true, ...r, proposal: { ...row } };
}

export function rejectProposal(pid, fromPid, { now = Date.now() } = {}) {
  const key = proposalKey(fromPid, pid);
  const p = proposals();
  const row = p[key];
  if (!row || row.status !== 'pending') return { ok: false, reason: 'not_found' };
  row.status = 'rejected';
  row.rejectedAt = Number(now) || Date.now();
  notify(fromPid, `${cleanName(resolvePlayer(pid)?.name || '对方')} 拒绝了求婚`);
  liveops.save();
  return { ok: true, proposal: { ...row } };
}

/** 登录时提示待处理求婚：全部用客户端聊天命令处理。 */
export function pushProposals(pid) {
  const { incoming } = proposalsFor(pid);
  if (!incoming.length) return false;
  const names = incoming.slice(0, 3).map(x => x.fromName).join('、');
  notify(pid, `你有 ${incoming.length} 条求婚请求：${names}。回复 #accept <角色名> 或 #reject <角色名>`);
  return true;
}

function timeLabel(w, slot) {
  const d = w ? new Date(Number(w.startAt) || Date.now()) : null;
  if (d && Number.isFinite(d.getTime())) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(12 + Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`;
}

/** r=50 type 2/3：婚礼时段列表（bq 行）。mode 3 返回全部 20 槽，mode 2 只返回已有婚礼。 */
export function slotRows(style = null, { mode = 2, now = Date.now() } = {}) {
  const at = Number(now) || Date.now();
  const list = weddings().filter(w => w.status !== 'done');
  const styles = style == null ? WEDDING_STYLES : [Number(style)].filter(s => WEDDING_STYLES.includes(s));
  const rows = [];
  for (const st of styles) {
    for (let slot = 0; slot < WEDDING_SLOTS; slot++) {
      const w = list.find(x => Number(x.style) === st && Number(x.slot) === slot);
      if (!w && mode === 2) continue;
      rows.push({
        a: w ? timeLabel(w, slot) : timeLabel(null, slot),
        b: st,                       // bq.b：1099/2099，客户端据此显示中式/西式
        c: w ? 1 : 0,                // bq.c：0=空闲，非 0=已有新人（e & f）
        d: slot,                     // bq.d：申请时回传的 slot
        e: w ? w.hostName : '',
        f: w ? w.spouseName : '',
        startAt: w ? Number(w.startAt) : null,
        now: at,
      });
    }
  }
  return rows;
}

/** r=50 type 0：祝福列表（cn 行）。 */
export function blessingRows() {
  return weddings()
    .filter(w => w.status !== 'done')
    .map(w => ({
      a: Number(w.id) || 0,
      b: w.hostName,
      c: w.spouseName,
      d: Object.keys(w.blessings || {}).length,
    }));
}

/** r=50 type 1：本人婚礼的祝福数 + 距开始秒数；没有则 null。 */
export function summaryOf(pid, { now = Date.now() } = {}) {
  const w = activeWeddingOf(pid);
  if (!w) return null;
  const at = Number(now) || Date.now();
  return {
    weddingId: Number(w.id) || 0,
    blessings: Object.keys(w.blessings || {}).length,
    seconds: Math.max(0, Math.ceil((Number(w.startAt) - at) / 1000)),
    status: w.status,
  };
}

/**
 * 申请/主持婚礼：xwedding_apply <style> <slot>。
 * - 该时段已有婚礼 → 作为宾客加入；
 * - 空闲时段 → 已婚玩家支付 399 金主持婚礼（10 分钟后开始）。
 */
export function apply(player, { style, slot, now = Date.now() } = {}) {
  if (!player) return { ok: false, reason: 'player_missing' };
  const at = Number(now) || Date.now();
  const st = Number(style) === 1099 ? 1099 : Number(style) === 2099 ? 2099 : null;
  const slotNo = Math.trunc(Number(slot));
  if (!st) return { ok: false, reason: 'bad_style' };
  if (!(slotNo >= 0 && slotNo < WEDDING_SLOTS)) return { ok: false, reason: 'bad_slot' };
  const pid = String(player.id);

  const existing = weddings().find(w => w.status !== 'done'
    && Number(w.style) === st && Number(w.slot) === slotNo);
  if (existing) {
    if ([String(existing.hostPid), String(existing.spousePid)].includes(pid)) {
      return { ok: false, reason: 'already_host' };
    }
    if (!existing.guests.includes(pid)) existing.guests.push(pid);
    notify(pid, `已加入 ${existing.hostName} 的婚礼`);
    notify(existing.hostPid, `${cleanName(player.name)} 申请参加婚礼`);
    liveops.save();
    return { ok: true, joined: true, weddingId: Number(existing.id) || 0 };
  }

  const rec = marriages()[pid];
  if (!rec) return { ok: false, reason: 'not_married' };
  if (activeWeddingOf(pid)) return { ok: false, reason: 'already_scheduled' };
  const paid = spendGold(player, WEDDING_COST, {
    reason: 'wedding_host', ref: `wedding:${st}:${slotNo}:${at}`,
  });
  if (!paid.ok) return { ok: false, reason: paid.reason || 'insufficient_gold', gold: goldOf(player) };
  const id = nextId();
  const w = {
    id, style: st, slot: slotNo,
    hostPid: pid, hostName: cleanName(player.name || `#${pid}`),
    spousePid: String(rec.spousePid), spouseName: cleanName(rec.spouseName),
    status: 'scheduled', startAt: at + WEDDING_DELAY_MS, createdAt: at,
    guests: [], ready: [], blessings: {}, stage: 0,
  };
  weddings().push(w);
  if (weddings().length > 200) weddings().splice(0, weddings().length - 200);
  liveops.audit({ actor: pid, action: 'wedding_apply', pid, detail: { style: st, slot: slotNo, weddingId: id } });
  liveops.save();
  return {
    ok: true, hosted: true, weddingId: Number(id) || 0,
    startAt: w.startAt, gold: goldOf(player),
  };
}

/** 祝福 xhome_bless <weddingId>；同一玩家同一场只计一次。 */
export function bless(pid, weddingId, { now = Date.now() } = {}) {
  const id = String(pid ?? '0');
  const w = weddingById(weddingId);
  if (!w || w.status === 'done') return { ok: false, reason: 'not_found' };
  if ([String(w.hostPid), String(w.spousePid)].includes(id)) {
    return { ok: false, reason: 'own_wedding' };
  }
  w.blessings ||= {};
  if (w.blessings[id]) {
    return { ok: false, reason: 'already_blessed', count: Object.keys(w.blessings).length };
  }
  w.blessings[id] = Number(now) || Date.now();
  const count = Object.keys(w.blessings).length;
  notify(id, `祝福已送达 ${w.hostName} & ${w.spouseName}`);
  notify(w.hostPid, `${cleanName(resolvePlayer(id)?.name || '玩家')} 送上了祝福（${count}）`);
  liveops.audit({ actor: id, action: 'wedding_bless', pid: id, detail: { weddingId: w.id } });
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, count };
}

function participants(w) {
  return [...new Set([w.hostPid, w.spousePid, ...(w.guests || [])].map(String))];
}

function isCouple(w, pid) {
  return [String(w.hostPid), String(w.spousePid)].includes(String(pid));
}

export function invite(pid, targetPid, { now = Date.now() } = {}) {
  const w = activeWeddingOf(pid);
  if (!w) return { ok: false, reason: 'no_wedding' };
  if (!isCouple(w, pid)) return { ok: false, reason: 'not_host' };
  const target = String(targetPid ?? '');
  const p = resolvePlayer(target);
  if (!p) return { ok: false, reason: 'target_missing' };
  w.guests ||= [];
  if (!w.guests.includes(target) && !isCouple(w, target)) w.guests.push(target);
  notify(target, `${cleanName(p.name || '玩家')}，你收到 ${w.hostName} 的婚礼邀请`);
  notify(pid, `已邀请 ${cleanName(p.name || target)}`);
  liveops.audit({ actor: String(pid), action: 'wedding_invite', pid: String(pid), detail: { weddingId: w.id, target } });
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, targetPid: target };
}

export function ready(pid) {
  const id = String(pid ?? '0');
  // 宾客也要能找到婚礼（activeWeddingOf 只查新人）。
  const w = weddings().find(x => x.status !== 'done'
    && (String(x.hostPid) === id || String(x.spousePid) === id
      || (Array.isArray(x.guests) && x.guests.map(String).includes(id)))) || null;
  if (!w) return { ok: false, reason: 'no_wedding' };
  w.ready ||= [];
  if (!w.ready.includes(String(pid))) w.ready.push(String(pid));
  const n = w.ready.length;
  // 客户端收到 xalter_wedding_ready <n>：n<0 显示感谢，否则刷新准备人数。
  for (const p of [w.hostPid, w.spousePid]) control(p, `xalter_wedding_ready ${n}`);
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, ready: n };
}

export function start(pid, { now = Date.now() } = {}) {
  const w = activeWeddingOf(pid);
  if (!w) return { ok: false, reason: 'no_wedding' };
  if (!isCouple(w, pid)) return { ok: false, reason: 'not_host' };
  w.status = 'active';
  w.stage = 0;
  w.startAt = Number(now) || Date.now();
  for (const p of participants(w)) control(p, 'xalter_wedding_state 0');
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, stage: 0 };
}

export function vows(pid) {
  const w = activeWeddingOf(pid);
  if (!w) return { ok: false, reason: 'no_wedding' };
  if (!isCouple(w, pid)) return { ok: false, reason: 'not_host' };
  w.stage = 1;
  for (const p of participants(w)) control(p, 'xalter_wedding_state 1');
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, stage: 1 };
}

export function candy(pid) {
  const w = activeWeddingOf(pid);
  if (!w) return { ok: false, reason: 'no_wedding' };
  if (!isCouple(w, pid)) return { ok: false, reason: 'not_host' };
  for (const p of participants(w)) notify(p, `${w.hostName} & ${w.spouseName} 发喜糖啦！`);
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0 };
}

export function restart(pid, { now = Date.now() } = {}) {
  const w = activeWeddingOf(pid);
  if (!w) return { ok: false, reason: 'no_wedding' };
  if (!isCouple(w, pid)) return { ok: false, reason: 'not_host' };
  w.status = 'scheduled';
  w.stage = 0;
  w.ready = [];
  w.startAt = (Number(now) || Date.now()) + WEDDING_DELAY_MS;
  for (const p of participants(w)) control(p, 'xalter_wedding_state 0');
  liveops.save();
  return { ok: true, weddingId: Number(w.id) || 0, startAt: w.startAt };
}

export function list({ now = Date.now() } = {}) {
  const at = Number(now) || Date.now();
  return weddings().map(w => ({
    id: Number(w.id) || 0, style: w.style, slot: w.slot,
    hostPid: w.hostPid, hostName: w.hostName,
    spousePid: w.spousePid, spouseName: w.spouseName,
    status: w.status, startAt: w.startAt, stage: w.stage,
    guests: [...(w.guests || [])],
    ready: [...(w.ready || [])],
    blessings: Object.keys(w.blessings || {}).length,
    remainingSec: Math.max(0, Math.ceil((Number(w.startAt) - at) / 1000)),
  }));
}

export function stats() {
  return {
    marriages: Object.keys(marriages()).length / 2,
    weddings: weddings().length,
    active: weddings().filter(w => w.status !== 'done').length,
  };
}

export function clearAll() {
  liveops.state.marriages = {};
  liveops.state.weddings = [];
  liveops.state.marriageProposals = {};
  liveops.state.weddingSeq = 0;
  liveops.save();
}