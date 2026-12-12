// 金币账本：所有金币增减都必须经过这里，便于对账/回滚/风控。
//
// 当前是「角色对象上的 gold + goldLedger 数组」：
//   - gold 仍是原协议的字段，客户端不用改；
//   - goldLedger 是服务端审计/幂等用的明细，随角色 JSONB 持久化。
// 企业级应换成独立双录账本表（account_id / delta / balance / reason / ref）。
import * as push from './push.js';

let seq = 0;

/**
 * 账本明细上限。优先读 EMPIRE_GOLD_LEDGER_CAP，旧变量 EMPIRE_LEDGER_MAX
 * 继续兼容；默认 2000。超限时不是简单丢弃最旧记录，而是折叠成一条
 * rollup（保留累计收支，不丢总额）。
 */
function ledgerCap() {
  const raw = process.env.EMPIRE_GOLD_LEDGER_CAP ?? process.env.EMPIRE_LEDGER_MAX;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 2000;
}

function dayKey(at = Date.now()) {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** 每日收支统计（用于限额/风控展示）。 */
export function dailyOf(player = {}, at = Date.now()) {
  const day = dayKey(at);
  if (!player.economyDaily || player.economyDaily.day !== day) {
    player.economyDaily = { day, earned: 0, spent: 0 };
  }
  return player.economyDaily;
}

export function dailyLimit() {
  const n = Number(process.env.EMPIRE_DAILY_GOLD_GAIN);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

function nextId() {
  seq = (seq + 1) % 1_000_000;
  return `gl_${Date.now().toString(36)}_${seq.toString(36)}`;
}

/** 每日收入限额是否强制拒绝（默认开）。EMPIRE_ECONOMY_ENFORCE=0 退回只留痕。 */
function enforceDailyLimit() {
  const v = process.env.EMPIRE_ECONOMY_ENFORCE;
  return !(v === '0' || v === 'false' || v === 'off');
}

function pushRisk(player, item) {
  if (!Array.isArray(player.goldRisk)) player.goldRisk = [];
  player.goldRisk.push(item);
  if (player.goldRisk.length > 50) player.goldRisk.splice(0, player.goldRisk.length - 50);
}

/** 把一批被截断的明细折叠成一条 rollup，累计 delta/收入/支出都不丢。 */
function rollupOf(entries = []) {
  let delta = 0;
  let income = 0;
  let expense = 0;
  let count = 0;
  let balance = 0;
  let at = null;
  let from = null;
  let to = null;
  for (const e of entries) {
    if (!e) continue;
    const d = Number(e.delta) || 0;
    delta += d;
    if (e.rollup) {
      income += Number(e.income) || 0;
      expense += Number(e.expense) || 0;
      count += Number(e.count) || 0;
    } else {
      if (d > 0) income += d; else expense += -d;
      count += 1;
    }
    if (e.at != null) {
      if (from == null || e.at < from) from = e.at;
      if (to == null || e.at > to) to = e.at;
      at = to;
    }
    if (e.balance != null) balance = e.balance;
  }
  return {
    id: nextId(), at: at ?? Date.now(), delta, balance,
    reason: 'ledger_rollup', ref: null, rollup: true,
    count, income, expense, from, to,
  };
}

/** 明细超限时保留一条 rollup + 最近 cap-1 条明细。 */
function trimLedger(ledger) {
  const cap = ledgerCap();
  while (ledger.length > cap) {
    const keep = Math.max(0, cap - 1);
    const removed = ledger.splice(0, ledger.length - keep);
    ledger.unshift(rollupOf(removed));
  }
}

export function goldOf(player = {}) {
  const n = Math.floor(Number(player.gold) || 0);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function ledgerOf(player = {}) {
  if (!Array.isArray(player.goldLedger)) player.goldLedger = [];
  return player.goldLedger;
}

export function findLedgerByRef(player = {}, ref) {
  if (ref == null) return null;
  return ledgerOf(player).find(e => e && e.ref === String(ref)) || null;
}

/**
 * 记一笔金币变动（正=收入，负=支出）。
 * ref 相同则幂等：返回已有记录，不重复加减。
 * @returns {null | {id, at, delta, balance, reason, ref}}
 */
export function recordGold(player, delta, { reason = '', ref = null, meta = null, at = Date.now() } = {}) {
  if (!player || typeof player !== 'object') return null;
  const amount = Math.trunc(Number(delta) || 0);
  if (!amount) return null;
  if (ref != null) {
    const existing = findLedgerByRef(player, ref);
    if (existing) return existing;
  }
  const current = goldOf(player);
  const next = current + amount;
  if (next < 0) return null;
  player.gold = next;
  // 客户端的三币种是本地值（bv.J/K/L），必须靠 `xalter_money1 <delta>` 增量镜像，
  // 否则玩家花掉的/赚到的金币在客户端不会动（bi.java:19506-19525）。
  try { push.moneyDelta(player.id, { gold: amount }); } catch { /* 推送失败不影响账本 */ }
  const entry = {
    id: nextId(), at, delta: amount, balance: next,
    reason: String(reason || ''), ref: ref == null ? null : String(ref), meta,
  };
  const ledger = ledgerOf(player);
  ledger.push(entry);
  trimLedger(ledger);

  // 每日收支 + 大额/超限风控标记（不阻断，先留痕）。
  const daily = dailyOf(player, at);
  if (amount > 0) daily.earned += amount; else daily.spent += -amount;
  const cap = dailyLimit();
  if (amount > 0 && cap && daily.earned > cap) {
    pushRisk(player, {
      at, delta: amount, reason, ref: ref == null ? null : String(ref),
      dailyEarned: daily.earned, cap,
    });
  }
  if (Math.abs(amount) >= 50000) {
    pushRisk(player, { at, delta: amount, reason, ref: ref == null ? null : String(ref), big: true });
  }
  return entry;
}

/** 对账/风控摘要。 */
export function economySummary(player = {}) {
  const ledger = ledgerOf(player);
  let income = 0;
  let expense = 0;
  for (const e of ledger) {
    if (e?.rollup) {
      income += Number(e.income) || 0;
      expense += Number(e.expense) || 0;
      continue;
    }
    const d = Number(e?.delta) || 0;
    if (d > 0) income += d; else expense += -d;
  }
  return {
    gold: goldOf(player),
    ledgerSize: ledger.length,
    ledgerLimit: ledgerCap(),
    income, expense,
    daily: dailyOf(player),
    dailyLimit: dailyLimit(),
    risk: (player.goldRisk || []).slice(-20),
  };
}

/**
 * 发放金币。
 * - 默认命中每日收入上限时拒绝：{ok:false, reason:'daily_limit'}；
 *   EMPIRE_ECONOMY_ENFORCE=0 时保持旧行为（照发并在 goldRisk 留痕）。
 * - 成功时返回账本记录本身并附带 ok:true（兼容 shop.sell 之类把返回值
 *   直接当 entry 用的旧调用方）。
 * @returns {{ok:boolean, reason?:string, entry?:object, balance:number}}
 */
export function grantGold(player, amount, opts = {}) {
  const n = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!n) return { ok: true, entry: null, balance: goldOf(player) };

  // 相同 ref 的重复发放直接返回已有记录（幂等，不重复占用限额）。
  const ref = opts.ref ?? null;
  if (ref != null) {
    const existing = findLedgerByRef(player, ref);
    if (existing) return { ...existing, ok: true, entry: existing };
  }

  const at = opts.at ?? Date.now();
  const cap = dailyLimit();
  const daily = dailyOf(player, at);
  // force=true 用于回滚/退款，必须绕过每日限额。
  if (cap && daily.earned + n > cap && opts.force !== true) {
    if (enforceDailyLimit()) {
      pushRisk(player, {
        at, delta: n, reason: opts.reason, ref: ref == null ? null : String(ref),
        dailyEarned: daily.earned, cap, rejected: true,
      });
      return {
        ok: false, reason: 'daily_limit', balance: goldOf(player),
        dailyEarned: daily.earned, cap,
      };
    }
    // 非强制模式：继续入账，recordGold 会写 goldRisk（旧行为）。
  }

  const entry = recordGold(player, n, { ...opts, at });
  if (!entry) return { ok: false, reason: 'ledger_failed', balance: goldOf(player) };
  return { ...entry, ok: true, entry };
}

/** @returns {{ok:boolean, entry?:object, reason?:string, balance:number}} */
export function spendGold(player, amount, opts = {}) {
  const n = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!n) return { ok: true, entry: null, balance: goldOf(player) };
  if (goldOf(player) < n) return { ok: false, reason: 'insufficient_gold', balance: goldOf(player) };
  const entry = recordGold(player, -n, opts);
  if (!entry) return { ok: false, reason: 'ledger_failed', balance: goldOf(player) };
  return { ok: true, entry, balance: goldOf(player) };
}

/**
 * 玩家之间转账（拍卖/交易/邮件附件用）。
 * 失败不会改任何一方。
 */
export function transferGold(from, to, amount, opts = {}) {
  const n = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!from || !to || !n) return { ok: false, reason: 'bad_args' };
  if (goldOf(from) < n) return { ok: false, reason: 'insufficient_gold' };
  const outRef = opts.ref ? `${opts.ref}:out` : null;
  const inRef = opts.ref ? `${opts.ref}:in` : null;
  const out = spendGold(from, n, { reason: opts.reason || 'transfer_out', ref: outRef });
  if (!out.ok) return out;
  const inn = grantGold(to, n, { reason: opts.reason || 'transfer_in', ref: inRef });
  if (!inn || inn.ok === false) {
    // 理论上不会发生；回滚支出（force 绕过每日限额，保证钱能退回）
    grantGold(from, n, {
      reason: 'transfer_refund', force: true,
      ref: opts.ref ? `${opts.ref}:refund` : null,
    });
    return { ok: false, reason: inn?.reason === 'daily_limit' ? 'daily_limit' : 'grant_failed' };
  }
  return { ok: true, out: out.entry, in: inn.entry, balance: goldOf(from) };
}

