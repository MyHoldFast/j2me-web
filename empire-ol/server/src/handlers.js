// 协议 handler 实现。每个 handler 的证据写在注释里，指向 decompiled/*.java 行号。
// 原则：只返回源码证据支持的字节结构，不猜字段值。
import { loginResponse, stringTableResponse, ok, i16, utf, u8, i32, playerEntity, pListResponse, loginFullResponse, npcEntity, heartbeatResponse, coScene, resourceSegment, propSegment, bxListResponse, bxNameListResponse, inventorySegment, taskListResponse, beListResponse, battleReportResponse, list23Response, list24Response, mailListResponse, mailDetailResponse, petFusionResponse, bvListResponse, simplePlayerListResponse, searchListResponse, playerDetailListResponse, nationMemberResponse, confirmResponse, equipmentListResponse, profileResponse, warehouseResponse, rankRowsResponse, combatCommandResponse, itemOpResponse, shopListResponse, shopFarmResponse, nationTextResponse, nationBuildingResponse, nationInfoResponse, attributeListResponse, textMessageResponse, moveAckResponse, merchantListResponse, petDetailResponse, skillDetailResponse, itemDetailResponse, commandResultResponse, auctionListResponse, gemListResponse, shopEnterResponse, shopLeaveResponse, mapUpdateResponse, itemUseResponse, skillOpResponse, rankPairListResponse, arenaInfoResponse, arenaDetailResponse, rankListResponse, battleActionResponse, zoneLoginResponse, removePlayerResponse, captchaResponse, skillInfoResponse, sessionCheckResponse, battleStartResponse, versionCheckResponse, accountOpResponse, mapSwitchResponse, marriageBriefResponse, marriageInfoResponse, marriageListResponse, cfListResponse, battleEndResponse, baSegment, monsterGroupsSegment, monsterDefsSegment, battleBvEntity, mapTickBattleResponse, mapTickEmptyResponse, heartbeatBattleResponse, packText, packFaceCoords, questFlagSegment, questListSegment, missionSegment, ceMissionCommand, ceMissionProgress, ceBagAdd, ceHandshakeCommand, cePositionCommand, heartbeatCommands, ceTeamInviteCommand, ceNationInviteCommand } from './protocol.js';
import gameStrings from './game-strings.json' with { type: 'json' };
import { branding, applyBrandText } from './branding.js';
import { AccountStore } from './accounts.js';
import { battles } from './battle.js';
import { sessions } from './sessions.js';
import { world } from './world.js';
import { decodeCommandQueue, decodeBattleOrders, primaryOrderFor } from './commands.js';
import { decodeClientText } from './codec.js';
import { positions } from './positions.js';
import { maxHpOf, maxMpOf, derivedStatsOf, attributeRowsOf } from './stats.js';
import * as items from './items.js';
import { applyExp, expToNext } from './level.js';
import { rollLoot } from './loot.js';
import { unsealBytes } from './tea.js';
import { battleSeed } from './rng.js';
import { replayBattle, verifySettlement, verifyBattleClaim } from './clientReplay.js';
import { fighterOf } from './stats.js';
import * as skills from './skills.js';
import { battlePermits, battlePermitMode } from './battlePermit.js';
import { pvpPending } from './pvpPending.js';
import { sessionBindings } from './sessionBinding.js';
import { sessionTokens } from './sessionTokens.js';
import { errorResponse } from './protocol.js';
import * as shop from './shop.js';
import * as team from './team.js';
import * as farm from './farm.js';
import { SPA_ITEMS, homeOf } from './home.js';
import * as quests from './quests.js';
import * as mailbox from './mail.js';
import * as social from './social.js';
import * as pets from './pets.js';
import * as arena from './arena.js';
import * as wedding from './wedding.js';
import * as auction from './auction.js';
import * as gems from './gems.js';
import * as activities from './activities.js';
import * as rankings from './rankings.js';
import * as xcommands from './xcommands.js';
import * as chat from './chat.js';
import * as push from './push.js';
import { grantGold, goldOf, moneyOf } from './economy.js';
import { consumeResetCode } from './recovery.js';

export const accounts = new AccountStore();

/**
 * 玩家当前的战斗随机种子（= 客户端里的 ai.aF）。
 * 客户端 `new cr(ai.aF, units)` 用它初始化战斗 RNG（bi.java:10409），
 * 并且结算时把同一个值回传成 `seed=`。所以服务端必须：
 *   1. 每次 r13 下发**同一个值**（否则客户端缓存的 aF 与我们记的对不上）
 *   2. 每场战斗结算后**轮换**（不然每场战斗的随机序列完全一样）
 */
export function seedOfPlayer(acc, pid) {
  if (!acc) return 0;
  if (Number.isFinite(Number(acc.battleSeed))) return Number(acc.battleSeed);
  const seed = battleSeed();
  accounts.updatePlayer(acc.id ?? pid, { battleSeed: seed });
  return seed;
}

/**
 * 手动签发一张 PvE 战斗凭证（测试 / 服务端驱动战斗 / 调试用）。
 * 正常游戏流程由 noteBattleHandshake() 在 ce type50 时自动签发。
 */
export function issueBattlePermit(pid, { mapId = 1, groupId = null, seed = null } = {}) {
  const acc = accounts.findPlayer(pid);
  return battlePermits.issue({
    pid,
    mapId,
    groupId,
    seed: seed == null ? seedOfPlayer(acc, pid) : Number(seed),
  });
}

// 客户端登录串里的 &s=<bZ>（r=33 战斗日志 TEA 密钥的一半）。
// 会话级数据，不落库：uid → s。
const clientSecrets = new Map();

// 完整字符串表：从 JAR 的 /t4 /t5 资源提取（tools/extract-strings.mjs）
// 注意：av.d(n) 的 UI 文本来自本地 t4/t5（bs.a/bs.b，bi.java:6177），
// 而 r=25/26 响应填的是 ai.bs/ai.br（u8 索引，最多 256 条），是另一张表。
// 这里下发 t4 的前 256 条作为 bs[]/br[] 的初始值。
// 原版 t4/t5 里残留的厂商/商标文案（lakoo、Empire、©2009）在出口处统一替换，
// 规则集中在 branding/branding.json → legacy.replacements。
const STRINGS = gameStrings
  .filter(([i]) => i < 256)
  .map(([i, text]) => [i, applyBrandText(text)]);

// 字符串表响应（r=56 → ai.z()，证据 bi.b() case 56 @ bi.java:8376，
// 解析 ai.e(byte[]) @ ai.java:4129）
export function handleStringTable() {
  // ★ r=56 是 "Top" 菜单的**分类表**，不是 UI 字符串表（见 rankings.js 头部证据）。
  //   客户端把 (code,name) 做成窗口 29 的菜单，点一项才发 r=55。
  return stringTableResponse(rankings.categoryEntries(), 56);
}

// 用户名密码登录（r=60，证据 ai.v() @ ai.java:1661）
// 响应走 bi.b() case 60 → ai.f(byte[])（详细字段待还原）
// 先给最小成功包：type=r, status=1
export function handleLogin(params, ctx = {}) {
  let un = params.un || '';
  let pwd = params.pwd || '';
  // 空账号/空密码不再自动登录固定账号（公开部署时等于一个已知口令的后门）。
  // 仅当显式设置 EMPIRE_ALLOW_TEST_LOGIN=1 时保留自动化联调行为。
  if (!String(un).trim() && !pwd && process.env.EMPIRE_ALLOW_TEST_LOGIN === '1') {
    un = 'test1234'; pwd = 'test1234';
  }
  const type = Number(params.r || 60);

  // 真校验：首次登录即注册，已存在则必须密码正确
  const acc = accounts.findOrCreate(un, pwd);
  // 客户端登录串里带 &s=<bZ>（ai.java:1674），它是 r=33 战斗日志 TEA 密钥的一半
  // （key = "0" + seed + bZ）。这里记下来，结算时才能解 p。
  if (acc.ok && params.s != null && String(params.s).length) {
    clientSecrets.set(String(acc.uid ?? un), String(params.s));
  }
  // pid → 登录会话的绑定证据：同一 IP 的后续 r=62/r=65 请求据此补绑。
  if (acc.ok) sessionBindings.noteLogin({ uid: acc.uid, key: acc.key, ip: ctx.ip });
  if (!acc.ok) {
    // status<0 时 ai.f() 只读 UTF 错误消息就返回，客户端会弹框
    const code = acc.code ?? -1;
    return Buffer.concat([u8(type), i16(code), utf(acc.error || '登录失败')]);
  }

  if (type === 60 || type === 66 || type === 67) {
    // 线路地址按请求 Host 生成，带 http://、以 /m/h? 结尾
    // （bi.b() case 60 直接赋给 bi.a，后续拼 r=NN&... 发请求）
    // ★ 分发器 case 60/66/67 都走 ai.f(byte[]) @4206，结构相同，仅响应头不同。
    const host = ctx.host || process.env.EMPIRE_SERVER_HOST_ADDR
      || `${process.env.EMPIRE_SERVER_HOST || '127.0.0.1'}:${process.env.EMPIRE_SERVER_PORT || 18790}`;
    const players = accounts.playersOf(acc.uid);
    return loginFullResponse({
      head: type,
      uid: acc.uid,
      key: acc.key,
      zoneAddr: `http://${host}/m/h?`,
      // 段1 是 bx 实体列表（角色），有角色时带上
      // bx 段末尾 3 字节（ai.d(dis) @ ai.java:2952）：by2→i()(种族) by3→bw(性别) by4→bf(职业)
      // ai.d(dis) @ ai.java:2856 每角色字段：
      //   bk(i32) bl(UTF) bz(i32) bA(i32) by(i32) 位域(u8) bw(等级,u8) bf(u8)
      bxList: players.map(p => ({
        id: Number(p.id), name: p.name,
        race: p.race ?? 0, gender: p.gender ?? 0, klass: p.klass ?? 0,
        // ★ face（造型变体）必须和进图后 bit8 用同一份：选人页只看 r60 的 bx，
        //   之前漏传 → 选人页是默认造型、进游戏变成另一套（12-10 实机反馈）。
        face: p.face ?? 0,
        level: p.level ?? 1,          // ★ bw：选人页 "Lv"+bw / 等级:k 读它
        bz: items.applyPartCode(p.bz, items.partCodeOf(p)), bA: p.bA ?? 0, by: p.by ?? 0, bf: p.bf ?? 0,
        // ★ bB：客户端性能/显示位。0 会被 bx.a(dis) 改成默认 4524361，
        //   其中 bit0x40 置位时 v.java:438/465 不画 NPC/怪物名字。
        //   这里显式去掉 0x40 → 名字正常显示。
        bB: (Number(p.bB) || 4524361) & ~0x40,
      })),
    });
  }
  return ok(Buffer.alloc(0), 1, type);
}

// 国家身份推送（客户端唯一的国家状态来源）
//
// 证据：bi.java:19475-19505 只认这三条服务端命令：
//   xalter_countryid <id>    → ai.g.bG（bi.java:19481 bv.bG = n）
//   xalter_countryrank <n>   → ai.g.bI（bi.java:19493 bv.bI = (byte)n）
//   xalter_countryname <名>  → ai.g.bH（bi.java:19499 bv.bH = 名）
// 没有国家时用 `xreset_country`（bi.java:19497 把 bG/bI/bH 清零）。
// ★ 必须带一个参数：bi.b(String) 第一行 `if (arr.length < 2) return;`
//   （bi.java:19239），单 token 的命令会被客户端整条丢弃。
// 未推送时客户端 bG=0 → 国家管理/建筑窗直接弹「你没有国家！」（12-13 实机）。
// 官阶字节：4=国王、3=将军/官员、1=国民（bi.java:18377 只有 3/4 能拆建筑）。
export function pushNationInfo(player) {
  if (!player?.id) return false;
  const pid = String(player.id);
  const n = social.nationOf(player);
  if (!n) return push.control(pid, 'xreset_country 0') != null;
  const rank = social.nationRank(player) || 'member';
  const rankByte = social.nationRankCode(player) || (rank === 'leader' ? 4 : 1);
  // 客户端按空格分词，国家名里不能带空格。
  const name = String(n.name || '').replace(/\s+/g, '') || `国家${n.id}`;
  // 客户端 bv.bG 是 int；协议统一用国家的数字 id（liveops 内部仍是 n_xxx）。
  const numId = social.nationNumId(n);
  push.control(pid, `xalter_countryid ${numId}`);
  push.control(pid, `xalter_countryname ${name}`);
  push.control(pid, `xalter_countryrank ${rankByte}`);
  return true;
}

// 主登录（r=65，证据 ai.w() @ ai.java:1679；响应解析 ai.j(byte[]) @ ai.java:4395）
//
// ai.j 的三种返回：
//   status < 0  → return 8  （ak=true，显示错误）
//   status == 0 → return 11 （★ 状态机 n3=11 → bi.g(); return 11 → 状态 11）
//   status > 0  → return 0  （bi.k(2) 里 `if (n3 != 10) break;` → 状态不变 → 每帧重发）
//
// 状态 11 的 bi.h(1) 会构造 r=13 地图请求并进入游戏。
// 所以这里必须返回 status=0；返回 >0 会让客户端卡在状态 19 反复重发。
export function handleMainLogin(params, ctx = {}) {
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  // ★ 新的一次登录 = 新客户端场景：必须清掉「已下发过 bit13」标记，
  //   否则重登后 r13 只回增量段（bit1/bit8 共 ~198 字节），客户端拿不到
  //   co/ba/地面贴图 → 进去是空白地图（12-10 实机反馈）。
  baSyncedMap.delete(pid);
  posSynced.delete(pid);
  // 农场静态段同理：新客户端没有场景缓存，重登后首个农场 r13 必须重发
  // co+ba+bit25，否则只看到旧场景/没有建筑。
  farmSceneSent.delete(pid);
  farmStateSent.delete(pid);
  const mapId = Number.parseInt(params.map ?? '1', 10) || 1;
  if (acc) {
    // pid → 登录会话绑定。r=65 只带 pid：优先认请求里的 key，
    // 否则用「同 IP 最近一次 r=60 登录」补绑（路由守卫已经做过一次，见 middleware）。
    const acct = accounts.findAccountByUid(acc.uid);
    const viaKey = params.key != null && acct && String(params.key) === String(acct.key);
    const login = sessionBindings.recentLogin(ctx.ip);
    const viaIp = login && String(login.uid) === String(acc.uid);
    if (viaKey || viaIp) {
      sessionBindings.bind({
        pid, uid: acc.uid, key: acct?.key ?? login?.key ?? '', ip: ctx.ip ?? null,
      });
    }
    // 登录时初始化物品模型（首次从新角色模板迁移，并发初始药品）
    playerFor(pid, world.getMap(mapId));
    ensurePlayerData(pid, world.getMap(mapId));
    // ★ 三币种：客户端 bv.J/K/L 是本地值、从 0 起，登录时把服务端权威余额
    //   当增量推一遍（xalter_money1/2/3 → bv.a(15/16/17)，bi.java:19506-19525），
    //   之后只推「变动量」，避免每帧重复下发。
    try { push.moneyDelta(pid, moneyOf(acc)); } catch { /* 推送失败不阻塞登录 */ }
    // 配偶 id/名字（xalter_coupleid/name → bv.aG/aH）；没有婚姻时客户端保持空白。
    try { wedding.pushCouple(pid); wedding.pushProposals(pid); } catch { /* 推送失败不阻塞登录 */ }
    // 国家 id/名字/官阶（xalter_countryid/countryname/countryrank → bv.bG/bH/bI）；
    // 登录不下发时客户端国家窗会一直认为「你没有国家」。
    try { pushNationInfo(acc); } catch { /* 推送失败不阻塞登录 */ }
    // ★ 每次登录都重置到地图固定出生点 entry：
    //   - 首次登录不能继承 map.spawn（最后一个移动者的位置）；
    //   - 重登时客户端会按 r13 头部的 J/K/L 落位，服务端若保留旧位置会与
    //     客户端画面错开（后续移动/碰撞判定全部偏移）。
    {
      const m = world.getMap(mapId);
      const sp = m?.entry || m?.spawn || { x: 48, y: 48, dir: 0 };
      const pos = { x: sp.x ?? 48, y: sp.y ?? 48, dir: sp.dir ?? 0 };
      playerPos.set(pid, pos);
      positions.set(pid, pos);
      lastMoveT.delete(pid);
      // ★ 会话里的格坐标也要一起重置。客户端画“自己”用的不是 r13 头部的 J/K/L，
      //   而是 bit8(bx1) 里的自实体 bp/bq；旧代码在会话没有 x/y 时回落到
      //   map.spawn（最后一个移动者的位置）→ 客户端人物出现在别人最后站的地方，
      //   而服务端碰撞判定从 entry 起算 → 画面上撞到怪、服务端算不到（本次根因）。
      sessions.touch(pid, {
        name: acc.name, level: acc.level ?? 1,
        mapId,
        x: Math.floor(pos.x / TILE_PX),
        y: Math.floor(pos.y / TILE_PX),
      });
    }
  }
  return ok(Buffer.alloc(0), 0, 65);
}

// p 列表（r=25/26，证据 ai.q(byte[],Vector) @ ai.java:3869）
// 空列表即可：客户端 this.b(vector) 拿到空 vector 不会崩
export function handlePList(params) {
  // r=25 玩家搜索（ai.q @3869）/ r=26 玩家详情列表（ai.c @3919）
  const m = world.getMap(1);
  if (params.r === '26') return playerDetailListResponse(m?.playerDetails || [], m?.playerDetailTail ?? 0);
  return searchListResponse(m?.playerSearch || []);
}

// 通用响应类型映射（证据 bi.b(byte[]) @ bi.java:6811 的 case 列表）
// 绝大多数命令：响应头 type == 请求 r 号
// 例外：r60/r66(登录) → 响应 28；r25→25；r56→56
// 通用空成功响应：type = r 号
export function handleGeneric(params) {
  const r = Number.parseInt(params.r ?? '0', 10);
  return ok(Buffer.alloc(0), 0, r);
}

// 心跳（r=12，解析 ai.k(byte[]) @ ai.java:4432）
// [u8 12][i32 tick][i16 实体count][i16 命令字节数][bytes][u8 扩展count]
//
// ★ 实机发现：客户端把移动队列放在心跳的 `d` 参数里（ai.Q() @5966），
//   而不是 r=15。这里同样解码并应用，服务端坐标才能跟手。
// 地图怪物 = 原版 bit13 ba 物件（bj=1），不是服务端实体。
// 客户端证据链：
//   - ba.a(dis,1) @ ba.java:137 解析 bj/b/bz/bp/bq/w/x/y 等字段
//   - bp.a(ba) @ bp.java:822：bj==1 时只看 p[0]，生成 bp 节点 31（战斗节点）
//   - bp.b() @ bp.java:285：节点 31 → ai.C(p[0])，返回 0 → bi.c=27（本地战斗）
//   - 玩家移动落点命中 ba：bi.java:4742 `bp.a = ai.a(ba, 方向)` 自动开菜单
//   - 怪物自己走到玩家身边：ba.f() @ ba.java:291（曼哈顿 ≤1、双方都在格点）
// 结论：碰撞检测和战斗都在客户端；服务端只负责摆一个“带战斗选项的 ba”。
export function mobToBaObject(mob = {}, groupId = 1) {
  const gid = Number(mob.groupId ?? groupId ?? 1) || 1;
  const range = Math.max(0, Math.min(9, Number(mob.range ?? 1) || 0));
  return {
    id: Number(mob.id ?? 1001) || 1001,
    name: mob.name ?? 'Monster',
    kind: 1,                       // ★ bj=1：bp.a(ba) 走 p[0] → 战斗节点 31
    x: mob.x ?? 0,
    y: mob.y ?? 0,
    dir: mob.dir ?? 0,
    type: 0,
    sprite: mob.sprite ?? 212,
    b: 3,                          // ★ 3 = 可交互（移动落点/自动贴近都靠它）
    J: mob.J !== false,
    F: mob.F !== false,
    B: false,
    w: mob.w ?? 1,                 // ★ 1 = 每 2~5 秒在 home±range 内本地游走
    x2: range,                     // → ba.x（游走 ±x）
    y2: range,                     // → ba.y（游走 ±y）
    d: mob.dialog ?? '',
    e: '',
    f: '',
    g: mob.sceneName ?? '',
    // ★ p[0] = 怪物组 id：bp.a(bp3, p[0]) → 节点 31 → ai.C(组 id)
    options: [{ id: gid, name: '', q: 0, r: 0 }],
    actions: [],
    extra: [],
  };
}


// ── 每玩家权威坐标（像素）──
// 旧实现把移动直接写进 map.spawn（全局单点），两个客户端同时在线时会互相覆盖，
// 战斗碰撞判定用的是“最后一个移动的人”的位置 → 玩家明明贴到怪也不触发。
// 这里按 pid 各存一份；map.spawn 只作为新登录玩家的默认落点。
// 启动时从 .data/positions.json 恢复（服务端重启后客户端人物不会与服务端错位）。
// 玩家重新登录仍会被 handleMainLogin 覆盖成 entry。
const playerPos = new Map(Object.entries(positions.all()));      // pid -> { x, y, dir }（像素）
const lastMoveT = new Map();      // pid -> 最近一次已应用的移动批次时间戳 t
const baSyncedMap = new Map();    // pid -> 已经下发过 bit13 的地图 id

// 队伍邀请：ce type33（l=自己，m=目标 pid）。目标必须在线且同图，
// 客户端才能在请求列表里用 ai.g(邀请者) 找到名字。战斗握手 type50 不参与。
function teamInviteTargetOf(cmd, map, selfPid) {
  if (!team.isInviteCommand(cmd)) return 0;
  const m = Number(cmd.fields?.m) || 0;
  if (!m || String(m) === String(selfPid)) return 0;
  if (!accounts.findPlayer(m)) return 0;
  // 不求目标会话有 mapId：登录快照/心跳可能还没写会话，但客户端已能看到
  // 邀请者实体（请求列表靠 ai.g(邀请者) 显示名字），先投递即可。
  return m;
}
const arenaRows = new Map();      // pid -> 最近一次 r47 对手列表（按顺序）
const pendingMaps = new Map();
// 已下发过静态段的农场图（pid -> mapId）。场景段(2048)/贴图(524288)/ba(8192)
// 只在**进图第一个 r13**发一次：每包都发会让客户端反复「正在创建地图…」，
// 贴图也永远加载不完（实机踩过）。
const farmSceneSent = new Map();
// 农场建筑段是否已经挂过（pid -> mapId）。bit25 每次都会重建场景 r 对象的 ap，
// 若每个 r13 都发，会立刻把刚加载好的贴图（ap.j）覆盖成 null —— 客户端
// 于是无限重发 fra 请求。只在进图首包发一次完整农场段，后续回 u8(0)；
// aW/aV 在前一次解析里已保留（ai.g: `if (count<=0) return;`）。
const farmStateSent = new Map();    // pid -> r=90 选中的目标地图（下一次 r13 生效）
const chatCursor = new Map();     // pid -> 已下发过的聊天时间戳

/** xenter / 传送门共用：登记目标图，下一次 r13 生效。 */
function enterMapFor(pid, mapId, pos = null) {
  const requested = Number(mapId) || 0;
  const dest = world.getMap(requested);
  if (!dest) return { ok: false, reason: 'unknown_map' };
  const entry = dest.entry || dest.spawn || { x: 48, y: 48, dir: 0 };
  // pos 是像素坐标（type4 的 e/f 是格坐标，调用方已 ×24）
  const px = Number(pos?.x);
  const py = Number(pos?.y);
  // ★ 农场图 id（0x20000000|pid）在 world.getMap 里会回落到 1 号图，
  //   但响应头必须保留农场 id，否则客户端不会进入农场。
  const targetId = (requested & 0x20000000) ? requested : Number(dest.id);
  pendingMaps.set(String(pid), {
    map: targetId,
    x: Number.isFinite(px) && px >= 0 ? px : (Number(entry.x) || 48),
    y: Number.isFinite(py) && py >= 0 ? py : (Number(entry.y) || 48),
  });
  return { ok: true, map: targetId };
}

/** type4 的 (e,f) 是格坐标（bx.bp/bq），进入地图时换成像素落点。 */
function enterMapFromGrid(player, mapId, gx, gy) {
  const has = Number(gx) > 0 || Number(gy) > 0;
  return enterMapFor(player?.id ?? mapId, mapId, has ? { x: Number(gx) * 24, y: Number(gy) * 24 } : null);
}

/** dispatchCommands 的地图依赖（心跳与 r=15 共用）。 */
function activityDeps(map) {
  return {
    resolvePlayer: id => accounts.findPlayer(id),
    persist: p => persistItems(p),
    map,
    // ★ 不能用 world.getMap：它对未知 id 会回落到 maps[0]，导致所有
    //   活动/任务 id 都被当成地图。这里只认真实存在的地图 id。
    isMap: id => world.allMaps().some(x => Number(x.id) === Number(id)),
    enterMap: (p, id, gx, gy) => enterMapFromGrid(p, id, gx, gy),
    // ce type4 m=0x20000000|pid：进入农场（bi.java:19201，e/f=10/10 固定落点）。
    enterFarm: (p, owner) => enterMapFor(p.id, farm.farmMapId(owner), { x: 10 * TILE_PX, y: 10 * TILE_PX }),
  };
}

/** 竞技场配对成功：登记待开局（r=35 会用配对结果覆盖 tid）并排一条私有通知。 */
function queueArenaPush(player, match) {
  const oppPid = String(match?.opponent?.pid ?? '');
  if (!oppPid || oppPid === String(player.id)) return;
  const at = Date.now();
  pvpPending.set(String(player.id), { opponentPid: oppPid, at });
  pvpPending.set(oppPid, { opponentPid: String(player.id), at });
}
function playerPosition(pid, map) {
  const key = String(pid ?? '0');
  const p = playerPos.get(key);
  if (p) return p;
  // ★ 新玩家用固定“出生点” entry，而不是 map.spawn（后者是最后一个移动者的位置，
  //   多客户端/调试请求会把新登录的人扔到别处）。
  const sp = map?.entry || map?.spawn;
  return sp ? { x: sp.x ?? 48, y: sp.y ?? 48, dir: sp.dir ?? 0 } : { x: 48, y: 48, dir: 0 };
}
// 测试隔离用：同时清内存权威坐标与落盘位置，回落到 entry/spawn。
export function resetPlayerPosition(pid) {
  const key = String(pid ?? '0');
  playerPos.delete(key);
  positions.clear(key);
}
// 每角色数据：背包/仓库/装备/技能属于账号，不属于地图。
// 地图上的同名字段只是「新角色初始模板」（来自创作台 playerDefaults）。
//
// 12-10 起：背包/装备不再直接读模板数组，而是由 items 模块的
// bag（{uid,defId,count}）+ worn（槽位→uid）派生——
// 客户端拿到的 bu/bx 行格式不变，但数据源换成了这个角色自己的物品，
// 「用药品、穿装备、卸装备」才会真正生效并持久化。
const PLAYER_DATA_KEYS = ['inventory', 'warehouse', 'equipment', 'skills'];

