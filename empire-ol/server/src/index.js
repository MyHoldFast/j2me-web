// 烬野 / Emberwild 本地兼容服务端（逆向期）
// 监听 127.0.0.1:18790，接收被 patch 过的 J2ME 客户端请求。
import http from 'node:http';
import fs from 'node:fs';
import { branding } from './branding.js';
import { loadConfig } from './config.js';
import { makeCapture } from './capture.js';
import { parseParams, describeRequest } from './codec.js';
import { handle, register, setFallback, setValidatorLogger } from './router.js';
import { getPatchedJar } from './jar-service.js';
import { COMPANION_HTML } from './webapp.js';
import { attachWebSocket } from './wsGateway.js';
import { handleHttpApi, sessionTokenOf, corsHeaders } from './httpApi.js';
import { sessionTokens } from './sessionTokens.js';
import { redactUrl } from './redact.js';
import { clientIp } from './net.js';
import { world } from './world.js';
import { sessions } from './sessions.js';
import { battles } from './battle.js';
import * as items from './items.js';
import * as skills from './skills.js';
import * as quests from './quests.js';
import * as activities from './activities.js';
import * as auction from './auction.js';
import * as mailbox from './mail.js';
import * as social from './social.js';
import * as wedding from './wedding.js';
import { setDeps, setGuardMode, setAuthMode } from './middleware.js';
import { createDb } from './db/pg.js';
import { PlayerRepository } from './db/repository.js';
import { RateLimiter } from './rateLimit.js';
import { liveops } from './liveopsStore.js';
import { startTick } from './tick.js';
import { positions } from './positions.js';
import { setValidationMode } from './validate.js';
import {
  handleStringTable, handleLogin, handleMainLogin,
  handleHeartbeat, handleMap, handleMerchant, handleNoticeText, handlePList, handleGeneric, handleServerList, handleCreatePlayer,
  handleMove, handleBroadcast, handleInventory, handleItemOp, handleAttack, handleList23, handleBattleReport, handleQuery28, handleTaskList, handleMail, handleMercenary, handleNation, handlePetDetail,
  handleProfile, handleEquipment, handleWarehouse, handleRankList, handleShop, handleShopFarm,
  handleNationText, handleNationInfo, handleAttributes, handleTextMessage,
  handleSkillDetail, handleItemDetail, handleCommandResult, handleAuction, handleGem,
  handleShopEnter, handleShopLeave, handleMapUpdate, handleItemUse, handleSkillOp,
  handleRank48, handleArenaInfo, handleArenaDetail, handleRank52, handleBattleAction,
  handleZoneLogin, handleRemovePlayer, handleCaptcha, handlePetCombine, handleSkillInfo, handleSessionCheck,
  handleBattleStart, handleVersionCheck, handleAccountOp, handleMapSwitch, handleMarriage, handleBattleEnd,
  accounts } from './handlers.js';
setFallback(handleGeneric);

// ── 中间件/校验的依赖注入 ────────────────────────────────────────────
// 守卫要查「角色是否存在」「是否在战斗里」，但这两个 store 在 handlers.js 里，
// 直接 import 会形成 router ↔ handlers 的循环，所以这里显式注入。
setDeps({ accounts, battles });
// 灰度开关：EMPIRE_GUARD_MODE=warn 只记日志不拒包；EMPIRE_VALIDATE_MODE=strict
// 让出包自校验直接替换非法包（默认 log，只诊断不改变线上行为）。
setGuardMode(process.env.EMPIRE_GUARD_MODE || 'strict');
// 会话绑定：strict（默认）/ warn（只记日志）/ off
setAuthMode(process.env.EMPIRE_AUTH_MODE || 'strict');
setValidationMode(process.env.EMPIRE_VALIDATE_MODE || 'log');
// 出包非法/抛异常时落一条诊断，便于事后定位是哪个 r 出的坏包
setValidatorLogger((diag) => {
  console.warn('[bad-packet]', JSON.stringify(diag));
});

