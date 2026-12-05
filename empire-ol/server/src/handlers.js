// 协议 handler 实现。每个 handler 的证据写在注释里，指向 decompiled/*.java 行号。
// 原则：只返回源码证据支持的字节结构，不猜字段值。
import { loginResponse, stringTableResponse, ok, i16, utf, u8, i32, playerEntity, pListResponse, loginFullResponse, npcEntity, heartbeatResponse, coScene, resourceSegment, propSegment, bxListResponse, bxNameListResponse, inventorySegment, taskListResponse, beListResponse, battleReportResponse, list23Response, list24Response, mailListResponse, mailDetailResponse, bvListResponse, simplePlayerListResponse, searchListResponse, playerDetailListResponse, nationMemberResponse, confirmResponse, equipmentListResponse, profileResponse, warehouseResponse, skillListResponse, combatCommandResponse, itemOpResponse, shopListResponse, shopFarmResponse, nationTextResponse, nationInfoResponse, attributeListResponse, textMessageResponse, moveAckResponse, merchantListResponse, petDetailResponse, skillDetailResponse, itemDetailResponse, commandResultResponse, auctionListResponse, gemListResponse, shopEnterResponse, shopLeaveResponse, mapUpdateResponse, itemUseResponse, skillOpResponse, rankPairListResponse, arenaInfoResponse, arenaDetailResponse, rankListResponse, battleActionResponse, zoneLoginResponse, removePlayerResponse, captchaResponse, skillInfoResponse, sessionCheckResponse, battleStartResponse, versionCheckResponse, accountOpResponse, mapSwitchResponse, marriageBriefResponse, marriageInfoResponse, marriageListResponse, cfListResponse, battleEndResponse, baSegment } from './protocol.js';
import gameStrings from './game-strings.json' with { type: 'json' };
import { AccountStore } from './accounts.js';
import { world } from './world.js';
import { decodeCommandQueue } from './commands.js';

export const accounts = new AccountStore();

// 完整字符串表：从 JAR 的 /t4 /t5 资源提取（tools/extract-strings.mjs）
// 注意：av.d(n) 的 UI 文本来自本地 t4/t5（bs.a/bs.b，bi.java:6177），
// 而 r=25/26 响应填的是 ai.bs/ai.br（u8 索引，最多 256 条），是另一张表。
// 这里下发 t4 的前 256 条作为 bs[]/br[] 的初始值。
const STRINGS = gameStrings.filter(([i]) => i < 256);

// 字符串表响应（r=56 → ai.z()，证据 bi.b() case 56 @ bi.java:8376，
// 解析 ai.e(byte[]) @ ai.java:4129）
export function handleStringTable() {
  return stringTableResponse(STRINGS, 56);
}