/**
 * 来源/去向汇总（GM 看板用）：按 reason 聚合窗口内的收入与支出。
 * @param {object} player
 * @param {number} days 回溯天数；<=0 表示全部历史
 */
export function goldSources(player = {}, days = 7) {
  const span = Math.max(0, Math.trunc(Number(days) || 0));
  const since = span > 0 ? Date.now() - span * 86_400_000 : null;
  const byReason = new Map();
  let entries = 0;
  let totalIn = 0;
  let totalOut = 0;

  const bucket = reason => {
    const key = String(reason ?? '');
    if (!byReason.has(key)) byReason.set(key, { reason: key, in: 0, out: 0, count: 0 });
    return byReason.get(key);
  };

  for (const e of ledgerOf(player)) {
    if (!e) continue;
    if (since != null && Number(e.at) < since) continue;
    entries += 1;
    if (e.rollup) {
      const inAmt = Number(e.income) || 0;
      const outAmt = Number(e.expense) || 0;
      totalIn += inAmt;
      totalOut += outAmt;
      const r = bucket(e.reason || 'ledger_rollup');
      r.in += inAmt;
      r.out += outAmt;
      r.count += Number(e.count) || 0;
      continue;
    }
    const d = Number(e.delta) || 0;
    const r = bucket(e.reason);
    if (d > 0) { r.in += d; totalIn += d; } else { r.out += -d; totalOut += -d; }
    r.count += 1;
  }

  const all = [...byReason.values()];
  const sources = all
    .filter(r => r.in > 0)
    .map(r => ({ reason: r.reason, total: r.in, count: r.count }))
    .sort((a, b) => b.total - a.total);
  const sinks = all
    .filter(r => r.out > 0)
    .map(r => ({ reason: r.reason, total: r.out, count: r.count }))
    .sort((a, b) => b.total - a.total);

  return {
    days: span,
    since,
    entries,
    totalIn,
    totalOut,
    net: totalIn - totalOut,
    sources,
    sinks,
    byReason: Object.fromEntries(all.map(r => [r.reason, { in: r.in, out: r.out, count: r.count }])),
  };
}