/**
 * 取角色，并把物品模型准备好（首次访问从地图模板迁移一次）。
 * 返回的 acc 上 bag/worn/inventory/equipment 都是最新派生行。
 */
export function playerFor(pid, map) {
  const acc = accounts.findPlayer(pid);
  if (!acc) return null;
  const before = JSON.stringify([acc.bag || [], acc.worn || {}]);
  items.ensurePlayerItems(acc, {
    inventory: map?.inventory || acc.inventory || [],
    equipment: map?.equipment || acc.equipment || [],
  });
  const after = JSON.stringify([acc.bag || [], acc.worn || {}]);
  items.syncPlayerRows(acc);
  if (before !== after) {
    accounts.updatePlayer(acc.id, {
      bag: acc.bag, worn: acc.worn,
      inventory: acc.inventory, equipment: acc.equipment,
    });
  }
  return acc;
}

/** 物品变更后统一落库（bag/worn + 派生行）。 */
export function persistItems(acc) {
  if (!acc) return acc;
  items.syncPlayerRows(acc);
  accounts.updatePlayer(acc.id, {
    bag: acc.bag, worn: acc.worn,
    inventory: acc.inventory, equipment: acc.equipment,
    hp: acc.hp, mp: acc.mp,
  });
  return acc;
}

export function playerDataFor(pid, map) {
  const acc = playerFor(pid, map);
  const out = {};
  for (const key of PLAYER_DATA_KEYS) {
    out[key] = Array.isArray(acc?.[key]) ? acc[key] : (map?.[key] || []);
  }
  return out;
}


function ensurePlayerData(pid, map) {
  const acc = accounts.findPlayer(pid);
  if (!acc || !map) return;
  const patch = {};
  for (const key of PLAYER_DATA_KEYS) {
    if (!Array.isArray(acc[key])) patch[key] = structuredClone(map[key] || []);
  }
  if (Object.keys(patch).length) accounts.updatePlayer(pid, patch);
}

function recordPosition(pid, mapId, pos) {
  const key = String(pid ?? '0');
  playerPos.set(key, pos);
  positions.set(key, pos);
  sessions.touch(key, {
    mapId,
    x: Math.floor(pos.x / TILE_PX),
    y: Math.floor(pos.y / TILE_PX),
    dir: pos.dir,
  });
}
// ★ ce type 1/2 才是真正的移动指令；type50/70/71 是战斗握手与动作回执。
//   客户端的 r12/r13 心跳 `d` 里除了移动还会夹带 ce type50（战斗进场确认，
//   例如 `0000004532FFFFFFFF00FFFB`），如果把它当成“玩家在走路”就会立刻
//   把刚创建的战斗会话 end 掉 —— 这正是「碰撞怪物后没有进入战斗」的根因。
function isMoveCommand(c) {
  if (c?.type === 1 || c?.type === 2) return Number.isInteger(c?.fields?.e);
  // type 4 = 绝对坐标同步：客户端 ce.b(e,f,pid,m)（ce.java:570，o=4），
  // 客户端执行时直接 `entity.b(e,f)` 把网格坐标设为 (e,f)（ce.java:1137-1147
  // → bx.b(byte,byte) @ bx.java:583：bp=e, bq=f, br=*24）。
  // 真机抓包样本（requests.jsonl）：`0400000013 00002329 03 04 00` → l=19,m=9001,e=3,f=4。
  return c?.type === 4 && Number.isInteger(c?.fields?.e) && Number.isInteger(c?.fields?.f)
    && c.fields.e >= 0 && c.fields.f >= 0;
}
function moveCommandsOf(commands = []) {
  return commands.filter(isMoveCommand);
}
// 应用一批移动指令（从该玩家自己的位置出发）。同一 t 的重试批次只应用一次。
function applyMovesFor(pid, map, commands = [], t = null) {
  commands = moveCommandsOf(commands);
  const key = String(pid ?? '0');
  if (!map || !commands.length) return null;
  if (t != null && String(t) !== '0') {
    if (lastMoveT.get(key) === String(t)) return null;   // 网络重试/重复包
    lastMoveT.set(key, String(t));
  }
  const cur = playerPosition(key, map);
  let x = cur.x, y = cur.y, dir = cur.dir ?? 0, steps = 0;
  // ★ 记录整条路径的格子：一批移动可能直接跨过怪物（一次心跳最多 10 步），
  //   只看终点会“走过头”而错过碰撞。碰撞判定用路径上任意一格。
  const path = [[Math.floor(x / TILE_PX), Math.floor(y / TILE_PX)]];
  let teleported = false;
  for (const c of commands) {
    const d = c?.fields?.e;
    const f = c?.fields?.f;
    if (c?.type === 1 && Number.isInteger(d) && DIR_DELTA[d]) {
      const [dx, dy] = DIR_DELTA[d];
      const nx = x + dx * TILE_PX, ny = y + dy * TILE_PX;
      if (!world.isWalkable(map, Math.floor(nx / TILE_PX), Math.floor(ny / TILE_PX))) break;
      x = nx; y = ny; dir = d; steps++;
      path.push([Math.floor(x / TILE_PX), Math.floor(y / TILE_PX)]);
    } else if (c?.type === 2 && Number.isInteger(d)) {
      dir = d; steps++;
    } else if (c?.type === 4 && Number.isInteger(d) && Number.isInteger(f) && d >= 0 && f >= 0) {
      // 绝对坐标（格）：客户端自己已经把角色摆到 (e,f)，服务端跟随，避免回拉。
      x = d * TILE_PX;
      y = f * TILE_PX;
      teleported = true;
      steps++;
      path.push([d, f]);
    }
  }
  const w = (map.width ?? 16) * TILE_PX;
  const h = (map.height ?? 12) * TILE_PX;
  x = Math.max(0, Math.min(x, w - TILE_PX));
  y = Math.max(0, Math.min(y, h - TILE_PX));
  const pos = { x, y, dir };
  recordPosition(key, map.id ?? 1, pos);
  if (teleported) lastMoveT.delete(key); // 绝对坐标落点后允许同 t 的后续批次
  // 兼容：map.spawn 仍记录“最后一个移动者”的位置，作为新登录玩家的默认落点；
  // 战斗/地图坐标判定已改用 playerPosition(pid)，不会互相拽位。
  map.spawn = pos;
  // 传送点：踩到 portal 格子后，下一次 r13 切到目标地图与目标落点。
  const portal = world.portalAt(map.id ?? 1, x, y);
  if (portal && Number(portal.targetMapId) > 0) {
    pendingMaps.set(key, {
      map: Number(portal.targetMapId),
      x: Number(portal.targetX ?? 48),
      y: Number(portal.targetY ?? 48),
    });
  }
  return { ...pos, steps, path };
}

/**
 * 进场握手时签发 PvE 战斗凭证。
 * 客户端 ai.C(groupId) 会把 `ce type50` 放进命令队列；同一场战斗通常先发
 * i=组id（等 e=2），再发 i=-5（进场确认）。两次都落到同一 pid 上，
 * BattlePermitStore.issue() 会复用未消费的 permit id。
 */
function noteBattleHandshake(pid, mapId, commands = []) {
  const req = [...commands].reverse().find(c => c.type === 50);
  if (!req) return null;
  const owner = String(Number(req.l ?? pid ?? 0) || 0);
  if (!owner || owner === '0') return req;
  const i = Number(req.fields?.i ?? 0);
  if (i > 0) {
    const permit = battlePermits.issue({
      pid: owner, mapId,
      groupId: i,
      seed: seedOfPlayer(accounts.findPlayer(owner), owner),
    });
    console.log('[permit] issue', owner, 'map', mapId, 'group', i, 'seed', permit?.seed, 'i', i);
  } else if (i === -5) {
    // 没有组 id 也先签：组 id 会在 r=33 的 mgid 里补上（verify 时校验）。
    const permit = battlePermits.issue({
      pid: owner, mapId,
      groupId: null,
      seed: seedOfPlayer(accounts.findPlayer(owner), owner),
    });
    console.log('[permit] issue', owner, 'map', mapId, 'group', null, 'seed', permit?.seed, 'i', i);
  }
  return req;
}

/** 待下发的任务命令（ce type12 / e=82 状态机 + e=99 进度增量），一次性消费。 */
function missionChunks(pid) {
  const out = [];
  for (const x of push.drainMissions(pid)) out.push(ceMissionCommand(pid, x.questId, x.mask));
  for (const x of push.drainProgress(pid)) out.push(ceMissionProgress(pid, x.targetId, x.delta));
  // 背包新增（ce type14/e=1）：f 是 i8，按 127 拆条
  for (const x of push.drainBagAdds(pid)) {
    let left = x.count;
    while (left > 0) {
      const step = Math.min(127, left);
      out.push(ceBagAdd(pid, x.defId, step));
      left -= step;
    }
  }
  return out;
}

/** 目标名字（怪物/物品目录），用于任务行里的 q 文本。 */
function targetName(id) {
  const n = Number(id) || 0;
  if (!n) return '';
  const it = items.catalogDef?.(n);
  if (it?.name) return it.name;
  for (const m of world.allMaps?.() || []) {
    const md = (m.monsterDefs || []).find(x => Number(x.id) === n);
    if (md?.name) return md.name;
    const npc = (m.bas || []).find(x => Number(x.id) === n);
    if (npc?.name) return npc.name;
  }
  return '';
}

/**
 * 任务 → 客户端行（az 语义，见 protocol.missionRow 注释）：
 *   p=目标 id、q=目标文本、r=需求数量、s=当前进度。
 */
export function questWireRow(def = {}, st = null) {
  const targetId = Number((def.targetDefIds || [])[0])
    || Number(def.npcId) || Number(def.mapId) || 0;
  const rw = def.reward || {};
  return {
    id: Number(def.id) || 0,
    name: def.name ?? def.title ?? '',
    desc: def.desc ?? def.description ?? '',
    p: targetId,
    q: targetName(targetId),
    r: Math.min(99, Number(def.count) || 0),
    s: Math.min(99, Number(st?.progress) || 0),
    ap: Number(def.chainNextId) || 0,
    // 前置条件（客户端任务条目的门禁，见 protocol.missionRow 注释）：
    // 只从内容里**确实存在**的字段生成，避免造出不存在的限制。
    prereqs: (() => {
      const out = [];
      const lv = Number(def.minLevel ?? def.level ?? 0) || 0;
      if (lv > 1) out.push({ code: 10, op: 0, expected: lv, param: 0 });        // 等级 ≥ lv
      const need = (def.requiresItems || [])[0];
      if (need && Number(need.defId)) {
        out.push({ code: 83, op: 0, expected: Number(need.count) || 1, param: Number(need.defId) });
      }
      const prev = Number(def.requiresQuest ?? def.chainPrevId ?? 0) || 0;
      if (prev) out.push({ code: 87, op: 1, expected: 1, param: prev });        // 前置任务已接
      return out.slice(0, 3);
    })(),
    // 奖励（bp.java:1112-1145）：经验/银币/铜币 + 最多 4 件物品。
    // ★ 金币没有对应字段（客户端任务窗只画这几种），金币仍由服务端 grantGold 发放。
    exp: Number(rw.exp) || 0,
    silver: Number(rw.silver) || 0,
    copper: Number(rw.copper) || 0,
    rep: Number(rw.rep) || 0,
    contrib: Number(rw.contrib) || 0,
    items: (rw.items || []).slice(0, 4).map(it => ({
      id: Number(it.defId) || 0,
      name: targetName(it.defId),
      count: Number(it.count) || 1,
    })),
  };
}

// 登录后前两次心跳给客户端补一条 ce type4 绝对坐标：客户端 bp/bq（格坐标）
// 只在移动命令里更新，登录时若不补，NPC 交互的目标格会算在 (0,0) 附近，
// 靠近 NPC 按确定永远「没有人」。两次后停发，避免和本地移动互相拽。
const posSynced = new Map();

export function handleHeartbeat(params = {}) {
  // ── 竞技场配对：心跳里**不能**推 head=35（12-13 回归调研修正）────────
  // ★ 证据：r=12 的响应解析器是 ai.k(byte[]) @ ai.java:4432，第一行
  //     `int n2 = readByte(); if (n2 != 12) return 255;`（ai.java:4438-4440）
  //     → 任何非 12 的 head 整包被丢弃，上一版「心跳推 head=35 mode=2」是死代码。
  //   开局只能由客户端自己发 `r=35&pid=&tid=<对手 id>&map=&t=&b=[&d=][&msg=]`
  //     （请求构造 ai.b(int,String) @ ai.java:2013-2022；触发点 bi.java:16196
  //      选 NPC/玩家菜单项后立即把 UI 切到状态 35）。
  // 因此这里只做两件事：① 保留 pvpPending（handleBattleStart 会用配对到的对手
  // 覆盖客户端 tid）；② 通过 r13 bit1024 聊天泡泡（ai.n case 1024 → ai.u，
  // ai.java:5336/4812）把对手 id 告诉玩家，让他发出 r=35。
  const hbPid = String(params.pid ?? '');
  const pvpTask = pvpPending.get(hbPid);
  if (pvpTask && Date.now() - pvpTask.at >= 120_000) pvpPending.delete(hbPid);
  else if (pvpTask && !pvpTask.notified) {
    pvpTask.notified = true;
    // 立刻落盘，避免「已提示过」在重启后丢失导致重复泡泡。
    pvpPending.set(hbPid, pvpTask);
    const opponent = accounts.findPlayer(pvpTask.opponentPid);
    if (opponent) {
      push.notify(hbPid, `匹配成功，对手 ${opponent.name ?? '对手'}(#${opponent.id})，请发起挑战`, { name: 'ARENA' });
    }
  }

  // ── 调试用：.data/battle-trigger.json 存在时，在心跳里注入一次 head=35 ──
  // ★ 这是**开发调试开关**，不是原版逻辑：原版 PvE 战斗完全在客户端
  //   （bi.java:4742 落点命中 ba → bp 节点 31 → ai.C → 状态 27），服务端不推送战斗。
  // ai.z(byte[],Vector) @ ai.java:4876 解析；aA=5 时 bi.b case 35 返回状态 28 → 21（战斗场景）。
  // ⚠ 12-13 复核：真客户端在 r=12 响应里只接受 head==12（ai.java:4438），
  //   所以这个开关只能用于字节级校验（verify-response 一类），**不会真的开局**。
  const battlePush = world.consumeBattleStart?.();
  if (battlePush) {
    const pid = Number.parseInt(params.pid ?? '0', 10) || 0;
    const acc = accounts.findPlayer(pid) || {};
    const player = {
      id: Number(acc.id ?? pid ?? 1) || 1,
      bj: 2, name: acc.name ?? 'Player',
      bz: acc.bz ?? 0, bA: acc.bA ?? 0, by: acc.by ?? 0,
      gender: acc.gender ?? 0, race: acc.race ?? 0, klass: acc.klass ?? 0,
      a: 0, level: acc.level ?? 1,
      hp: maxHpOf(acc), maxHp: maxHpOf(acc),
      mp: maxMpOf(acc), maxMp: maxMpOf(acc), ap: 0, j: 0,
    };
    const rows = battlePush.rows?.length ? battlePush.rows : [
      player,
      { id: 9001, bj: 1, name: '荒野狼', bz: 1, bA: 0, by: 0,
        gender: 0, race: 0, klass: 0, a: 1, level: 5,
        hp: 200, maxHp: 200, mp: 0, maxMp: 0, ap: 0, j: 0 },
    ];
    return battleStartResponse({
      status: 1,
      battleId: battlePush.battleId ?? 1,
      mode: 5,                  // aA=5 → 进入战斗场景状态（否则只是结算态 25）
      l: battlePush.l ?? 0,
      seconds: battlePush.seconds ?? 60,
      rows,
    });
  }

  const mapId = Number.parseInt(params.map ?? '1', 10) || 1;
  const map = world.getMap(mapId);
  const pid = Number.parseInt(params.pid ?? '0', 10) || 0;
  // 聊天：ai.a(...) 的 `&msg=`（ai.java:6100-6118）。
  if (map && params.msg) {
    const cp = playerFor(pid, map);
    let msgText = decodeClientText(params.msg);
    // 客户端聊天文本会带 1 个频道前缀字母（实机样本 "txteam accept"，
    // 't'=区域），x 命令判定前必须剥掉，否则命令永远不执行。
    if (/^[a-z]x[a-z0-9_]/i.test(msgText) && !/^x/i.test(msgText)) msgText = msgText.slice(1);
    if (cp) {
      // ★ 客户端窗口命令（xcountrybuild 等）也走 &msg=（bi.e → ai.aP →
      //   ai.java:2019）。实机 r=12：msg=0078... = "xcountrybuild 0 59"。
      //   先按 x 命令执行，未命中才当聊天广播。
      let cmdRes = null;
      const text = String(msgText).trim();
      if (/^x[a-z0-9_]+/i.test(text)) {
        cmdRes = xcommands.dispatchXCommand(cp, text, {
          resolvePlayer: id => accounts.findPlayer(id),
          enterMap: (p, id) => enterMapFor(p.id ?? pid, id),
          onArenaMatch: queueArenaPush,
          players: accounts.state.players || [],
          persistTeam: (p) => accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null }),
        });
        if (!cmdRes?.handled) cmdRes = null;
        else {
          accounts.updatePlayer(cp.id, { nationId: cp.nationId ?? null });
          if (/^x(country|opencountry)/i.test(text)) {
            try { pushNationInfo(cp); } catch { /* ignore */ }
          }
          // 踢人：被踢者也要立刻清客户端国家（xreset_country），否则成员窗还显示旧国家
          if (/^xcountrykick/i.test(text)) {
            const kickedId = String(text.split(/\s+/)[1] || '');
            const kicked = kickedId ? accounts.findPlayer(kickedId) : null;
            if (kicked) {
              accounts.updatePlayer(kicked.id, { nationId: null });
              try { pushNationInfo(kicked); } catch { /* ignore */ }
            }
          }
        }
      }
      if (!cmdRes) handleChatSend(cp, msgText, params.type);
    }
  }
  if (map && params.d) {
    const q = decodeCommandQueue(params.d);
    // 同 handleMove：队列内的共享 pid 必须与请求 pid 一致，否则整包丢弃。
    const queuePid = q.pid == null ? null : String(q.pid);
    const rawPid = params.pid == null ? '' : String(params.pid);
    const pidMismatch = !!(queuePid && rawPid && rawPid !== queuePid);
    const moves = pidMismatch ? [] : moveCommandsOf(q.commands);
    if (moves.length > 0) {
      const moved = applyMovesFor(pid, map, moves, params.t);
      map.lastMove = {
        source: 'r12',
        d: q.raw,
        queue: { valid: q.valid, pid: q.pid, count: q.count, commands: q.commands },
        moved,
        at: Date.now(),
      };
      world.save();
    }
    // ── 原版进场握手（俘获自客户端 ai.C / ce case 50）──
    //   ai.C(组id) @ ai.java:6909：把一条 ce type50 放进 ce.a 队列（r=12 的 d=）。
    //   服务端只负责应答，不负责“发现碰撞”：
    //     i = 组 id (>0) → 回 e=2：客户端执行后返回标志 8 → ai.C(ai.az) → 状态 27
    //     i = -5        → 回 e=0：客户端执行后 w.bn=5（单人 PvE 进场确认）
    //   ce.java:1717 case 50 是唯一执行点；head=15 的 ce.c() 只查 e==8，不执行命令。
    //   ★ 同时签发一次性 battle permit，r=33 结算必须凭它（见 battlePermit.js）。
    //   ★ 队伍邀请是 type37（不是 type50），这里保持真实战斗命令原样。
    const battleCmds = q.commands.filter(c => !teamInviteTargetOf(c, map, pid));
    if (!pidMismatch) noteBattleHandshake(pid, map?.id ?? mapId, battleCmds);

    // ── 队伍：邀请 / 接受 / 离队（12-14）────────────────────────
    // accept 命令的共享 l 是「邀请者」，与请求 pid（被邀请者）不同，
    // 所以队伍命令不受 pidMismatch 限制，但执行者永远用请求 pid。
    const actor = playerFor(pid, map);
    if (actor) {
      for (const c of q.commands) {
        const toPid = teamInviteTargetOf(c, map, pid);
        if (toPid) {
          team.invite(actor, toPid, { players: accounts.state.players || [] });
          continue;
        }
        // 国家邀请：ce type41 l=邀请者（请求方） m=被邀请者（bi.java:16202/16009）
        if (Number(c.type) === 41) {
          const invited = Number(c.fields?.m) || 0;
          if (invited) social.inviteNation(actor, invited);
        }
      }
      const teamRes = team.applyCommands(actor, q.commands, { players: accounts.state.players || [] });
      if (teamRes.changed) {
        for (const p of accounts.state.players || []) {
          if (p && p.teamLeader !== undefined) {
            accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null });
          }
        }
        map.lastTeam = { at: Date.now(), results: teamRes.results };
      }
    }

    // ── 客户端 UI 动作（ce type 4/14/15）────────────────────────
    // 「Enter event map」是 ce type4（e=行.f、f=行.g、m=行.e 目标 id），
    // 不是 type15；背包同步是 type14，学技能/商店是 type15 e=3/6。
    // 执行完立即落库，客户端下次拉 r91/r107/r47/r95 就能看到新状态。
    const actPlayer = pidMismatch ? null : actor;
    if (actPlayer) {
      const actResults = activities.dispatchCommands(actPlayer, q.commands, activityDeps(map));
      if (actResults.length) {
        persistItems(actPlayer);
        accounts.updatePlayer(actPlayer.id, {
          quests: actPlayer.quests, activities: actPlayer.activities,
          mail: actPlayer.mail, gold: goldOf(actPlayer), goldLedger: actPlayer.goldLedger,
          bag: actPlayer.bag, worn: actPlayer.worn,
          inventory: actPlayer.inventory, equipment: actPlayer.equipment,
          level: actPlayer.level, exp: actPlayer.exp, expMax: actPlayer.expMax,
          friends: actPlayer.friends, guildId: actPlayer.guildId ?? null,
          nationId: actPlayer.nationId ?? null,
        });
        map.lastActions = { at: Date.now(), results: actResults };
      }
    }

    const req = [...battleCmds].reverse().find(c => c.type === 50);
    if (req) {
      const i = Number(req.fields?.i ?? 0);
      const owner = Number(req.l ?? pid ?? 1) || 1;
      const m = Number(req.fields?.m ?? 0) | 0;
      const extra = missionChunks(pid);
      const tick = Date.now() & 0x7fffffff;
      if (i > 0) return heartbeatCommands(tick, [ceHandshakeCommand(owner, i, 2, m), ...extra]);
      if (i === -5) return heartbeatCommands(tick, [ceHandshakeCommand(owner, -5, 0, m), ...extra]);
    }
  }
  // 会话位置由 recordPosition 按 pid 维护，这里不再用全局 spawn 覆盖，
  // 否则多客户端会互相“拽位”。

  // ★ 任务状态镜像：ce type12/e=82（客户端 az.a(mask,id)，ce.java:1163）
  //   必须夹在心跳命令块里下发，且 head 仍为 12（ai.k @ ai.java:4438）。
  // ★ 心跳尾部还能带一段聊天/命令块：ai.k(byte[]) 解析完 ce 命令后调用
  //   ai.u(dis)（ai.java:4463），格式就是 r13 bit1024 的聊天段。
  //   这样 push.notify / push.control 不必等换图才下发（原实现只在 r13 发，
  //   r13 一轮地图加载结束后客户端不再请求 → 通知要等下次换图）。
  const base = heartbeatCommands(Date.now() & 0x7fffffff, pendingPushChunks(pid, mapId, map));
  const chatBody = chatSegmentFor(accounts.findPlayer(pid));
  return Buffer.concat([base, chatBody]);
}

/**
 * 心跳补包：队伍邀请（ce37）、国家邀请（ce41）、首次位置同步。
 * ★ 必须对**所有**心跳都执行：客户端常规心跳是 `r=12&...&d=`（空），
 *   原实现把这段放在 `if (map && params.d)` 里，空 d 的心跳永远推不到邀请，
 *   邀请会被挂到下次有移动命令时才发（实测 pid1000 一直收不到 ce41）。
 */
function pendingPushChunks(pid, mapId, map) {
  const chunks = [];
  // 队伍邀请：在 r=12 命令块里下发 ce type37（客户端 ce.b(ce) → ce.d 请求列表）。
  // 只发给与邀请者同图的玩家，客户端才能用 ai.g(邀请者) 找到名字。
  const myMap = Number(mapId) || 0;
  for (const inv of team.pendingFor(pid).slice(0, 3)) {
    // 同一邀请只下发一次：重复下发会让客户端把已打开的请求列表
    // 关掉重建（bi.q()），玩家正在选“接受”时会被打断。
    if (inv.lastSent) continue;
    const fromSess = sessions.get(String(inv.fromPid));
    if (fromSess && fromSess.mapId != null && myMap && Number(fromSess.mapId) !== myMap) continue;
    team.markInviteSent(pid, inv.fromPid);
    chunks.push(ceTeamInviteCommand(inv.fromPid, Number(pid) || 1));
  }
  // 国家邀请：ce type41；客户端收到后立即发 xcountryacceptinvite <邀请者 pid>
  // （bi.java:5401）。只投一次，避免重复接受。
  for (const inv of social.pendingNationInvites(pid).slice(0, 3)) {
    chunks.push(ceNationInviteCommand(inv.inviterPid, Number(pid) || 1));
  }
  const synced = Number(posSynced.get(pid) || 0);
  if (synced < 1 && Number(mapId) > 0 && accounts.findPlayer(pid)) {
    const p = playerPosition(pid, map) || map?.entry || map?.spawn;
    if (p) {
      chunks.push(cePositionCommand(Number(pid) || 1, Math.floor((Number(p.x) || 0) / 24), Math.floor((Number(p.y) || 0) / 24)));
      posSynced.set(pid, synced + 1);
    }
  }
  return [...chunks, ...missionChunks(pid)];
}