// ── 内容 → 物品/技能目录 ─────────────────────────────────────────────
// 物品数值、技能配方归内容管（创作台可改），运行时由 items/skills 声明式注入，
// 避免这两个模块反向依赖 world.js。
export function bootstrapContent() {
  const maps = world.allMaps() || [];
  const cat = world.catalogs();
  const defs = [];
  if (Array.isArray(cat?.items)) defs.push(...cat.items);
  if (Array.isArray(cat?.equipment)) defs.push(...cat.equipment);
  for (const m of maps) {
    for (const list of [m.inventory, m.equipment, m.shopItems, m.warehouse]) {
      if (Array.isArray(list)) defs.push(...list);
    }
  }
  items.setCatalog(defs);
  // 完整技能定义优先（GameSkill 字段），老 V1 内容退回地图上的 {id,name,value}。
  const skillDefs = (cat?.skills && cat.skills.length)
    ? cat.skills
    : maps.flatMap(m => (Array.isArray(m.skills) ? m.skills : []));
  skills.setSkillDefs(skillDefs);
  if (Array.isArray(cat?.quests)) quests.setQuestDefs(cat.quests);
  if (Array.isArray(cat?.activities)) activities.setActivityDefs(cat.activities);
  return world.contentStats();
}
bootstrapContent();
// 运行内容 vs 作者内容包漂移提示（详见 WorldStore.driftWarning）
try {
  const drift = world.driftWarning?.();
  if (drift) console.warn(`[content] ⚠ ${drift}`);
} catch { /* 检测失败不阻塞启动 */ }


// 注册已实现的协议 handler（证据见 handlers.js 注释）
register('r59', handleServerList);   // 网络配置/服务器列表（ai.o @ ai.java:5611）
register('r56', handleStringTable);  // Top 菜单分类表（ai.e @ ai.java:4129）
register('r25', handlePList);        // p 列表（ai.q @ ai.java:3869）
register('r26', handlePList);
register('r60', handleLogin);
register('r63', handleCreatePlayer);   // 创建角色（ai.E @ ai.java:5688）
register('r65', handleMainLogin);
register('r12', handleHeartbeat);
register('r13', handleMap);
register('r76', handleMerchant);    // 商店/商人列表（ai.d(byte[]) @ ai.java:4027）
register('r108', handleMerchant);   // 同上（第二个商店入口）
register('r107', handleTaskList);   // 任务/成就列表（ai.o @ ai.java:3750）
register('r43', handlePetDetail);   // 宠物/角色详情（ai.a(dis,true,false) @ ai.java:3632）
register('r45', handleMercenary);   // 雇佣兵（ai.e @ ai.java:2262）
register('r85', handleNation);      // 国家成员（ai.A @ ai.java:5040）
register('r46', handleMercenary);   // 雇佣/解雇
register('r47', handleMail);        // 竞技场对手列表（ai.j(byte[],Vector) @ ai.java:2468）
register('r44', handlePetCombine);   // 宠物融合预览（ai.b@2510 → ai.k@2515，int[12]）
// P1 游戏内基础命令（PROTOCOL.md §6）
register('r15', handleMove);
register('r18', handleBroadcast);
register('r20', handleInventory);
register('r21', handleAttack);
register('r22', handleItemOp);
register('r23', handleList23);
register('r24', handleList23);
register('r27', handleBattleReport);
register('r28', handleQuery28);
// 第五批：角色详情/仓库/技能/装备/商店/国家（证据见 handlers.js 注释）
register('r41', handleProfile);       // 角色详情（ai.p @ ai.java:5651）
register('r40', handleEquipment);     // 装备列表（ai.B @ ai.java:5536）
register('r42', handleWarehouse);     // 仓库（ai.y @ ai.java:4788）
register('r55', handleRankList);      // 排行榜一页（ai.C @ ai.java:5561，type 来自 r=56）
register('r80', handleShop);          // 商店列表（ai.g @ ai.java:4729）
register('r105', handleShopFarm);     // 商店/农场/建筑（ai.p @ ai.java:3798）
register('r83', handleNationText);    // 国家/频道文本（ai.a @ ai.java:4918）
register('r84', handleNationInfo);    // 国家成员/申请（ai.a @ ai.java:5002）
register('r87', handleAttributes);    // 属性列表（ai.D @ ai.java:5587）
register('r88', handleTextMessage);   // 文本消息（ai.b @ ai.java:4155）
register('r89', handleTextMessage);   // 文本消息（ai.c @ ai.java:4170）
// 第六批：分发器剩余可解析命令
register('r79', handleSkillDetail);   // 技能详情（ai.c @ ai.java:2824）
register('r93', handleItemDetail);    // 寄售/拍卖搜索（ai.a(Vector,byte[]) @ ai.java:6377）
register('r94', handleCommandResult); // 技能/物品操作结果（ai.q(byte[]) @ ai.java:6408）
register('r95', handleAuction);       // 拍卖/寄售（ai.G @ ai.java:6458）
register('r96', handleGem);           // 宝石/合成（ai.H @ ai.java:6495）
register('r97', handleShopEnter);     // 进入商店（ai.a(byte[]) @ ai.java:2592）
register('r98', handleShopLeave);     // 离开商店（ai.a(byte[],StringBuffer) @ ai.java:2612）
register('r77', handleMapUpdate);     // 地图/属性更新（ai.l(byte[]) @ ai.java:4586）
register('r81', handleItemUse);       // 物品使用结果（ai.u @ ai.java:4185）
register('r92', handleSkillOp);       // 寄售/购买确认（ai.k @ ai.java:6333；技能不走这里）
register('r48', handleRank48);        // 排行对列表（ai.i @ ai.java:2433）
register('r49', handleArenaInfo);     // 竞技场信息（ai.n @ ai.java:3006）
register('r51', handleArenaDetail);   // 竞技场详情（ai.m @ ai.java:2976）
register('r52', handleRank52);        // 排行列表（ai.l @ ai.java:2951）
register('r30', handleBattleAction);  // 战斗动作（ai.m(byte[]) @ ai.java:4835）
register('r36', handleBattleAction);  // 战斗动作（同上，case 30/36 共用）
// 第七批：登录变体/账号/技能信息
register('r54', handleZoneLogin);     // 区服登录（ai.g @ ai.java:4280）
register('r66', handleLogin);         // 手机登录（响应 ai.f，与 r60 同构）
register('r67', handleLogin);         // 登录上报（响应 ai.f）
register('r64', handleRemovePlayer);  // 删除角色（ai.F @ ai.java:5723）
register('r69', handleCaptcha);       // 注册验证码（ai.b @ ai.java:6314）
register('r91', handleSkillInfo);     // 技能信息（ai.a @ ai.java:1702）
register('r58', handleSessionCheck);  // 会话校验（ai.v @ ai.java:4370）
register('r35', handleBattleStart);   // NPC 交互/战斗开始（ai.z @ ai.java:4876）
register('r33', handleBattleEnd);     // 战斗结算/结束（ai.h @ ai.java:5411）
register('r57', handleVersionCheck);  // 版本校验（ai.i @ ai.java:4337）
register('r68', handleAccountOp);     // 账号操作（ai.h @ ai.java:5411）
register('r90', handleMapSwitch);     // 地图切换（ai.b @ ai.java:1770）
register('r50', handleMarriage);      // 婚姻/结婚信息（ai.f/h/g @ ai.java:2354/2407/2376）