export function ledgerTail(player = {}, limit = 50) {
  return ledgerOf(player).slice(-Math.max(0, Math.min(200, Number(limit) || 50)));
}

// ── 三币种（12-13 收尾）──────────────────────────────────────────────
// 客户端模型：`bv` 的 attr 15/16/17 = 金/银/铜（bv.J/K/L，bv.java:1168-1200），
//   本地扣费发生在 type15 分支（ce.java:1280-1299），所以服务端每次变动都要
//   把**增量**推回去（`xalter_money1/2/3 <delta>`，bi.java:19506-19525），
//   否则客户端显示会和服务端账本分叉。
export const MONEY_FIELDS = ['gold', 'silver', 'copper'];

export function moneyOf(player = {}) {
  const pick = v => Math.max(0, Math.trunc(Number(v) || 0));
  return { gold: goldOf(player), silver: pick(player.silver), copper: pick(player.copper) };
}

/**
 * 三币种记账：任一币种不足则**整体失败**（不做部分扣款），成功后推送增量。
 * 金币仍走 recordGold（每日收支/风控/幂等 ref）；银/铜只落值（无独立账本）。
 */
export function recordMoney(player, deltas = {}, opts = {}) {
  if (!player || typeof player !== 'object') return { ok: false, reason: 'bad_args' };
  const cur = moneyOf(player);
  const next = { ...cur };
  for (const c of MONEY_FIELDS) {
    const d = Math.trunc(Number(deltas[c]) || 0);
    if (!d) continue;
    next[c] = cur[c] + d;
    if (next[c] < 0) return { ok: false, reason: `insufficient_${c}`, balance: cur };
  }
  if (deltas.gold) {
    const e = recordGold(player, Math.trunc(Number(deltas.gold) || 0), opts);
    if (!e) return { ok: false, reason: 'ledger_failed', balance: cur };
  }
  if (deltas.silver) player.silver = next.silver;
  if (deltas.copper) player.copper = next.copper;
  try {
    push.moneyDelta(player.id, {
      silver: Math.trunc(Number(deltas.silver) || 0),
      copper: Math.trunc(Number(deltas.copper) || 0),
    });
  } catch { /* 忽略 */ }
  return { ok: true, balance: moneyOf(player) };
}