// 地图数据（r=13，响应类型 13，解析 ai.n(byte[]) @ ai.java:5068）
// 结构：[u8 13][i32 x][i32 mapId][i32 bi][i32 bk][i32 n4][i32 n5][i32 n6][i32 flags]
//       [flags 各 bit 对应的实体数据]
// flags=2 玩家自身 + 8 NPC 列表（ai.n(byte[]) @ ai.java:5068）
// 地图数据（r=13）—— 按请求段位图 b 动态生成响应（MANIFEST §15 完整段表）
//
// ★ 核心：ai.z(bn) @ ai.java:6178 遍历递进表 bA=[256,0x100000,0x6008600,262144,524288]，
//   若响应 flags 含某阶段就发下一阶段请求。若我们永远回全量 flags，客户端
//   每次都走完整循环 → 每秒重发 r=13 上千次 → 地图反复重绘 → 闪烁。
//   解决：**只回请求的段**，flags = 请求位（收敛）。
//
// ai.n 按 bit 升序解析段（@ ai.java:5068），段载荷必须严格按 bit 顺序写入。
// 段载荷定义见 PROTOCOL.md / MANIFEST §15。
const MAP_SEGMENTS = [
  // bit, 解析器, 载荷
  [1,   'player', null],
  [2,   'questflags', null],   // ★ value 4 = az.ak 任务状态位图（1000B 整块读，ai.java:5195）
  [3,   'quests', null],       // ★ value 8 = az.aj 已接任务列表（不是 NPC！ai.java:5158）
  [4,   'inventory', null],   // ★ value 16 = 背包（ai.c(dis) → am → g.bN）
  [8,   'bx1', null],
  [9,   'bx2', null],
  [10,  'chat', null],
  [11,  'co', null],
  [12,  'co', null],       // 4096 同 2048（ai.n case 2048/4096 共用）
  [13,  'ba1', null],
  [14,  'ba2', null],
  [15,  'tex', null],
  [16,  'stats', null],       // ★ value 65536 = 属性表 ai.i(dis)，空表示 0 条
  [17,  'entities', null],
  [18,  'spx', null],
  [19,  'fra', null],
  [20,  'res', null],
  [21,  'notice', null],
  [22,  'skill2', null],
  [23,  'timer', null],
  [24,  'flag', null],
  [25,  'farm', null],       // 0x2000000 农场信息段（ai.g(dis) @ ai.java:3046）
  [26,  'time', null],
];


// ── 聊天：&msg= 入口 + r13 bit1024 下发 ─────────────────────────────
// 分发点：ai.n(byte[]) 的 `case 1024: ai.u(dis)` @ ai.java:5336。
// 载荷：ai.u(DataInputStream) @ ai.java:4812-4830 ——
//   u8 条数；每条 u8 频道 + i32 发送者 + readUTF 名字 + u8 字节数 + **打包文本**。
// ★ 内容段不是 UTF-8：客户端拿 `new String(av.b(bytes), "UTF-8")` 解（ai.java:4824），
//   av.b 是「2 字节/字符」打包流（av.java:722）。历史上这里直接发 UTF-8，
//   客户端会把 'A'+下一字节解成 U+4142 → 全乱码。必须走 packText（av.c）。
// 注意别和 ai.a(byte[],Vector,StringBuffer) @ ai.java:4528 的循环混淆：那条会
//   substring(1) 丢掉首字符且丢弃名字，是公告/系统文本通道，不是聊天泡泡。
const CHAT_CHANNEL = { global: 0, nation: 1, guild: 2, system: 3 };

function chatChannelOf(player, type) {
  const code = Number.parseInt(type ?? '0', 10) || 0;
  if (code === 1) return { key: `chat:nation:${player.nationId ?? 0}`, code: CHAT_CHANNEL.nation };
  if (code === 2) return { key: `chat:guild:${player.guildId ?? 0}`, code: CHAT_CHANNEL.guild };
  if (code === 3) return { key: 'chat:system', code: CHAT_CHANNEL.system };
  return { key: 'chat:global', code: CHAT_CHANNEL.global };
}

function marriageChatError(reason) {
  const map = {
    already_married: '你已经有伴侣了',
    target_married: '对方已经有伴侣了',
    already_pending: '已经向对方发过求婚，等待回复',
    too_many_pending: '对方待处理求婚太多，稍后再试',
    not_found: '没有找到这条求婚（可能已处理或已过期）',
    bad_pair: '不能和自己结婚',
    player_missing: '对方不在线或角色不存在',
  };
  return map[reason] || `操作失败：${reason || 'unknown'}`;
}

/**
 * 客户端聊天内的婚姻入口（不依赖 Web）：
 *   #marry <角色名> / #propose <角色名>
 *   #accept <角色名> / #reject <角色名>
 * 证据：客户端聊天框走 &msg=（ai.java:6100-6118），服务端在
 * handleChatSend 记录/广播前拦截；客户端无需新增 UI。
 */
function handleMarriageChat(player, action, name) {
  const target = accounts.findPlayerByName(name);
  const reply = (text, ok = true) => {
    push.notify(player.id, text, { name: '婚姻' });
    return { ok, text, hidden: true };
  };
  if (!target) return reply(`找不到角色「${name}」`, false);
  if (String(target.id) === String(player.id)) return reply('不能对自己求婚', false);

  if (action === 'marry' || action === 'propose') {
    const r = wedding.propose(player.id, target.id);
    if (!r.ok) return reply(marriageChatError(r.reason), false);
    return reply(`已向 ${target.name} 求婚，等待对方回复：#accept ${player.name} 或 #reject ${player.name}`);
  }
  if (action === 'accept') {
    const r = wedding.acceptProposal(player.id, target.id);
    if (!r.ok) return reply(marriageChatError(r.reason), false);
    push.notify(target.id, `${player.name} 接受了你的求婚`, { name: '婚姻' });
    return reply(`你已和 ${target.name} 结婚`);
  }
  const r = wedding.rejectProposal(player.id, target.id);
  if (!r.ok) return reply(marriageChatError(r.reason), false);
  push.notify(target.id, `${player.name} 拒绝了你的求婚`, { name: '婚姻' });
  return reply(`已拒绝 ${target.name} 的求婚`);
}

function handleChatSend(player, raw, type) {
  // ★ 婚姻命令：客户端聊天框就能完成，不再提示“去 Web 端处理”。
  const marriageCmd = /^#(marry|propose|accept|reject)\s+(.+)$/i.exec(String(raw ?? '').trim());
  if (marriageCmd) return handleMarriageChat(player, marriageCmd[1].toLowerCase(), marriageCmd[2].trim());

  const filtered = chat.filterChat(raw);
  if (!filtered.ok) return filtered;
  const until = chat.mutedUntil(player.id);
  if (until > Date.now()) return { ok: false, reason: 'muted', until };
  const ch = chatChannelOf(player, type);
  const msg = {
    pid: String(player.id), name: player.name ?? '', text: filtered.text,
    channel: ch.code, at: Date.now(), channelKey: ch.key,
  };
  chat.record(ch.key, msg);
  return { ok: true, text: filtered.text, channel: ch.code };
}

function chatSegmentFor(player) {
  if (!player) return u8(0);
  const pid = String(player.id ?? '');
  const since = Number(chatCursor.get(pid) || 0);
  // ★ 定向推送（xalter 命令 / 私有通知）优先占位：它们是一次性的，且要趁
  //   客户端还在主场景时送达（bi.b 的 xalteropenmail 要求状态 b==10，见 push.js）。
  const pushes = [...push.drain(pid), ...push.drainMoney(pid), ...push.drainBag(pid)];
  const keys = ['chat:global', `chat:pm:${pid}`];
  if (player.nationId) keys.push(`chat:nation:${player.nationId}`);
  if (player.guildId) keys.push(`chat:guild:${player.guildId}`);
  const rows = [];
  for (const key of keys) {
    for (const m of chat.historyOf(key, 30)) {
      if (Number(m.at || 0) > since) rows.push(m);
    }
  }
  rows.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  const picked = [...pushes, ...rows.slice(-Math.max(0, 20 - pushes.length))];
  if (!picked.length) return u8(0);
  if (picked.length > pushes.length) chatCursor.set(pid, Date.now());
  const parts = [u8(picked.length)];
  for (const m of picked) {
    const bytes = packText(m.text ?? '');
    // 打包流是 2 字节/字符：截断必须落在偶数边界，否则末字符被 av.b 丢掉尾字节
    const len = Math.min(bytes.length - (bytes.length & 1), 254);
    parts.push(
      u8(Number(m.channel ?? 0) & 0xff),
      i32(Number(m.pid) || 0),
      utf(String(m.name ?? '')),
      u8(len),
      bytes.subarray(0, len),
    );
  }
  const body = Buffer.concat(parts);
  // 与其它 segment 一致：部分地图请求会带自己的长度前缀，这里由调用方处理。
  return body;
}

function mapSegmentPayload(type, mapId = 1, pid = 1) {
  const onFarm = (Number(mapId) & farm.FARM_BIT) !== 0;
  // ★ 客户端在**普通地图**也会请求 bit25（av.aE 的递进表含 0x2000000）。
  //   非农场图必须回一个 u8(0) 空段；返回空 buffer 会让后续段整体错位，
  //   客户端解析失败直接退回登录（本轮实测踩过）。
  if (type === 'farm') {
    const owner = farm.farmOwnerOfMap(mapId);
    if (!owner) return u8(0);
    if (farmStateSent.get(String(pid)) === Number(mapId)) return u8(0);
    const acc = accounts.findPlayer(owner);
    farmStateSent.set(String(pid), Number(mapId));
    return farm.segment(acc ? farm.farmOf(acc) : null, owner);
  }
  if (onFarm) {
    // 农场图不是战斗图：不发怪物/NPC/任务表，避免把 base 地图的 ba 带进农场。
    // 农场建筑点击载体（bi.java:18918）：4 个 bz=0 的隐形 ba，
    // bk = slot+1，客户端 co.e(bk) 反查到场景 ap 后弹窗口 156。
    if (type === 'ba1') {
      const owner = farm.farmOwnerOfMap(mapId);
      const acc = owner ? accounts.findPlayer(owner) : null;
      const rows = farm.buildingBas(acc ? farm.farmOf(acc) : null);
      return rows.length ? baSegment(rows) : i16(0);
    }
    if (type === 'ba2') return missionSegment([]);
    if (type === 'stats') return u8(0);
    if (type === 'entities') return Buffer.concat([u8(0), u8(0)]);
    if (type === 'tex') return u8(0);
    if (type === 'timer' || type === 'time') return i32(0);
  }
  switch (type) {
    case 'player': {
      const m = world.getMap(mapId);
      // 属性值优先级：world.json maps[].player > 账号角色 > 默认
      const pc = m?.player || {};
      const acc = accounts.findPlayer(pid) || {};
      const selfPos = playerPosition(pid, m) || { x: 100, y: 100, dir: 0 };
      const money = moneyOf(acc);
      return playerEntity({
        id: Number(acc.id ?? 1) || 1,
        ...selfPos,
        // ★ J/K/L = 金币/银币/铜币（见 protocol.playerEntity 注释）。
        gold: money.gold, silver: money.silver, copper: money.copper,
        name: acc.name ?? 'Player',
        // ★ HUD/战斗的当前 HP 都读这个字段。用等级上限满血呈现，
        //   避免历史结算把残血写成“上限”后一进战斗就被秒（见 stats.js）。
        hp: pc.hp ?? maxHpOf(acc), mp: pc.mp ?? maxMpOf(acc),
        level: pc.level ?? acc.level ?? 1,
        // ★ 战斗随机种子（ai.aF）：必须**稳定**下发，结算后由服务端轮换。
        //   之前用 `Date.now()+id*7919` 每帧一变，导致客户端缓存的 aF
        //   与我们记录的值对不上，结算校验必然失败（12-10 修正）。
        seed: seedOfPlayer(acc, pid),
        // 国家官阶：bit1 会覆盖 bv.bI，必须每次同步都带正确值。
        nationRank: social.nationRankCode(acc),
        exp: pc.exp ?? acc.exp ?? 0, expMax: pc.expMax ?? acc.expMax ?? 100,
        skillPoints: pc.skillPoints ?? skills.skillPointsOf(acc),
        attrPoints: pc.attrPoints ?? acc.attrPoints ?? 0,
        str: pc.str ?? acc.str ?? 10, vit: pc.vit ?? acc.vit ?? 10,
        intel: pc.intel ?? acc.intel ?? 10,
        wis: pc.wis ?? acc.wis ?? 10, agi: pc.agi ?? acc.agi ?? 10,
        // 出战宠物：r13 bit2 的 bL，客户端会把它放到战斗槽 14/10（独立单位）。
        pet: (() => {
          const active = pets.activeOf(acc);
          return active ? { ...active, skills: petSkillRows(active) } : null;
        })(),
      });
    }
    case 'questflags': {
      // value 4 → az.ak：客户端用 2 bit/任务 记状态，且是**整块 1000 字节**读取，
      // 少发会让客户端留着上一次的位（az.java:411-424 读、az.java:356-367 写）。
      const p = accounts.findPlayer(pid);
      const states = {};
      for (const q of (p ? quests.listQuests(p) : [])) states[q.id] = q.state;
      return questFlagSegment(states);
    }
    case 'quests': {
      // value 8 → az.aj：**已接任务列表**（不是 NPC 列表，NPC 走 bit13 的 ba 实体）。
      // 只送 active/done（claimed 已交付，客户端 az.a 位会把它从菜单里滤掉）。
      const p = accounts.findPlayer(pid);
      const rows = (p ? quests.listQuests(p) : [])
        .filter(q => q.state === 'active' || q.state === 'done')
        .slice(0, 10)
        .map(q => questWireRow(q, q));
      return questListSegment(rows);
    }
    case 'bx1': {
      // flag 256（bit8）：ai.a(dis,1) → bx.a(dis,1) 坐标/外观格式
      const p = accounts.findPlayer(pid);
      const m = world.getMap(mapId);
      const list = [];
      if (p) {
        // ★ 自己的格子坐标必须与 playerPos（服务端碰撞/战斗判定）同源。
        //   旧实现优先读 sessions，没记录时退回 map.spawn（最后一名移动者的位置），
        //   导致客户端人物被画在别处、服务端却从 entry 算碰撞 → 视觉撞怪不触发战斗。
        const self = playerPosition(pid, m);
        list.push({
          id: Number(p.id) || 1, gender: p.gender, race: p.race, klass: p.klass, face: p.face,
          bz: items.applyPartCode(p.bz, items.partCodeOf(p)),
          // bx.bF = 队长 pid（-1 未组队），客户端用它在 bit8 里组装队伍
          bF: team.bFOf(p),
          x: Math.floor((self.x ?? 48) / TILE_PX),
          y: Math.floor((self.y ?? 48) / TILE_PX),
        });
      }
      // ★ 怪物不再走 bit8；bit8 只给「其他玩家」。
      //   同地图在线玩家的位置来自各自会话（r12/r13 的 d 队列落地时记录）。
      for (const s of sessions.others(mapId, pid)) {
        const op = accounts.findPlayer(s.pid) || {};
        list.push({
          id: Number(s.pid) || 1,
          gender: op.gender, race: op.race, klass: op.klass, face: op.face,
          bz: items.applyPartCode(op.bz, items.partCodeOf(op)),
          bF: team.bFOf(op),
          x: s.x, y: s.y,
        });
      }
      return bxListResponse(list);
    }
    case 'bx2': {
      // flag 512（bit9）：ai.a(dis,2) → bx.a(dis,2) 名字/等级格式
      const p = accounts.findPlayer(pid);
      const list = [];
      if (p) list.push({
        id: Number(p.id) || 1, name: p.name ?? '', title: p.title ?? '',
        level: p.level ?? 1, bG: p.bG ?? 0, bH: p.bH ?? '', bI: p.bI ?? 0, bo: p.bo ?? 0,
      });
      // 同地图其他玩家：名字/等级（bit9 在 bit8 之后合并）
      for (const s of sessions.others(mapId, pid)) {
        const op = accounts.findPlayer(s.pid) || {};
        list.push({
          id: Number(s.pid) || 1, name: op.name ?? s.name ?? 'Player', title: op.title ?? '',
          level: op.level ?? s.level ?? 1, bG: op.bG ?? 0, bH: op.bH ?? '',
          bI: op.bI ?? 0, bo: op.bo ?? 0,
        });
      }
      return bxNameListResponse(list);
    }
    case 'chat': return chatSegmentFor(accounts.findPlayer(pid));
    case 'co': {
      // 农场图：客户端 `co.c(场景 id) == 2` 才走 bi.java:18918 的农场建筑交互，
      // 所以场景 id 必须是 0x20000000|pid；场景本身用 1 号图的地形 + 4 栋建筑。
      const farmOwner = farm.farmOwnerOfMap(mapId);
      if (farmOwner) {
        const base = world.getMap(1) || { width: 16, height: 12 };
        const acc = accounts.findPlayer(farmOwner);
        const f = acc ? farm.farmOf(acc) : null;
        const extra = farm.buildingProps(f);
        const buildingTiles = new Set(extra.map(p => `${p.gx},${p.gy}`));
        return coScene({
          id: Number(mapId), name: f?.name || '农场',
          width: base.width, height: base.height,
          layers: base.layers, tiles: world.tileSet(base),
          grid: (y, x) => base.grid?.[y]?.[x] ?? 0,
          blocked: (y, x) => !world.isWalkable(base, x, y) || buildingTiles.has(`${x},${y}`),
          props: [...(base.props || []), ...extra],
        });
      }
      const m = world.getMap(mapId);
      return m ? coScene({ id: m.id, name: m.name, width: m.width, height: m.height,
                           layers: m.layers, tiles: world.tileSet(m),
                           grid: (y,x) => m.grid[y]?.[x] ?? 0,
                           // 碰撞位图与服务端 isWalkable 同源：客户端移动/游走同规则
                           blocked: (y,x) => !world.isWalkable(m, x, y),
                           // mapProps 会给 PG/旧数据里缺 gate 的传送门补 9004
                           props: world.mapProps(m) })
               : coScene({});
    }
    case 'ba1': {
      // flag 8192（bit13）：ba.a(dis,1) → 地图物件（NPC + 怪物）。
      // ★ NPC 和怪物都是 ba：怪物用 bj=1 + p[0]=怪物组 id，客户端 bp.a(ba)
      //   转成战斗节点 31；服务端不参与碰撞/开战（PROTOCOL §9）。
      //   上一版只发了 NPC，导致客户端地图上没有任何怪物来源；这里恢复。
      const m = world.getMap(mapId);
      const groups = m?.monsterGroups || [];
      const defaultGid = groups[0]?.id ?? 1;
      // ★ 传送门格不能站战斗 ba：客户端先判定碰撞开战，玩家会以为“门的位置
      //   只有一个战斗 NPC”。内容/PG 里的旧摆位可能仍有重叠，运行时再兜底过滤。
      const portalTiles = new Set((m?.portals || [])
        .map(p => `${Number(p.x)},${Number(p.y)}`));
      const bas = [
        ...(m?.bas || []),
        ...(m?.mobs || [])
          .filter(x => !portalTiles.has(`${Number(x.x)},${Number(x.y)}`))
          .map(x => mobToBaObject(x, x.groupId ?? defaultGid)),
      // ★ sprite(bz)<=0 的 ba 客户端不加载模型（bg=null），但 type>0 时仍会
      //   在头顶画交互图标 → 地图上只剩一个悬空图标，玩家不知道是什么。
      //   这类条目（如内容包里的空任务锚点 8999）不进入场景；任务定义仍走
      //   bit14 的 missionSegment（那边按 questIds 单独合并，不依赖 ba1）。
      ].filter(b => Number(b.sprite) > 0);
      return bas.length ? baSegment(bas) : i16(0);
    }
    case 'ba2': {
      // ★ value 16384 = ba.a(dis, mask=2)：**任务定义表**（不是空对话表）。
      //   客户端 `ai.a(az)` 把 def 注册进 ai.bH，并 addElement 进 ba.c 当菜单数据源
      //   （ba.java:236-243）。缺这段，`az.a(2,id)` 的接任务分支拿不到 def → return -3。
      const m = world.getMap(mapId);
      const pl = accounts.findPlayer(pid);
      const ents = [];
      for (const b of m?.bas || []) {
        const rows = (b.questIds || [])
          .map(id => quests.questDef(id))
          .filter(Boolean)
          .map(def => questWireRow(def, pl ? quests.stateOf(pl, def.id) : null));
        if (rows.length) ents.push({ id: Number(b.id) || 0, quests: rows });
      }
      // ★ 收尾锚点：客户端 ai.a(baArray,D)（bit14 合并）最后会无条件执行
      //   `bp.a = ai.a(ba2, ai.g.bo)`，把**最后一个**任务 NPC 的对话直接弹出来。
      //   首次 r13 一旦包含 bit14，玩家进图就会被长者对话挡住、方向键全被吃掉。
      //   8999 是内容里的空 NPC（无对话/无任务/无窗口），追加在最后让
      //   `bp.a(ba2)` 返回 null，从而不弹任何窗口，任务定义仍然照常合并。
      if (ents.length) ents.push({ id: 8999, quests: [] });
      return missionSegment(ents);
    }
    case 'tex': return u8(0);                          // ai.f → null → bi.a null 保护
    case 'inventory': {
      // ★ 修正（12-05）：背包是 flag **16（bit4）**，不是 65536。
      //   证据：ai.n @5243 `case 16: ai.c(dis) → am → ai.g.bN`。
      //   之前写成 bit16(65536)，客户端实际调用 ai.i(dis) 读属性表，
      //   把物品字节当数组长度 → NegativeArraySizeException → 退回登录（已实证堆栈）。
      // ★ 12-13：宠物就是背包 20..49 槽的 bu（type=27）。
      //   bd.java:226 融合窗只扫 20..49 且要求 `bu.c()`（r==27）。
      //   以前 bit4 只发地图模板物品，客户端 `ai.h()` 里没有宠物 →
      //   训练师融合窗的“主宠/副宠”列表只有“返回”。这里把玩家宠物
      //   转成 bu 行一起下发；宠物 id 放在 bu.e，使 `bu.v()`（d<<24|c<<16|e）
      //   恰好等于 defId，xcombinepet/r=44 都按 defId 匹配。
      const template = world.getMap(mapId)?.inventory || [];
      const p = accounts.findPlayer(pid);
      const usedSlots = template.map(it => Number(it.slot ?? it.i)).filter(Number.isFinite);
      const pets = petBagRows(p, usedSlots);
      const cards = cardBagRows(p, [...usedSlots, ...pets.map(x => Number(x.slot))]);
      const rows = [...template, ...pets, ...cards];
      return rows.length ? inventorySegment(rows) : u8(0);
    }
    case 'stats': {
      // bit16 (65536) → ai.i(dis) @ ai.java:3202：
      // u8 组数；每组 i16 groupId + u8 bC + u8 成员数 + 成员×(i16 怪物定义 id + u8 bE)。
      // 客户端 ai.A(组id) 用 bD/bE 做战斗入口，缺这段 → 撞怪进不了战斗。
      const m = world.getMap(mapId);
      const groups = m?.monsterGroups || [];
      return groups.length ? monsterGroupsSegment(groups) : u8(0);
    }
    case 'entities': {
      // bit17 (131072) → ai.h(dis) 怪物定义表 + ai.a(dis,false) 外观表。
      // 两张表都必须存在：缺 defs → bF 为空 → ai.A 返回 null → 状态 27 退出。
      const m = world.getMap(mapId);
      const defs = m?.monsterDefs || [];
      return defs.length ? monsterDefsSegment(defs) : Buffer.concat([u8(0), u8(0)]);
    }
    case 'spx': return u8(0);
    case 'fra': {
      // bit19(524288) → ai.k(dis) @ ai.java:3266 → co.w[id][帧] 装饰贴图
      const farmOwner = farm.farmOwnerOfMap(mapId);
      if (farmOwner) {
        // 农场建筑贴图走客户端 JAR 的 /building/9701-9704（tools/inject-art.mjs）。
        // 服务端只发 1 号图原有装饰物的模型/贴图。
        const base = world.getMap(1);
        const art = base ? world.propArt(base) : { props: [], spriteArt: [] };
        return propSegment(art.props, art.spriteArt);
      }
      const m = world.getMap(mapId);
      const art = m ? world.propArt(m) : { props: [], spriteArt: [] };
      return propSegment(art.props, art.spriteArt);
    }
    case 'res': {
      const m = world.getMap(mapId);
      const res = m ? world.mapResources(m) : [];
      return resourceSegment(res);   // 服务端下发 PNG → co.y[id] → 城堡/荒村贴图
    }
    case 'notice': return u8(0);                       // 空公告数组
    case 'skill2': return u8(0);
    case 'timer': case 'time': return i32(0);          // ≤0 跳过
    case 'flag': return Buffer.alloc(0);               // 无载荷
    case 'monster': return u8(0);
    default: return Buffer.alloc(0);
  }
}

// 宠物 → 背包行（bu）。客户端把 20..49 槽当宠物栏（bd.java:226 / cp.java 融合页）：
//   - type/r = 27 → `bu.c()` 为真，才是“宠物”而不是普通道具
//   - slot/i = 20 + 序号
//   - d/c/e 组成 `bu.v()`（d<<24 | c<<16 | e）；c/d 为 0、e=defId，
//     于是客户端发给服务端的宠物 id 就是 defId（服务端按 id/defId 都能匹配）
//   - m=名字、t=等级（bd 列表显示 `m + " " + t`）
export function petBagRows(player, reservedSlots = []) {
  const pets = Array.isArray(player?.pets) ? player.pets : [];
  // 客户端 `am.a(bu)`（am.java:39-55）遇到已占用槽直接返回 -2、不会覆盖，
  // 所以宠物槽必须避开已下发的道具槽（bit4 的世界模板背包 20/21 就是宝石）。
  const taken = new Set((reservedSlots || []).map(Number).filter(Number.isFinite));
  let slot = 20;
  return pets.slice(0, 30).map((p) => {
    while (taken.has(slot)) slot++;
    const row = {
    type: 27,
    slot,
    id: Number(p.defId) || 0,
    name: p.name || '',
    q: p.species || '',
    t: Number(p.level) || 1,
    count: 1,
    c: 0,
    d: 0,
    e: Number(p.defId) || 0,
    U: 0,
    };
    taken.add(slot);
    slot++;
    return row;
  });
}

