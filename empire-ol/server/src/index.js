// 烬野 / Emberwild 本地兼容服务端（逆向期）
// 监听 127.0.0.1:18790，接收被 patch 过的 J2ME 客户端请求。
import http from 'node:http';
import { branding } from './branding.js';
import { loadConfig } from './config.js';
import { makeCapture } from './capture.js';
import { parseParams, describeRequest } from './codec.js';
import { handle, register, setFallback, setValidatorLogger } from './router.js';
import { getPatchedJar } from './jar-service.js';
import { world } from './world.js';
import { sessions } from './sessions.js';
import { battles } from './battle.js';
import * as items from './items.js';
import * as skills from './skills.js';
import { setDeps, setGuardMode } from './middleware.js';
import { createDb } from './db/pg.js';
import { PlayerRepository } from './db/repository.js';
import { startTick } from './tick.js';
import { positions } from './positions.js';
import { setValidationMode } from './validate.js';
import {
  handleStringTable, handleLogin, handleMainLogin,
  handleHeartbeat, handleMap, handleMerchant, handleNoticeText, handlePList, handleGeneric, handleServerList, handleCreatePlayer,
  handleMove, handleBroadcast, handleInventory, handleItemOp, handleAttack, handleList23, handleBattleReport, handleQuery28, handleTaskList, handleMail, handleMercenary, handleNation, handlePetDetail,
  handleProfile, handleEquipment, handleWarehouse, handleSkillList, handleShop, handleShopFarm,
  handleNationText, handleNationInfo, handleAttributes, handleTextMessage,
  handleSkillDetail, handleItemDetail, handleCommandResult, handleAuction, handleGem,
  handleShopEnter, handleShopLeave, handleMapUpdate, handleItemUse, handleSkillOp,
  handleRank48, handleArenaInfo, handleArenaDetail, handleRank52, handleBattleAction,
  handleZoneLogin, handleRemovePlayer, handleCaptcha, handleSkillInfo, handleSessionCheck,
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
setValidationMode(process.env.EMPIRE_VALIDATE_MODE || 'log');
// 出包非法/抛异常时落一条诊断，便于事后定位是哪个 r 出的坏包
setValidatorLogger((diag) => {
  console.warn('[bad-packet]', JSON.stringify(diag));
});

// ── 内容 → 物品/技能目录 ─────────────────────────────────────────────
// 物品数值、技能配方归内容管（创作台可改），运行时由 items/skills 声明式注入，
// 避免这两个模块反向依赖 world.js。
function bootstrapContent() {
  const maps = world.allMaps() || [];
  const defs = [];
  if (Array.isArray(world.content?.catalogs?.items)) defs.push(...world.content.catalogs.items);
  for (const m of maps) {
    for (const list of [m.inventory, m.equipment, m.shopItems, m.warehouse]) {
      if (Array.isArray(list)) defs.push(...list);
    }
  }
  items.setCatalog(defs);
  skills.setSkillDefs(maps.flatMap(m => (Array.isArray(m.skills) ? m.skills : [])));
}
bootstrapContent();


// 注册已实现的协议 handler（证据见 handlers.js 注释）
register('r59', handleServerList);   // 网络配置/服务器列表（ai.o @ ai.java:5611）
register('r56', handleStringTable);  // 字符串表（bi.b() case 56）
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
register('r44', handleMail);        // 宠物属性详情（ai.k(byte[],Vector) → int[12]）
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
register('r55', handleSkillList);     // 技能列表（ai.C @ ai.java:5561）
register('r80', handleShop);          // 商店列表（ai.g @ ai.java:4729）
register('r105', handleShopFarm);     // 商店/农场/建筑（ai.p @ ai.java:3798）
register('r83', handleNationText);    // 国家/频道文本（ai.a @ ai.java:4918）
register('r84', handleNationInfo);    // 国家成员/申请（ai.a @ ai.java:5002）
register('r87', handleAttributes);    // 属性列表（ai.D @ ai.java:5587）
register('r88', handleTextMessage);   // 文本消息（ai.b @ ai.java:4155）
register('r89', handleTextMessage);   // 文本消息（ai.c @ ai.java:4170）
// 第六批：分发器剩余可解析命令
register('r79', handleSkillDetail);   // 技能详情（ai.c @ ai.java:2824）
register('r93', handleItemDetail);    // 物品详情（ai.a(Vector,byte[]) @ ai.java:6345）
register('r94', handleCommandResult); // 技能/物品操作结果（ai.q(byte[]) @ ai.java:6408）
register('r95', handleAuction);       // 拍卖/寄售（ai.G @ ai.java:6458）
register('r96', handleGem);           // 宝石/合成（ai.H @ ai.java:6495）
register('r97', handleShopEnter);     // 进入商店（ai.a(byte[]) @ ai.java:2592）
register('r98', handleShopLeave);     // 离开商店（ai.a(byte[],StringBuffer) @ ai.java:2612）
register('r77', handleMapUpdate);     // 地图/属性更新（ai.l(byte[]) @ ai.java:4586）
register('r81', handleItemUse);       // 物品使用结果（ai.u @ ai.java:4185）
register('r92', handleSkillOp);       // 技能操作结果（ai.k @ ai.java:6333）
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

export function createServer(config = loadConfig()) {
  const capture = makeCapture(config);

  return http.createServer((req, res) => {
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

    // ── 调试状态：/debug/state（本地联调用，便于确认服务端坐标/会话/战斗）──
    if (pathname === '/debug/state') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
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

    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      capture(req, body);

      const url = new URL(req.url, `http://${config.host}:${config.port}`);
      const params = parseParams(body.length ? body : url.search);
      const result = handle(params, req.url, config, { host: req.headers.host });

      if (config.logLevel !== 'silent') {
        const d = describeRequest(params);
        console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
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
        'Content-Type': 'audio/midi',
        'Content-Length': result.body.length,
        'Connection': 'close',
      };
      res.writeHead(result.status ?? 200, headers);
      res.end(result.body);
    });
  });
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
  try {
    db = await createDb({ connectionString: process.env.EMPIRE_PG_URL });
  } catch (e) {
    console.warn('[db] init failed:', String(e.message || e));
    db = null;
  }
  if (db?.ok) {
    const repo = new PlayerRepository(db);
    await accounts.attachDatabase(repo);
    console.log('[db] persisted players:', accounts.stats().players);

    // 世界地图：PG 有数据就以 PG 为准（创作台写入），否则把本地 world.json 播种进去。
    // 这样"进游戏没地图"不会再因为文件缺失/被重置而复现。
    const dbMaps = await repo.loadWorldMaps();
    if (dbMaps.length) {
      const n = world.applyDbMaps(dbMaps);
      console.log(`[db] world maps loaded: ${n}`);
    } else {
      const n = await repo.saveWorldMaps(world.snapshotMaps());
      console.log(`[db] world maps seeded: ${n}`);
    }
    const graceful = async () => {
      try { await accounts.flushNow(); await db.close(); } catch { /* ignore */ }
      process.exit(0);
    };
    process.on('SIGINT', graceful);
    process.on('SIGTERM', graceful);
    process.on('beforeExit', () => { accounts.flushNow().catch(() => {}); });
    // tick：战斗超时 / 会话清理 / 写后缓存刷盘 / 在线位置落库
    ticker = startTick({
      deps: { battles, sessions, accounts, positions, repo },
      onError: e => console.warn('[tick]', String(e.message || e)),
    });
    console.log(`[tick] started, interval=${process.env.EMPIRE_TICK_MS || 1000}ms`);
  } else {
    console.warn('[db] 未连接 PostgreSQL，回落到 JSON 落盘（backend=json）');
  }

  const server = createServer(config);
  server.listen(config.port, config.host, () => {
    console.log(`${branding.product.nameEn} (${branding.product.name}) local server listening on http://${config.host}:${config.port}`);
    console.log(`brand -> ${branding.legal.copyright} · ${branding.legal.disclaimer}`);
    console.log(`captures -> ${config.captureDir}`);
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