export { clientIp } from './net.js';

// ── /m/h 入口防护（body 上限 + 令牌桶限流）────────────────────────────
// 只作用于游戏协议入口 /m/h；/healthz、/readyz、/api/*、jar/静态资源都在
// 前面提前 return，不受影响。
const DEFAULT_MAX_BODY = 64 * 1024;                     // 64KB
const DEFAULT_RATE_LIMIT = { max: 120, windowMs: 10_000 }; // 120 次 / 10 秒

/** EMPIRE_MAX_BODY：字节数；非法值回落 64KB。 */
export function parseBodyLimit(raw) {
  if (raw == null || raw === '') return DEFAULT_MAX_BODY;
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_BODY;
}

/**
 * EMPIRE_RATE_LIMIT：'次数' 或 '次数/窗口秒数'，例如 '120/10'、'30'。
 * 非法值回落 120 次 / 10 秒。
 */
export function parseRateLimit(raw) {
  if (raw == null || raw === '') return { ...DEFAULT_RATE_LIMIT };
  const m = String(raw).trim().match(/^(\d+)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/);
  if (!m) return { ...DEFAULT_RATE_LIMIT };
  const max = Number.parseInt(m[1], 10);
  if (!Number.isFinite(max) || max <= 0) return { ...DEFAULT_RATE_LIMIT };
  const sec = m[2] == null ? DEFAULT_RATE_LIMIT.windowMs / 1000 : Number(m[2]);
  if (!Number.isFinite(sec) || sec <= 0) return { ...DEFAULT_RATE_LIMIT };
  return { max, windowMs: Math.round(sec * 1000) };
}