// 交易卡（46581-46584）也要进 bit4：客户端 `ai.e(ai.g)` 只在背包
// 20..h 槽里查 `bu.l`（am.d @ am.java:193-200），槽位 <20 永远查不到。
// 交易卡不能占模板/宠物已用槽，否则 `am.a` 直接 -2 丢行。
// 宠物技能行 → bz 记录（字段映射与 r79 技能详情一致）。
export function petSkillRows(pet) {
  return pets.skillsOf(pet).map((s, i) => {
    const def = skills.skillDef(s.id);
    if (!def) return null;
    return {
      // bz.c：1=被动 2=自动释放 3=主动。宠物自动 AI（cr.b(bv) 的
      // bx.bP 分支）只认 c==3；c==2 会被跳过退回普攻，所以必须发 3。
      a: def.id, d: def.name, e: def.kind,
      b: Number(s.level) || 1, c: 3,
      // bz.p = MP 消耗（cr.b(ce) 比较 bv.V < bz2.p 就不放技能）。
      o: Number(def.cost) || 0, p: def.useMP,
      // bz.l = 攻击类型（bz.c() 取 l<5 的值）：1 近战 / 2 远程 / 3 魔法。
      l: def.attackType,
      // bz.n = 释放目标：11 = 敌方单体。
      // cr.e：十位 1 = 敌方（同侧目标会返回 -5），个位 1 = 单个目标；
      // 21 是「己方单体」（会把技能打到自己/队友身上），
      // 10 则是「敌方一列」（cr.a 把 10..19 展开成 5 个单位）。
      m: 0, n: 11,
      // bz.q=60「技能攻击力」+ bz.r=值：cr 伤害公式
      // （a(byte68)）用 `bv.c(49) + bz.a()` 叠加，bz.a() 只在 q==60 时取 r。
      q: 60, r: def.powerValue1,
      t: 0, u: 0,
      // f..k 是 byte 字段（词条），当前宠物技能不使用。
      f: 0, g: 0, h: 0, i: 0, j: def.crit, k: 0,
      s: 0, v: 0,
      w: i, x: def.reqLevel ?? 1, y: 0, z: def.useMP,
    };
  }).filter(Boolean);
}

export function cardBagRows(player, reservedSlots = []) {
  const bag = (player?.bag || []).filter((r) => {
    const id = Number(r.defId);
    return id >= 46581 && id <= 46584 && Number(r.count) > 0;
  });
  const taken = new Set((reservedSlots || []).map(Number).filter(Number.isFinite));
  let slot = 20;
  return bag.slice(0, 30).map((r) => {
    while (taken.has(slot)) slot++;
    const def = items.catalogDef(r.defId);
    const row = {
      id: Number(r.defId), slot,
      name: def.name || '交易卡', desc: def.desc || '',
      type: Number(def.type ?? 0) || 0,
      s: 1, p: 1, B: 1, count: Number(r.count) || 1,
    };
    taken.add(slot);
    slot++;
    return row;
  });
}

export function handleMap(params = {}) {
  // 请求段位图：首次 map=-1 请求基础段；之后带 b=位图请求增量段
  const requested = Number.parseInt(params.b ?? '0', 10) || 0;
  const mapId = Number.parseInt(params.map ?? '1', 10);
  const pidKey = String(Number.parseInt(params.pid ?? '1', 10) || 1);
  // ★ 世界地图选图（r=90）后，下一次 r13 用“目标地图”作为响应头 n3。
  //   客户端 ai.n case 256：`cc = aJ==0 || aJ != n3` → 地图变化 → ai.ae() 清缓存，
  //   然后按新的 aJ 重新请求段。这就是换图的落地方式（见 handleMapSwitch）。
  let map = mapId > 0 ? mapId : 1;
  // 应用 pending 地图（r90 选图 / 传送门 / ce type4 进农场）。
  // 需要调用两次：请求进来时可能有上一次留下的 pending；本次 d 里又可能
  // 新设置 pending（客户端把 ce type4 挂在 r13 的 d 上，实机农场进入就是这样），
  // 第二次调用让**同一个 r13 响应**就切到目标图。
  const takePending = () => {
    const pendingMap = pendingMaps.get(pidKey);
    const pendingId = typeof pendingMap === 'object' && pendingMap
      ? Number(pendingMap.map) : Number(pendingMap);
    if (!(pendingId > 0)) return;
    map = pendingId;
    pendingMaps.delete(pidKey);
    // 落点：r=90 用目标地图 entry；传送门/farm 用 pending 指定的坐标
    const pm = world.getMap(map);
    const sp = (typeof pendingMap === 'object' && pendingMap)
      ? { x: pendingMap.x, y: pendingMap.y, dir: 2 }
      : (pm?.entry || pm?.spawn || { x: 48, y: 48, dir: 0 });
    const pos = { x: sp.x ?? 48, y: sp.y ?? 48, dir: sp.dir ?? 0 };
    playerPos.set(pidKey, pos);
    positions.set(pidKey, pos);
    sessions.touch(pidKey, {
      mapId: map,
      x: Math.floor(pos.x / TILE_PX),
      y: Math.floor(pos.y / TILE_PX),
      dir: pos.dir,
    });
  };
  takePending();
  // 客户端移动也会挂在 r13 的 d 参数上（不只 r12 心跳）；这里同样应用，
  // 否则自动战斗的邻近判断拿不到最新坐标。
  // ★ 怪物游走由客户端 ba.f() 本地模拟（ba.java:258），服务端不再推进 mob 坐标；
  //   map.mobs 的 x/y 只作为「家坐标」，用于服务端碰撞→战斗判定。
  if (params.d) {
    const m = world.getMap(map);
    const mpid = Number.parseInt(params.pid ?? '1', 10) || 1;
    const q = decodeCommandQueue(params.d);
    // 客户端也可能把进场握手挂在 r13 的 d 上（而不是 r12）；两条路都要签 permit。
    noteBattleHandshake(mpid, m?.id ?? map, q.commands);
    const moves = moveCommandsOf(q.commands);
    if (m && moves.length > 0) {
      // 只记录权威坐标。碰撞/开战是客户端逻辑（bi.java:4742 落点命中 ba），
      // 服务端**不做**碰撞检测——见 mobToBaObject 的注释。
      applyMovesFor(mpid, m, moves, params.t);
    }
    // ★ r13 的 d 里也有 UI 动作（ce type4 进活动图/农场）。以前只在 r12
    //   分发，客户端把农场 entry 挂在 r13 时就被丢掉（实机踩过）。
    const actor = accounts.findPlayer(String(mpid));
    if (actor) {
      const acts = activities.dispatchCommands(actor, q.commands, activityDeps(m));
      if (acts.length) {
        persistItems(actor);
        accounts.updatePlayer(actor.id, {
          quests: actor.quests, activities: actor.activities,
          gold: goldOf(actor), goldLedger: actor.goldLedger,
          bag: actor.bag, worn: actor.worn, farm: actor.farm ?? null,
        });
      }
    }
    // 本次 d 可能刚设置 pending（进农场）→ 同一响应立即切图。
    takePending();
  }

  // 首次（b=0 或 map=-1）：给基础段 2|8|256|2048|8192|0x100000
  // 之后：按请求的位给，但 **bit1 玩家实体必须恒定返回**——
  //   v.s = ai.g（状态10 case1），ai.g 由 bit1 段的 bv 实体填充；
  //   增量响应若不含 bit1 → v.s 为 null → v.b() 调 co.a(null).br → NPE（渲染崩溃）
  // bit19(524288) → ai.k 装饰帧：必须服务端主动带，客户端递进表不会请求它。
  // ai.z(bn) @ ai.java:6178 的 bA=[256,0x100000,0x6008600,262144,524288]，
  // 循环只检查前 4 项，含 524288 不会触发下一轮请求（不会刷屏）。
  // ★ 12-11 修正：bit13 / bit16 / bit17 是**三件套**，缺一不可：
  //   - bit13 (8192)  → ba[]：NPC + 怪物（怪物 bj=1 + p[0]=怪物组 id）
  //   - bit16 (65536) → ai.i：怪物组表 bB/bD/bE
  //   - bit17 (131072) → ai.h：怪物定义表 bF
  //   客户端 ai.A(组id) @ ai.java:6212 同时读 bD/bE 和 bF；缺 bit17 → bF 为空
  //   → ai.A 返回 null → 状态 27 直接退出（撞怪没战斗）。
  //   上一版把 bit17 换成 bit13、又在回滚时把 bit13/16/17 的载荷清空，
  //   导致「能进图但没有怪」。这里恢复完整组合。
  //   ★ bit4 (16) 背包仍用地图模板（玩家真实背包由 r20/r40 同步）——
  //     玩家 bag 直接塞进首次 r13 会让旧客户端解析异常，是之前退回选人页的
  //     真实原因之一，不要和怪物段一起动。
  const BASE = 2 | 4 | 8 | 16 | 256 | 2048 | 8192 | 16384 | 0x10000 | 0x20000 | 0x100000 | 524288;
  // ★ 恒定带 bit1(玩家实体,值2)：缺 → v.s=ai.g 为 null → co.a(s).br NPE。
  // 首次判定：map=-1 / b=0 / 该 pid 还没进过这张图（记录在 baSyncedMap）。
  //   ★ 不能把 b=2304 当成“首次”：客户端每 ~18 秒会重发一次 b=2304 地图同步，
  //     每次都回整包会让新 ba 重建、怪物回到出生点、并触发 ai.ag()（见下）。
  const firstForPid = mapId <= 0 || requested === 0 || baSyncedMap.get(pidKey) !== map;
  // ★ 日常同步不重建 co（bit11）：co 场景会整个替换 ai.D，新场景的 m=null；
  //   而客户端下一帧 ai.z(bn) 在 bn=0x6008600 时会调 bo.a(4) 读 co.m.length
  //   → NullPointerException（实机 `逃跑后回 HandlerUI` 的根因）。
  //   进图第一次（firstForPid）仍然整包下发 co+ba。
  let mask = firstForPid ? BASE : (requested & 0x7FFFFFFC);
  if (!firstForPid) mask &= ~2048;
  // ★ 只要下发 co，就必须同包下发 ba（bit13），否则 co.m 永远为 null。
  if (mask & 2048) mask |= 8192;
  // ★ bit13（ba 地图物件）只在“这次进图的第一次”下发：
  //   ai.ag() @ ai.java:587 每收到一次 bit13，就把玩家 2 格内 bj=1 && b==3 的 ba
  //   调 e()（F=false、K=1000 帧 ≈50 秒）。日常 b=2304 同步若带 bit13，
  //   站在怪旁边会不断重置冷却 → 怪物永远不动、位置也被拽回 home。
  const wantBa = firstForPid || (requested & 8192) !== 0;
  if (firstForPid) baSyncedMap.set(pidKey, map);
  let flags = mask | 2 | (wantBa ? 8192 : 0);
  // 农场图：bit25 农场信息段（0x2000000），客户端据此把建筑挂到场景 r 对象。
  // ★ 只发 2(玩家) | 256(mapId) | bit25，避免把普通地图的 questflags/背包/
  //   ba 段带进农场（早期段解析异常会让客户端整包丢弃，连 mapId 都不切）。
  // 农场图：玩家(2) | 地图 id(256) | 农场段(bit25)；进图首包再补
  // 场景(2048) | 建筑点击 ba(8192) | 建筑贴图(524288)。
  if ((Number(map) & farm.FARM_BIT) !== 0) {
    const first = farmSceneSent.get(pidKey) !== map;
    // ★ 必须应答客户端本次请求的所有位，否则它会无限重发同一个 b=...
    //   农场不需要的段在 mapSegmentPayload 里回安全空包。
    // ★ bit25 只在首包发：ai.n case 0x2000000 会先 `aW=0` 再解析农场段，
    //   之后每包发空段会把农场主（aW）清掉 → 客户端把玩家判成非农场主，
    //   建筑菜单变成「收获物品」且生产/收获按钮失效（实机踩过）。
    flags = (requested & 0x7FFFFFFC & ~(1 << 25)) | 2 | 256;
    if (first) {
      // 贴图(524288) 不能和场景(2048)同包：客户端按 bit 升序解析，
      // bit19 在 bit25 之前，bo.c() 建贴图队列时农场 ap 还没挂上，
      // 队列里只有场景占位对象 → 农场建筑永远 ap.j=null。
      // 首包发场景+ba+农场段，客户端随后自己会发 b=524288 的 r13。
      flags |= 2048 | 8192 | (1 << 25);
      farmSceneSent.set(pidKey, map);
    }
  } else {
    farmSceneSent.delete(pidKey);
    farmStateSent.delete(pidKey);
  }
  // 调试开关：按位覆盖下发段，用来二分定位"哪一包让客户端退回登录"。
  // 例：EMPIRE_MAP_MASK_OVERRIDE=0x19291a
  const maskOverride = process.env.EMPIRE_MAP_MASK_OVERRIDE;
  if (maskOverride) {
    const n = Number(maskOverride);
    if (Number.isFinite(n) && n > 0) flags = n;
  }

  // ★ 响应头 n4/n5/n6 → `ai.g.J/K/L`（ai.n case 256 @ ai.java:5109）。
  //   客户端把这三个字段当 **金币/银币/铜币** 用：购买校验 `ai.g.J >= bu.ab`
  //   （bi.java:15891）、主界面金币显示 `String.valueOf(ai.g.J)`（bi.java:13317）。
  //   以前这里发的是像素坐标，导致「买 50 金币显示只有 48」而买不了。
  // ★ 玩家坐标不在这里：bit8/bit9 的 bx 实体带 bp/bq（bx.java:815），
  //   bit8 从 playerPosition 取值，多客户端/传送门都以它为准。
  const headerPid = Number.parseInt(params.pid ?? '1', 10) || 1;
  const headerMoney = moneyOf(accounts.findPlayer(headerPid) || {});
  const parts = [
    u8(13),
    i32(0),        // n2 版本
    i32(map),      // n3 mapId
    i32(0),        // bi
    i32(1),        // bk
    i32(headerMoney.gold), i32(headerMoney.silver), i32(headerMoney.copper),  // J/K/L
    i32(flags),
  ];
  // 严格按 bit 升序写段（ai.n 顺序解析）
  // pid 从请求取（r=13 带 pid=<角色id>），用于 bit256 查玩家外观
  const pid = Number.parseInt(params.pid ?? '1', 10) || 1;
  // ★ 必须按 bit 升序写：客户端 ai.n 的循环是 j=0..31 逐位读，
  //   数组顺序一旦插错（例如把背包 bit4 放到了 bit15 后面）整条流都会错位。
  const ordered = [...MAP_SEGMENTS].sort((a, b) => a[0] - b[0]);
  for (const [bit, type] of ordered) {
    if (flags & (1 << bit)) parts.push(mapSegmentPayload(type, map, pid));
  }
  return Buffer.concat(parts);
}
// 网络配置 / 服务器列表（r=59，证据 ai.y() @ ai.java:2121 构造请求，
// ai.o(byte[]) @ ai.java:5611 解析响应，bi.a(boolean) @ bi.java:344 判定成功条件 n>0）
//
// 响应格式（注意第二个是 byte，不是 short）：
//   [u8 59][u8 count>0][ (UTF name, UTF addr, UTF extra) × count ]
// addr 不带 http:// —— 客户端会执行 a = "http://" + av.e[i]
//
// 这是"Initializing the network configuration"卡住的根本原因：
// count<=0 时 ai.o 返回 -11，bi.a(false) 不返回 true，客户端每 5 秒重试一次。
//
// addr 用请求的 Host 头生成，这样同一份代码同时适配：
//   MicroEmulator（宿主机）→ 127.0.0.1:<EMPIRE_SERVER_PORT，默认 18790>
//   站点（Docker 容器）   → host.docker.internal:<同上>
export function handleServerList(params, ctx = {}) {
  const host = ctx.host || process.env.EMPIRE_SERVER_HOST_ADDR
    || `${process.env.EMPIRE_SERVER_HOST || '127.0.0.1'}:${process.env.EMPIRE_SERVER_PORT || 18790}`;
  const entries = ctx.zones ?? [[branding.product.serverName || 'Local', `${host}/m/h?`, '']];
  const parts = [u8(59), u8(entries.length)];
  for (const [name, addr, extra] of entries) {
    parts.push(utf(name), utf(addr), utf(extra));
  }
  return Buffer.concat(parts);
}

// ★ 修正（12-05）：r=76/108 不是公告，而是「商店/商人列表」。
// 分发器 bi.b case 76/108 → ai.d(byte[]) @ ai.java:4027（i32 status + cb 条目），
// 打开 cc(135/169) 商店窗口。公告文本走响应头 126（ai.d(byte[],StringBuffer)）。
// 结构：[r][i32 status][u8 u][u8 n] + 每条 bu+aj/ak/al/am/an/ao/ap/aq/ar/as/at/au
export function handleMerchant(params = {}) {
  const r = Number.parseInt(params.r ?? '76', 10) || 76;
  const m = mapOf(params);
  // ★ 商店条目 `cb`（ai.java:4027-4062）的尾部是 **三段价 `as/at/au`（金/银/铜）**，
  //   客户端购买时直接按它们逐个扣（ce.java:1419-1445），材料按 aj/al 等扣。
  //   旧实现发的是 m.merchants（价格字段全 0）→ 客户端认为商品 0 价，而服务端
  //   shop.buy 却扣 v1 → 口径分裂。现在统一从 shopItems 生成，整价放「金」。
  const rows = shop.listShop(m).map(x => ({
    ...x.raw,
    id: x.defId, name: x.name, desc: x.desc,
    as: x.price, at: 0, au: 0,               // 金 / 银 / 铜
    aj: 0, ak: '', al: 0, am: 0, an: '', ao: 0, ap: 0, aq: '', ar: 0,
  }));
  return merchantListResponse(r, rows.length ? rows : (m?.merchants || []));
}

// 响应头 126 的公告文本（ai.d(byte[],StringBuffer) @ ai.java:4415）
// 注意状态取自 byte[1]：[126][u8 status][UTF-8 原始文本字节]
export function handleNoticeText(params = {}) {
  const text = String(mapOf(params)?.noticeText ?? '');
  return Buffer.concat([u8(126), u8(0), Buffer.from(text, 'utf8')]);
}

// 创建角色（r=63 → ai.x() @ ai.java:1985，响应 ai.E() @ ai.java:5688）
// 请求：uid,un,cn(角色名),cp,d
// 响应：[u8 63][i16 status>0][i32 角色id][UTF 角色名][i32 x][i32 y][u8 朝向][u8 ?]
// 客户端拿到后 K=角色id，返回 19 → 状态 19（主登录，发 r=65）
// 失败：[u8 63][i16 <0][UTF 错误消息]
export function handleCreatePlayer(params, ctx = {}) {
  const un = String(params.un || '').trim();
  // cn = av.d(av.a(bi.i, true)) @ ai.java:1973 → hex([u16 长度][名字字节])
  // 客户端把输入的名字 hex 编码后发送，这里必须解码（之前直接存 hex 才显示成纯数字）
  const cnRaw = String(params.cn || '').trim();
  let cn = cnRaw;
  if (/^[0-9a-fA-F]+$/.test(cnRaw) && cnRaw.length >= 4 && cnRaw.length % 2 === 0) {
    try {
      const buf = Buffer.from(cnRaw, 'hex');
      const len = buf.readUInt16BE(0);
      if (len > 0 && 2 + len <= buf.length) cn = buf.subarray(2, 2 + len).toString('utf8');
    } catch { /* 解码失败则按原文 */ }
  }
  // d = 创建界面选择（ai.x() @ ai.java:1973：byArray=[j1,j0,j3,j2] 再 hex 编码）
  //   d[0]=j1 性别  d[1]=j0 种族  d[2]=j3 职业  d[3]=j2 造型
  //   bi.e case1：aO.bv=j[0](种族) bt=j[1](性别) h(j[2])(造型) bu=j[3](职业)
  const dHex = String(params.d ?? '');
  const d = [];
  for (let i = 0; i + 1 < dHex.length; i += 2) d.push(parseInt(dHex.slice(i, i + 2), 16) & 0xff);
  const attrs = {
    race: d[1] ?? 0, gender: d[0] ?? 0, klass: d[2] ?? 0, face: d[3] ?? 0,
    cp: Number(params.cp ?? 0) || 0,
  };

  const acc = accounts.findByName(un);
  if (!acc) {
    return Buffer.concat([u8(63), i16(-105), utf('账号不存在')]);
  }
  // 客户端 r=63 会带 uid/key；带了就必须匹配，防止给别人的账号塞角色。
  if (params.key != null && String(params.key) !== '' && !accounts.verifySession(un, String(params.key))) {
    return Buffer.concat([u8(63), i16(-111), utf('会话已失效')]);
  }
  const r = accounts.createPlayer(acc.uid, cn, attrs);
  if (!r.ok) {
    return Buffer.concat([u8(63), i16(r.code ?? -107), utf(r.error || '创建角色失败')]);
  }
  sessionBindings.bind({
    pid: r.player.id, uid: acc.uid, key: acc.key, ip: ctx.ip ?? null,
  });
  ensurePlayerData(r.player.id, world.getMap(Number(params.map ?? 1) || 1));
  // 新角色自动接取：内容里 playerDefaults.quests + quest.autoAccept。
  const fresh = accounts.findPlayer(r.player.id);
  if (fresh) {
    const auto = new Set([...world.startingQuestIds(), ...quests.allQuestDefs().filter(q => q.autoAccept).map(q => q.id)]);
    for (const qid of auto) quests.accept(fresh, qid);
    accounts.updatePlayer(fresh.id, { quests: fresh.quests });
  }
  // ai.E(byte[]) @ ai.java:5688：i32 pid, UTF name, i32 bz, i32 bA, u8 by2, u8 by3
  //   by2 = 性别/种族/职业位域；by3 = 等级；
  //   造型 face 不在独立字节里，而是 bz/bA 的最高 2 位（bx.a((byte)2,false) @ bx.java:169）。
  const look = ((attrs.gender & 1) << 7) | ((attrs.race & 7) << 4) | (attrs.klass & 0xf);
  const [bz, bA] = packFaceCoords(attrs.face, 0, 0);
  return Buffer.concat([
    u8(63), i16(1),
    i32(Number(r.player.id)),
    utf(r.player.name),
    i32(bz),  // x / bz：高位带造型
    i32(bA),  // y / bA：高位带造型
    u8(look), // by2 → bx.i()：性别/种族/职业
    u8(1),    // by3 → bx.bw 等级
  ]);
}

// ---- P1 游戏内基础命令（PROTOCOL.md §6）----
// 统一响应信封：[u8 r][i16 status>=0][空载荷]
// 各解析器 status>=0 分支：q/k 读 i32 count + u8 + i16 n(=0)；t/s/r 按格式读 0 元素
// 空列表(count=0)让客户端显示空面板而非卡死。

// r=15 动作上报（ai.b(boolean,byte) @ ai.java:1956；发送 ai.a(..) @ ai.java:6101）
// 请求：pid, d(命令队列 hex), map, t, up, a, b；可选 cmd / msg / teleport / type
// 响应：无实质载荷 → status=0
//
// ★ 纠正上一轮的待办：「从 d 反解坐标并调 world.move()」这个前提不成立。
//   ce.c/ce.d（压缩）+ ce.i()/ce.b()（字段布局）已确证：d 里的 l 是队列内
//   共享的玩家 pid，其余字段是物品/数量/参数，没有 x/y 坐标。
//   玩家权威坐标由服务端在 r=13 响应头 n4/n5/n6 下发（ai.java:5109），
//   数据源是 world.spawn；world.move() 是服务端写入口，不在这里调。
// 方向 → 网格增量（证据 cd.java:780-790：0→x+1、1→x-1、2→y+1、3→y-1）
const DIR_DELTA = { 0: [1, 0], 1: [-1, 0], 2: [0, 1], 3: [0, -1] };
const TILE_PX = 24;   // bx.br = bp * 24（bx.java:583）

// 把 r=15 的 d 命令队列应用到服务端权威位置。
// type 1 = ce.b(dir,bk)（移动一步，o=1，e=方向）
// type 2 = ce.c(dir,bk)（只转向，o=2，e=方向）——见 ce.java:626/636
export function applyMoveCommands(map, commands = []) {
  if (!map) return null;
  const cur = map.spawn || { x: 48, y: 48, dir: 0 };
  let x = cur.x ?? 48, y = cur.y ?? 48, dir = cur.dir ?? 0;
  let steps = 0;
  for (const c of commands) {
    if (!c || c.type == null) continue;
    const d = c.fields?.e;
    if (c.type === 1 && Number.isInteger(d) && DIR_DELTA[d]) {
      const [dx, dy] = DIR_DELTA[d];
      const nx = x + dx * TILE_PX, ny = y + dy * TILE_PX;
      // 碰撞：目标格不可走（水/地图外）→ 停下，不再处理后续移动
      if (!world.isWalkable(map, Math.floor(nx / TILE_PX), Math.floor(ny / TILE_PX))) break;
      x = nx; y = ny;
      dir = d;
      steps++;
    } else if (c.type === 2 && Number.isInteger(d)) {
      dir = d;
    }
  }
  const w = (map.width ?? 16) * TILE_PX;
  const h = (map.height ?? 12) * TILE_PX;
  x = Math.max(0, Math.min(x, w - TILE_PX));
  y = Math.max(0, Math.min(y, h - TILE_PX));
  map.spawn = { x, y, dir };
  return { x, y, dir, steps };
}

