// 服务端 → 老客户端的**定向推送**队列（单进程内存，随 r13 下发）。
//
// 唯一通道是 r13 bit1024 的「聊天泡泡」段：
//   ai.n `case 1024: ai.u(dis)` @ ai.java:5336 → ai.u @ ai.java:4812-4830
//   载荷 `[u8 条数]` + N×`[u8 频道][i32 pid][readUTF 名字][u8 长度][打包文本]`
//   （打包文本 = av.c，见 protocol.packText 的注释）
//
// 这段有两种用途，都已核对到字节码：
//   1) 普通文本 → `new ax(name, pid, text, channel)`（ai.java:4830）显示在聊天窗；
//   2) 文本以 `xalter` / `xreset` / `xfullupdate` / `xenter` / `xnewtopic` 开头
//      → `bi.a(String)`（bi.java:19212）判定为命令，**不显示**，交给
//        `bi.b(String)`（bi.java:19231+）按空格分词执行 —— 这是原服留下的
//        「服务端主动驱动客户端」钩子。
//
// 已确认可执行的命令与前置条件（bi.java:19231-19420）：
//   xalteropenmail <mailId>   要求客户端处于主场景状态 b==10 且 !ai.o()；
//                             随后客户端发 `r=88&df=0&m1=5&m2=<mailId>`
//                             （ai.a(int,int,int) @ ai.java:1648-1652）
//   xalterplayer <pid> <attr> <value> / xalterpet 同构 → bx.a(byte,int)
//   xalter_playername <pid> <name> / xalter_weather <n> / xalternextmap <a> <b>
//   xalter_store_id <id>（要求当前窗口 j==219）/ xalter_guide_missionid <a> <b>
//
// ★ 别再指望它能改数值：bx.a(byte,int) @ bx.java:980-998 只认
//   attr=30 → bx.bn（状态位）、32 → bx.bB（换装外观位图）、113 → bx.bC，
//   其它一律 `return false` 什么都不做。**金币/经验/属性都改不了**，
//   数值纠偏只能靠重新下发对应窗口（r20/r22/r87…）。
//
// ★ xalteropenmail 是一次性的：客户端不在主场景时会直接 return（bi.java:19272），
//   所以我们「消费即丢弃」+ TTL 过期，不重试；重要事件必须同时落邮件，
//   保证离线/战斗中的人事后还能在邮箱里看到。

const CAP_PER_PLAYER = 20;          // 单人在途上限，超出丢最旧
const DRAIN_DEFAULT = 6;            // 一次心跳/地图包最多带几条
const DEDUPE_MS = 15_000;           // 同文本短时间合并，防止刷屏
const TTL_MS = 90_000;              // 过期即丢（客户端可能不在可接收状态）

const queues = new Map();           // pid -> [{kind,name,text,channel,at,key}]

const pidKey = pid => String(pid ?? '0');
// ── 静默作用域（客户端已本地执行的变更不要再回推）────────────────────
// 证据：ce type15 e=6（商店购买）里客户端已经
//   `player.a((byte)15/16/17, -价)` 扣三币 + `bN.a(bu,1)` 本地加物品
//   （ce.java:1446-1471），随后才把 ce 命令上报给服务端。
// 若服务端这时再推 xalter_money* / ce type14，就会双扣、双加一件。
// 所以「客户端发起的本地事务」整体包在静默作用域里，只落服务端账本、不回推。
const mutes = new Map();                    // pid -> 嵌套层数

export function silence(pid) {
  const k = pidKey(pid);
  mutes.set(k, (mutes.get(k) || 0) + 1);
  return k;
}

export function unsilence(pid) {
  const k = pidKey(pid);
  const n = (mutes.get(k) || 0) - 1;
  if (n > 0) mutes.set(k, n); else mutes.delete(k);
  return Math.max(0, n);
}

export function isSilent(pid) {
  return (mutes.get(pidKey(pid)) || 0) > 0;
}

/**
 * 在静默作用域里执行（客户端已本地生效的变更），期间所有回推被丢弃。
 * 即使 fn 抛错也会恢复计数。
 */
export function inSilence(pid, fn) {
  silence(pid);
  try { return fn(); } finally { unsilence(pid); }
}


function ensure(pid) {
  const k = pidKey(pid);
  let q = queues.get(k);
  if (!q) { q = []; queues.set(k, q); }
  return q;
}

function enqueue(pid, msg) {
  if (!pid || pidKey(pid) === '0') return null;
  const q = ensure(pid);
  const now = Date.now();
  const key = `${msg.kind}:${msg.text}`;
  // 去重：窗口期内同样的文本只保留一条（拍卖被反复加价时不会刷屏）
  const dup = q.find(x => x.key === key && now - x.at < DEDUPE_MS);
  if (dup) return dup;
  const row = { ...msg, at: now, key };
  q.push(row);
  if (q.length > CAP_PER_PLAYER) q.splice(0, q.length - CAP_PER_PLAYER);
  return row;
}