function sendGuardError(req, res, config, status, text, headers = {}) {
  const body = Buffer.from(text);
  res.writeHead(status, {
    ...corsHeaders(req, config),
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

// GM 控制台静态页（单文件，无构建）。只暴露 /gm 与 /gm/。
const GM_HTML = (() => {
  try { return fs.readFileSync(new URL('../public/gm.html', import.meta.url)); }
  catch { return Buffer.from('<h1>gm.html missing</h1>', 'utf8'); }
})();

export function createServer(config = loadConfig()) {
  const capture = makeCapture(config);
  const maxBody = parseBodyLimit(config.maxBody ?? process.env.EMPIRE_MAX_BODY);
  const rateCfg = parseRateLimit(config.rateLimit ?? process.env.EMPIRE_RATE_LIMIT);
  // 每个 server 实例一份桶：测试/多端口监听互不串额度。
  const gameLimiter = new RateLimiter({ windowMs: rateCfg.windowMs, max: rateCfg.max });

  const server = http.createServer((req, res) => {
    // ── JAR 下载端点：站点用 ?jar=http://<host>:<port>/empire.jar 直接加载 ──
    // 证据：站点 config/urlparams.js 读 query.get("jar")，main-all.js:14077 对
    // 非 `local:` 前缀的 jar 直接 load(url) 走 XHR。
    // 这样不用往站点 games/jar 里放文件，绕开 Service Worker 缓存与镜像层。
    //
    // 两个路径，区别在「JAR 内嵌的服务器地址」：
    //   /empire.jar         → 127.0.0.1:<port>            （本地模拟器 / 宿主机直连）
    //   /empire-docker.jar  → host.docker.internal:<port> （浏览器拉，但 socket 由容器 /__proxy 代理）
    //
    // 为什么不能带 query 区分：站点 load() 里 `encodeURI(jar).replace(/[#?]/g, encodeURIComponent)`
    // 会把 `?` 编码成 %3F，带参数的 URL 会被破坏。
    const pathname = (req.url || '').split('?')[0];

    // ── GM 控制台（静态单页；数据全走 /api/admin/*）──
    if (pathname === '/gm' || pathname === '/gm/' || pathname === '/gm/index.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': GM_HTML.length,
        'Cache-Control': 'no-store',
      });
      res.end(GM_HTML);
      return;
    }

    // ── Web 伴侣页：求婚 / 公会科技 / 宠物融合（老客户端没有入口）──
    if (pathname === '/companion' || pathname === '/companion/' || pathname === '/companion/index.html') {
      const body = Buffer.from(COMPANION_HTML);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    // ── 新 Web 客户端 / GM / 客服 JSON API（与 /m/h 并存）──
    if (handleHttpApi(req, res, pathname, config, { accounts })) return;

    const jarRoutes = {
      '/empire.jar': null,                              // 按请求 Host 决定
      '/empire-docker.jar': `host.docker.internal:${config.port}`,
      '/empire-local.jar': `127.0.0.1:${config.port}`,
    };
    if (pathname in jarRoutes) {
      try {
        const override = jarRoutes[pathname];
        const jar = getPatchedJar(override || req.headers.host);
        res.writeHead(200, {
          'Content-Type': 'application/java-archive',
          'Content-Length': jar.length,
          // 站点在 8080、服务端在 18790，跨源必须放行
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Cache-Control': 'no-store',
          'Connection': 'close',
        });
        res.end(jar);
      } catch (e) {
        console.error('[jar] 生成失败:', e.message);
        res.writeHead(500, { 'Access-Control-Allow-Origin': '*' });
        res.end(String(e.message));
      }
      return;
    }

    // ── 调试状态：/debug/state（默认关闭；开启后仍要求 admin token）──
    if (pathname === '/debug/state') {
      if (!config.debugState) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const rec = sessionTokens.verify(sessionTokenOf(req));
      if (!rec || rec.role !== 'admin') {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: '需要管理员 token' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        spawn: world?.getMap(1)?.spawn,
        sessions: [...(sessions?.byPid?.entries?.() || [])].map(([pid, s]) => ({ pid, ...s })),
        battles: [...(battles?.sessions?.entries?.() || [])].map(([pid, b]) => ({
          pid, round: b.round, finished: b.finished, victory: b.victory,
          createdAt: b.createdAt, lastActivityAt: b.lastActivityAt,
          player: b.player?.hp, monsters: b.monsters?.map(m => ({ slot: m.slot, hp: m.hp })),
        })),
        now: Date.now(),
      }, null, 2));
      return;
    }

    // 创作台是独立前后端（studio/，默认 :8920），游戏服务端不承载它的页面与 API。
    if (pathname.startsWith('/studio')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('创作台是独立服务：cd studio && npm run start → http://127.0.0.1:8920/studio/');
      return;
    }

    // ── 游戏协议入口防护（只针对 /m/h）──────────────────────────────
    // 顺序：先限流（便宜、防刷），再按 Content-Length 预检 body，最后流式兜底。
    const isGameRequest = pathname === '/m/h';
    if (isGameRequest) {
      const rl = gameLimiter.hit(`${clientIp(req, config)}:${pathname}`);
      if (!rl.ok) {
        sendGuardError(req, res, config, 429, 'too many requests', {
          'Retry-After': String(Math.max(1, Math.ceil(rl.retryAfterMs / 1000))),
        });
        return;
      }
      const declared = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(declared) && declared > maxBody) {
        sendGuardError(req, res, config, 413, 'payload too large', { Connection: 'close' });
        req.resume();
        return;
      }
    }

    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', c => {
      if (tooLarge) return;
      total += c.length;
      if (isGameRequest && total > maxBody) {
        // 不能 destroy：要先把 413 写回客户端。停止累积并继续 drain。
        tooLarge = true;
        chunks.length = 0;
        sendGuardError(req, res, config, 413, 'payload too large', { Connection: 'close' });
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const body = Buffer.concat(chunks);
      capture(req, body);

      const url = new URL(req.url, `http://${config.host}:${config.port}`);
      const params = parseParams(body.length ? body : url.search);
      const result = handle(params, req.url, config, {
        host: req.headers.host,
        ip: clientIp(req, config),
        // 新 Web 客户端可用 Bearer / X-Session-Token 走 token 鉴权；
        // 原版 J2ME 客户端不带 token，继续走 IP/key 绑定。
        token: sessionTokenOf(req) || null,
      });

      if (config.logLevel !== 'silent') {
        const d = describeRequest(params);
        // URL 里可能有 pwd/key/s（r=60/r=58），日志必须脱敏。
        console.log(`[${new Date().toISOString()}] ${req.method} ${redactUrl(req.url)}`);
        console.log(`  cmd=${result.cmd} handled=${result.handled} business=${JSON.stringify(d.business)}`);
      }

      // ⚠ 关键：Content-Type 必须是 null 或以 "audio/midi" 开头
      //
      // 证据链：
      //   ai.aL 的类型是 ay（ai.java:136 `public static ay aL`），不是 ag。
      //   所有游戏请求都经 ay：aL.a(url) 入队 → ay.run() 线程处理 → ay.b() 取结果。
      //   ay.run() 里调用 `ay.a(url, false)`，第二个参数 false 表示要走类型检查：
      //     ay.java:180  `if (var0 == null || var0.startsWith("audio/midi") || var1_3) break block43;`
      //   类型不符 → 递归重试一次 → 仍不符 → 返回 {99}（单字节）。
      //   然后 bi.b(byte[]) 的 switch 没有 case 99 → 返回 0 → 状态不切换 → 每帧重发。
      //   （实测：r=60 在 40 秒内发了 4040 次，就是这个原因）
      //
      // 所以所有 /m/h 响应都必须回 audio/midi，不能只给 r=59。
      const headers = {
        ...corsHeaders(req, config),
        'Content-Type': 'audio/midi',
        'Content-Length': result.body.length,
        'Connection': 'close',
      };
      // 响应抓包（12-13）：重放等价验证需要「同一场战斗的请求 + 当时属性响应」
      try { capture.response?.(req.url, result.status ?? 200, result.body); } catch { /* 忽略 */ }
      res.writeHead(result.status ?? 200, headers);
      res.end(result.body);
    });
  });

  // WebSocket 网关复用同一个 http.Server（/ws），HTTP 客户端不受影响。
  attachWebSocket(server, config);
  return server;
}