export function handleMove(params) {
  const mapId = Number.parseInt(params.map ?? '1', 10);
  const map = world.getMap(mapId);
  const decoded = decodeCommandQueue(params.d);
  // ★ 防越权：命令队列头 4 字节是共享 pid，旧实现直接用 decoded.pid 去移动，
  //   攻击者可以在通过自己 pid 的守卫后把队列里的 pid 改成任意角色。
  //   这里要求队列 pid 与 query pid 一致，不一致就不落任何移动。
  const queryPid = String(params.pid ?? '');
  const queuePid = decoded.pid == null ? null : String(decoded.pid);
  const pidMismatch = !!(queryPid && queuePid && queryPid !== queuePid);
  if (map) {
    const mpid = String(queuePid ?? queryPid ?? '0');
    const moves = pidMismatch ? [] : moveCommandsOf(decoded.commands);
    const moved = moves.length ? applyMovesFor(mpid, map, moves, params.t) : null;
    if (moved && battles.get(mpid)) battles.end(mpid);

    // 传送：客户端 ai.a(...) 附加 `&teleport=<目标地图 id>`（ai.java:6117）。
    // 只登记 pendingMaps，真正落点在 r=13 的 handleMapHead 里生效。
    const teleport = Number.parseInt(params.teleport ?? '0', 10) || 0;
    if (teleport > 0 && !pidMismatch) {
      const dest = world.getMap(teleport);
      if (dest) {
        const entry = dest.entry || dest.spawn || { x: 48, y: 48, dir: 0 };
        pendingMaps.set(mpid, {
          map: teleport,
          x: Number(entry.x) || 48,
          y: Number(entry.y) || 48,
        });
      }
    }
    // ── ce 命令队列 + &cmd= / &msg=（原客户端按钮的真实入口）────────
    // ★ r=15 的 d 是 ce.c（ai.java:1957 `ce.a(ce.c, true)`），背包/商店/技能/
    //   活动等大量按钮都塞在这里；旧实现只解移动，其余全丢。
    //   r=12 的 d 是 ce.a（ai.java:5964），两条都要分发。
    let xResult = null;
    let chatResult = null;
    let actResults = [];
    // 队伍命令走 r=15 的 d（客户端 ce.a 队列）：邀请 type50、接受 type1 f=6、
    // 离队 type36。接受命令的共享 l 是邀请者，所以执行者用 query pid。
    const teamActor = accounts.findPlayer(String(queryPid || mpid));
    if (teamActor) {
      for (const c of decoded.commands || []) {
        const toPid = teamInviteTargetOf(c, map, queryPid || mpid);
        if (!toPid) continue;
        team.invite(teamActor, toPid, { players: accounts.state.players || [] });
      }
      const teamRes = team.applyCommands(teamActor, decoded.commands || [], { players: accounts.state.players || [] });
      if (teamRes.changed) {
        for (const p of accounts.state.players || []) {
          if (p && p.teamLeader !== undefined) {
            accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null });
          }
        }
        map.lastTeam = { at: Date.now(), results: teamRes.results };
      }
    }
    if (!pidMismatch) {
      const xp = playerFor(mpid, map);
      if (xp) {
        if (decoded.commands?.length) {
          noteBattleHandshake(mpid, map.id, decoded.commands.filter(c => !teamInviteTargetOf(c, map, queryPid || mpid)));
          actResults = activities.dispatchCommands(xp, decoded.commands, activityDeps(map));
        }
        if (params.cmd) {
          // 客户端 ai.f(String) → a(false,8,...) → `&cmd=` + ai.h() 同样是
          // **2 字节/字符打包流 hex**（ai.java:1998/6101-6107）。宠物融合/婚礼都用它。
          const cmdText = decodeClientText(params.cmd).trim();
          xResult = xcommands.dispatchXCommand(xp, cmdText, {
            resolvePlayer: id => accounts.findPlayer(id),
            enterMap: (p, id) => enterMapFor(p.id ?? mpid, id),
            onArenaMatch: queueArenaPush,
            players: accounts.state.players || [],
            persistTeam: (p) => accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null }),
          });
          // 国家类命令（创建/加入/退出/踢人/官职）改完后立刻把新身份推回客户端，
          // 否则窗口还按旧的 bG/bI 判断权限。
          if (/^x(country|opencountry)/.test(cmdText)) {
            try { pushNationInfo(xp); } catch { /* 推送失败不影响命令结果 */ }
          }
        }
        // ★ 客户端窗口里的 x 命令走的是 `&msg=`（bi.e(String) → ai.aP →
        //   ai.java:2019 拼 &msg=），不是 &cmd=。实机证据（r=15）：
        //   msg=0078... = "xcountrybuild 0 59"。之前一律当聊天广播，命令从未执行。
        if (params.msg && !xResult) {
          let text = decodeClientText(params.msg).trim();
          if (/^[a-z]x[a-z0-9_]/i.test(text) && !/^x/i.test(text)) text = text.slice(1);
          if (/^x[a-z0-9_]+/i.test(text)) {
            const cmdRes = xcommands.dispatchXCommand(xp, text, {
              resolvePlayer: id => accounts.findPlayer(id),
              enterMap: (p, id) => enterMapFor(p.id ?? mpid, id),
              onArenaMatch: queueArenaPush,
              players: accounts.state.players || [],
              persistTeam: (p) => accounts.updatePlayer(p.id, { teamLeader: p.teamLeader ?? null }),
            });
            if (cmdRes?.handled) {
              xResult = cmdRes;
              if (/^x(country|opencountry)/i.test(text)) {
                try { pushNationInfo(xp); } catch { /* ignore */ }
              }
            }
          }
        }
        if (params.msg && !xResult) chatResult = handleChatSend(xp, decodeClientText(params.msg), params.type);
        persistItems(xp);
        accounts.updatePlayer(xp.id, {
          title: xp.title, guildId: xp.guildId ?? null, nationId: xp.nationId ?? null,
          friends: xp.friends, mail: xp.mail, quests: xp.quests, activities: xp.activities,
          gold: xp.gold, goldLedger: xp.goldLedger, bag: xp.bag, worn: xp.worn,
          skills: xp.skills, level: xp.level, exp: xp.exp, expMax: xp.expMax,
          inventory: xp.inventory, equipment: xp.equipment,
          pets: xp.pets, activePetId: xp.activePetId,
          farm: xp.farm ?? null,
        });
      }
    }

    map.lastMove = {
      d: decoded.raw,
      queue: {
        valid: decoded.valid,
        pid: decoded.pid,
        count: decoded.count,
        commands: decoded.commands,
      },
      moved,
      pidMismatch,
      xResult, chatResult, actResults,
      up: params.up, a: params.a, b: params.b, t: params.t,
      teleport: params.teleport, type: params.type, cmd: params.cmd,
      at: Date.now(),
    };
    world.save();
  }
  // ★ 正确结构：客户端用 ai.a(byte[],Vector,StringBuffer) @4476 解析，
  //   空 payload 会 EOF→异常。见 protocol.moveAckResponse()。
  return moveAckResponse(Number.parseInt(params.r ?? '15', 10) === 106 ? 106 : 15);
}

// r=18 状态广播（ai.R() @ ai.java:6132）— 同上
export function handleBroadcast(params) {
  return ok(Buffer.alloc(0), 0, 18);
}

// r=20 背包列表（ai.a() @ ai.java:1937，响应由 bi.b case 通用处理）
// 空背包：[u8 20][i16 1][u8 count=0]
export function handleInventory(params) {
  // r=20 是 multipurpose 列表命令，请求 type 会写进 ai.bg（ai.a(int,byte,int) @1934）。
  // ★ 双分支（bi.b case 20）：
  //   type==100 → ai.x @4613 → be 列表 { a(u8) c(UTF) b(i32) }（邮件/系统消息）
  //   其它      → ai.w @4568 → ai.b(dis,Vector) @2631 → cf 列表
  const m = world.getMap(1);
  // 未带 type 时按邮件/系统消息（be）处理，保持默认入口兼容
  const type = params.type === undefined ? 100 : (Number.parseInt(params.type, 10) || 0);
  if (type === 100) {
    // 有角色时下发真实邮件；旧实现固定读地图模板 listItems，
    // 运营补发的金币/物品在客户端永远看不到。
    const pid = String(params.pid ?? '0');
    const acc = pid ? accounts.findPlayer(pid) : null;
    if (acc) return beListResponse(mailbox.protocolRows(acc));
    const rows = (m?.listItems || []).map(it => ({ a: it.a, c: it.c, b: it.b }));
    return beListResponse(rows);
  }
  // 背包窗：数据源从「地图静态 cfItems」改成**玩家真实背包**。
  // 行格式 cfListResponse 本就与 ai.b(dis,Vector) @2631 的 cf 读取顺序一致
  // （[i32 a][i32 b][utf c][utf e][utf f][i32 l..q][i32 h][i16 k][u8 s]
  //   [i64 丢弃][i64 r][u8 有物品? + bu]）。
  // 字段语义在客户端渲染层（bi.d(Vector) @9929）未逐一核实，这里只写
  // **确定**的三项：a=背包行 uid、b=defId、c=名字；h=数量，其余 0。
  const pid = String(params.pid ?? '0');
  const acc = pid ? accounts.findPlayer(pid) : null;
  // ★ 邮件详情：客户端点邮件时发 `r=20&type=<mailId>`（bi.java:9453），
  //   期望 cf 行：c=发件人、b=发件人 id、f=正文、t=附件 bu、
  //   l/m/n=金/银/铜、k=附件数量（ak.java:40-110）。
  //   以前这里落进“背包”分支，邮件详情显示成背包物品列表。
  if (acc && type > 0) {
    const mail = (acc.mail || []).find(x => Number(x.id) === type);
    if (mail) {
      const first = (mail.items || [])[0];
      const def = first ? (items.catalogDef(first.defId) || {}) : {};
      return cfListResponse([{
        a: Number(mail.id) || 0,
        b: Number(mail.fromPid) || 0,
        c: mail.fromName || '系统',
        e: mail.title || '',
        f: mail.body || '',
        l: Number(mail.gold) || 0,
        k: (mail.items || []).reduce((sum, x) => sum + (Number(x.count) || 1), 0),
        s: mail.readAt ? 1 : 0,
        r: Number(mail.at) || 0,
        item: first ? {
          type: 0, id: Number(first.defId) || 0, name: def.name || '',
          desc: def.desc || '', count: Number(first.count) || 1, slot: 0,
        } : null,
      }]);
    }
  }
  if (acc) {
    const rows = (acc.bag || []).map(it => {
      // 目录优先（服务端启动时 bootstrapContent 注入），单测/无内容包时回退地图清单
      const def = items.catalogDef(it.defId)
        || (m?.inventory || []).find(d => Number(d.id) === Number(it.defId))
        || {};
      return {
        a: Number(it.uid) || 0,
        b: Number(it.defId) || 0,
        c: def.name ?? `物品#${it.defId}`,
        e: def.desc ?? '',
        f: '',
        h: Number(it.count) || 1,
        // ★ s 是状态位：0=Unread、2=已接收、3=已删除、4=已拒收（bi.z() @9832 + 字符串 572-574）。
        //   普通背包物品必须是 1（无后缀），传 0 会让每件都显示 "(Unread)"。
        s: 1,
        // r = 获得时间（ms），客户端渲染成 "月/日 时:分"（cf.r → new Date(...)）
        r: Number(it.at) || 0,
        l: 0, m: 0, n: 0, o: 0, p: 0, q: 0, k: 0,
      };
    });
    return cfListResponse(rows);
  }
  return cfListResponse(m?.cfItems || []);
}

// r=22 物品操作（解析器 ai.f(byte[],StringBuffer) @ ai.java:4670）
// ★ 不是空包：客户端要读 i32 q、u8 动作、i16 命令数、可选 bu。
// 请求：pid、op(by2 动作)、id(n2 物品 id)  —— PROTOCOL §1
//
// 动作码：原版 op 枚举未逆向完整，这里只认四种确定语义，
// 其余一律按「无动作」回（action=0），保证客户端不卡死也不误操作：
//   1 = 穿装备   2 = 卸下   3 = 使用（药品）   4 = 丢弃
export function handleItemOp(params) {
  const pid = String(params.pid ?? '0');
  const map = mapOf(params);
  const acc = playerFor(pid, map);
  if (!acc) return itemOpResponse({});
  const op = Number.parseInt(params.op ?? '0', 10) || 0;
  const defId = Number.parseInt(params.id ?? '0', 10) || 0;

  // 客户端只带物品 id，不带 uid；按 defId 找到背包里那一行
  const bagRow = items.findInBagByDefId(acc, defId);
  if (!bagRow) return itemOpResponse({ action: 0 });

  if (op === 1) {
    const r = items.equip(acc, bagRow.uid);
    persistItems(acc);
    // 动作 2 = 客户端提示「已装备」（av.d(501)），附带该物品行
    return itemOpResponse({ action: r.ok ? 2 : 0, item: r.ok ? items.bagRowsOf(acc).find(x => x.uid === bagRow.uid) : null });
  }
  if (op === 2) {
    const r = items.unequip(acc, { uid: bagRow.uid });
    persistItems(acc);
    return itemOpResponse({ action: r.ok ? 3 : 0 });
  }
  if (op === 3) {
    const res = items.useItem(acc, bagRow.uid, { maxHp: maxHpOf(acc), maxMp: maxMpOf(acc) });
    persistItems(acc);
    const row = items.bagRowsOf(acc).find(x => x.uid === bagRow.uid) || null;
    return itemOpResponse({ action: res.ok ? 4 : 0, item: row });
  }
  if (op === 4) {
    items.removeItem(acc, bagRow.uid, Number.parseInt(params.cnt ?? '1', 10) || 1);
    persistItems(acc);
    return itemOpResponse({ action: 3 });
  }
  return itemOpResponse({ action: 0 });
}

// r=21 攻击指令（解析器 ai.e(byte[],StringBuffer) @ ai.java:4638）
// ★ 必须至少发 i16 n=0：客户端 readShort() 取命令数，空 payload 会 EOF→异常。
export function handleAttack(params) {
  return combatCommandResponse([]);
}

// r=23/24 列表（ai.q/t 解析器）
export function handleList23(params) {
  // r=23/24 列表（ai.s @ ai.java:4080 / ai.t @ ai.java:4109）
  const m = world.getMap(1);
  if (params.r === '24') {
    const by3 = Number.parseInt(params.type ?? m?.list24Type ?? '0', 10) || 0;
    return list24Response(by3, (m?.list24 || [])[0] || {});
  }
  return list23Response(m?.list23 || [], m?.list23Type ?? 0, m?.list23Head || [0, 0, 0]);
}

// 最近一次解码出的战斗日志（pid → {at, count, orders}），排障/校验用
const lastBattleLog = new Map();
export function battleLogOf(pid) {
  return lastBattleLog.get(String(pid)) || null;
}

// r=27 战报（ai.r() @ ai.java:3961）
export function handleBattleReport(params = {}) {
  // ★ 12-13 语义修正：r=27 不是「战斗掉落」，而是**国家战争**窗口。
  // 证据（ai.r @ ai.java:3961-4015 + bi.java:6934-6985）：
  //   mode 1 标题 av.d(407)+av.d(918)="已War state"，列 382 国家名 / 383 国力 /
  //          920 Military strength，行 = i32 a + UTF b + i16 c + i16 i；
  //   mode 2 标题 av.d(916)「See fighting」，行 = 3×UTF；
  //   mode 3 标题 av.d(917)「Information base」，行 = 3×UTF（据点/坐标，内容未提供）。
  //   请求构造 ai.a(byte type,int wmap,String warDate) @ ai.java:1620：
  //   type=1 带 wmap/warDate；type=2/3 只带 pid。
  // 以前把 r=33 的战利品塞进 mode1（国家名位置显示物品名）是错的。
  const type = Number.parseInt(params.type ?? '1', 10) || 1;
  if (type === 2) {
    // 战况：用已结算的战争报告（攻击方 / 胜方 / 储备金）；没有报告就空列表，
    // 客户端 `size<=0` 时不弹窗（bi.java:6962）。
    return battleReportResponse([], 2);
  }
  if (type === 3) {
    // 资料库（据点/坐标）：内容里没有据点表，返回空列表。
    return battleReportResponse([], 3);
  }
  const rows = social.warRows().map(r => ({
    a: r.nationId,
    b: r.name,
    c: Math.max(0, Math.min(32767, Math.trunc(r.treasury))),      // 国力（国库）
    i: Math.max(0, Math.min(32767, Math.trunc(r.troops))),        // 兵力（战争储备）
  }));
  return battleReportResponse(rows, 1);
}

// r=28 分类查询（ai.h() @ ai.java:5411）
export function handleQuery28(params) {
  // r=28 二级（安全）密码（ai.a(byte,String) @ ai.java:1600；
  // 客户端 bi.java:6863-6900 按 ai.b 返回的 code 分支）：
  //   type=1 设置/修改 → code=1（客户端弹「保存到手机/不保存」菜单）
  //   type=2 校验     → code=2（av.bs=true，解锁本次会话）
  //   code=3/4 是客户端本地开关（bo |= 16 / &= ~16），服务端不参与。
  // 响应格式 ai.b(byte[]) @ ai.java:3901：[u8 28][i16 status][UTF msg][u8 code]；
  // msg 在 status 判断之前读取，所以错误包也必须带 UTF。
  const pid = String(params.pid ?? '0');
  const player = pid ? accounts.findPlayer(pid) : null;
  const type = Number.parseInt(params.type ?? '0', 10) || 0;
  const pwd = String(params.pwd ?? '');
  if (!player) return confirmResponse('', 0, 0);   // 未登录：保持旧行为
  if (type === 1) {
    const r = accounts.setSecondaryPwd(player.uid, pwd);
    if (!r.ok) return Buffer.concat([u8(28), i16(-1), utf(r.error || '设置失败')]);
    return confirmResponse('', 1, 0);
  }
  if (type === 2) {
    const r = accounts.verifySecondaryPwd(player.uid, pwd);
    if (!r.ok) return Buffer.concat([u8(28), i16(-1), utf(r.error || '密码错误')]);
    return confirmResponse('', 2, 0);
  }
  return confirmResponse('', 0, 0);
}

// r=107 任务/成就列表（ai.o @ ai.java:3750）
// 任务状态来自 player.quests（quests.js）；没有角色时退回内容里的静态任务。
export function handleTaskList(params = {}) {
  const m = mapOf(params);
  const type = Number.parseInt(params.type ?? '1', 10);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  if (!acc) return taskListResponse(m?.tasks || [], type === 1 ? 1 : 0);

  const rows = quests.listQuests(acc).map(q => {
    const state = q.state === 'claimed' ? 3 : q.state === 'done' ? 2 : q.state === 'active' ? 1 : 0;
    const progress = Math.max(0, Math.min(255, Number(q.progress) || 0));
    const targetText = (q.targetDefIds || []).join(',');
    const reward = q.reward || {};
    const itemText = (reward.items || []).map(it => `${it.defId}x${it.count}`).join(' ');
    return {
      a: Number(q.id) || 0,
      b: state,
      c: q.name ?? '',
      d: q.desc ?? '',
      e: targetText,
      f: progress,
      g: Number(q.count) || 0,
      h: `经验${reward.exp ?? 0} 金币${reward.gold ?? 0} ${itemText}`.trim(),
      i: q.state === 'done' ? 1 : 0,
      m: Number(reward.exp) || 0,
      j: Number(reward.gold) || 0,
      k: Number(reward.items?.[0]?.defId) || 0,
      l: Number(reward.items?.[0]?.count) || 0,
      n: q.state === 'claimed' ? '已领取' : q.state === 'done' ? '可领取' : q.state === 'active' ? `${progress}/${q.count}` : '可接取',
    };
  });
  return taskListResponse(rows, type === 1 ? 1 : 0);
}

// 任务操作（HTTP/WS 调用；协议里 r107 只拉列表）。
export function handleQuestOp(params = {}) {
  const pid = String(params.pid ?? '0');
  const acc = playerFor(pid, mapOf(params));
  if (!acc) return { ok: false, reason: 'player_missing' };
  const op = String(params.op ?? '').toLowerCase();
  const id = Number.parseInt(params.id ?? params.qid ?? '0', 10) || 0;
  let r;
  if (op === 'accept') r = quests.accept(acc, id);
  else if (op === 'claim') r = quests.claim(acc, id);
  else return { ok: false, reason: 'bad_op' };
  if (r.ok) {
    const patch = { quests: acc.quests };
    if (op === 'claim') {
      patch.gold = acc.gold; patch.goldLedger = acc.goldLedger;
      patch.exp = acc.exp; patch.level = acc.level; patch.expMax = acc.expMax;
      patch.bag = acc.bag; patch.worn = acc.worn;
      patch.inventory = acc.inventory; patch.equipment = acc.equipment;
    }
    accounts.updatePlayer(pid, patch);
  }
  return r;
}

// ★ 分发器映射（12-13 再次校正）
//   case 43 → ai.j(byte[],StringBuffer) @5757 → ai.a(dis,true,false) @3632：
//     请求 ai.e(n2,n3) @2140 = `pid,petid,tid`，返回**被查看的宠物实体**
//     （petid=宠物 id，tid=所属角色；缺省用自己出战宠物）。
//   case 44 → ai.k(byte[],Vector) @2515 → int[12]：宠物融合预览（不是属性详情）
//   case 47 → ai.j(byte[],Vector) @2468 → aq 列表（竞技场对手）
// 之前把 43 当邮件列表、47 当 bv 列表是把 case 号看串了，已按分发器改正。
export function handlePetDetail(params = {}) {
  const m = mapOf(params);
  const pid = String(params.pid ?? '0');
  const p = accounts.findPlayer(pid);
  const ov = m?.petDetail || {};
  const wantedRaw = String(params.petid ?? '');
  const wanted = Number.parseInt(wantedRaw, 10);
  const targetPid = String(params.tid ?? '');
  let owner = p;
  let pet = null;
  const findIn = (player) => {
    if (!player || !wantedRaw) return null;
    return (player.pets || []).find(x => String(x.id) === wantedRaw
      || (Number.isFinite(wanted) && (Number(x.defId) === wanted || Number(x.id) === wanted))) || null;
  };
  pet = findIn(p);
  if (!pet && targetPid) {
    owner = accounts.findPlayer(targetPid);
    pet = findIn(owner);
  }
  if (!pet && wantedRaw) {
    // 跨角色查看：先按宠物字符串 id，再按 defId 回退。
    owner = (accounts.state.players || []).find(x => (x.pets || []).some(y => String(y.id) === wantedRaw)) || owner;
    pet = owner ? (owner.pets || []).find(y => String(y.id) === wantedRaw) : null;
    if (!pet && Number.isFinite(wanted)) {
      owner = (accounts.state.players || []).find(x => (x.pets || []).some(y => Number(y.defId) === wanted)) || owner;
      pet = owner ? (owner.pets || []).find(y => Number(y.defId) === wanted) : null;
    }
  }
  if (owner) {
    const d = pets.toDetail(owner, pet);
    if (d) {
      return petDetailResponse({
        ...ov,
        id: Number(pet?.defId) || Number(pet?.id) || 1,
        name: d.name,
        level: d.level,
        U: d.hp, V: d.mp, W: d.maxHp, X: d.maxMp,
        b: d.atk, k: d.def,
        skills: petSkillRows(pet),
      });
    }
  }
  return petDetailResponse({
    id: Number(p?.id ?? params.petid ?? 1) || 1,
    name: p?.name ?? ov.name ?? 'Pet',
    level: p?.level ?? ov.level ?? 1,
    ...ov,
  });
}

// r=44 宠物融合预览（ai.b @ ai.java:2510 → ai.k @2515）。
// ★ 纠正：r=44 不是「宠物属性详情」，请求明确带 pet1/pet2/type，
//   响应 int[12] 是融合结果（客户端 bi.java:11445-11465 的 bd 窗口）。
export function handlePetCombine(params = {}) {
  const pid = String(params.pid ?? '0');
  const p = accounts.findPlayer(pid);
  if (!p) return errorResponse(44, -104, '角色不存在');
  const pet1 = Number.parseInt(params.pet1 ?? '', 10);
  const pet2 = Number.parseInt(params.pet2 ?? '', 10);
  const type = Number.parseInt(params.type ?? '1', 10) || 1;
  // 老调用（没带 pet1/pet2）继续回当前出战宠物属性，避免窗口空数据。
  if (!Number.isFinite(pet1) || !Number.isFinite(pet2)) {
    const d = pets.toDetail(p);
    if (!d) return errorResponse(44, -105, '没有宠物');
    return petFusionResponse([1, d.level, d.hp, d.maxHp, d.mp, d.maxMp, d.atk, d.def, d.exp, 0, type, 0]);
  }
  const r = pets.previewCombine(p, pet1, pet2, type);
  if (!r.ok) {
    const msg = {
      pet1_missing: '主宠不存在', pet2_missing: '副宠不存在',
      same_pet: '不能选择同一只宠物', fusion_full: '融合位已满',
    }[r.reason] || '融合失败';
    return errorResponse(44, -106, msg);
  }
  return petFusionResponse(r.result);
}

// r=47 邮件/对手列表（r=44 已改为宠物融合，见 handlePetCombine）。
export function handleMail(params = {}) {
  const p = accounts.findPlayer(String(params.pid ?? '0'));
  // r=47 是「比武/竞技场对手列表」（bi.java:8052 "There are currently no contest"），
  // 不是邮件列表；邮件走 r20 type=100。字段格式恰好同为 aq 行，复用 mailListResponse。
  const players = accounts.state.players || [];
  const foes = p ? arena.opponentsOf(players, p.id, 20) : [];
  if (p) arenaRows.set(String(p.id), foes.map(f => Number(f.id)));
  if (foes.length) {
    return mailListResponse(foes.map(f => ({
      // aq 行的 g/h/i 在客户端是**报名费**（金/银/铜），不是 hp/atk/def
      // （b.java:190-200 的确认框按 g/h/i 显示「费用(金币/银币/铜币)」）。
      // 当前服务端 xapplymatch 不收费，所以这里发 0，避免把属性值当费用展示。
      a: f.id, b: 0, c: f.name, e: f.level, f: 0, g: 0, h: 0, i: 0,
      j: '', k: 0, l: '', m: 0, n: '', o: 0, p: 1, d: '', q: 0,
    })));
  }
  return mailListResponse(mapOf(params)?.contests || []);
}

// r=45/46 雇佣兵列表/操作（case 45 → ai.e @2262；case 46 → ai.d/ai.c @2235）
// 原版「雇佣兵」在单人游戏里就是可召唤的伙伴；这里映射为好友列表。
export function handleMercenary(params = {}) {
  const m = mapOf(params);
  const r = Number.parseInt(params.r ?? '45', 10);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  let rows = m?.mercenaries || [];
  if (acc) {
    rows = social.listFriends(acc)
      .map(id => accounts.findPlayer(id))
      .filter(Boolean)
      .map(f => ({
        id: Number(f.id) || 0, name: f.name ?? '',
        level: Number(f.level ?? 1), race: Number(f.race ?? 0),
        klass: Number(f.klass ?? 0), gender: Number(f.gender ?? 0),
        hp: Number(f.hp ?? 100), maxHp: maxHpOf(f),
        mp: Number(f.mp ?? 0), maxMp: maxMpOf(f),
      }));
  }
  if (r === 46) {
    return simplePlayerListResponse(46, rows.map(f => ({ id: f.id, name: f.name, klass: f.klass, level: f.level })));
  }
  return bvListResponse(r, rows);
}