/**
 * 兑换：xexchangemoney1to2 / 1to3 / 2to3（bi.java:18908-18912，窗口 66/67/68）。
 * ★ 汇率**完全由服务端决定**：客户端只发金额，然后等 `xalter_money*` 增量把结果画出来。
 *   这里取 1 金 = 100 银 = 10000 铜（即 1 银 = 100 铜），三档口径一致。
 */
export const EXCHANGE_RATES = { '1to2': 100, '1to3': 10_000, '2to3': 100 };

export function exchange(player, kind, amount) {
  const key = String(kind);
  const rate = EXCHANGE_RATES[key];
  if (!rate) return { ok: false, reason: 'bad_kind' };
  const n = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!n) return { ok: false, reason: 'bad_amount' };
  const [from, to] = key === '1to2' ? ['gold', 'silver']
    : key === '1to3' ? ['gold', 'copper']
      : ['silver', 'copper'];
  const cur = moneyOf(player);
  if (cur[from] < n) return { ok: false, reason: `insufficient_${from}`, balance: cur };
  const got = n * rate;
  const res = recordMoney(player, { [from]: -n, [to]: got }, {
    reason: `exchange_${key}`, ref: `exchange:${key}:${player.id}:${Date.now()}`,
  });
  return res.ok ? { ...res, kind: key, spent: n, got } : res;
}