// 注册一个健康检查（不参与客户端协议）
register('__health__', () => Buffer.from('ok'));

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const config = loadConfig();

  // ── 持久化：PostgreSQL（连不上自动回落 JSON，单机开发不断档）──────────
  // EMPIRE_PG_URL 形如 postgres://user:pass@host:port/db
  let db = null;
  let ticker = null;
  let tickRepo = null;
  try {
    db = await createDb({ connectionString: process.env.EMPIRE_PG_URL });
  } catch (e) {
    console.warn('[db] init failed:', String(e.message || e));
    db = null;
  }
  if (db?.ok) {
    const repo = new PlayerRepository(db);
    tickRepo = repo;
    await accounts.attachDatabase(repo);
    await liveops.attachRepo(repo);
    console.log('[db] persisted players:', accounts.stats().players);

    // 世界地图：PG 有数据就以 PG 为准（创作台写入），否则把本地 world.json 播种进去。
    // 这样"进游戏没地图"不会再因为文件缺失/被重置而复现。
    const dbMaps = await repo.loadWorldMaps();
    // ★ 但「PG 优先」会静默压住 content/world.v2.json 与内置默认的改动（12-13 实测踩过：
    //   改了 NPC 菜单条目，r13 里始终看不到，因为库里是几天前的地图）。
    //   给一个显式出口：EMPIRE_WORLD_SOURCE=content 时忽略库里的地图。
    const preferContent = /^(1|true|content|file)$/i.test(String(process.env.EMPIRE_WORLD_SOURCE ?? ''));
    if (dbMaps.length && preferContent) {
      console.warn(`[world] EMPIRE_WORLD_SOURCE=content → 忽略 PG 里的 ${dbMaps.length} 张图，`
        + '以本地内容包/内置默认为准（库里地图不会被删除）');
    } else if (dbMaps.length) {
      const n = world.applyDbMaps(dbMaps);
      console.log(`[db] world maps loaded: ${n}`);
      console.warn(`[world] 运行内容以 **PG 的 ${n} 张图** 为准（创作台写入）；`
        + '改动 content/world.v2.json 或内置默认不会生效。'
        + '需要以内容包为准时设 EMPIRE_WORLD_SOURCE=content 启动。'
        + (world.driftWarning?.() ? ` （${world.driftWarning()}）` : ''));
    } else {
      const n = await repo.saveWorldMaps(world.snapshotMaps());
      console.log(`[db] world maps seeded: ${n}`);
    }
    const graceful = async () => {
      try { await accounts.flushNow(); await liveops.flushNow(); await db.close(); } catch { /* ignore */ }
      process.exit(0);
    };
    process.on('SIGINT', graceful);
    process.on('SIGTERM', graceful);
    process.on('beforeExit', () => { accounts.flushNow().catch(() => {}); });
    // tick：战斗超时 / 会话清理 / 写后缓存刷盘 / 在线位置落库
  } else {
    console.warn('[db] 未连接 PostgreSQL，回落到 JSON 落盘（backend=json）');
  }

  // 时间驱动逻辑不依赖 PG：拍卖到期、国家战争状态机、战斗超时、会话清理
  // 在 JSON 模式也必须跑（旧实现把 tick 写在 PG 分支里，单机模式永远不结算）。
  auction.setPlayerResolver?.(id => accounts.findPlayer(id));
  mailbox.setPlayerResolver?.(id => accounts.findPlayer(id));
  wedding.setPlayerResolver?.(id => accounts.findPlayer(id));
  // 求购撮合可能给离线买家发物品/退差价：把角色标记为脏并落库。
  auction.setPlayerPersister?.(p => accounts.updatePlayer(String(p.id), {}));
  ticker = startTick({
    deps: {
      battles, sessions, accounts, positions, repo: tickRepo,
      settleAuctions: now => auction.settleExpired(now),
      advanceWars: now => social.advanceWars(now),
    },
    onError: e => console.warn('[tick]', String(e.message || e)),
  });
  console.log(`[tick] started, interval=${process.env.EMPIRE_TICK_MS || 1000}ms`);

  const server = createServer(config);
  server.listen(config.port, config.host, () => {
    console.log(`${branding.product.nameEn} (${branding.product.name}) local server listening on http://${config.host}:${config.port}`);
    console.log(`brand -> ${branding.legal.copyright} · ${branding.legal.disclaimer}`);
    if (config.captureRequests) {
      console.warn(`[capture] 抓包已开启 -> ${config.captureDir}（含会话数据；生产环境请关闭）`);
    }
    console.log(`captures -> ${config.captureRequests ? config.captureDir : 'off'}`);
    console.log(`unknownPolicy=${config.unknownPolicy}`);
  });
  // 额外端口（同一 handler，便于客户端 RMS 留有旧端口时也能连上）
  for (const extra of config.extraPorts || []) {
    const alt = createServer(config);
    alt.listen(extra, config.host, () => {
      console.log(`  + 额外监听 http://${config.host}:${extra}`);
    });
  }
}

export { register };