// ── 第六批：分发器剩余可解析命令（12-05 续）───────────────────────

// r=79 技能详情（ai.i @5747 → ai.c(byte[],Vector,StringBuffer) @2824）
export function handleSkillDetail(params = {}) {
  const m = mapOf(params);
  const u = Number.parseInt(params.type ?? '0', 10) || 0;
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  if (acc) {
    const learned = skills.learnedOf(acc);
    const ids = learned.length ? learned.map(s => s.id) : skills.allSkillDefs().map(s => s.id);
    const rows = ids.map(id => {
      const def = skills.skillDef(id);
      if (!def) return null;
      const owned = learned.find(s => s.id === id);
      return {
        a: def.id, d: def.name, e: def.kind,
        b: def.attackType, c: def.round,
        o: def.useMP, p: def.maxLevel,
        f: def.power1, g: def.powerValue1, h: def.power2, i: def.powerValue2,
        j: def.crit, k: 0, l: 0, m: 0, n: 0, q: 0, r: 0, s: 0, t: 0,
        u: owned?.level ?? 0, v: 0,
        w: owned ? 1 : 0, x: def.reqLevel ?? 1, y: 0, z: def.useMP,
      };
    }).filter(Boolean);
    if (rows.length) return skillDetailResponse(rows, u & 0xff);
  }
  return skillDetailResponse(m?.skillDetails || [], u & 0xff);
}

// r=93 物品详情 / 商店目录（ai.a(Vector,byte[]) @6345）
//
// ★ 客户端商店购买链路：r93 返回的每条物品会写入 `bu.ae`（i32，物品定义 id），
//   购买时 r94 `mid=bu.ae`。所以商店目录必须在这里下发，而不是只在 r80。
//   `ab/ac/ad` 是三种货币价格（客户端买前会比对 ai.g.J/K/L）。
export function handleItemDetail(params = {}) {
  // r=93 寄售/拍卖搜索（ai.a(Vector,byte[]) @ ai.java:6377）。
  //   请求：`r=93&pid=&type=&value=&page=&psize=30&name=`（ai.a @2558）。
  //   响应：[u8 93][i16 status=1][u8 标记][u8 n] + n×(bu, i32 ae, UTF, u8 aa, i32 ab/ac/ad)
  //   客户端只有 status==1 才打开结果对话框（bi.java:8188），空结果由它自己提示。
  //   触发链：
  //     · 「My consignment items」(av.d(820)) → type=1 我的寄售
  //     · 搜索框确定 → type=2 + name
  //     · 结果对话框翻页 → type=3 / type=2（bi.java:15778）
  const m = mapOf(params);
  const pid = String(params.pid ?? '0');
  const type = Number.parseInt(params.type ?? '1', 10) || 1;
  const page = Math.max(0, Number.parseInt(params.page ?? '0', 10) || 0);
  const name = String(params.name ?? '').trim();
  const SIZE = 30; // 客户端 psize 恒 30（bi.java:2823/13821/15778）

  let rows = auction.list({ status: 'open' });
  if (type === 3) {
    // 过滤器搜索：value = av.e(byte[4]) 压包（av.java:1144），
    // 四个字节依次是 [部位, 品质, 等级段, 货币] 在数组 av.x/u/v/w 里的下标。
    // 过滤器菜单：bi.a(s) @ bi.java:1265-1310；确定后 bi.q() 发 r=93&type=3。
    const packed = Number.parseInt(params.value ?? '0', 10) || 0;
    const f = [(packed >>> 24) & 0xff, (packed >>> 16) & 0xff, (packed >>> 8) & 0xff, packed & 0xff];
    rows = rows.filter(a => matchesAuctionFilter(items.catalogDef(a.defId), f));
  }
  if (type === 1) {
    // 我的寄售
    rows = rows.filter(a => String(a.sellerPid) === pid);
  } else if (type === 2 && name) {
    // 按物品名搜索（客户端把输入框内容原样放进 name）
    rows = rows.filter(a => itemNameOf(a).includes(name) || String(a.name ?? '').includes(name));
  }
  // type=3 及无名搜索：全量（翻页由 page 决定）

  const start = page * SIZE;
  const slice = rows.slice(start, start + SIZE).map((a, i) => {
    const def = items.catalogDef(a.defId);
    return {
      ...def,
      id: Number(a.defId) || 0,
      name: def.name || a.name || '',
      desc: def.desc || '',
      // ae 就是挂单 id：r=94 购买/撤单会把它当 mid 回传（ai.d(byte,int,int)）。
      // 12-13 起挂单 id 是数字串；老数据 `auc_...` 转不成数字时退化为序号（只能看不能撤）。
      ae: Number.isFinite(Number(a.id)) ? Number(a.id) : start + i + 1,
      aa: Number(a.count) || 1,
      ab: Number(a.price) || 0,
      ac: 0,
      ad: 0,
    };
  });
  // 空结果就回 count=0：客户端 `bi.java:8188` 会自己提示「没有寄售请求」，
  // 不要退回静态样例（那会让过滤器/搜索结果失真）。
  // ★ status 决定客户端打开哪个结果窗：type=1（我的寄售）→ status=1 →
  //   cg(46)（标题「Consignment items have been」，选项只有撤销寄售）；
  //   type=2/3（搜索/过滤器）→ status=2 → cg(45)（标题「Exchange」，选项含
  //   `av.d(1)` 购买）。以前一律回 1，导致搜索别人的挂单也显示「撤销寄售」。
  const status = type === 1 ? 1 : 2;
  return itemDetailResponse(slice, type & 0xff, status);
}

function itemNameOf(listing = {}) {
  const def = items.catalogDef(listing.defId);
  return def?.name || listing.name || '';
}

const QUALITY_ORDER = ['普通', '精制', '稀有', '史诗'];
const LEVEL_RANGES = [[0, 9], [10, 19], [20, 29], [30, 39], [40, 49], [50, 59], [60, 999]];

/**
 * r=93 type=3 的四字节过滤（证据：av.x/u/v/w 的标签数组 @ av.java:1603-1606）。
 * 下标 0 = 「全部」；货币我们只支持金币，所以「银币/铜币」筛选必然为空。
 * 部位过滤暂不实现（av.x 的 38 个槽位名到 slot id 的映射未验证），只记录参数。
 */
function matchesAuctionFilter(def = {}, f = [0, 0, 0, 0]) {
  const [, qualityIdx, levelIdx, currencyIdx] = f;
  if (currencyIdx === 2 || currencyIdx === 3) return false;   // 银币/铜币
  if (qualityIdx > 0) {
    const want = QUALITY_ORDER[qualityIdx - 1];
    if (!want) return false;
    const q = String(def.qualityName ?? def.quality ?? '普通');
    if (q !== want) return false;
  }
  if (levelIdx > 0) {
    const range = LEVEL_RANGES[levelIdx - 1];
    if (!range) return false;
    const lv = Number(def.level ?? 1) || 1;
    if (lv < range[0] || lv > range[1]) return false;
  }
  return true;
}

// r=94 技能/物品操作结果（ai.q(byte[]) @6408）
//
// 全部是**拍卖/寄售**动作，不是商店买卖（商店购买走 ce type15 e=1/e=6）：
//   op=1：买 r=93 搜索到的挂单（Z @bi.java:15854，mid=bu.ae，ae 只在搜索行赋值）
//   op=2：撤回自己的寄售（av.d(839)，bi.java:15735/15743）
//   op=3：买 ao(88) 详情里的挂单（bi.java:2806，mid=au.a，&pos=）
//   op=4：撤销收购（av.d(827)，bi.java:1198，对象类型 au）
// 响应里的 action 决定客户端提示文案：1/3=购买 2=撤单 4=撤销收购。
export function handleCommandResult(params = {}) {
  const pid = String(params.pid ?? '0');
  const m = mapOf(params);
  const acc = pid ? playerFor(pid, m) : null;
  // 协议结构测试/无 pid 的探测包：回无副作用的成功动作。
  if (!acc) return commandResultResponse({ action: 1 });
  const op = Number.parseInt(params.op ?? '0', 10) || 0;
  const defId = Number.parseInt(params.mid ?? params.id ?? '0', 10) || 0;
  const rawCount = Number.parseInt(params.cnt ?? '0', 10) || 0;
  const count = rawCount > 0 ? rawCount : 1;
  if (!defId) return commandResultResponse({ action: 0 });

  if (op === 1) {
    // ★ 12-13 修正：op=1 不是「商店购买」，而是**买 r=93 搜索到的挂单**。
    //   客户端唯一来源：`Z(s,int)` @bi.java:15854（窗口 203 的确认）→
    //   `ai.d(1, bu.ae)`，而 bu 来自 cg(45) 对话框（bi.java:8219）的 `ai.t`。
    //   `bu.ae` 只在 r=93 搜索行里被赋值（ai.java:6393），商店 r=80 的 bu 没有 ae。
    //   真正的商店购买走 ce type15 e=1/e=6（客户端本地扣费后再上报）。
    const pos = Number.parseInt(params.pos ?? '0', 10) || 0;
    const open = auction.list({ status: 'open' });
    const listing = open.find(a => String(a.id) === String(defId)) || open[pos - 1] || null;
    const seller = listing ? accounts.findPlayer(listing.sellerPid) : null;
    const res = !listing
      ? { ok: false, reason: 'not_found' }
      : listing.mode === 'auction'
        ? auction.buyout(acc, listing.id)
        : (seller ? auction.buy(acc, seller, listing.id) : { ok: false, reason: 'seller_missing' });
    if (!res.ok) return commandResultResponse({ action: 0 });
    persistItems(acc);
    if (seller) persistItems(seller);
    accounts.updatePlayer(pid, { gold: acc.gold, goldLedger: acc.goldLedger });
    if (seller) accounts.updatePlayer(seller.id, { gold: seller.gold, goldLedger: seller.goldLedger });
    return commandResultResponse({ action: 1, item: items.catalogDef(listing?.defId ?? defId) });
  }
  if (op === 2) {
    // 客户端只有「Consignment withdrawn」(av.d(839)) 会发 op=2：
    // cg(14)/cg(46) 对话框的撤单按钮（bi.java:15735/15743），mid = au.a。
    // 以前这里当成「卖给商店」，会把别人的挂单 id 当物品 id。
    const pos = Number.parseInt(params.pos ?? '0', 10) || 0;
    const open = auction.list({ status: 'open' });
    const listing = open.find(a => String(a.id) === String(defId))
      || open[pos - 1] || null;
    if (!listing) return commandResultResponse({ action: 0 });
    const res = auction.cancel(acc, listing.id);
    if (!res.ok) return commandResultResponse({ action: 0 });
    persistItems(acc);
    accounts.updatePlayer(pid, { items: acc.items });
    return commandResultResponse({ action: 2 });
  }
  if (op === 3) {
    // 拍卖购买：客户端 bi.java:2806 发 `r=94&op=3&mid=<行 id>&cnt=..&pos=<列表序号>`。
    // 之前把 op=3 当成「上架」，购买会挂错单。
    const pos = Number.parseInt(params.pos ?? '0', 10) || 0;
    const open = auction.list({ status: 'open' });
    const listing = open.find(a => String(a.id) === String(defId)) || open[pos - 1] || null;
    const seller = listing ? accounts.findPlayer(listing.sellerPid) : null;
    const res = !listing
      ? { ok: false, reason: 'not_found' }
      : listing.mode === 'auction'
        ? auction.buyout(acc, listing.id)
        : (seller ? auction.buy(acc, seller, listing.id) : { ok: false, reason: 'seller_missing' });
    if (!res.ok) return commandResultResponse({ action: 0 });
    persistItems(acc);
    if (seller) persistItems(seller);
    accounts.updatePlayer(pid, { gold: acc.gold, goldLedger: acc.goldLedger });
    if (seller) accounts.updatePlayer(seller.id, { gold: seller.gold, goldLedger: seller.goldLedger });
    return commandResultResponse({ action: 3, item: items.catalogDef(listing?.defId ?? defId) });
  }
  if (op === 5) {
    // 服务端扩展：把物品挂到拍卖行（原客户端入口待抓包确认）。
    const price = Number.parseInt(params.price ?? '0', 10) || 0;
    const res = auction.sell(acc, {
      defId, count, price: price || undefined,
      mode: params.mode === 'auction' ? 'auction' : 'fixed',
      startPrice: Number.parseInt(params.start ?? params.startPrice ?? '0', 10) || null,
      buyoutPrice: Number.parseInt(params.buyout ?? params.buyoutPrice ?? '0', 10) || null,
      minIncrement: Number.parseInt(params.inc ?? params.minIncrement ?? '0', 10) || null,
      durationMs: Number.parseInt(params.duration ?? params.durationMs ?? '0', 10) || null,
    });
    if (!res.ok) return commandResultResponse({ action: 0 });
    persistItems(acc);
    return commandResultResponse({ action: 5 });
  }
  if (op === 4) {
    // 「Revoke the acquisition of」(av.d(827))：撤销**我的求购单**（r=95 kind=1 的 au.a）。
    // 先按求购单找（退还托管金币），找不到再回落到撤挂单。
    const myOrder = auction.listOrders({ buyerPid: pid, status: 'open' })
      .find(o => String(o.id) === String(defId));
    if (myOrder) {
      const r = auction.cancelOrder(acc, myOrder.id);
      accounts.updatePlayer(pid, { gold: acc.gold, goldLedger: acc.goldLedger });
      return commandResultResponse({ action: r.ok ? 4 : 0 });
    }
    // mid 可能是拍卖行列表序号（客户端 au.a 是数字），先按 id 找，
    // 找不到再按「我的挂单」序号回落。
    let res = auction.cancel(acc, defId);
    if (!res.ok) {
      const mine = auction.list({ status: 'open' })
        .filter(a => String(a.sellerPid) === String(acc.id));
      const target = mine[defId - 1] || mine.find(x => String(x.id) === String(defId));
      if (target) res = auction.cancel(acc, target.id);
    }
    if (!res.ok) return commandResultResponse({ action: 0 });
    persistItems(acc);
    return commandResultResponse({ action: 4 });
  }
  return commandResultResponse({ action: 0 });
}

// r=95 拍卖/寄售列表（ai.G(byte[],Vector) @6458）
export function handleAuction(params = {}) {
  const m = mapOf(params);
  // 分发器 case 95 按 kind 打开 ao(87/88/89)（bi.java:8280-8312），kind 原样回传。
  // 三列的来源在 `ao.f()` @ao.java:136-183：
  //   col0：87/89 = `au.c`（物品名），88 = `au.b`（供货方/卖家名）
  //   col1 label「剩余数量」(256+388) = `au.h`
  //   col2 label「单价」(834) = `au.a()` → av.a(e,f,g) 三币种金额
  //   详情面板里 `au.d` 的 label 是「需求」(471+388)
  // 所以行字段：a=id、h=剩余数量、d=需求数量、e/f/g=单价三币种。
  const kind = Number.parseInt(params.type ?? params.kind ?? '0', 10) || 0;
  const pid = String(params.pid ?? '0');
  const itemid = Number.parseInt(params.itemid ?? params.itemId ?? '0', 10) || 0;
  const page = Math.max(0, Number.parseInt(params.page ?? '0', 10) || 0);
  const SIZE = 15; // 客户端 psize 恒 15（ai.b @2553）

  // 经济只有金币：单价放 e，f/g 恒 0（av.a(e,f,g) 显示成「金」）。
  // 挂单/求购存的是**总价**，列标题是「单价」→ 除以数量。
  const rowOf = ({ id, count, need, price, name, by }) => {
    const n = Math.max(1, Number(count) || 1);
    const total = Math.max(0, Math.trunc(Number(price) || 0));
    return {
      a: Math.trunc(Number(id) || 0),
      h: n,
      d: Math.max(0, Math.trunc(Number(need) || 0)),
      e: Math.ceil(total / n) || 0,
      f: 0,
      g: 0,
      c: name || '',
      b: by || '',
    };
  };

  let rows;
  if (kind === 1) {
    // 我的求购（标题 av.d(821)；col0 = 物品名）
    rows = auction.listOrders({ buyerPid: pid }).map(o => rowOf({
      id: o.id, count: o.count, need: o.count, price: o.price,
      name: o.name || items.catalogDef(o.defId)?.name || '',
    }));
  } else if (kind === 2) {
    // 供货列表（标题 av.d(831)；col0 = 供货方/卖家名）
    rows = auction.list({ status: 'open' })
      .filter(a => !itemid || Number(a.defId) === itemid)
      .map(a => rowOf({
        id: a.id, count: a.count, need: 0, price: a.price,
        name: itemNameOf(a), by: a.sellerName || '',
      }));
  } else if (kind === 3) {
    // 需求单（标题 av.d(832)「Demand order」；col0 = 物品名）
    // ★ 菜单文案 t4 822 的英文是 "Newly acquired information"，但窗口标题与列定义
    //   来自 ao.java:143-152/165-171：这是**别人的求购单列表**，不是成交记录。
    rows = auction.listOrders({ status: 'open' }).map(o => rowOf({
      id: o.id, count: o.count, need: o.count, price: o.price,
      name: o.name || items.catalogDef(o.defId)?.name || '',
      by: o.buyerName || '',
    }));
  } else {
    // 兜底（客户端会按 kind=0 打开 ao(0)？正常不会）：全部在售
    rows = auction.list({ status: 'open' }).map(a => rowOf({
      id: a.id, count: a.count, need: 0, price: a.price,
      name: itemNameOf(a), by: a.sellerName || '',
    }));
  }

  const slice = rows.slice(page * SIZE, page * SIZE + SIZE);
  if (!slice.length && !rows.length) {
    const configured = Array.isArray(m?.auctions) ? m.auctions : [];
    if (configured.length) {
      return auctionListResponse(configured.map((x, i) => ({ a: i + 1, ...x })), kind);
    }
  }
  return auctionListResponse(slice, kind);
}

// r=96 宝石/合成（ai.H(byte[],Vector) @6495）
export function handleGem(params = {}) {
  const m = mapOf(params);
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  const doCombine = String(params.op ?? params.type ?? '') === 'combine' || params.combine === '1';
  if (acc && doCombine) {
    const type = Number.parseInt(params.hid ?? params.gemType ?? '1', 10) || 1;
    const level = Number.parseInt(params.level ?? params.value ?? '1', 10) || 1;
    const r = gems.combine(acc, { type, level });
    if (r.ok) accounts.updatePlayer(pid, { gems: acc.gems });
    return gemListResponse({
      rows: gems.list(acc).map(g => ({ a: Number(g.type) * 100 + Number(g.level), b: gemName(g), d: Number(g.count) || 0 })),
      single: r.ok ? { a: Number(r.gem.type) * 100 + Number(r.gem.level), b: gemName(r.gem), c: '合成成功' } : null,
    });
  }
  if (acc) {
    return gemListResponse({
      rows: gems.list(acc).map(g => ({ a: Number(g.type) * 100 + Number(g.level), b: gemName(g), d: Number(g.count) || 0 })),
    });
  }
  return gemListResponse({ rows: m?.gems || [] });
}

function gemName(g = {}) {
  const colors = ['', '红', '蓝', '绿', '黄', '紫', '橙', '青', '白'];
  return `${colors[Number(g.type) || 1] || '宝'}石 Lv${Number(g.level) || 1}`;
}

// r=97 进入商店（ai.a(byte[]) @2592）
export function handleShopEnter(params = {}) {
  const shop = Number.parseInt(params.shop ?? '0', 10) || 0;
  return shopEnterResponse(shop, -1);
}

// r=98 离开商店（ai.a(byte[],StringBuffer) @2612）
export function handleShopLeave(params = {}) {
  return shopLeaveResponse(0);
}

// r=77 地图/属性更新（ai.l(byte[]) @4586 → ai.m(dis) @3352）
export function handleMapUpdate(params = {}) {
  return mapUpdateResponse(mapOf(params)?.mapUpdates || []);
}

// r=81 物品使用结果（ai.u(byte[],Vector) @4185，count 在 status 位置）
// 请求：pid、item（av.b(nArray) → 物品 id 列表，兼容 , | : 空格 分隔）
// 语义：真正消耗背包里的药品并回血/回蓝，再把剩余物品行回给客户端刷新面板。
export function handleItemUse(params = {}) {
  const pid = String(params.pid ?? '0');
  const acc = playerFor(pid, mapOf(params));
  if (!acc) return itemUseResponse([]);

  const ids = String(params.item ?? params.items ?? '')
    .split(/[^0-9]+/)
    .map(x => Number.parseInt(x, 10))
    .filter(n => Number.isFinite(n) && n > 0);

  const used = [];
  for (const defId of ids) {
    const row = items.findInBagByDefId(acc, defId);
    if (!row) continue;
    const res = items.useItem(acc, row.uid, { maxHp: maxHpOf(acc), maxMp: maxMpOf(acc) });
    if (!res.ok) continue;
    const after = items.bagRowsOf(acc).find(x => x.uid === row.uid);
    if (after) used.push(after);
  }
  if (used.length) persistItems(acc);
  return itemUseResponse(used);
}

// r=92 寄售/购买确认（ai.k(byte[],StringBuffer) @6333）
//
// ★ 语义修正（12-13）：r=92 不是技能操作。客户端只有两条路径会发它，
//   都在「确认」对话框的回调里（bi.java:2771、2870）：
//     · cg(14) 标题 av.d(816)="Consignment items" → type=1 上架寄售
//     · cg(46) 标题 av.d(1247) → type=2 购买
//   两者的 sl 都是 `ai.a(byte,short,int,int,int,int)` @ai.java:1264 生成的
//   **19 字节命令的大写 hex**（av.d(byte[]) @ av.java:819）：
//     [0]     物品 i（客户端内部字段，byte 截断，服务端不用）
//     [1..2]  u16 数量（bu.aa）
//     [3..6]  i32 金（bu.ab）
//     [7..10] i32 银（bu.ac）
//     [11..14]i32 铜（bu.ad）
//     [15..18]i32 物品定义 id（bu.l = 行首 u16，av.c(short)）
//   金额来自 `bu.a(g,s,c,count)` @bu.java:611（ab/ac/ad=价格三分量，aa=数量）。
//   校验顺序也与货币一致：`av.b(g,s,c)` 归一化后比 ai.g.J/K/L（金/银/铜，attr 15/16/17）。
//   技能学习根本不走这里——它是 `ce.b(f,g,pid,e)` 排进心跳命令块（bi.java:16714）。
//
// 响应（ai.k @ ai.java:6333）：[u8 92][i16 status][UTF msg][u8 result][i16 n][12B×n]
//   status<0 时客户端直接读 UTF 弹框并关窗；成功时 result=0，窗口关闭后重新拉列表。
export function handleAuctionConfirm(params = {}) {
  const pid = String(params.pid ?? '0');
  const type = Number.parseInt(params.type ?? '0', 10) || 0;
  const hex = String(params.sl ?? '').trim();
  // 无 sl 的探测请求：回 8 字节空成功包（保持历史测试/脚本兼容）。
  if (!hex) return skillOpResponse('', 0, []);

  const acc = accounts.findPlayer(pid);
  if (!acc) return skillOpError('角色不存在');
  if (!/^[0-9a-fA-F]{38}$/.test(hex)) return skillOpError('请求格式错误');

  const b = Buffer.from(hex, 'hex');
  const count = Math.max(1, b.readUInt16BE(1));
  const gold = b.readInt32BE(3);
  const silver = b.readInt32BE(7);
  const copper = b.readInt32BE(11);
  const defId = b.readInt32BE(15);
  if (!defId) return skillOpError('物品不存在');
  // 三币种折算成金：1 金 = 100 银 = 10000 铜（economy.EXCHANGE_RATES 1to2/1to3/2to3）。
  const total = Math.max(0, gold) + Math.floor(Math.max(0, silver) / 100)
    + Math.floor(Math.max(0, copper) / 10000);

  if (type === 1) {
    const r = auction.sell(acc, { defId, count, price: Math.max(1, total) });
    if (!r.ok) return skillOpError(auctionReason(r.reason));
    // ★ 上架会从 acc.bag 扣物品（auction.sell → items.removeItem），
    //   这里必须同步 + 落库，否则重登后物品回来 = 无限复制。
    items.syncPlayerRows(acc);
    persistItems(acc);
    accounts.updatePlayer(pid, { gold: acc.gold, goldLedger: acc.goldLedger });
    return skillOpResponse('', 0, []);
  }
  if (type === 2) {
    // 「Acquisition Agent」(av.d(818)) 的确认 = **发布求购**，不是买现有挂单。
    // 买挂单走 r=94 op=1/3（mid=au.a）。这里托管金币并登记求购单。
    const r = auction.placeOrder(acc, { defId, count, price: Math.max(1, total) });
    accounts.updatePlayer(pid, { gold: acc.gold, goldLedger: acc.goldLedger });
    if (!r.ok) return skillOpError(auctionReason(r.reason));
    return skillOpResponse('', 0, []);
  }
  return skillOpError('未知操作');
}

function auctionReason(reason) {
  switch (reason) {
    case 'not_enough_items': return '背包里没有足够的物品';
    case 'bound': return '该物品不可交易';
    case 'not_found': return '该商品已售罄';
    case 'expired': return '该挂单已过期';
    case 'own_listing': return '不能购买自己的寄售';
    case 'seller_missing': return '卖家不在线';
    case 'insufficient_gold': return '金币不足';
    case 'insufficient_money': return '金币不足';
    case 'bad_end_at': return '挂单时间无效';
    default: return '操作失败';
  }
}

/** 错误包：status<0 + UTF 消息（ai.k 会提前返回，客户端直接弹框）。 */
function skillOpError(msg) {
  return Buffer.concat([u8(92), i16(-1), utf(msg)]);
}

// 旧名保留（测试/脚本引用）。
export const handleSkillOp = handleAuctionConfirm;