/** 可读通知（显示在聊天窗）。 */
export function notify(pid, text, { name = 'SYSTEM', channel = 3 } = {}) {
  const clean = String(text ?? '').trim();
  if (!clean || /^(xalter|xreset|xfullupdate|xenter|xnewtopic)/.test(clean)) return null;
  return enqueue(pid, { kind: 'notice', name, text: clean, channel });
}

/**
 * 控制命令（客户端不显示，直接执行）。
 * 命令文本走的是打包文本段，所以参数里不能含空格以外的分隔假设：
 * bi.b 用空格分词（bi.java:19233 `av.b(str, " ")`）。
 */
export function control(pid, line) {
  const clean = String(line ?? '').trim();
  if (!clean) return null;
  return enqueue(pid, { kind: 'control', name: 'SYS', text: clean, channel: 3 });
}

/** 让客户端弹出一封邮件（→ 客户端会回头请求 r=88&df=0&m1=5&m2=id）。 */
export function openMail(pid, mailId) {
  const id = Number(mailId) || 0;
  if (!id) return null;
  return control(pid, `xalteropenmail ${id}`);
}

/** 广播换装外观（bx.bB 位图）；attr 只接受 30/32/113，见文件头说明。 */
export function setAttr(pid, targetPid, attr, value) {
  const a = Number(attr);
  if (![30, 32, 113].includes(a)) return null;
  return control(pid, `xalterplayer ${Number(targetPid) || 0} ${a} ${Number(value) | 0}`);
}

/**
 * 取走可下发条目（消费即丢弃 + TTL 过期）。
 * 控制在先：窗口/状态切换类命令要趁客户端还在主场景生效。
 */
export function drain(pid, limit = DRAIN_DEFAULT, now = Date.now()) {
  const q = queues.get(pidKey(pid));
  if (!q?.length) return [];
  const alive = q.filter(x => now - x.at <= TTL_MS);
  const order = ['control', 'notice'];
  alive.sort((a, b) => (order.indexOf(a.kind) - order.indexOf(b.kind)) || (a.at - b.at));
  const picked = alive.slice(0, Math.max(0, Number(limit) || 0));
  if (picked.length) {
    const done = new Set(picked);
    const rest = q.filter(x => !done.has(x) && now - x.at <= TTL_MS);
    if (rest.length) queues.set(pidKey(pid), rest); else queues.delete(pidKey(pid));
  }
  return picked;
}

export function pending(pid) {
  return (queues.get(pidKey(pid)) || []).length;
}

export function clear(pid) {
  if (pid == null) return queues.clear();
  return queues.delete(pidKey(pid));
}

export function stats() {
  let rows = 0;
  for (const q of queues.values()) rows += q.length;
  return { players: queues.size, rows, missions: missions.size };
}

// ── ce type12 任务命令队列（与聊天推送分开：它走心跳命令块，不走文本段）──
// 证据：ce.java:1155-1166 `case 12` → `if (e == 82) az.a((byte)m, i)`；
//   12 字节布局见 ce.b(byte[]) `case 12`（ce.java:2206-2212）。
//   mask=2 接任务（客户端自己把 def 放进 aj、置位、ai.E(1)）；mask=8 完成/交付。
const missions = new Map();                 // pid -> [{questId, mask}]
const MISSION_CAP = 16;

/** 让客户端自己完成接取/交付的状态迁移（服务端仍是权威，这只是镜像通知）。 */
export function mission(pid, questId, mask) {
  const id = Number(questId) | 0;
  if (!pid || pidKey(pid) === '0' || !id) return false;
  const q = missions.get(pidKey(pid)) || [];
  q.push({ questId: id, mask: Number(mask) | 0 });
  if (q.length > MISSION_CAP) q.splice(0, q.length - MISSION_CAP);
  missions.set(pidKey(pid), q);
  return true;
}

/** 取走待下发的任务命令（一次性；心跳命令块里下发）。 */
export function drainMissions(pid) {
  const q = missions.get(pidKey(pid));
  if (!q?.length) return [];
  missions.delete(pidKey(pid));
  return q;
}

export function clearMissions(pid) {
  if (pid == null) return missions.clear();
  return missions.delete(pidKey(pid));
}

// ── 任务进度增量（ce type12 / e=99）───────────────────────────────
// 证据：ai.java:785-838 —— 客户端按「目标 id」匹配已接任务并 `az2.s += 增量`（上限 99），
//   同时刷新 "x任务名 目标文本(当前/需求)"。命令名无，是纯命令码。
const progress = new Map();                 // pid -> Map(targetId -> delta)
const PROGRESS_CAP = 16;

export function questProgress(pid, targetId, delta) {
  if (isSilent(pid)) return false;
  const k = pidKey(pid);
  const id = Number(targetId) | 0;
  const d = Math.trunc(Number(delta) || 0);
  if (!k || k === '0' || !id || !d) return false;
  const m = progress.get(k) || new Map();
  m.set(id, (m.get(id) || 0) + d);
  if (m.size > PROGRESS_CAP) {
    const first = m.keys().next().value;
    if (first != null) m.delete(first);
  }
  progress.set(k, m);
  return true;
}