// 用户名密码登录（r=60，证据 ai.v() @ ai.java:1661）
// 响应走 bi.b() case 60 → ai.f(byte[])（详细字段待还原）
// 先给最小成功包：type=r, status=1
export function handleLogin(params, ctx = {}) {
  const un = params.un || '';
  const pwd = params.pwd || '';
  const type = Number(params.r || 60);

  // 真校验：首次登录即注册，已存在则必须密码正确
  const acc = accounts.findOrCreate(un, pwd);
  if (!acc.ok) {
    // status<0 时 ai.f() 只读 UTF 错误消息就返回，客户端会弹框
    const code = acc.code ?? -1;
    return Buffer.concat([u8(type), i16(code), utf(acc.error || 'Login failed')]);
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
        level: p.level ?? 1,          // ★ bw：选人页 "Lv"+bw / 等级:k 读它
        bz: p.bz ?? 0, bA: p.bA ?? 0, by: p.by ?? 0, bf: p.bf ?? 0,
      })),
    });
  }
  return ok(Buffer.alloc(0), 1, type);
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
export function handleMainLogin(params) {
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
export function handleHeartbeat(params = {}) {
  // ── 战斗推送（调试/真机验证用）──
  // 原服在 r=35 请求后回 head=35 战斗开始；这里允许通过 .data/battle-trigger.json
  // 在心跳响应里直接推一次，验证「进入战斗 → r30/36 回合 → r33 结算」全链路。
  // ai.z(byte[],Vector) @ ai.java:4876 解析；aA=5 时 bi.b case 35 返回状态 28 → 21（战斗场景）。
  const push = world.consumeBattleStart?.();
  if (push) {
    const pid = Number.parseInt(params.pid ?? '0', 10) || 0;
    const acc = accounts.findPlayer(pid) || {};
    const player = {
      id: Number(acc.id ?? pid ?? 1) || 1,
      bj: 2, name: acc.name ?? 'Player',
      bz: acc.bz ?? 0, bA: acc.bA ?? 0, by: acc.by ?? 0,
      gender: acc.gender ?? 0, race: acc.race ?? 0, klass: acc.klass ?? 0,
      a: 0, level: acc.level ?? 1,
      hp: acc.hp ?? 200, maxHp: acc.maxHp ?? acc.hp ?? 200,
      mp: acc.mp ?? 100, maxMp: acc.maxMp ?? acc.mp ?? 100, ap: 0, j: 0,
    };
    const rows = push.rows?.length ? push.rows : [
      player,
      { id: 9001, bj: 1, name: '荒野狼', bz: 1, bA: 0, by: 0,
        gender: 0, race: 0, klass: 0, a: 1, level: 5,
        hp: 200, maxHp: 200, mp: 0, maxMp: 0, ap: 0, j: 0 },
    ];
    return battleStartResponse({
      status: 1,
      battleId: push.battleId ?? 1,
      mode: 5,                  // aA=5 → 进入战斗场景状态（否则只是结算态 25）
      l: push.l ?? 0,
      seconds: push.seconds ?? 60,
      rows,
    });
  }

  const mapId = Number.parseInt(params.map ?? '1', 10) || 1;
  const map = world.getMap(mapId);
  if (map && params.d) {
    const q = decodeCommandQueue(params.d);
    if (q.count > 0) {
      const moved = applyMoveCommands(map, q.commands);
      map.lastMove = {
        source: 'r12',
        d: q.raw,
        queue: { valid: q.valid, pid: q.pid, count: q.count, commands: q.commands },
        moved,
        at: Date.now(),
      };
      world.save();
    }
  }
  return heartbeatResponse(Date.now() & 0x7fffffff);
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
  [3,   'npc', null],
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
  [25,  'monster', null],
  [26,  'time', null],
];


function mapSegmentPayload(type, mapId = 1, pid = 1) {
  switch (type) {
    case 'player': {
      const m = world.getMap(mapId);
      // 属性值优先级：world.json maps[].player > 账号角色 > 默认
      const pc = m?.player || {};
      const acc = accounts.findPlayer(pid) || {};
      return playerEntity({
        id: Number(acc.id ?? 1) || 1,
        ...(m?.spawn || { x: 100, y: 100 }),
        name: acc.name ?? 'Player',
        hp: pc.hp ?? acc.hp ?? 100, mp: pc.mp ?? acc.mp ?? 50,
        level: pc.level ?? acc.level ?? 1,
        exp: pc.exp ?? acc.exp ?? 0, expMax: pc.expMax ?? acc.expMax ?? 100,
        str: pc.str ?? acc.str ?? 10, vit: pc.vit ?? acc.vit ?? 10,
        intel: pc.intel ?? acc.intel ?? 10,
        wis: pc.wis ?? acc.wis ?? 10, agi: pc.agi ?? acc.agi ?? 10,
      });
    }
    case 'npc': {
      const m = world.getMap(mapId);
      const npcs = m?.npcs || [];
      return Buffer.concat([u8(npcs.length), ...npcs.map(n => npcEntity(n))]);
    }
    case 'bx1': {
      // flag 256（bit8）：ai.a(dis,1) → bx.a(dis,1) 坐标/外观格式
      const p = accounts.findPlayer(pid);
      return bxListResponse(p ? [{
        id: Number(p.id) || 1, gender: p.gender, race: p.race, klass: p.klass, face: p.face,
      }] : []);
    }
    case 'bx2': {
      // flag 512（bit9）：ai.a(dis,2) → bx.a(dis,2) 名字/等级格式
      const p = accounts.findPlayer(pid);
      return bxNameListResponse(p ? [{
        id: Number(p.id) || 1, name: p.name ?? '', title: p.title ?? '',
        level: p.level ?? 1, bG: p.bG ?? 0, bH: p.bH ?? '', bI: p.bI ?? 0, bo: p.bo ?? 0,
      }] : []);
    }
    case 'chat': return u8(0);
    case 'co': {
      const m = world.getMap(mapId);
      return m ? coScene({ id: m.id, name: m.name, width: m.width, height: m.height,
                           layers: m.layers, tiles: world.tileSet(m),
                           grid: (y,x) => m.grid[y]?.[x] ?? 0,
                           props: m.props || [] })
               : coScene({});
    }
    case 'ba1': {
      // flag 8192（bit13）：ba.a(dis,1) → 地图物件（NPC/怪物触发器）
      const m = world.getMap(mapId);
      const bas = m?.bas || [];
      return bas.length ? baSegment(bas) : i16(0);
    }
    case 'ba2': return i16(0);                         // bit14 对话表（暂空）
    case 'tex': return u8(0);                          // ai.f → null → bi.a null 保护
    case 'inventory': {
      // ★ 修正（12-05）：背包是 flag **16（bit4）**，不是 65536。
      //   证据：ai.n @5243 `case 16: ai.c(dis) → am → ai.g.bN`。
      //   之前写成 bit16(65536)，客户端实际调用 ai.i(dis) 读属性表，
      //   把物品字节当数组长度 → NegativeArraySizeException → 退回登录（已实证堆栈）。
      const items = world.getMap(mapId)?.inventory || [];
      return items.length ? inventorySegment(items) : u8(0);
    }
    case 'stats': {
      // flag 65536（bit16）→ ai.i(dis) @3202：u8 count，0 条直接 return
      return u8(0);
    }
    case 'entities': return Buffer.concat([u8(0), u8(0)]);  // ai.h + ai.a(dis,false)
    case 'spx': return u8(0);
    case 'fra': {
      // bit19(524288) → ai.k(dis) @ ai.java:3266 → co.w[id][帧] 装饰贴图
      const m = world.getMap(mapId);
      return propSegment(m ? world.propResources(m) : []);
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

export function handleMap(params = {}) {
  // 请求段位图：首次 map=-1 请求基础段；之后带 b=位图请求增量段
  const requested = Number.parseInt(params.b ?? '0', 10) || 0;
  const mapId = Number.parseInt(params.map ?? '1', 10);
  const map = mapId > 0 ? mapId : 1;

  // 首次（b=0 或 map=-1）：给基础段 2|8|256|2048|8192|0x100000
  // 之后：按请求的位给，但 **bit1 玩家实体必须恒定返回**——
  //   v.s = ai.g（状态10 case1），ai.g 由 bit1 段的 bv 实体填充；
  //   增量响应若不含 bit1 → v.s 为 null → v.b() 调 co.a(null).br → NPE（渲染崩溃）
  // bit19(524288) → ai.k 装饰帧：必须服务端主动带，客户端递进表不会请求它。
  // ai.z(bn) @ ai.java:6178 的 bA=[256,0x100000,0x6008600,262144,524288]，
  // 循环只检查前 4 项，含 524288 不会触发下一轮请求（不会刷屏）。
  // ★ bit16(65536) 背包段暂不进 BASE：实测加入后客户端出现"网络无响应"（-98），
  //   怀疑首次响应塞背包会让 ai.c(dis) 解析异常→ai.n 返回负值。先回滚，等有真实样本再开。
  // bit16(65536) → am 背包/属性对象：必须下发，否则 ai.g.bN=null，
  // bv.c(2)/c(3)/c(4)/c(5) 的属性计算全为 0（血量/等级/力量都激活不了）。
  const BASE = 2 | 8 | 16 | 256 | 2048 | 8192 | 0x10000 | 0x100000 | 524288;
  // ★ 恒定带 bit1(玩家实体,值2) + bit13(空 ba[]→co.m)：
  //   - bit1 缺 → v.s=ai.g 为 null → co.a(s).br NPE（每帧 paint）
  //   - bit13 缺 → co.m 为 null → bo.a(4) 读 co.m.length NPE（闪退）
  //   两者都**不在 ai.z 递进表 bA** 里 → 恒定返回不会造成刷屏
  // 首次判定：map=-1 或 b=0 或 b=2304(客户端首次实际请求的基础段)
  const isFirst = mapId <= 0 || requested === 0 || requested === 2304;
  const flags = (isFirst ? BASE : (requested & 0x7FFFFFFC)) | 2 | 8192;

  // ★ 服务端权威坐标：ai.n(byte[]) case 256 @ ai.java:5109 把响应头的
  //   n4/n5/n6 直接赋给 ai.g.J / ai.g.K / ai.g.L（玩家坐标与朝向）。
  //   这里从 world.spawn 取，改 world.json 的 spawn 即可改变玩家落点。
  const spawn = world.getMap(map)?.spawn || { x: 100, y: 100, dir: 0 };
  const parts = [
    u8(13),
    i32(0),        // n2 版本
    i32(map),      // n3 mapId
    i32(0),        // bi
    i32(1),        // bk
    i32(spawn.x ?? 100), i32(spawn.y ?? 100), i32(spawn.dir ?? 0),  // J/K/L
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
  const entries = ctx.zones ?? [[`Local`, `${host}/m/h?`, '']];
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
  return merchantListResponse(r, m?.merchants || []);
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
export function handleCreatePlayer(params) {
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
    return Buffer.concat([u8(63), i16(-105), utf('Widening the ID does not exist')]);
  }
  const r = accounts.createPlayer(acc.uid, cn, attrs);
  if (!r.ok) {
    return Buffer.concat([u8(63), i16(r.code ?? -107), utf(r.error || 'Create failed')]);
  }
  return Buffer.concat([
    u8(63), i16(1),
    i32(Number(r.player.id)),
    utf(r.player.name),
    i32(0),   // x
    i32(0),   // y
    u8(0),    // 朝向
    u8(0),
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
      x += dx * TILE_PX;
      y += dy * TILE_PX;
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
  if (map) {
    const moved = applyMoveCommands(map, decoded.commands);
    map.lastMove = {
      d: decoded.raw,
      queue: {
        valid: decoded.valid,
        pid: decoded.pid,
        count: decoded.count,
        commands: decoded.commands,
      },
      moved,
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
    const rows = (m?.listItems || []).map(it => ({ a: it.a, c: it.c, b: it.b }));
    return beListResponse(rows);
  }
  return cfListResponse(m?.cfItems || []);
}

// r=22 物品操作（解析器 ai.f(byte[],StringBuffer) @ ai.java:4670）
// ★ 不是空包：客户端要读 i32 q、u8 动作、i16 命令数、可选 bu。
// 默认回「动作 0 + 0 条命令 + 无物品」，长度 12 字节，客户端按 default 分支不动作。
export function handleItemOp(params) {
  return itemOpResponse({});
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

// r=27 战报（ai.r() @ ai.java:3961）
export function handleBattleReport(params) {
  // r=27 战斗报告（ai.r @ ai.java:3961）：[u8 27][i16 status][u8 mode][i16 n] + 条目
  const m = world.getMap(1);
  return battleReportResponse(m?.battleReports || [], 1);
}

// r=28 分类查询（ai.h() @ ai.java:5411）
export function handleQuery28(params) {
  // r=28 操作确认（ai.b @ ai.java:3901）：msg 无条件读，code=0 走 default 不动作
  return confirmResponse('', 0, 0);
}

// r=107 任务/成就列表（ai.o @ ai.java:3750）
export function handleTaskList(params) {
  const m = world.getMap(1);
  const type = Number.parseInt(params.type ?? '1', 10);
  return taskListResponse(m?.tasks || [], type === 1 ? 1 : 0);
}

// ★ 修正（12-05）：分发器映射
//   case 43 → ai.j(byte[],StringBuffer) @5757 → ai.a(dis,true,false) @3632（宠物/角色详情实体）
//   case 44 → ai.k(byte[],Vector) @2515 → int[12]（宠物属性详情，bd 窗口）
//   case 47 → ai.j(byte[],Vector) @2468 → aq 列表（竞技场对手，class b）
// 之前把 43 当邮件列表、47 当 bv 列表是把 case 号看串了，已按分发器改正。
export function handlePetDetail(params = {}) {
  const m = mapOf(params);
  const p = accounts.findPlayer(params.pid) || {};
  const ov = m?.petDetail || {};
  return petDetailResponse({
    id: Number(p.id ?? params.petid ?? 1) || 1,
    name: p.name ?? ov.name ?? 'Pet',
    level: p.level ?? ov.level ?? 1,
    ...ov,
  });
}

export function handleMail(params) {
  const m = world.getMap(1);
  if (params.r === '44') return mailDetailResponse(m?.mailDetail || []);
  return mailListResponse(m?.mails || []);   // 响应头 47：竞技场列表
}

// r=45/46 雇佣兵列表/操作（case 45 → ai.e @2262；case 46 → ai.d/ai.c @2235）
export function handleMercenary(params = {}) {
  const m = world.getMap(1);
  const r = Number.parseInt(params.r ?? '45', 10);
  if (r === 46) return simplePlayerListResponse(46, m?.mercenaries || []);
  return bvListResponse(r, m?.mercenaries || []);
}

// ── 第六批：分发器剩余可解析命令（12-05 续）───────────────────────

// r=79 技能详情（ai.i @5747 → ai.c(byte[],Vector,StringBuffer) @2824）
export function handleSkillDetail(params = {}) {
  const m = mapOf(params);
  const u = Number.parseInt(params.type ?? '0', 10) || 0;
  return skillDetailResponse(m?.skillDetails || [], u & 0xff);
}

// r=93 物品详情（ai.a(Vector,byte[]) @6345）
export function handleItemDetail(params = {}) {
  const m = mapOf(params);
  const category = Number.parseInt(params.type ?? '1', 10) || 1;
  return itemDetailResponse(m?.itemDetails || [], category & 0xff, category);
}

// r=94 技能/物品操作结果（ai.q(byte[]) @6408）
export function handleCommandResult(params = {}) {
  return commandResultResponse({ action: 1 });
}

// r=95 拍卖/寄售列表（ai.G(byte[],Vector) @6458）
export function handleAuction(params = {}) {
  const m = mapOf(params);
  // 分发器 case 95 按 by2=1/2/3 打开 ao(87/88/89)；默认 1，避免 ao(0)
  const by2 = Number.parseInt(params.type ?? '1', 10) || 1;
  return auctionListResponse(m?.auctions || [], by2);
}

// r=96 宝石/合成（ai.H(byte[],Vector) @6495）
export function handleGem(params = {}) {
  const m = mapOf(params);
  return gemListResponse({ rows: m?.gems || [] });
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
export function handleItemUse(params = {}) {
  return itemUseResponse(mapOf(params)?.itemUseResults || []);
}

// r=92 技能操作结果（ai.k(byte[],StringBuffer) @6333）
export function handleSkillOp(params = {}) {
  return skillOpResponse('', 0, []);
}

// r=48 排行对列表（ai.i(byte[],Vector) @2433）
export function handleRank48(params = {}) {
  return rankPairListResponse(mapOf(params)?.rank48 || []);
}

// r=49 竞技场信息（ai.n(byte[],Vector) @3006）
export function handleArenaInfo(params = {}) {
  const m = mapOf(params);
  return arenaInfoResponse(m?.arenaItems || [], m?.arenaN3 || 0, m?.arenaAT || 0);
}

// r=51 竞技场详情（ai.m(byte[],Vector) @2976）
export function handleArenaDetail(params = {}) {
  return arenaDetailResponse(mapOf(params)?.arenaDetail || {});
}

// r=52 排行列表（ai.l(byte[],Vector) @2951）
export function handleRank52(params = {}) {
  return rankListResponse(mapOf(params)?.rank52 || []);
}

// r=33 战斗结算/结束（ai.h(byte[],StringBuffer) @5411）
export function handleBattleEnd(params = {}) {
  return battleEndResponse({});
}

// r=30/36 战斗动作结果（ai.m(byte[]) @4835）
export function handleBattleAction(params = {}) {
  const r = Number.parseInt(params.r ?? '30', 10) === 36 ? 36 : 30;
  return battleActionResponse(r);
}

// ── 第七批：登录变体 / 账号操作 / 技能信息 / 会话校验 ─────────────

// r=54 区服登录（ai.g(byte[]) @4280）
export function handleZoneLogin(params = {}, ctx = {}) {
  const un = String(params.un ?? '');
  const pwd = String(params.pwd ?? '');
  const acc = accounts.findOrCreate(un, pwd);
  if (!acc.ok) {
    return zoneLoginResponse({ status: acc.code ?? -1, message: acc.error || 'Login failed' });
  }
  const players = accounts.playersOf(acc.uid);
  return zoneLoginResponse({ players: players.map(p => ({
    id: Number(p.id), name: p.name, race: p.race, gender: p.gender, klass: p.klass,
    level: p.level ?? 1, bf: p.bf ?? 0,
  })) });
}

// r=64 删除角色（ai.F(byte[],Vector) @5723）
export function handleRemovePlayer(params = {}) {
  return removePlayerResponse(Number.parseInt(params.id ?? '0', 10) || 0);
}

// r=69 注册验证码/辅助数据（ai.b(byte[],Vector,StringBuffer) @6314）
export function handleCaptcha(params = {}) {
  return captchaResponse(Buffer.alloc(0));
}

// r=91 技能信息（ai.a(byte[],Vector) @1702）
export function handleSkillInfo(params = {}) {
  const m = mapOf(params);
  const mode = Number.parseInt(params.type ?? '1', 10);
  if (mode === 0) return skillInfoResponse(0, m?.skillInfoList || []);
  if (mode === 2) return skillInfoResponse(2, m?.skillInfoPairs || [], m?.skillInfoExtra || {});
  if (mode === 3) return skillInfoResponse(3, [], m?.skillInfoExtra || {});
  return skillInfoResponse(1, [], m?.skillInfoExtra || { a: 1, d: '技能' });
}

// r=58 会话校验（ai.v(byte[],Vector) @4370）
export function handleSessionCheck(params = {}) {
  const un = String(params.un ?? '');
  const key = String(params.key ?? '');
  const ok = accounts.verifySession(un, key);
  return sessionCheckResponse(0, '', [ok, false], ['', '']);
}

// r=35 NPC 交互/战斗开始（ai.z(byte[],Vector) @4876）
export function handleBattleStart(params = {}) {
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
export function handleAccountOp() {
  return accountOpResponse();
}

// r=90 地图切换（ai.b(byte[],Vector) @1770）
export function handleMapSwitch(params = {}) {
  const mapId = Number.parseInt(params.map ?? '1', 10) || 1;
  return mapSwitchResponse(mapId);
}

// r=50 婚姻/结婚信息（分发器 case 50 按 bi.C 选 ai.f/h/g）
// 请求的 type 对应 bi.C：0→h（成员列表）、1→f（简要数值）、2/3→g（申请/记录）
export function handleMarriage(params = {}) {
  const m = mapOf(params);
  const mode = Number.parseInt(params.type ?? '0', 10) || 0;
  if (mode === 1) {
    const b = m?.marriageBrief || {};
    return marriageBriefResponse(b.s2 ?? 0, b.s3 ?? 0);
  }
  if (mode === 2 || mode === 3) return marriageListResponse(m?.marriageList || []);
  return marriageInfoResponse(m?.marriageInfo || []);
}

// r=85 国家成员（ai.A @ ai.java:5040）
export function handleNation(params) {
  const m = world.getMap(1);
  return nationMemberResponse(m?.nationMembers || [], m?.nationId || 0);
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
    bF: ov.bF, bz: ov.bz, bA: ov.bA, by: ov.by, bn: ov.bn,
    bB: ov.bB, bC: ov.bC, bD: ov.bD, bG: ov.bG, bH: ov.bH,
    bI: ov.bI, bo: ov.bo,
    aA: ov.aA, ar: ov.ar, aH: ov.aH, aE: ov.aE, aF: ov.aF,
  }, m?.inventory || []);
}

// r=40 装备列表（ai.B(byte[],Vector) @ ai.java:5536）
export function handleEquipment(params = {}) {
  return equipmentListResponse(mapOf(params)?.equipment || []);
}

// r=42 仓库（ai.y(byte[],Vector) @ ai.java:4788）
// 请求参数 store 决定仓库页（客户端把它写进 am.c）。
export function handleWarehouse(params = {}) {
  const mode = Number.parseInt(params.store ?? params.type ?? '0', 10) || 0;
  return warehouseResponse(mode & 0xff, mapOf(params)?.warehouse || []);
}

// r=55 技能列表（ai.C(byte[],Vector) @ ai.java:5561）
export function handleSkillList(params = {}) {
  return skillListResponse(mapOf(params)?.skills || []);
}

// r=80 商店列表（ai.g(byte[],StringBuffer) @ ai.java:4729）
export function handleShop(params = {}) {
  const u = Number.parseInt(params.u ?? params.type ?? '0', 10) || 0;
  return shopListResponse(mapOf(params)?.shopItems || [], u & 0xff);
}

// r=105 商店/农场/建筑（ai.p(byte[],Vector) @ ai.java:3798）
// 请求的 type 选择模式；1=计时列表 2=列表 3=详情。
export function handleShopFarm(params = {}) {
  const mode = Number.parseInt(params.mode ?? params.type ?? '2', 10) || 2;
  const m = mapOf(params);
  if (mode === 1) return shopFarmResponse(1, m?.shopFarm || []);
  if (mode === 3) return shopFarmResponse(3, m?.shopFarm || []);
  return shopFarmResponse(2, m?.shopFarm || []);
}

// r=83 国家/频道文本（ai.a(byte[],bf) @ ai.java:4918，模式 3）
export function handleNationText(params = {}) {
  return nationTextResponse(mapOf(params)?.nationLines || []);
}

// r=84 国家成员/申请（ai.a(byte[],Vector,int[]) @ ai.java:5002）
export function handleNationInfo(params = {}) {
  const m = mapOf(params);
  return nationInfoResponse(m?.nationInfo || [], m?.nationInfoTail || {});
}

// r=87 属性/键值列表（ai.D(byte[],Vector) @ ai.java:5587）
export function handleAttributes(params = {}) {
  return attributeListResponse(mapOf(params)?.attributes || []);
}

// r=88/89 文本消息（ai.b/ai.c(byte[],StringBuffer) @ ai.java:4155/4170）
export function handleTextMessage(params = {}) {
  const r = Number.parseInt(params.r ?? '88', 10) || 88;
  const m = mapOf(params);
  return textMessageResponse(r, r === 89 ? (m?.text89 ?? '') : (m?.text88 ?? ''));
}