// r=48 排行对列表（ai.i(byte[],Vector) @2433）
export function handleRank48(params = {}) {
  const m = mapOf(params);
  const configured = m?.rank48 || [];
  const pid = String(params.pid ?? '0');
  const top = arena.rankRows(accounts.state.players || [], 50);
  if (!top.length) return rankPairListResponse(configured);
  const rows = top.map(r => ({
    a: r.rank,
    b: r.name,
    c: r.level,
    d: r.guildId ? (social.listGuilds().find(g => g.id === r.guildId)?.name ?? '') : '',
  }));
  const idx = top.findIndex(r => String(r.id) === pid);
  return rankPairListResponse(rows, Math.max(0, Math.min(255, Math.floor(idx / 10))));
}

// r=49 竞技场信息（ai.n(byte[],Vector) @3006）
export function handleArenaInfo(params = {}) {
  const m = mapOf(params);
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  const top = arena.rankRows(accounts.state.players || [], 200);
  const myRank = top.findIndex(r => String(r.id) === pid);
  const points = Number(acc?.arenaPoints ?? 0) || 0;
  const items = (m?.arenaItems || []).length ? m.arenaItems : [];
  return arenaInfoResponse(items, myRank >= 0 ? myRank + 1 : 0, points);
}

// 竞技场匹配（HTTP/WS 调用）：排队 → 立即尝试配对。
export function handleArenaQueue(params = {}) {
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  if (!acc) return { ok: false, reason: 'player_missing' };
  arena.enqueue(pid, Number(acc.level ?? 1) || 1, Number(acc.arenaPoints ?? 0) || 0);
  const match = arena.tryMatch(pid);
  return match
    ? { ok: true, matched: true, opponent: match.opponent }
    : { ok: true, matched: false, queued: arena.queued(pid) };
}

// ── 家园/温泉（r=51 type=1 仓库 / type=2 温泉；r=52 温泉可领物品）──
// 客户端证据：
//   ai.a((byte)1) → r=51&type=1&pid（bi.java:9026 浏览家园仓库）
//   ai.a((byte)2) → r=51&type=2&pid（bi.java:9075 升级温泉）
//   ai.I()        → r=52&pid（bi.java:9082 领取温泉物品）
// 响应解析：
//   ai.m @ ai.java:2976 → bt(k,a,b,c,d,j,e,f,g,h,i)
//   ai.l @ ai.java:2951 → [i32 id, UTF 名称] 列表
// 注意：r=51/52 在客户端**只**用于家园/温泉（全工程没有第二个 r=51/52
// 请求构造点），旧实现把它当竞技场详情/排行，属于误标。
export function handleHomeInfo(params = {}) {
  const p = accounts.findPlayer(String(params.pid ?? '0'));
  const type = Number.parseInt(params.type ?? '1', 10) || 1;
  if (!p) return arenaDetailResponse({ k: type, b: 1 });
  const h = homeOf(p);
  const level = type === 1 ? h.warehouseLevel : h.spaLevel;
  return arenaDetailResponse({
    k: type, a: 0,
    // bt.a() 显示 `b-1` 为当前等级、b 为下一级（bt.java:30-39）
    b: Math.max(1, Math.min(255, Number(level) + 1)),
    c: type === 1 ? 30 : 60,          // 升级时长（分钟）
    d: type === 1 ? 0 : SPA_ITEMS[0].id,
    j: type === 1 ? '' : SPA_ITEMS[0].name,
    e: 0, f: 1000, g: 0, h: 0,
    i: 0,                              // >0 = 正在升级
  });
}

// r=51 旧名保留：无家园玩家请求时走竞技场详情（避免旧调用点断裂）。
export function handleArenaDetail(params = {}) {
  if (params.pid != null && params.type != null) return handleHomeInfo(params);
  return arenaDetailResponse(mapOf(params)?.arenaDetail || {});
}

// r=52 温泉可领物品（有 pid 且能查到玩家时）；否则保留排行行旧行为。
export function handleRank52(params = {}) {
  const pid = params.pid == null ? '' : String(params.pid);
  if (pid && accounts.findPlayer(pid)) {
    return rankListResponse(SPA_ITEMS.map(it => ({ a: it.id, b: it.name })));
  }
  const m = mapOf(params);
  const top = arena.rankRows(accounts.state.players || [], 50);
  if (!top.length) return rankListResponse(m?.rank52 || []);
  return rankListResponse(top.map(r => ({ a: r.rank, b: r.name })));
}

// r=33 战斗结算/结束（ai.h(byte[],StringBuffer) @5411）
// 返回 head=33；by2=1 → 客户端 ai.h 返回 11（回地图）。
export function handleBattleEnd(params = {}) {
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  // 没有角色就没有任何可结算的东西：回空成功包，避免脏 pid 走到发奖逻辑。
  if (!acc) {
    return battleEndResponse({ status: 1, by2: 1, exp: 0, gold: 0, inventory: [] });
  }
  // ★ 先 peek 会话类型，不要提前 end：permit 校验失败时不能把一场正在进行的
  //   服务端战斗顺手结束掉（尤其是 PvP）。
  const active = battles.get(pid);
  const activeKind = active?.kind || null;
  // ★ r=33 不带 map 参数（客户端只回 pid/bs/mgid/p/seed）。以前 mapOf()
  //   默认成 1，导致非 1 号地图（副本/野外）的战斗凭证因 `reason=map`
  //   被 strict 拒绝 → 击杀不推进任务。这里按「permit 签发地图 > 会话地图」
  //   回填，permit 本身就是服务端按当时地图签的，可信。
  let map = mapOf(params);
  if (params.map == null) {
    const livePermit = battlePermits.get(pid);
    const sess = sessions.get(pid);
    const liveMapId = Number(livePermit?.mapId ?? sess?.mapId ?? 0) || 0;
    if (liveMapId && Number(map?.id) !== liveMapId) {
      map = world.getMap(liveMapId) || map;
    }
  }

  // 纯 PvP 重发：客户端 PvP 的 r=33 只带 bid（ai.a(cr,int) 的 `i==1` 分支），
  // 会话已经结束 → active=null。直接回空结算，不重复发奖。
  if (!active && params.bid != null && params.mgid == null && params.seed == null) {
    return battleEndResponse({ status: 1, by2: 1, exp: 0, gold: 0, inventory: [] });
  }

  const isPvp = activeKind === 'pvp';
  const serverPve = activeKind === 'pve';
  // 客户端本地 PvE：服务端没有战斗会话（active=null），或虽然开了会话但
  // 请求里带 mgid/seed（说明是客户端结算而不是服务端回合）。
  const clientPve = !isPvp && (!serverPve || params.mgid != null || params.seed != null);

  // 结算结果码（1=我方全灭、2=敌方全灭；handlers 后面还会用到 bs）
  const bs = Number.parseInt(params.bs ?? '0', 10);
  const victory = bs === 2;

  // ── 一次性战斗凭证（12-11 P0）────────────────────────────────────
  // 必须先验 permit 再 claim，避免攻击者用任意 bid 预先占掉幂等键。
  let permit = null;
  if (clientPve) {
    const mode = battlePermitMode();
    if (mode !== 'off') {
      const v = battlePermits.verify(pid, {
        mapId: map?.id ?? null,
        groupId: params.mgid ?? null,
        seed: params.seed ?? null,
      });
      if (!v.ok) {
        // 同一张 permit 的重复 r=33：保持幂等语义，回空结算（不是错误）。
        if (v.reason === 'consumed') {
          return battleEndResponse({ status: 1, by2: 1, exp: 0, gold: 0, inventory: [] });
        }
        const permitSeed = v.permit?.seed ?? null;
        console.warn('[battle] permit', pid, 'reason', v.reason,
          'map', map?.id ?? null, 'mgid', params.mgid ?? null,
          'seed', params.seed ?? null, 'permitSeed', permitSeed,
          'permitMap', v.permit?.mapId ?? null, 'permitGroup', v.permit?.groupId ?? null);
        lastBattleLog.set(pid, {
          at: Date.now(), rejected: 'permit', reason: v.reason,
          seedMismatch: v.reason === 'seed',
          seed: { expected: permitSeed, reported: Number(params.seed) || 0 },
          mgid: params.mgid ?? null,
        });
        if (mode === 'strict') {
          return errorResponse(33, -112, `战斗凭证无效(${v.reason})`);
        }
        console.warn('[battle] permit check failed (warn):', pid, v.reason);
      } else {
        permit = v.permit;
      }
    }
  }

  // ── 结算幂等（12-10 / 12-11）─────────────────────────────────────
  // 客户端 PvE 的 r=33 **没有 bid**（ai.a(cr,int) 的非 PvP 分支），所以用
  // permit.id 作为每场战斗的幂等键；否则 pid:nosession 会把 5 分钟内第二场
  // 正常战斗也当成重发。PvP / 服务端回合仍用 bid。
  const bid = clientPve && permit ? permit.id : (params.bid ?? active?.bid ?? null);
  if (!battles.claimSettlement(pid, bid)) {
    return battleEndResponse({ status: 1, by2: 1, exp: 0, gold: 0, inventory: [] });
  }
  if (clientPve && permit) {
    const consumed = battlePermits.consume(pid, {
      mapId: map?.id ?? null,
      groupId: params.mgid ?? permit.groupId ?? null,
      seed: params.seed ?? null,
    });
    if (!consumed.ok) {
      if (consumed.reason === 'consumed') {
        return battleEndResponse({ status: 1, by2: 1, exp: 0, gold: 0, inventory: [] });
      }
      return errorResponse(33, -112, `战斗凭证无效(${consumed.reason})`);
    }
    permit = consumed.permit;
  }
  // ── 客户端战斗日志（r=33 的 p，TEA 打包）──────────────────────────
  // 证据：ai.java:2050-2095 —— p = an(("0"+seed+bZ).getBytes()) 混淆后的
  //      ce.b(Vector)（每条 4 字节 [type][e][f][g]）。
  // 解出来的东西就是**整场战斗的动作序列**，配上 seed 可以重放。
  // 默认只记录不判定（真实客户端样本还没采到），EMPIRE_VERIFY_BATTLE=1 时做基础校验。
  let battleLog = null;
  if (params.p) {
    const seed = params.seed ?? result?.seed ?? '0';
    const bZ = clientSecrets.get(String(acc?.uid ?? '')) ?? params.s ?? '0';
    const open = unsealBytes(params.p, seed, bZ);
    if (open.valid) {
      const decoded = decodeBattleOrders(open.bytes.toString('hex'));
      battleLog = {
        bytes: open.declaredLength,
        orders: decoded.orders,
        count: decoded.orders.length,
      };
      // 战斗动作序列（含宠物槽位 10/14 的技能 type55），用于核对宠物主动技能。
      console.log('[battle-orders]', pid, JSON.stringify(decoded.orders));

      if (process.env.EMPIRE_VERIFY_BATTLE === '1') {
        // 基础校验：报胜却没有攻击/技能动作，视为可疑（只记日志，不惩罚）
        const acted = decoded.orders.some(o => o.type === 51 || o.type === 55 || o.type === 56);
        if (bs === 2 && !acted) {
          console.warn('[battle] suspicious victory without action:', pid, JSON.stringify(battleLog.orders));
        }
      }
    } else {
      battleLog = { decodeFailed: true, reason: open.reason };
      if (process.env.EMPIRE_VERIFY_BATTLE === '1') {
        console.warn('[battle] p decode failed:', pid, open.reason);
      }
    }
  }

  // ── 结算声明硬校验（12-13）───────────────────────────────────────
  // 只拒「可证明不可能」的声明：血量越界、报胜却没有出手动作、
  // （严格模式）报胜却不带战斗日志。判定放在发奖/掉落之前，所以拒绝时无副作用。
  const claimCheck = verifyBattleClaim({
    victory,
    reportedHp: params.ehp,
    orders: battleLog?.orders || [],
    hasLog: !!(battleLog && !battleLog.decodeFailed && (battleLog.orders || []).length > 0),
    strict: process.env.EMPIRE_VERIFY_BATTLE === '1',
  });
  if (!claimCheck.ok) {
    lastBattleLog.set(pid, {
      at: Date.now(), rejected: 'claim', reason: claimCheck.reason,
      reportedHp: params.ehp ?? null, bs,
      logCount: battleLog?.orders?.length ?? 0,
    });
    return errorResponse(33, -113, `结算声明无效(${claimCheck.reason})`);
  }

  // permit/幂等都通过后才真正结束服务端战斗会话。
  const result = battles.end(pid);
  const effectiveGroupId = Number(permit?.groupId ?? params.mgid ?? result?.groupId ?? 0) || 0;
  // ★ PvE 战斗由客户端本地模拟（i() 存指令 → cr.a() 播脚本），服务端会话可能
  //   一轮都没跑。真实结果以 r=33 请求里的 bs 为准（cr.c：1=我方全灭 2=敌方全灭
  //   3=同归于尽 4=30回合 5=继续），经验/金币按怪物组定义计算。
  let exp = result?.exp || 0;
  let gold = result?.gold || 0;
  const groups = map?.monsterGroups || [];
  const group = groups.find(g => Number(g.id) === Number(effectiveGroupId))
    || (effectiveGroupId ? null : groups[0]);
  if (victory && exp + gold === 0) {
    for (const mem of group?.members || []) {
      const def = (map?.monsterDefs || []).find(d => Number(d.id) === Number(mem.id));
      const lv = Number(def?.level ?? 1) || 1;
      exp += 6 + lv * 4;
      gold += 3 + lv * 2;
    }
  }

  // ── 掉落（12-10）───────────────────────────────────────────────
  // 只看胜利才 roll；物品直接进 bag，并把「本场获得的物品行」塞进 r=33 的
  // inventory 段（protocol.battleEndResponse 早就有这个参数，原版就是这么下发的）。
  let lootRows = [];
  let looted = [];
  if (victory && acc) {
    const rolled = rollLoot({
      defs: map?.monsterDefs || [],
      members: group?.members || [],
      group,
    });
    looted = rolled.items;
    if (rolled.items.length) {
      const me = playerFor(pid, map);
      const rows = items.bagRowsOf(me);
      const touched = [];
      for (const it of rolled.items) {
        items.addItem(me, it.defId, it.count);
        touched.push(it.defId);
      }
      items.syncPlayerRows(me);
      persistItems(me);
      // 回包只带本次新增的物品行（客户端据此弹"获得物品"）
      lootRows = items.bagRowsOf(me).filter(r => touched.includes(Number(r.id)));
    }
  }

  // ── 战斗种子校验（ai.aF）──────────────────────────────────────────
  // 客户端结算时把 `seed=` 回传（ai.java:2085），它必须等于我们下发的 aF。
  // 不一致说明：a) 客户端用了别的种子（改包/别的战斗）b) 我们 r13 下发漂移。
  // 只记录不惩罚（默认），EMPIRE_VERIFY_BATTLE=1 时降级为警告日志。
  let seedMismatch = false;
  const expectedSeed = Number(seedOfPlayer(acc, pid)) || 0;
  const reportedSeed = Number(params.seed);
  if (Number.isFinite(reportedSeed) && expectedSeed && reportedSeed !== expectedSeed) {
    seedMismatch = true;
    if (process.env.EMPIRE_VERIFY_BATTLE === '1') {
      console.warn('[battle] seed mismatch:', pid, `expected=${expectedSeed} got=${reportedSeed}`);
    }
  }
  // 结算后轮换种子：下一场战斗换一套随机序列
  if (acc) accounts.updatePlayer(acc.id ?? pid, { battleSeed: battleSeed() });

  // 有 p 或种子不符时都留一份可观测记录（排障/校验用）
  if (battleLog || seedMismatch) {
    const entry = {
      at: Date.now(), seedMismatch, seed: { expected: expectedSeed, reported: reportedSeed }, ...(battleLog || {}),
    };
    // 逐回合重放（默认关）：需要把怪物属性按客户端语义还原，当前内容表只是近似值，
    // 所以只在显式打开 EMPIRE_VERIFY_BATTLE=1 时对照 ehp，不当作硬判定。
    if (battleLog?.orders?.length && process.env.EMPIRE_VERIFY_BATTLE === '1' && !seedMismatch) {
      try {
        const group = groups.find(g => Number(g.id) === Number(effectiveGroupId))
          || (effectiveGroupId ? null : groups[0]);
        const sides = new Map([[15, fighterOf(acc || {})]]);
        for (const [i, mem] of (group?.members || []).entries()) {
          const def = (map?.monsterDefs || []).find(d => Number(d.id) === Number(mem.id)) || {};
          const lv = Number(def.level ?? 1) || 1;
          sides.set(i * 2, {
            [ID.HP]: Number(def.hp ?? lv * 10) || lv * 10,
            [ID.MAX_HP]: Number(def.hp ?? lv * 10) || lv * 10,
            [ID.LEVEL]: lv,
            [ID.MELEE_ATK]: 4 + lv * 2,
            [ID.MELEE_DEF]: Math.floor(lv / 2),
            [ID.HIT]: 80 + lv,
            [ID.DODGE]: 3 + Math.floor(lv / 3),
            npc: true,
          });
        }
        const rp = replayBattle({ seed: expectedSeed, orders: battleLog.orders, sides });
        const target = sides.get(0);
        const v = verifySettlement({
          predictedHp: rp.hp.get(0),
          reportedHp: params.ehp,
          tolerance: target ? Math.floor(Number(target[ID.MAX_HP]) * 0.05) : 0,
        });
        entry.replay = { consistent: v.consistent, delta: v.delta, calls: rp.rngCalls };
        if (!v.consistent) console.warn('[battle] replay mismatch:', pid, JSON.stringify(entry.replay));
      } catch (e) {
        entry.replay = { error: String(e.message || e) };
      }
    }
    lastBattleLog.set(String(pid), entry);
  }

  // PvP：服务端权威，双方都要落库（客户端 r=33 只报自己的结果码）
  if (result?.kind === 'pvp') {
    settlePvp(acc, pid, result);
    return battleEndResponse({ status: 1, by2: 1, exp, gold, inventory: lootRows });
  }

  if (acc) {
    const level = Number(acc.level ?? 1) || 1;
    const maxHp = maxHpOf(acc);
    const maxMp = maxMpOf(acc);
    // 经验曲线用官方资料库的表（level.js），支持一次连升多级
    const lv = applyExp(acc, exp);
    // 金币统一走账本（ref 用 permit.id，重放不会重复加钱）
    if (gold > 0) {
      grantGold(acc, gold, {
        reason: 'battle_victory',
        ref: permit?.id ? `battle:${permit.id}` : null,
      });
    }
    // ── 任务进度：击杀 + 拾取 ─────────────────────────────────────
    // 组成员在 V2 内容是 {id,flag}；内置默认世界是裸数字。两种都要取到 defId，
    // 否则默认世界的击杀永远推不动任务（bug：map 2 战斗 progress 恒为 0）。
    const killed = victory
      ? (group?.members || []).map(m => Number(m && typeof m === 'object' ? m.id : m)).filter(Boolean)
      : [];
    const questChanges = [
      ...(killed.length ? quests.onKill(acc, killed) : []),
      ...looted.flatMap(it => quests.onItemGain(acc, it.defId, it.count)),
    ];
    // ★ 残血持久化（12-10）：药品系统上线后，战斗后不再无条件回满。
    //   hp 只作「当前值」写入，上限由 stats.maxHpOf（等级+装备）决定，
    //   所以历史上那个「残血被当成上限」的 bug 不会再复现。
    const reportedHp = Number(params.hp);
    const reportedMp = Number(params.mp);
    const hp = Number.isFinite(reportedHp) && reportedHp > 0
      ? Math.min(maxHp, Math.floor(reportedHp))
      : (result?.hp > 0 ? Math.min(maxHp, Math.floor(result.hp)) : maxHp);
    const mp = Number.isFinite(reportedMp) && reportedMp >= 0
      ? Math.min(maxMp, Math.floor(reportedMp))
      : (result?.mp >= 0 ? Math.min(maxMp, Math.floor(result.mp)) : maxMp);

    const patch = {
      hp: Math.max(1, hp),
      mp: Math.max(0, mp),
      gold: goldOf(acc),
      goldLedger: acc.goldLedger,
      quests: acc.quests,
    };
    if (questChanges.length) patch.questChanges = questChanges;
    patch.level = lv.level;
    patch.exp = lv.exp;
    patch.expMax = lv.expMax;
    if (lv.levelUps > 0) {
      // 升级后上限按等级重算（装备加成在 maxHpOf 里另算，这里只刷新基准值）
      patch.maxHp = 100 + (lv.level - 1) * 20;
      patch.hp = Math.max(1, patch.maxHp);
    }
    accounts.updatePlayer(pid, patch);
  }
  return battleEndResponse({ status: 1, by2: 1, exp, gold, inventory: lootRows });
}

/** PvP 结算：胜者拿经验金币，双方按服务端权威血线落库（残血保留，最低 1）。 */
function settlePvp(acc, pid, result) {
  const foeId = result.foe?.pid;
  const foe = foeId ? accounts.findPlayer(foeId) : null;
  // 防互刷：同一对玩家 24h 内反复交手，积分倍率 1 → 0.5 → 0。
  const mult = foeId ? arena.notePair(pid, foeId) : 1;
  const winGain = Math.round(10 * mult);
  const loseGain = 2;

  if (acc) {
    const maxHp = maxHpOf(acc);
    const maxMp = maxMpOf(acc);
    const lv = applyExp(acc, result.exp || 0);
    if (result.gold > 0) {
      grantGold(acc, result.gold, {
        reason: 'pvp_victory', ref: result.bid ? `pvp:${result.bid}` : null,
      });
    }
    // 竞技场积分：胜 +10 / 负 +2（保底），重复交手按倍率递减。
    const points = (Number(acc.arenaPoints) || 0) + (result.victory ? winGain : loseGain);
    const patch = {
      hp: Math.max(1, Math.min(maxHp, Math.floor(result.me?.hp ?? maxHp))),
      mp: Math.max(0, Math.min(maxMp, Math.floor(result.me?.mp ?? maxMp))),
      gold: goldOf(acc), goldLedger: acc.goldLedger,
      arenaPoints: points,
    };
    patch.level = lv.level;
    patch.exp = lv.exp;
    patch.expMax = lv.expMax;
    accounts.updatePlayer(pid, patch);
  }
  if (foe) {
    const fMax = maxHpOf(foe);
    const fMaxMp = maxMpOf(foe);
    accounts.updatePlayer(foeId, {
      hp: Math.max(1, Math.min(fMax, Math.floor(result.foe?.hp ?? fMax))),
      mp: Math.max(0, Math.min(fMaxMp, Math.floor(result.foe?.mp ?? fMaxMp))),
      arenaPoints: (Number(foe.arenaPoints) || 0) + (result.victory ? loseGain : winGain),
    });
  }
}

// r=30/36 战斗回合（ai.m(byte[]) @ ai.java:4835）
export function handleBattleAction(params = {}) {
  const pid = String(params.pid ?? '0');
  const map = mapOf(params);

  // 药品：客户端在战斗里用物品时可能只上报 item id，这里先落账再算回合，
  // 保证「用药 → 回血 → 服务端权威血量」是同一份数据。
  let heal = null;
  const potionDefId = Number.parseInt(params.item ?? params.potion ?? '0', 10) || 0;
  if (potionDefId) {
    const acc = playerFor(pid, map);
    const row = acc ? items.findInBagByDefId(acc, potionDefId) : null;
    if (row) {
      const res = items.useItem(acc, row.uid, { maxHp: maxHpOf(acc), maxMp: maxMpOf(acc) });
      if (res.ok) {
        heal = { hp: res.healed, mp: res.healedMp };
        persistItems(acc);
      }
    }
  }

  // ── 玩家指令（12-10 逆向完成）──────────────────────────────────
  // r=30 的 `p` 不是加密队列：走的是 ce.b(Vector) @ ce.java:290，
  // 每条只序列化前 4 字节 [type][e][f][g]，hex 直传。
  //   51 普攻 / 53 防御 / 54 逃跑 / 55 技能(g=技能槽) / 56 道具(g=物品槽) / 58 跳过
  const decodedOrders = decodeBattleOrders(params.p);
  const order = primaryOrderFor(decodedOrders.orders, 15);

  // 技能：优先用客户端的技能槽，其次 `sk=` 调试参数，最后自动挑最优
  let skillId = Number.parseInt(params.sk ?? params.skill ?? '0', 10) || 0;
  if (!skillId && order?.kind === 'skill') {
    const acc2 = accounts.findPlayer(pid);
    const learned = skills.learnedOf(acc2 || {});
    const slot = Number(order.slot) || 0;
    const picked = learned[slot] || learned[slot - 1] || null;
    if (picked) skillId = picked.id;
  }

  // 道具：g=物品槽 → 背包里对应那一行（槽位语义未完全确定，按「第 n 件」取，取不到就用 id）
  if (!potionDefId && order?.kind === 'item') {
    const acc3 = playerFor(pid, map);
    const slot = Number(order.slot) || 0;
    const row = (acc3?.bag || [])[slot] || (acc3?.bag || [])[slot - 1] || null;
    if (row) {
      const res = items.useItem(acc3, row.uid, { maxHp: maxHpOf(acc3), maxMp: maxMpOf(acc3) });
      if (res.ok) {
        heal = { hp: res.healed, mp: res.healedMp };
        persistItems(acc3);
      }
    }
  }

  let resp = battles.round(pid, { skillId, heal, order });
  if (!resp) {
    // 没有会话（重连/直接进战斗）：用当前地图的怪物组补开一场
    const gid = Number(params.mgid ?? (map?.monsterGroups?.[0]?.id ?? 1)) || 1;
    battles.start({ pid, map, player: accounts.findPlayer(pid) || {}, groupId: gid });
    resp = battles.round(pid, { skillId, heal, order });
  }
  const reqHead = Number.parseInt(params.r ?? '30', 10) === 36 ? 36 : 30;
  if (!resp) {
    // 无会话兜底：回显 rnd/bid、相位 5（本轮继续）、30s 计时，避免客户端
    // 回合数被清零/计时立刻超时（ai.m @ ai.java:4835-4877）。
    return battleActionResponse({
      head: reqHead,
      round: Number.parseInt(params.rnd ?? '1', 10) || 1,
      bid: Number.parseInt(params.bid ?? '0', 10) || 0,
      seconds: 30,
      phase: 5,
    });
  }
  // 会话回合包默认 head=30；r=36 轮询时回 36（bi.b 的 case 30/36 共用 ai.m，
  // 但回显请求头可避免日志/重放时混淆）。
  if (reqHead === 36 && resp[0] === 30) {
    const copy = Buffer.from(resp);
    copy[0] = 36;
    return copy;
  }
  return resp;
}