/** 取走待下发的进度增量（一次性；同一目标多次命中已合并）。 */
export function drainProgress(pid) {
  const k = pidKey(pid);
  const m = progress.get(k);
  if (!m?.size) return [];
  progress.delete(k);
  return [...m.entries()].map(([targetId, delta]) => ({ targetId, delta }));
}

export function clearProgress(pid) {
  if (pid == null) return progress.clear();
  return progress.delete(pidKey(pid));
}
// ── 背包新增（ce type14 / e=1）──────────────────────────────────
// 证据：ce.java:1484-1560 子命令 1/12 的 `f>0 → am.a(itemDef,count)`。
// 与 xalter_bag_change 互补：那条只能扣，这条只能加。
const bagAdds = new Map();                 // pid -> Map(defId -> 累计数量)

export function bagAdd(pid, defId, count) {
  if (isSilent(pid)) return false;
  const k = pidKey(pid);
  const id = Number(defId) | 0;
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  if (!k || k === '0' || !id || !n) return false;
  const m = bagAdds.get(k) || new Map();
  m.set(id, (m.get(id) || 0) + n);
  // 单人单周期最多 24 种物品，超出丢最旧（避免一次发几十件把心跳撑大）
  if (m.size > 24) { const first = m.keys().next().value; if (first != null) m.delete(first); }
  bagAdds.set(k, m);
  return true;
}

export function drainBagAdds(pid) {
  const k = pidKey(pid);
  const m = bagAdds.get(k);
  if (!m?.size) return [];
  bagAdds.delete(k);
  return [...m.entries()].map(([defId, count]) => ({ defId, count }));
}

export function clearBagAdds(pid) {
  if (pid == null) return bagAdds.clear();
  return bagAdds.delete(pidKey(pid));
}

// ── 背包槽增量（xalter_bag_change）────────────────────────────────
// 证据：bi.java:19526-19530 `xalter_bag_change <defId> <delta>` →
//   `if (delta < 0) ai.g.bN.a(defId, -delta)` → `am.a(int defId, int count)` @ am.java:262-287：
//   按 **defId** 从槽 20 起逐槽扣减，扣完再把该 defId 的收集任务进度回退（`ai.a(bx, defId, -count)`）。
//   ★ 只接受负增量（客户端条件写死 `delta < 0`），所以只能用来镜像「回收/消耗」。
const bag = new Map();                     // pid -> Map(defId -> 负增量累计)

export function bagDelta(pid, defId, delta) {
  if (isSilent(pid)) return false;
  const k = pidKey(pid);
  const id = Number(defId) | 0;
  const d = Math.trunc(Number(delta) || 0);
  if (!k || k === '0' || !id || d >= 0) return false;   // 只做负增量
  const m = bag.get(k) || new Map();
  m.set(id, (m.get(id) || 0) + d);
  bag.set(k, m);
  return true;
}

/** 取走待下发的背包增量命令（一次性，按 defId 合并成 control 文本）。 */
export function drainBag(pid) {
  const k = pidKey(pid);
  const m = bag.get(k);
  if (!m?.size) return [];
  bag.delete(k);
  return [...m.entries()].map(([defId, delta]) => ({
    kind: 'control', name: 'SYS', channel: 3, at: Date.now(),
    text: `xalter_bag_change ${defId} ${delta}`,
  }));
}

export function clearBag(pid) {
  if (pid == null) return bag.clear();
  return bag.delete(pidKey(pid));
}

// ── 三币种增量（xalter_money1/2/3）──────────────────────────────────
// 证据：bi.java:19506-19525 `xalter_money1/2/3 <delta>` → `ai.g.a((byte)15/16/17, n)`
//   → `bv.J/K/L`（bv.java:1168-1200，**增量**语义，带 (byte) 截断与回绕保护）。
//   命令名来自字符串表 349/350/351（analysis/i18n-zh.json）。
// 同一心跳周期内的多次增减合并成一条，避免「打 3 只怪弹 3 条」。
const money = new Map();                    // pid -> { gold, silver, copper }
const MONEY_ATTR = { gold: 1, silver: 2, copper: 3 };

export function moneyDelta(pid, deltas = {}) {
  if (isSilent(pid)) return false;
  const k = pidKey(pid);
  if (!k || k === '0') return false;
  const cur = money.get(k) || { gold: 0, silver: 0, copper: 0 };
  let touched = false;
  for (const c of Object.keys(MONEY_ATTR)) {
    const d = Math.trunc(Number(deltas[c]) || 0);
    if (!d) continue;
    cur[c] += d;
    touched = true;
  }
  if (!touched) return false;
  money.set(k, cur);
  return true;
}

/** 取走待下发的货币增量命令（一次性）。 */
export function drainMoney(pid) {
  const k = pidKey(pid);
  const m = money.get(k);
  if (!m) return [];
  money.delete(k);
  const out = [];
  for (const c of Object.keys(MONEY_ATTR)) {
    if (!m[c]) continue;
    out.push({ kind: 'control', name: 'SYS', channel: 3, at: Date.now(), text: `xalter_money${MONEY_ATTR[c]} ${m[c]}` });
  }
  return out;
}

export function clearMoney(pid) {
  if (pid == null) return money.clear();
  return money.delete(pidKey(pid));
}