// ── 第七批：登录变体 / 账号操作 / 技能信息 / 会话校验 ─────────────

// r=54 区服登录（ai.g(byte[]) @4280）
export function handleZoneLogin(params = {}, ctx = {}) {
  const un = String(params.un ?? '');
  const pwd = String(params.pwd ?? '');
  const acc = accounts.findOrCreate(un, pwd);
  if (!acc.ok) {
    return zoneLoginResponse({ status: acc.code ?? -1, message: acc.error || '登录失败' });
  }
  sessionBindings.noteLogin({ uid: acc.uid, key: acc.key, ip: ctx.ip });
  const players = accounts.playersOf(acc.uid);
  return zoneLoginResponse({ players: players.map(p => ({
    id: Number(p.id), name: p.name, race: p.race, gender: p.gender, klass: p.klass,
    level: p.level ?? 1, bf: p.bf ?? 0,
  })) });
}

// r=64 删除角色（ai.F(byte[],Vector) @5723）
// 请求带 un/key（会话）或 Bearer token；只有角色所属账号能删。
export function handleRemovePlayer(params = {}, ctx = {}) {
  const id = Number.parseInt(params.id ?? params.pid ?? '0', 10) || 0;
  const p = id ? accounts.findPlayer(id) : null;
  if (!p) return removePlayerResponse(0);

  let ok = false;
  if (ctx.token) {
    const rec = sessionTokens.verify(ctx.token);
    ok = !!rec && String(rec.uid) === String(p.uid);
  } else {
    const un = String(params.un ?? '');
    const acc = un ? accounts.findByName(un) : null;
    ok = !!acc && String(acc.uid) === String(p.uid) && accounts.verifySession(un, String(params.key ?? ''));
  }
  if (!ok) return removePlayerResponse(0);
  accounts.removePlayer(id);
  return removePlayerResponse(id);
}

// r=69 注册验证码/辅助数据（ai.b(byte[],Vector,StringBuffer) @6314）
export function handleCaptcha(params = {}) {
  return captchaResponse(Buffer.alloc(0));
}

// r=91 活动/任务窗口（ai.a(byte[],Vector) @1702 → cq / ah）
//
// ★ 修正（12-11）：r91 不是技能信息。客户端 `cq` 窗口标题 Activity、
//   列头 Date/Title（game-strings 823/840/841）；条目来自这里，点击后
//   「Enter event map」是 ce type4（e=行.f、f=行.g、m=目标 id），不是 type15。
//   技能仍走 r55（列表）/ r79（详情）/ r92（学/升级）。
export function handleSkillInfo(params = {}) {
  const m = mapOf(params);
  // 列表请求走 type=0；详情请求是 `r=91&aid=..&op=1/2/3`（ai.java:1696），
  // 之前只读 type 导致点「Event Details」永远拿到列表。
  const mode = Number.parseInt(params.op ?? params.type ?? '0', 10);
  const pid = String(params.pid ?? '0');
  const acc = accounts.findPlayer(pid);
  const aid = Number.parseInt(params.aid ?? '0', 10) || 0;

  if (mode === 0) {
    const rows = acc ? activities.r91Rows(acc) : [];
    // 客户端 n2<=0 会直接 return -1，窗口打不开；没有内容时回内容里的占位。
    return skillInfoResponse(0, rows.length ? rows : (m?.activityInfoList || m?.skillInfoList || []));
  }

  const detail = aid ? activities.detailOf(aid) : null;
  if (mode === 2) {
    const entries = detail?.entries?.length ? detail.entries : (m?.skillInfoPairs || []);
    return skillInfoResponse(2, entries, detail
      ? { a: detail.a, d: detail.d }
      : (m?.skillInfoExtra || { a: aid, d: '活动详情' }));
  }
  if (mode === 3) {
    // op=3 带 `&arg=<选项 id>`（bi.java:1335-1345）：提交投票/报名选项。
    // 客户端拿到 k 后弹框（标题 av.d(962)="Vote"）；arg<=0 = 取消。
    const arg = Number.parseInt(params.arg ?? '0', 10) || 0;
    let k = detail?.k ?? '';
    if (acc && aid) {
      const r = activities.submitOption(acc, aid, arg);
      if (!r.ok) {
        return skillInfoResponse(3, [], { a: aid, d: detail?.d ?? '活动', k: '操作失败' });
      }
      accounts.updatePlayer(pid, { activities: acc.activities });
      k = r.message || k;
    }
    return skillInfoResponse(3, [], detail
      ? { a: detail.a, d: detail.d, k }
      : (m?.skillInfoExtra || { a: aid, d: '活动', k }));
  }
  return skillInfoResponse(1, [], detail
    ? { a: detail.a, d: detail.d }
    : (m?.skillInfoExtra || { a: aid || 1, d: '活动' }));
}

// r=58 会话校验（ai.v(byte[],Vector) @4370）
export function handleSessionCheck(params = {}) {
  const un = String(params.un ?? '');
  const key = String(params.key ?? '');
  const ok = accounts.verifySession(un, key);
  return sessionCheckResponse(0, '', [ok, false], ['', '']);
}

// r=35 NPC 交互/战斗开始（ai.z(byte[],Vector) @4876）
/**
 * r=35 的 tid 语义：客户端「观战」确认发的是列表序号（实机 tid=2），
 * 但某些入口会直接带 pid。优先 pid；否则按 r47 最近一次对手顺序反查。
 * 列表行含“返回”占位，所以先试 n-1，再退回 n-2。
 */
export function resolveArenaTid(pid, tid) {
  const n = Number(tid);
  const snap = arenaRows.get(String(pid)) || [];
  if (!snap.length || !n) return n;
  if (snap.includes(n)) return n;
  const cand = [n - 1, n - 2].find(i => i >= 0 && i < snap.length);
  return cand == null ? n : snap[cand];
}

export function handleBattleStart(params = {}) {
  // ★ r=35&tid=-1：战斗结束后客户端状态 45（bi.y @ bi.java:10340）的收尾轮询
  //   （ai.b(-1,null) @ bi.java:10347）。原服这里回的是地图 tick，不是新的战斗开始包；
  //   回 head=35 会让客户端把战斗重新开一遍（r35/r36 无限循环）。
  const tid = Number.parseInt(params.tid ?? '0', 10);
  if (tid === -1) {
    // 收尾轮询：清理可能残留的 PvP 会话（PvE 客户端根本不发 r30/r36）。
    const pid = String(params.pid ?? '0');
    const info = battles.end(pid);
    if (info) {
      if (info.kind === 'pvp') {
        // PvP 结算：双方都按服务端权威血线落库
        settlePvp(accounts.findPlayer(pid), pid, info);
      } else {
        const p = accounts.findPlayer(pid) || {};
        // ★ 残血持久化：最低留 1 血，上限由 等级+装备 决定（stats.maxHpOf）。
        const maxHp = maxHpOf(p);
        const patch = {
          hp: Math.max(1, Math.min(maxHp, Math.floor(info.hp ?? maxHp))),
          mp: Math.max(0, Math.min(maxMpOf(p), Math.floor(info.mp ?? maxMpOf(p)))),
        };
        if (info.victory) {
          const lv = applyExp(p, info.exp || 0);
          patch.level = lv.level;
          patch.exp = lv.exp;
          patch.expMax = lv.expMax;
          patch.gold = Number(p.gold ?? 0) + (info.gold || 0);
        }
        accounts.updatePlayer(pid, patch);
      }
    }
    return mapTickEmptyResponse();
  }

  // ── PvP 开局：r=35&tid=<对手角色 id> ───────────────────────────────
  // 原版 PvP 走 r35 开局 + r30/r36 回合（PROTOCOL §9.3），由服务端权威判定。
  // 这里把会话建起来，并把对手当成一个战斗实体回给客户端（mode=2 表示人对人）。
  const selfPid = String(params.pid ?? '0');
  const selfAcc = accounts.findPlayer(selfPid);
  // ★ 排队匹配：客户端的 tid 是玩家当时点到的目标，配对成功时以服务端结果为准
  //   （心跳无法推 head=35，证据见 handleHeartbeat 顶部注释）。
  const pending = pvpPending.get(selfPid);
  let foeTid = tid;
  if (pending && Date.now() - pending.at < 120_000) {
    foeTid = Number(pending.opponentPid) || foeTid;
  } else {
    foeTid = resolveArenaTid(selfPid, tid);
  }
  if (selfPid && Number(tid) > 0) {
    console.log('[arena] r35', selfPid, 'tid', tid, '->', foeTid, 'snap', JSON.stringify(arenaRows.get(selfPid) || []));
  }
  const opponent = accounts.findPlayer(foeTid);
  if (selfPid && String(foeTid) !== selfPid && selfAcc && opponent) {
    pvpPending.delete(selfPid);
    pvpPending.delete(String(foeTid));
    const s = battles.startPvp({
      pid: selfPid,
      player: selfAcc,
      opponentPid: String(foeTid),
      opponent,
    });
    const foe = s.foe;
    return battleStartResponse({
      rows: [{
        id: Number(opponent.id) || 1,
        name: opponent.name ?? 'Opponent',
        level: foe.level,
        hp: foe.hp,
        maxHp: foe.maxHp,
        mp: foe.mp,
        maxMp: foe.maxMp,
        bj: 2,
      }],
      battleId: s.bid,
      mode: 2,
      aA: 5,
      seconds: 60,
    });
  }

  const m = mapOf(params);
  const cfg = m?.battleStart || {};
  return battleStartResponse({
    rows: cfg.rows || m?.battleNpcs || [],
    battleId: cfg.battleId ?? 1,
    mode: cfg.mode ?? 1,
    l: cfg.l ?? 0,
    seconds: cfg.seconds ?? 60,
  });
}

// r=57 版本校验（ai.i(byte[]) @4337）
export function handleVersionCheck() {
  return versionCheckResponse('1.0.0', '');
}

// r=68 账号操作（ai.h(byte[],StringBuffer) @5411）
//   op=1 改密（opwd → pwd）  op=2 改角色名（cn）
//   op=3 找回验证码确认       op=4 用验证码重置密码（由 HTTP /api/auth/reset 发码）
// 错误包与客户端 ai.h 解析器一致：[68][i16 status][i32][UTF msg]。
export function handleAccountOp(params = {}, ctx = {}) {
  const op = Number.parseInt(params.op ?? '0', 10) || 0;
  const pid = String(params.pid ?? '0');
  const un = String(params.un ?? params.oun ?? '');
  const tokenRec = ctx.token ? sessionTokens.verify(ctx.token) : null;
  const acc = un ? accounts.findByName(un) : (tokenRec ? accounts.findAccountByUid(tokenRec.uid) : null);

  if (op === 1) {
    if (!acc) return accountOpError(-105, '账号不存在');
    const r = accounts.changePassword(accNameOf(acc), String(params.opwd ?? ''), String(params.pwd ?? ''));
    if (!r.ok) return accountOpError(r.code ?? -1, r.error || '改密失败');
    return accountOpResponse();
  }
  if (op === 2) {
    const p = accounts.findPlayer(pid);
    if (!p) return accountOpError(-104, '角色不存在');
    if (!acc) return accountOpError(-110, '缺少会话凭据');
    if (String(acc.uid) !== String(p.uid)) return accountOpError(-113, '无权修改该角色');
    const r = accounts.renamePlayer(pid, String(params.cn ?? ''));
    if (!r.ok) return accountOpError(r.code ?? -1, r.error || '改名失败');
    return accountOpResponse();
  }
  if (op === 3) {
    return accountOpResponse();
  }
  if (op === 4) {
    if (!acc) return accountOpError(-105, '账号不存在');
    const pwd = String(params.pwd ?? '');
    if (!pwd || pwd.length < 4) return accountOpError(-106, '新密码至少 4 位');
    if (!consumeResetCode(un, String(params.acode ?? ''))) {
      return accountOpError(-110, '验证码错误或已过期');
    }
    const r = accounts.resetPassword(un, pwd);
    if (!r.ok) return accountOpError(r.code ?? -1, r.error || '重置失败');
    return accountOpResponse();
  }
  return accountOpResponse();
}

function accountOpError(code, msg) {
  return Buffer.concat([u8(68), i16(code), i32(0), utf(String(msg || ''))]);
}

function accNameOf(acc) {
  return Object.keys(accounts.state.accounts).find(k => accounts.state.accounts[k] === acc) || '';
}

// r=90 地图切换（ai.b(byte[],Vector) @1770）
// r=90 世界地图 / 选图（ai.o(int) @ ai.java:1763；ai.b(byte[],Vector) @ 1770）
// 请求：r=90&pid=<pid>&map=<目标 id | -1>&type=1
// 响应：[u8 90][i16 status 1..10]
//   + ai.r：u8 n + n×(i16 c, UTF g, i16 e, i16 f, u8, u8, u8 h, u8 i)
//   + ai.s：i16 n + n×(4×i16)
//   + u8 0（无额外图片）
// status 1..10 → 客户端进入世界地图界面；选中地图后客户端会再发
// r=90&map=<c> 确认。服务端把目标图记为 pending，下一次 r=13 响应头 n3
// 改成目标图 → 客户端 ai.n case 256 检测到 aJ != n3 → 清缓存、换图。
export function handleMapSwitch(params = {}) {
  const pid = String(Number.parseInt(params.pid ?? '0', 10) || 0);
  const target = Number.parseInt(params.map ?? '0', 10) || 0;
  if (target > 0) {
    pendingMaps.set(pid, target);
    // ★ 世界地图「进入 <地图>」：客户端 r=90 只用来发请求，真正换图仍只认
    //   r13 头（ai.n case 256 → aJ=n3 → ai.ae()）。而 r=90 的回包解析器
    //   不会换图，所以这里直接回一个 **head=13** 包；客户端 bi.b 按首字节
    //   分发，会走 case 13 应用 pending 地图（家园→荒村实测）。
    return handleMap({ r: '13', pid: String(pid), map: '0', b: '0', t: '0' });
  }
  const maps = (world.allMaps?.() || [])
    .filter(m => Number(m.id) >= 1 && Number(m.id) <= 10);
  const list = maps.map((m, i) => ({
    c: Number(m.id) || i + 1,
    g: m.name || `Map ${m.id}`,
    e: Number(m.mapX ?? 40 + i * 90),
    f: Number(m.mapY ?? 80 + i * 60),
    h: Number(m.levelMin ?? 0),
    i: Number(m.levelMax ?? 0),
  }));
  return mapSwitchResponse(1, list);
}

// r=50 婚姻/结婚信息（分发器 case 50 按 bi.C 选 ai.f/h/g）
// 请求的 type 对应 bi.C：0→h（成员列表）、1→f（简要数值）、2/3→g（申请/记录）
export function handleMarriage(params = {}) {
  // 12-13：r=50 不再回静态占位，改为真实婚礼状态（wedding.js）。
  //   type 0 → 祝福列表（新人对 + 祝福数）
  //   type 1 → 本人婚礼：已收祝福数 + 距开始秒数
  //   type 2 → 婚礼列表；type 3 → 申请列表（20 个时段，bq.d=slot）
  const pid = String(params.pid ?? '0');
  const mode = Number.parseInt(params.type ?? '0', 10) || 0;
  if (mode === 1) {
    const s = wedding.summaryOf(pid);
    return marriageBriefResponse(s?.blessings ?? 0, s?.seconds ?? 0);
  }
  if (mode === 2 || mode === 3) {
    const style = Number.parseInt(params.mapid ?? '0', 10) || null;
    return marriageListResponse(wedding.slotRows(style, { mode }));
  }
  return marriageInfoResponse(wedding.blessingRows());
}

// r=85 国家成员（ai.A @ ai.java:5040）
export function handleNation(params) {
  const m = mapOf(params);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  const nation = acc ? social.nationOf(acc) : null;
  if (!nation) return nationMemberResponse(m?.nationMembers || [], m?.nationId || 0);
  const members = nation.members
    .map(id => accounts.findPlayer(id))
    .filter(Boolean)
    .map(p => ({
      id: Number(p.id) || 0, name: p.name ?? '',
      level: Number(p.level ?? 1), klass: Number(p.klass ?? 0), bI: 0, bM: 0,
    }));
  // 客户端 bv.bG 是 int，国家 id 必须用数字映射（social.nationNumId）。
  return nationMemberResponse(members, social.nationNumId(nation));
}

// ── 第五批：角色详情 / 仓库 / 技能 / 装备（12-05 续）──────────────
// 数据全部来自 world.json 的每张地图（可编辑），账号角色优先。

function mapOf(params = {}) {
  return world.getMap(Number.parseInt(params.map ?? '1', 10) || 1);
}

// r=41 角色详情（ai.p(byte[]) @ ai.java:5651）
// 账号里的角色（种族/性别/职业/造型）叠加 world.json 的 profile 扩展字段。
export function handleProfile(params = {}) {
  const m = mapOf(params);
  const ov = m?.profile || {};
  const p = accounts.findPlayer(params.pid) || {};
  return profileResponse({
    id: Number(p.id ?? params.pid ?? 1) || 1,
    name: p.name ?? ov.name ?? 'Player',
    title: ov.title ?? '',
    level: p.level ?? ov.level ?? 1,
    gender: p.gender ?? ov.gender ?? 0,
    race: p.race ?? ov.race ?? 0,
    klass: p.klass ?? ov.klass ?? 0,
    face: p.face ?? ov.face ?? 0,
    gx: ov.gx ?? 8, gy: ov.gy ?? 6,
    bF: ov.bF, bz: items.applyPartCode(p.bz ?? ov.bz, items.partCodeOf(p)), bA: ov.bA, by: ov.by, bn: ov.bn,
    bB: ov.bB, bC: ov.bC, bD: ov.bD, bG: ov.bG, bH: ov.bH,
    bI: ov.bI, bo: ov.bo,
    aA: ov.aA, ar: ov.ar, aH: ov.aH, aE: ov.aE, aF: ov.aF,
  }, playerDataFor(params.pid, m).inventory);
}

// r=40 装备列表（ai.B(byte[],Vector) @ ai.java:5536）
export function handleEquipment(params = {}) {
  return equipmentListResponse(playerDataFor(params.pid, mapOf(params)).equipment);
}

// r=42 仓库（ai.y(byte[],Vector) @ ai.java:4788）
// 请求参数 store 决定仓库页（客户端把它写进 am.c）。
export function handleWarehouse(params = {}) {
  const mode = Number.parseInt(params.store ?? params.type ?? '0', 10) || 0;
  return warehouseResponse(mode & 0xff, playerDataFor(params.pid, mapOf(params)).warehouse);
}

// r=55 技能列表（ai.C(byte[],Vector) @ ai.java:5561）
export function handleRankList(params = {}) {
  // r=55：排行榜一页（客户端固定 20/页；type 来自 r=56 分类表）。
  // 以前这里回的是「已学技能」，语义完全不对——技能走 r=91。
  const code = Number.parseInt(params.type ?? '0', 10) || 0;
  const page = Number.parseInt(params.page ?? '0', 10) || 0;
  const players = accounts.state?.players || [];
  return rankRowsResponse(rankings.rowsOf(code, players, { page, size: 20 }));
}

// 旧名保留，避免外部调用点断裂。
export const handleSkillList = handleRankList;

// r=80 商店列表（ai.g(byte[],StringBuffer) @ ai.java:4729）
// 商品来自当前地图的 shopItems；带上玩家持有数量，价格走 shop.priceOf。
export function handleShop(params = {}) {
  // r=80 的 `shop` 是 NPC 菜单里下发的商店 id（不是当前地图 id）。
  // NPC 可能站在别的图，客户端请求却不带 map → 按 shopId 反查地图。
  const shopId = Number.parseInt(params.shop ?? '0', 10) || 0;
  let m = mapOf(params);
  if (shopId > 0) {
    const hit = (world.allMaps?.() || [])
      .find(x => (x.shopItems || []).some(it => Number(it.shopId) === shopId));
    if (hit) m = hit;
  }
  const u = Number.parseInt(params.u ?? params.type ?? '0', 10) || 0;
  const acc = playerFor(String(params.pid ?? '0'), m);
  if (!acc) return shopListResponse(m?.shopItems || [], u & 0xff);
  const rows = shop.listShop(m, acc).map(r => ({
    ...(r.raw || {}),
    id: r.defId,
    name: r.name || r.raw?.name || '',
    desc: r.desc || r.raw?.desc || '',
    price: r.price,
    v1: r.price, v2: 0, v3: 0,
    owned: r.owned,
  }));
  return shopListResponse(rows, u & 0xff);
}

// r=105 商店/农场/建筑（ai.p(byte[],Vector) @ ai.java:3798）
// 请求的 type 选择模式；1=计时列表 2=列表 3=详情。
export function handleShopFarm(params = {}) {
  const mode = Number.parseInt(params.mode ?? params.type ?? '2', 10) || 2;
  const self = accounts.findPlayer(String(params.pid ?? '0'));
  // type=3 的 tid 是农场主人（ai.aW），type 1/2 的 tid 一般是自己。
  const ownerPid = mode === 3
    ? (Number.parseInt(params.tid ?? '0', 10) || Number(self?.id ?? 0))
    : Number(self?.id ?? 0);
  const owner = ownerPid && ownerPid !== Number(self?.id)
    ? accounts.findPlayer(String(ownerPid))
    : self;
  const f = farm.farmOf(owner || {});
  if (mode === 1) {
    const rows = farm.timerRows(f);
    const label = rows.pop();
    return shopFarmResponse(1, rows, label);
  }
  if (mode === 3) {
    const slot = Number.parseInt(params.pos ?? '0', 10) || 0;
    const row = farm.detailRow(f, slot);
    return shopFarmResponse(3, row ? [row] : []);
  }
  return shopFarmResponse(2, farm.listRows(f));
}

// r=83 国家：type=1 总览 / type=2 建筑列表 / type=3 国家文本
// 解析器 ai.a(byte[],bf) @ ai.java:4918；建筑列表 ai.a(dis,bf) @ ai.java:3715。
export function handleNationText(params = {}) {
  const m = mapOf(params);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  const nation = acc ? social.nationOf(acc) : null;
  const mode = Number.parseInt(params.type ?? '3', 10) || 3;

  if (mode === 2) {
    if (!nation) return nationBuildingResponse([], []);
    const buildings = social.nationBuildings(nation)
      .filter(b => b.slot >= 0 && b.slot < 15)
      .map(b => ({ slot: b.slot, type: Number(b.id), level: b.level, remaining: 0 }));
    return nationBuildingResponse(buildings, social.buildingRequirements(nation).filter(r => r.slot < 15));
  }

  // 总览（type=1）：bf.a=0 时客户端跳过后续国家字段，不会错位。
  if (mode === 1) return Buffer.concat([u8(83), u8(1), i16(0), i32(0)]);

  if (!nation) return nationTextResponse(m?.nationLines || []);
  const leader = accounts.findPlayer(nation.leaderPid);
  return nationTextResponse([
    nation.name,
    leader?.name ? `首领：${leader.name}` : '暂无首领',
    `成员：${nation.members.length}`,
    '',
    '',
  ]);
}

// r=84 国家成员/申请（ai.a(byte[],Vector,int[]) @ ai.java:5002）
export function handleNationInfo(params = {}) {
  const m = mapOf(params);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  const nation = acc ? social.nationOf(acc) : null;
  if (!nation) return nationInfoResponse(m?.nationInfo || [], m?.nationInfoTail || {});
  const rows = nation.members
    .map(id => accounts.findPlayer(id))
    .filter(Boolean)
    .map(p => ({
      a: Number(p.id) || 0, b: p.name ?? '',
      i: Number(p.level ?? 1), e: Number(p.arenaPoints ?? 0), f: 0, g: 0,
    }));
  return nationInfoResponse(rows, {
    n2: rows.length, by2: String(nation.leaderPid) === String(acc.id) ? 1 : 0,
    B: rows.length, C: 0, z: 0, A: 0,
  });
}

// r=87 属性/键值列表（ai.D(byte[],Vector) @ ai.java:5587）
export function handleAttributes(params = {}) {
  // 内容里显式配了 attributes 就用内容；否则按角色实际属性（装备+等级）下发，
  // 这样穿上装备后客户端属性面板能立刻看到变化。
  const configured = mapOf(params)?.attributes;
  if (Array.isArray(configured) && configured.length) return attributeListResponse(configured);
  const acc = accounts.findPlayer(String(params.pid ?? '0'));
  if (!acc) return attributeListResponse([]);
  return attributeListResponse(attributeRowsOf(acc));
}

// r=88/89 文本消息（ai.b/ai.c(byte[],StringBuffer) @ ai.java:4155/4170）
//   载荷 `[u8 head][i16 status][readUTF 文本]`，bi.b case 88（bi.java:7785）把文本
//   塞进标题为 av.d(7) 的弹窗。**这里是 readUTF，不是 av.c 打包流**——别搞混。
// ★ 配合 bi.java:19270 的 `xalteropenmail <mailId>` 就成了服务端主动弹窗链路：
//   客户端收到该推送后回发 `r=88&df=0&m1=5&m2=<mailId>`（ai.a(int,int,int) @ ai.java:1648-1652），
//   我们把邮件正文回给它。只标已读、不发附件（附件仍走邮箱领取）。
export function handleTextMessage(params = {}) {
  const r = Number.parseInt(params.r ?? '88', 10) || 88;
  const m = mapOf(params);
  if (r === 88 && Number.parseInt(params.m1 ?? '-1', 10) === 5) {
    const acc = accounts.findPlayer(String(params.pid ?? '0'));
    const mail = acc ? mailbox.read(acc, params.m2 ?? '0') : null;
    if (!mail) return textMessageResponse(88, '邮件不存在或已过期');
    const attach = [];
    if ((Number(mail.gold) || 0) > 0) attach.push(`金币 x${mail.gold}`);
    for (const it of mail.items || []) {
      const name = items.catalogDef?.(it.defId)?.name || `物品#${it.defId}`;
      attach.push(`${name} x${it.count}`);
    }
    const text = [
      `${mail.fromName || '系统'}：${mail.title || '(无标题)'}`,
      mail.body || '',
      attach.length ? `附件：${attach.join('、')}（请在邮箱领取）` : '',
    ].filter(Boolean).join('\n');
    return textMessageResponse(88, text);
  }
  return textMessageResponse(r, r === 89 ? (m?.text89 ?? '') : (m?.text88 ?? ''));
}
