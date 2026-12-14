// J2ME 客户端协议编解码（证据：decompiled/ai.java）
//
// 请求：POST <base>?r=NN&...&s=<checksum>
//   base 在 bi.class:46（已被 patch 到 localhost）
// 响应：统一信封（证据：bi.b(byte[]) @ bi.java:6811 switch(var1_1[0])）
//   [u8 响应类型码] [i16 状态码 n] [payload]
//   类型码：12=心跳 13=地图 25=列表 28=登录 100=重连 126=公告 18=忽略
//   n < 0  → payload = UTF(error message)
//   n >= 0 → payload 由类型码决定
//
// 所有多字节按 Java DataInputStream/DataOutputStream 的大端序。
// UTF = modified UTF-8: [u16 byteLen][bytes]

import { branding } from './branding.js';

export function u8(v) {
  const b = Buffer.alloc(1); b.writeUInt8(v & 0xff, 0); return b;
}
export function i16(v) {
  // ★ 客户端侧物品 id / 数量常用 `av.c(short)` 读（av.java:1192-1197：负数 +65536 → 无符号 u16）。
  //   所以写入时按 u16 截断再转成有符号，才能让 32768..65535 的 id 正确往返；
  //   直接 writeInt16BE(41416) 在 Node 里会抛 RangeError。
  const n = Math.trunc(Number(v) || 0) & 0xffff;
  const b = Buffer.alloc(2);
  b.writeInt16BE(n >= 0x8000 ? n - 0x10000 : n, 0);
  return b;
}
export function u16(v) {
  const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xff, 0); return b;
}
export function big64(v) {
  const b = Buffer.alloc(8);
  b.writeBigInt64BE(BigInt(Math.trunc(Number(v) || 0)), 0);
  return b;
}

export function i32(v) {
  const b = Buffer.alloc(4); b.writeInt32BE(v, 0); return b;
}

/**
 * 客户端 bx 的「造型」不是独立字节。
 *
 * 证据：`bx.a((byte)2, false)` @ bx.java:169-177：
 *   mask=3; face = (bz >> 30 & 3) | ((bA >> 30 & 3) << 2)
 * `bx.a(DataInputStream,1)`、`ai.d(DataInputStream)`（r=60 角色列表）、
 * `ai.E(byte[])`（r=63 创建角色响应）解析完 bz/bA 后都会调用
 * `h((byte)a((byte)2, false))`，从 bz/bA 的最高 2 位还原造型。
 *
 * 所以 r=60 / r=54 / r=13 bit256 / 角色详情里的 bz/bA 必须把 face 打进高位；
 * 只发 by4（bx.bx）不会影响渲染，这正是「选完造型进游戏仍是默认造型」的根因。
 */
export function packFaceCoords(face, bz = 0, bA = 0) {
  const f = Number(face) || 0;
  return [
    ((Number(bz) || 0) & 0x3fffffff) | ((f & 3) << 30),
    ((Number(bA) || 0) & 0x3fffffff) | (((f >> 2) & 3) << 30),
  ];
}

export function unpackFaceCoords(bz, bA) {
  return ((Number(bz) >>> 30) & 3) | (((Number(bA) >>> 30) & 3) << 2);
}
export function utf(s) {
  const data = Buffer.from(s, 'utf8');
  return Buffer.concat([u16(data.length), data]);
}

/**
 * 聊天/文本「裸字节段」的打包（对应客户端 av.c）。
 *
 * ★ 这不是 UTF-8。证据：
 *   - av.java:722 `b(byte[])`：每 **2 字节**为一对 (n3,n4) 还原 UTF-8 ——
 *       n3==0 && n4<=127 → 单字节 ASCII；
 *       n3<7            → 2 字节 UTF-8，cp = ((n3&7)<<8)|n4；
 *       否则            → 3 字节 UTF-8，cp = (n3<<8)|n4；
 *       (n3,n4)==(0xFE,0xFF) 即 U+FEFF → 当填充跳过；长度为奇数时丢尾字节。
 *   - av.java:753 `c(byte[])`：UTF-8 → 上述格式的逆变换（等价于 BMP 的 UTF-16BE）。
 *   - 消费点：ai.java:4824（r13 聊天）、ai.java:4537（地图响应文本）、
 *     ai.java:4424（ai.d）都是 `new String(av.b(bytes), "UTF-8")`。
 *
 * 所以服务端直接发 UTF-8 会被客户端当打包流解出乱码：'A'(0x41) 与下一个字节
 * 组成 (0x41,0x42) → 走 3 字节分支 → U+4142。
 * 非 BMP 字符（Java char 是 UTF-16，代理对）在 av.c 遇到 4 字节 UTF-8 引导会
 * 直接 break 截断，这里同规则处理。
 */
export function packText(s) {
  const text = String(s ?? '');
  const out = Buffer.alloc(text.length * 2);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    // 代理对：av.c 无法编码（原版在此截断），后半段同样丢弃
    if (c >= 0xd800 && c <= 0xdfff) {
      if (c <= 0xdbff && i + 1 < text.length) {
        const lo = text.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) i++;      // 整对跳过，与原版截断行为一致
      }
      break;
    }
    out.writeUInt16BE(c & 0xffff, n);
    n += 2;
  }
  return out.subarray(0, n);
}

/** packText 的逆运算（复刻 av.b），仅用于测试断言与回归校验。 */
export function unpackText(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf ?? []);
  let n = bytes.length;
  if ((n & 1) === 1) n ^= 1;                        // av.b: 奇数长度丢尾字节
  const codes = [];
  for (let i = 0; i < n; i += 2) {
    const n3 = bytes[i] & 0xff;
    const n4 = bytes[i + 1] & 0xff;
    if (n3 === 0xfe && n4 === 0xff) continue;        // U+FEFF 填充
    codes.push((n3 << 8) | n4);
  }
  return String.fromCharCode(...codes);
}

// 成功响应：statusCode >= 0
export function ok(payload = Buffer.alloc(0), status = 0, head = 0) {
  return Buffer.concat([u8(head), i16(status), payload]);
}

// 错误响应：statusCode < 0，payload 是 UTF 消息
export function err(code, message) {
  return Buffer.concat([u8(0), i16(code), utf(message)]);
}

// 带响应类型码的错误包：中间件拒包时用，客户端 bi.b 按 head 分发，
// 若 head=0 会被当成「无类型」忽略，所以必须回真实 r 号。
export function errorResponse(r, code = -1, message = '') {
  return Buffer.concat([u8(Number(r) & 0xff), i16(code), utf(String(message ?? ''))]);
}

// 初始化字符串表响应（ai.e(byte[]): ai.java:4129-4148）
// 客户端读法：readByte(type) → readShort(count) → count × (readByte(idx), readUTF(val))
// 所以 count 就在 status 位置，payload 直接是 entries，不能再带一层 count
export function stringTableResponse(entries, head = 56) {
  const parts = [];
  for (const [index, value] of entries) {
    parts.push(u8(index & 0xff), utf(value));
  }
  return ok(Buffer.concat(parts), entries.length, head);
}

// 通用列表响应（ai.a(byte[], Vector): ai.java:1704）
// case 0: payload = [u8 n][ (i16 id, UTF name, UTF desc, i16, u8, u8, u8) × n ]
export function itemListResponse(items, head = 0) {
  const parts = [u8(items.length)];
  for (const it of items) {
    parts.push(
      i16(it.id ?? 0),
      utf(it.name ?? ''),
      utf(it.desc ?? ''),
      i16(it.value ?? 0),
      u8(it.f ?? 0), u8(it.g ?? 0), u8(it.h ?? 0),
    );
  }
  return ok(Buffer.concat(parts), 0, head);
}

// 登录响应（类型 28，证据 ai.b(byte[]) @ ai.java:3901-3918）
// [u8 28][i16 status][UTF message][u8 flag(成功时)]
// status<0 时只读 message 就返回
export function loginResponse(status, message, flag = 0) {
  const parts = [u8(28), i16(status), utf(message)];
  if (status >= 0) parts.push(u8(flag));
  return Buffer.concat(parts);
}

// 心跳响应（r=12，证据 ai.k(byte[]) @ ai.java:4432-4470）
// 结构特殊：type 后直接 i32，没有 i16 status
// [u8 12][i32 tick][i16 实体count][i16 命令数据长度][byte × len][u8 扩展count]
// ai.u(dis) 开头有 available()<=0 就 return，所以扩展段可省
export function heartbeatResponse(tick = 0) {
  return Buffer.concat([
    u8(12),
    i32(tick),
    i16(0),   // 实体列表 count（ai.a(dis, 3)）
    i16(0),   // 命令数据长度 s2（ce.a(byte[]) 空数组安全）
  ]);
}

// 心跳里夹一条 ce type 50 命令——这是原服对客户端“进场申请”的应答通道。
// 证据（ce.java:1717 case 50 执行）：
//   e == 2    → ai.az = i; if (ai.g.bJ == null) w.bn = 5; return 8;
//               bit8 → `ai.C(ai.az) == 0` → 状态 27（客户端本地开战）
//   i == -5   → w.bn = 5; return 1     （单人 PvE 进场确认，不改变战斗组）
// 客户端在 ai.C 里把申请塞进 ce.a 队列（r=12 的 d=），所以应答必须放在
// r=12 响应尾巴的命令块里；head=15 的解析器只检查 e==8，不执行命令。
// 命令数据用 ce.c 的压缩格式：4 字节共享 l + [type][bytes5..11]。
export function heartbeatBattleResponse(tick, playerId = 1, groupId = 1, e = 2, m = 0) {
  return heartbeatCommands(tick, [ceHandshakeCommand(playerId, groupId, e, m)]);
}

/** ce type41 国家邀请（12B 压缩流：共享 l=邀请者，m=被邀请者）。
 *  客户端 bi.java:5401 执行时发 `xcountryacceptinvite <l>`。 */
export function ceNationInviteCommand(fromPid = 1, toPid = 1) {
  const b = Buffer.alloc(12);
  b.writeInt32BE(Number(fromPid) >>> 0, 0);   // 共享 l = 邀请者 pid
  b[4] = 41;                                  // type 41 = 受邀加入国家
  b.writeInt32BE(Number(toPid) >>> 0, 5);     // m = 被邀请者
  return b;
}

/** ce type37 队伍邀请（12B 压缩流：共享 l=邀请者，m=被邀请者）。 */
export function ceTeamInviteCommand(fromPid = 1, toPid = 1) {
  const b = Buffer.alloc(12);
  b.writeInt32BE(Number(fromPid) >>> 0, 0);   // 共享 l = 邀请者 pid
  b[4] = 37;                                  // type 37 = 对方邀请入队
  b.writeInt32BE(Number(toPid) >>> 0, 5);     // m = 被邀请者（ce.b 校验 m==自己）
  return b;
}

/** ce type50 进场握手命令（12B，ce.d 压缩流：4 字节共享 l + [type][bytes5..11]）。 */
export function ceHandshakeCommand(playerId = 1, groupId = 1, e = 2, m = 0) {
  return Buffer.concat([
    i32(playerId >>> 0),   // 共享 l（首条命令的 pid）
    u8(50),                // type
    i32(m | 0),            // m（ce 字段 m，客户端原样带回）
    u8(e & 0xff),          // e=2 表示批准开战；e=0 表示只把玩家标记为 bn=5
    i16(groupId),          // i=怪物组 id（-5 = 单人 PvE 进场）
  ]);
}

/**
 * 心跳 + 任意条 ce 命令（type12 任务状态、type50 进场等）。
 * ★ 命令数据不是裸压缩流：ce.a(byte[]) 的格式是 `[u8 块长度][块内容]...`
 *   （ce.java:262-282），块内每 12 字节一条（ce.b(byte[12])）。
 *   少了这层长度前缀，首字节会被当成块长度 0 → 整批命令丢失。
 */
export function heartbeatCommands(tick, chunks = []) {
  const blob = Buffer.concat(chunks.map(c => Buffer.concat([u8(c.length), c])));
  return Buffer.concat([
    u8(12),
    i32(tick),
    i16(0),                // 实体列表 count
    i16(blob.length),      // 命令数据总长度
    blob,
  ]);
}

// 玩家实体（证据 ai.n(DataInputStream) @ ai.java:3366-3410）
// 字段顺序严格按 readXXX 调用序列；这里给最小合法值
/**
 * 出战宠物 → ai.a(dis,true,true) 的 bv 实体（r13 bit2 的 bL）。
 * 客户端 `bi.a(bv[]) @9966` 会把 bL 放到战斗槽 14/10（独立单位），
 * 参与客户端本地 PvE。`aR` 是宠物饱食度：<=0 时 bv.f() 返回 false，
 * 宠物不会进场（ab.java:158-166 的「Please use pet food」分支）。
 */
// 融合位显示打包（宠物「融合」页 cp.java:1013-1024）：
//   客户端把 c 解析成 value*100 + attrCode，再用 av.c(attrCode) 取名字
//   （av.c(n)=av.d(576+n)：2=最大生命 3=最大法力 4=力量 5=体质 8=敏捷）。
//   d/f/h 同构，但低两位是天赋等级、高位是天赋 id；服务端没有天赋，
//   固定发 0 → 客户端显示 `--`。五项加成仍以 fusion.slots 为准，
//   这里只挑绝对值最大的一项做展示（每槽单属性，匹配客户端页签）。
const FUSION_ATTR_CODES = [
  ['hp', 2], ['mp', 3], ['atk', 4], ['def', 5], ['speed', 8],
];

export function fusionSlotPack(slot) {
  if (!slot) return 0;
  let best = 0;
  for (const [key, code] of FUSION_ATTR_CODES) {
    const v = Math.max(0, Math.trunc(Number(slot[key]) || 0));
    if (v > 0 && v > Math.floor(best / 100)) best = v * 100 + code;
  }
  return best;
}

export function petBattleEntity(p = {}) {
  const level = Math.max(1, Number(p.level) || 1);
  const maxHp = Math.max(1, Number(p.maxHp) || 100);
  const atk = Math.max(1, Number(p.atk) || 1);
  const def = Math.max(0, Number(p.def) || 0);
  // bv.c(2) 对宠物用属性算上限：5*O + 3*N + 100 + 20*(level-1)。
  // 反推一个 N/O 让客户端的 maxHp 接近服务端宠物 maxHp。
  const core = Math.max(1, Math.round((maxHp - 100 - 20 * (level - 1)) / 8));
  const maxMp = Math.max(0, Number(p.maxMp) || 0);
  const mcore = Math.max(0, Math.round((maxMp - 40 - 5 * (level - 1)) / 8));
  const defId = Number(p.defId) || 1;
  return bvDetailEntity({
      ...p,
      id: defId,
      name: p.name || 'Pet',
      bzLow: defId & 0xff, bzHigh: (defId >> 8) & 0xff,
      aI: 1, level, aJ: '',
      W: Number(p.exp) || 0, X: level * 100,
      as: 0, aK: 0, j: 0,
      b: atk, k: def, l: Math.max(1, Number(p.speed) || 100),
      N: core || atk, O: core || def, P: core || def,
      Q: mcore || 1, R: mcore || 1, S: mcore || 1,
      aL: 0, aM: 0, aN: 0, aO: 0, aP: 0, aQ: 0,
      aT: 0, aU: 0, aV: 0, aZ: 0, aY: 0, aX: 0, aW: 0,
      // 融合位 1..3：c/e/g = 属性+数值，d/f/h = 天赋（服务端无天赋，发 0）
      c: fusionSlotPack(p.fusion?.slots?.[0]),
      e: fusionSlotPack(p.fusion?.slots?.[1]),
      g: fusionSlotPack(p.fusion?.slots?.[2]),
      d: 0, f: 0, h: 0,
      al: '', am: '', an: '',
      aR: 100, aS: 0,
      U: Math.max(1, Math.min(maxHp, Number(p.hp) || maxHp)),
      V: Math.max(0, Math.min(maxMp, Number(p.mp) || maxMp)),
      aq0: 0, aq1: 0, aq2: 0, aq3: 0,
  });
}

export function playerEntity(opts = {}) {
  const parts = [];
  parts.push(i32(opts.id ?? 1));            // bk = player id
  // N/O/R/S/Q = 基础属性（力量/体质/意志…）。bv.c(4)=N 即力量，c(5)=O 即体质，
  // 最终值 = 基础 + 装备 + bN(am 背包/属性对象)，见 bv.java:210 c(byte)。
  parts.push(i16(opts.str ?? 10), i16(opts.vit ?? 10), i16(opts.intel ?? 10),
             i16(opts.wis ?? 10), i16(opts.agi ?? 10));
  parts.push(i16(opts.x ?? 100));           // P = x
  // ★ U = 当前HP，V = 当前MP：HUD 血条直接读 bv.c(0)/c(1)，见 v.java:1462
  parts.push(i32(opts.hp ?? 100));          // U
  // as/at = 剩余技能点/属性点（客户端技能窗读这两个字段）
  parts.push(i16(opts.mp ?? 50), i16(opts.skillPoints ?? 0), i16(opts.attrPoints ?? 0)); // V=MP, as, at
  // ★ bw = 等级：HUD 显示 "Lv" + bv.bw，见 v.java:1453
  parts.push(u8(opts.level ?? 1));          // bw
  // ★ W/X = 经验当前/最大：HUD 经验条读 bv.c(11)/c(80)，见 v.java:1476
  // ★ J/K/L = **金币/银币/铜币**，不是坐标：
  //   - 商店/购买校验直接比较 `ai.g.J >= bu.ab`（bi.java:15891、b.java:241）；
  //   - 主界面金币显示 `String.valueOf(ai.g.J)`（bi.java:13317）。
  //   坐标来自 bit8/bit9 的 bx 实体（bx.java:815 `b(bx)` 拷贝 bp/bq），
  //   这里发 x/y 会让客户端把像素坐标当金币（旧 bug：买 50 金币显示「只有 48」）。
  parts.push(i32(opts.exp ?? 0), i32(opts.expMax ?? 100),
             i32(opts.gold ?? 0), i32(opts.silver ?? 0), i32(opts.copper ?? 0)); // W,X,J,K,L
  parts.push(i32(0));                       // M
  for (let i = 0; i < 4; i++) parts.push(i16(0)); // aq[4]
  // ★ ai.F = 战斗随机种子：ai.n(dis) @ ai.java:3389 读入，bi.java:10409
  //   `new cr(ai.aF, bvArray)` 用它初始化战斗随机数。服务端每次地图同步换一个，
  //   否则每场战斗的伤害/暴击序列完全相同。
  parts.push(i32(opts.seed ?? 0));          // aF (battle RNG seed)
  // bI：国家官阶（4=国王/3=官员/1=国民）。客户端每收到 bit1 就用它覆盖
// bv.bI，且 bv.l()（bx.java:89）要求 bI>1 才认为「有国家」。
    parts.push(u8(opts.nationRank ?? 0));        // bI
  for (let i = 0; i < 4; i++) parts.push(i32(0)); // ar,aA,aE,aF
  parts.push(u8(0));                        // Y
  parts.push(i32(0), i32(0));               // Z, aa
  parts.push(u8(0));                        // ac
  parts.push(i32(0), i32(0));               // ad, ae
  // an = 宠物栏容量（am 构造 `new am(g)` 会 `a(g.an)` → h = an*10+19）。
  // 默认 3 → 20..49 槽（30 个宠物位），与客户端 bd/cp 的固定扫描区间一致。
  parts.push(u8(opts.petBagLevel ?? 3), u8(0), u8(0)); // an, ao, I
  parts.push(u8(0), u8(0), u8(0));          // 3 个未使用 readByte
  parts.push(i32(0), i32(0));               // aB, aG
  parts.push(utf(opts.name ?? 'Player'));   // aH = name
  // bL = ai.a(dis, true, true) @ ai.java:3632：readInt()<=0 时返回 null。
  // 有出战宠物时下发完整宠物 bv，客户端会把它放到战斗槽 14/10（独立单位）。
  parts.push(opts.pet ? petBattleEntity(opts.pet) : i32(0));
  return Buffer.concat(parts);
}

// p 对象列表响应（r=25/26，证据 ai.q(byte[],Vector) @ ai.java:3869-3895）
export function pListResponse(items = [], type = 25) {
  const parts = [u8(type), i16(items.length)];
  for (const it of items) {
    parts.push(
      i32(it.id ?? 0), i32(it.m ?? 0), utf(it.i ?? ''), i32(it.n ?? 0),
      utf(it.e ?? ''), utf(it.d ?? ''),
      i32(it.j ?? 0), i32(it.k ?? 0), i32(it.l ?? 0),
      utf(it.h ?? ''), i32(it.o ?? 0),
      u8(it.r ? 1 : 0), // readBoolean
    );
  }
  return Buffer.concat(parts);
}

// 完整登录响应（r=60，证据 ai.f(byte[]) @ ai.java:4210-4260 + 嵌套 ai.d/e/t）
// 客户端从这里拿 uid/key/服务器列表，是进入游戏的关键
export function loginFullResponse(opts = {}) {
  // ── 段1：ai.d(dis) → 服务器列表（bx），存入 bi.E ──
  //   [i32 id, UTF name, i32, i32, i32, u8, u8, u8] × n
  const bxList = opts.bxList !== undefined
    ? opts.bxList
    : [{ id: 1, name: opts.zoneName ?? 'Local' }];
  const bxBuf = [u8(bxList.length)];
  for (const s of bxList) {
    // ★ by2 是位域（bx.i(byte) @ bx.java:73）：bt=bit7 性别(j1)、bv=bit4-6 种族(j0)、bu=bit0-3 职业(j3)
    const gender = s.gender ?? 0, race = s.race ?? 0, klass = s.klass ?? 0;
    const [bz, bA] = packFaceCoords(s.face ?? 0, s.bz, s.bA);
    bxBuf.push(
      i32(s.id ?? 1), utf(s.name ?? 'Local'),
      i32(bz), i32(bA), i32(s.by ?? 0),   // bz / bA / by：face 打进 bz/bA 高位
      u8(((gender & 1) << 7) | ((race & 7) << 4) | (klass & 0xF)),  // by2 位域 → bx.i()
      // ★ by3 → bx.bw = 等级：选人页 "Lv"+bw（v.java:1453）/ "等级: "+l.k（br.java:121）
      u8((s.level ?? 1) & 0xff),
      u8(s.bf ?? 0),                                   // by4 → bx.bf
    );
  }

  // ── 段2：ai.e(dis) → 线路/服务器对象（i），存入 av.k ──
  //   证据 i.java：a=id, b=名称, c=负载状态(<30 Good, <100 Hot, else Full Member),
  //                d=服务器地址, e=备用
  //   关键：bi.b() case 60 里 `bi.a = av.a(av.aY).d` —— i.d 就是连接地址，
  //        必须带 http:// 且以 /m/h? 结尾（后续直接拼 r=NN&...）
  //   av.aY 从 RMS 读，初始 0 → id 必须是 0 才能被 av.a(0) 命中
  const zones = opts.zones ?? [{
    id: 0,
    name: opts.zoneName ?? 'Local',
    addr: opts.zoneAddr
      ?? `http://${process.env.EMPIRE_SERVER_HOST_ADDR
        || `${process.env.EMPIRE_SERVER_HOST || '127.0.0.1'}:${process.env.EMPIRE_SERVER_PORT || 18790}`}/m/h?`,
    alt: '',
    load: 0,          // <30 → Good
  }];
  const zoneBuf = [u8(zones.length)];
  for (const z of zones) {
    zoneBuf.push(
      u8(z.id ?? 0), utf(z.name ?? 'Local'),
      utf(z.addr ?? ''), utf(z.alt ?? ''),
      u8(z.load ?? 0),
    );
  }

  const parts = [
    u8(opts.head ?? 60), i16(1),          // type（r=60/66/67 共用 ai.f），status=1（成功）
    utf(opts.uid ?? '1'),                 // av.bm
    utf(opts.key ?? 'localkey'),          // av.bn
    utf(opts.aT ?? ''), utf(opts.aU ?? ''), utf(opts.aV ?? ''),
    u8(0), u8(0), u8(0),                  // bp, bo, bq（bq=0 不读额外 UTF）
    ...bxBuf,                             // ai.d(dis) 服务器列表
    ...zoneBuf,                           // ai.e(dis) 线路列表 ← 关键
    u8(0),                                // ba
    i32(0),                               // bZ
    u8(0),                                // n3 != 1，不读 ac/ad
    utf(''), utf(''),                     // au, av
    u8(0),                                // aw Hashtable count=0
    u8(0),                                // ai.t(dis): 列表 count=0
  ];
  return Buffer.concat(parts);
}

// NPC 实体（az.a(dis, true) @ az.java:188-280，31 个字段）
export function npcEntity(opts = {}) {
  const parts = [
    i16(opts.id ?? 1),      // a
    utf(opts.name ?? 'NPC'), // b = name
    utf(opts.desc ?? ''),    // c
    i32(opts.modelId ?? 0),  // p
    utf(opts.title ?? ''),   // q
    u8(opts.r ?? 0), u8(opts.s ?? 0),
    i32(opts.x ?? 0),        // t = x
    utf(''),                 // u
    u8(0), u8(0),
    i32(opts.y ?? 0),        // x = y
    utf(''),                 // y
    u8(0), u8(0),            // z, A
    i16(0),                  // V
    utf(''), utf(''),        // W, X
    u8(0), u8(0),            // Y, Z
    i16(0),                  // aa
    utf(''),                 // ab
    u8(0), u8(0),            // ac, ad
    u8(0),                   // ae boolean
    i32(0), i32(0),          // af, ag
    i32(0), i32(0), i32(0), i32(0), // ar, as, at, au
  ];
  return Buffer.concat(parts);
}

/**
 * r13 bit2（value 4）：客户端任务状态位图 `az.ak`。
 * 装载点 ai.n `case 4:`（ai.java:5195-5200）——`byte[1000]` **整块 read**，
 * 所以我们必须恰好给 1000 字节（少了客户端不会补零，会残留上一张图的状态）。
 *
 * 每项 2 bit，按 id 定位（az.java:411-424 读 / az.java:356-367 写）：
 *   index = id >> 2 ; shift = (id & 3) << 1
 *   bit0 = 已接（az.d）、bit1 = 已完成（az.a）
 * 菜单分支据此走（bp.java:863-870）：已接未完成 → 交付条目(type 2)；
 * 已接 → 进度条目(type 4)；未接 → 可接条目(type 3)；已完成 → 不再列出。
 */
export function questFlagSegment(states = {}, size = 1000) {
  const buf = Buffer.alloc(size);
  for (const [id, state] of Object.entries(states)) {
    const n = Number(id) | 0;
    if (n < 0) continue;
    const index = n >> 2;
    if (index >= size) continue;                    // 越界客户端直接忽略（az.java:415-417）
    const shift = (n & 3) << 1;
    let bits = 0;
    if (state === 'active' || state === 'done') bits = 1;          // 已接
    else if (state === 'claimed') bits = 3;                        // 已接 + 已完成
    buf[index] = ((buf[index] & ~(3 << shift)) | ((bits & 3) << shift)) & 0xff;
  }
  return buf;
}

/**
 * r13 bit3（value 8）：**已接任务列表**，写入 `az.aj`（ai.java:5158-5192）。
 * ★ 这一段过去被我们当成「NPC 列表」用了（NPC 其实来自 bit13 的 ba 实体），
 *   客户端会把 npcEntity 的字节按 az 轻格式解析 → aj 里全是垃圾条目。
 *
 * 每条严格照抄 `az.a(DataInputStream, bl=true)`（az.java:304-410）的读取顺序，
 * bl=true 会跳过 d..o、B..U、ap/aq/ah/ai 三段：
 *   i16 a, utf b, utf c,
 *   i32 p, utf q, i8 r, i8 s, i32 t, utf u, i8 v, i8 w, i32 x, utf y, i8 z, i8 A,
 *   i16 V, utf W, utf X, i8 Y, i8 Z, i16 aa, utf ab, i8 ac, i8 ad, bool ae,
 *   i32 af, i32 ag, i32 ar, i32 as, i32 at, i32 au
 * 客户端只有 10 个槽（`az.aj = new az[10]`，超出的直接丢），条数字节为负视为无。
 */
export function questListSegment(rows = []) {
  const picked = rows.slice(0, 10);
  const parts = [u8(picked.length)];
  for (const q of picked) {
    parts.push(
      i16(q.id ?? 0), utf(q.name ?? ''), utf(q.desc ?? ''),
      i32(q.p ?? 0), utf(q.q ?? ''), u8(q.r ?? 0), u8(q.s ?? 0),
      i32(q.t ?? 0), utf(q.u ?? ''), u8(q.v ?? 0), u8(q.w ?? 0),
      i32(q.x ?? 0), utf(q.y ?? ''), u8(q.z ?? 0), u8(q.A ?? 0),
      i16(q.V ?? 0), utf(q.W ?? ''), utf(q.X ?? ''),
      u8(q.Y ?? 0), u8(q.Z ?? 0), i16(q.aa ?? 0), utf(q.ab ?? ''),
      u8(q.ac ?? 0), u8(q.ad ?? 0), u8(q.ae ? 1 : 0),
      i32(q.af ?? 0), i32(q.ag ?? 0), i32(q.ar ?? 0),
      i32(q.as ?? 0), i32(q.at ?? 0), i32(q.au ?? 0),
    );
  }
  return Buffer.concat(parts);
}

/**
 * ce type14 / e=1：**服务端给客户端加物品**（增量，不用整段 bit4）。
 * 证据：ce.java:1484-1560 `case 14` → 子命令 1/12：
 *   `f > 0` → `am.a(itemDef, count)` 加物品；`f < 0` → `am.a(defId, -f)` 扣；
 *   子命令 2 = 移除槽、3 = 清槽、9 = 改数量、15 = 用模板补全装备行。
 * 12 字节（ce.b(byte[]) `case 14` @ ce.java:2219-2224）：
 *   `[0]=14 [1..4]=l(i32 实体) [5..8]=m(i32 defId) [9]=e(u8 子命令) [10]=f(i8 数量) [11]=g(u8 槽位)`
 * ★ `f` 是 **i8**：单条最多 ±127；加物品不需要槽位（g 被忽略），扣物品建议走
 *   `xalter_bag_change`（按 defId，§16.5）。
 */
export function ceBagAdd(entityId, defId, count, e = 1) {
  const n = Math.max(1, Math.min(127, Math.trunc(Number(count) || 1)));
  return Buffer.concat([
    u8(14), i32(Number(entityId) | 0), i32(Number(defId) | 0),
    u8(e & 0xff), u8(n & 0xff), u8(0),
  ]);
}

/**
 * r13 bit14（value 16384）：**任务定义表**，客户端 ba.a(dis, mask=2) 会
 *   `ai.a(az)` 注册进 ai.bH（任务定义表）+ `ba.c.addElement` 当菜单数据源（ba.java:236-243）。
 *   没有这一步，`az.a(mask,id)` 的「接任务」分支拿不到 def，直接 return -3。
 *
 * 载荷：`[i16 实体数]` + 每实体 `[i16 bk][u8 n]` + n×az **全量**格式
 * （az.java:304-410，bl=false 会多读 d..o / B..U / ap,aq,ah,ai 三段）：
 *   i16 a, utf b, utf c,
 *   i8 d, i8 e, i32 f, i16 g, i8 h, i8 i, i32 j, i16 k, i8 l, i8 m, i32 n, i16 o,
 *   i32 p, utf q, i8 r, i8 s, i32 t, utf u, i8 v, i8 w, i32 x, utf y, i8 z, i8 A,
 *   i32 B, utf al, i8 C, i32 D, utf am, i8 E, i32 F, utf an, i8 G, i32 H, utf ao,
 *   i8 I, i16 J, i16 K, i16 L, utf M, utf N, utf O, utf P, utf Q,
 *   bool R, bool S, bool T, bool U,
 *   i16 V, utf W, utf X, i8 Y, i8 Z, i16 aa, utf ab, i8 ac, i8 ad, bool ae,
 *   i16 ap, i8, i8, i16 aq, i16 ah, i16 ai,
 *   i32 af, i32 ag, i32 ar, i32 as, i32 at, i32 au
 * 除 a/b/c（id/名/描述）外其余字段语义未逐一核实，一律给 0/空/false，
 * 避免把猜测写进线上字节。
 */
/**
 * 任务定义一行（az 全量，bit14 用）。
 *
 * ★ 目标三段的字段语义（12-13 补验，ai.a(bx,int,int) @ ai.java:785-838）：
 *   `p` = 目标1 id、`q` = 目标1 文本、`r` = 目标1 需求数量、`s` = 目标1 当前进度；
 *   目标2 = `t/u/v/w`，目标3 = `x/y/z/A`。客户端按 `az2.p == 目标id` 匹配后
 *   `az2.s += 增量`（上限 99），并把 `"x"+任务名+" "+q+"("+s+"/"+r+")"` 当文本刷新。
 *   —— 早先把 `p` 当「进度」写是错的（那会让客户端永远匹配不上目标）。
 * 入参：`{ id, name, desc, p, q, r, s, ap, aq, Q, T }`（见 handlers 的 questWireRow）。
 */
export function missionRow(def = {}) {
  const clamp = v => Math.max(0, Math.min(99, Math.trunc(Number(v) || 0)));
  const sh = v => Math.max(-32768, Math.min(32767, Math.trunc(Number(v) || 0)));
  const items = (def.items || []).slice(0, 4);
  const item = i => items[i] || {};
  // 奖励字段证据（bp.java:1112-1145 + 字符串表 398/399/443/445/410/412）：
  //   J=经验（"增加经验N点"）、K=银币（"增加 银币N"）、L=铜币，ah=声望值、ai=国家贡献度；
  //   物品奖励 4 组 (id, 名称, 数量) = B/al/C、D/am/E、F/an/G、H/ao/I；
  //   负数数量在客户端是「选择奖励物品」，正数是「固定奖励物品」（bp.java:1146-1180）。
  return Buffer.concat([
    i16(def.id ?? 0), utf(def.name ?? ''), utf(def.desc ?? ''),
    // 三组前置条件（bp.java:452-586 门禁 + bp.java:962-1010 组装）：
    //   每组 = (code, op, param(i32), expected(i16))，三组依次 d,e,f,g / h,i,j,k / l,m,n,o。
    //   code: 3 位数字条件码或**属性 id**（默认分支 `entity.c(code)`，所以 10=等级 4=力量…）
    //   op:   0 = ≥、1 = ==、2 = ≤（其它值恒 false）
    //   param: 条件参数（82/83/87/88 是任务/物品 id；属性条件填 0）
    //   expected: 期望值（i16）
    //   code<=0 表示该组不启用（门禁 `by2 <= 0 → true`）。
    ...[0, 1, 2].flatMap(i => {
      const g = (def.prereqs || [])[i] || {};
      const code = Math.max(0, Math.min(255, Number(g.code) || 0));
      const op = Math.max(0, Math.min(2, Number(g.op) || 0));
      const param = Math.trunc(Number(g.param) || 0);
      const expected = Math.max(-32768, Math.min(32767, Math.trunc(Number(g.expected) || 0)));
      return [u8(code), u8(op), i32(param), i16(expected)];
    }),
    // 目标 1/2/3
    i32(def.p ?? 0), utf(def.q ?? ''), u8(clamp(def.r)), u8(clamp(def.s)),
    i32(0), utf(''), u8(0), u8(0),
    i32(0), utf(''), u8(0), u8(0),
    // 物品奖励 4 组
    i32(item(0).id ?? 0), utf(item(0).name ?? ''), u8(sh(item(0).count) & 0xff),
    i32(item(1).id ?? 0), utf(item(1).name ?? ''), u8(sh(item(1).count) & 0xff),
    i32(item(2).id ?? 0), utf(item(2).name ?? ''), u8(sh(item(2).count) & 0xff),
    i32(item(3).id ?? 0), utf(item(3).name ?? ''), u8(sh(item(3).count) & 0xff),
    // 经验 / 银币 / 铜币
    i16(sh(def.exp)), i16(sh(def.silver)), i16(sh(def.copper)),
    utf(''), utf(''), utf(''), utf(''), utf(def.Q ?? ''),
    u8(0), u8(0), u8(def.T ? 1 : 0), u8(0),
    i16(0), utf(''), utf(''), u8(0), u8(0), i16(0), utf(''), u8(0), u8(0), u8(0),
    // ap / aq（链）与 声望 / 国家贡献
    i16(def.ap ?? 0), u8(0), u8(0), i16(def.aq ?? 0), i16(sh(def.rep)), i16(sh(def.contrib)),
    // af/ag 必须保持 0：客户端 `ba.a(az,ba)` = `!az.d && af==map && ag==npc`
    // 为 true 时任务会被**跳过**（bp.java:861）。填真实 map/npc 反而让可接
    // 任务从 NPC 菜单消失；0 表示“不属于任何 NPC”，可接任务才会被列出。
    i32(0), i32(0), i32(0), i32(0), i32(0), i32(0),
  ]);
}

/** bit14 整段：按 NPC 实体分组，把该 NPC 的任务定义挂上去。 */
export function missionSegment(entities = []) {
  const parts = [i16(entities.length)];
  for (const e of entities) {
    const rows = e.quests || [];
    parts.push(i16(e.id ?? 0), u8(rows.length));
    for (const d of rows) parts.push(missionRow(d));
  }
  return Buffer.concat(parts);
}

/**
 * ce type12 / e=82：**服务端驱动客户端任务状态机**。
 * 证据：ce.java:1155-1166 `case 12` → `if (e == 82) az.a((byte)m, i)`；
 *       12 字节布局 ce.b(byte[]) `case 12` @ ce.java:2206-2212：
 *       `[0]=type [1..4]=l(i32) [5..8]=m(i32) [9]=e(u8) [10..11]=i(i16)`
 * mask 语义（az.java:350-400）：
 *   bit0(1)=az.f 清已接位 ; bit1(2)=接任务（需 def 已在 ai.bH，上限 10 槽）
 *   bit2(4)=az.c 清完成位 ; bit3(8)=标记完成/交付（az.b 置完成位 + ai.E(2)）
 * l 必须是客户端存在的实体（`ai.f(l)` 非空），一般填玩家自己 pid。
 */
export function ceMissionCommand(entityId, questId, mask, e = 82) {
  return Buffer.concat([
    u8(12), i32(Number(entityId) | 0), i32(Number(mask) | 0),
    u8(e & 0xff), i16(Number(questId) | 0),
  ]);
}

/**
 * ce type12 / e=99：**任务进度增量**。
 * 证据：ce.java:1160-1164 `else if (e == 99) ai.a(entity, i, m)` →
 *   `ai.a(bx,int,int)` @ ai.java:785-838：遍历 `az.aj`，命中 `az2.p == 目标id` 后
 *   `az2.s += 增量`（上限 99），并刷新文本 `"x"+任务名+" "+q+"("+s+"/"+r+")"`。
 *   12 字节布局与 82 相同：`[1..4]=l(实体) [5..8]=m(增量, i32) [9]=99 [10..11]=i(目标id)`。
 */
export function ceMissionProgress(entityId, targetId, delta) {
  return Buffer.concat([
    u8(12), i32(Number(entityId) | 0), i32(Number(delta) | 0),
    u8(99), i16(Number(targetId) | 0),
  ]);
}

// 解析请求串 key=value&...
export function parseQuery(raw) {
  const out = {};
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = i < 0 ? pair : pair.slice(0, i);
    const v = i < 0 ? '' : pair.slice(i + 1);
    try { out[decodeURIComponent(k)] = decodeURIComponent(v); }
    catch { out[k] = v; }
  }
  return out;
}

// 读客户端响应（测试用）
export function readEnvelope(buf) {
  if (buf.length < 3) return null;
  const head = buf.readUInt8(0);
  const status = buf.readInt16BE(1);
  let payload = buf.subarray(3);
  let error = null;
  if (status < 0) {
    const n = payload.readUInt16BE(0);
    error = payload.subarray(2, 2 + n).toString('utf8');
    payload = payload.subarray(2 + n);
  }
  return { head, status, error, payload };
}

// co 场景对象（r=13 bit11/2048 段）—— 支持多格图集瓦片
// tile 描述：{ id, cols, rows } —— H=(cols<<4)|rows, I=24
// L 展开表：每个 tile 展开 cols*rows 项（co.a @ co.java:589）。
// M 网格值 = L 索引：tile t 的第 (r,c) 格 = 累计偏移 + r*cols + c。
// 内置贴图集 /m/6k 可用地面（实测分类）：
//   399(7x2 草地含碎石) 401(2x2 沙) 407(9x3 沙石) 447(6x12 水波)
//   491/492/516/517(4x2 石板路) 362(1x1 纯草)
export function coScene(opts = {}) {
  const id = opts.id ?? 1;
  const name = opts.name ?? branding.product.defaultMapName;
  const layers = opts.layers ?? 1;
  const width = opts.width ?? 16;
  const height = opts.height ?? 12;
  // 默认瓦片集：草地(399 7x2) + 沙(407 9x3 取首格) + 水(447 6x12 取格) + 石板(491 4x2)
  const tiles = opts.tiles ?? [
    { id: 399, cols: 7, rows: 2 },   // L 0-13  草地变化
    { id: 447, cols: 6, rows: 12 },  // L 14-85 水波
    { id: 491, cols: 4, rows: 2 },   // L 86-93 石板
    { id: 362, cols: 1, rows: 1 },   // L 94   纯草
  ];
  const GR = (y, x) => {
    const dx = x - 8, dy = y - 6, d2 = dx*dx + dy*dy;
    if (d2 < 9) return 14 + ((x*3 + y*5) % 12);       // 水（取不同波纹格）
    if (d2 < 20) return 90 + ((x + y) % 4);           // 石板环
    if ((x*11 + y*7) % 17 === 0) return 93;           // 点状石板
    return (x*7 + y*3) % 14;                           // 草地变化
  };
  const grid = opts.grid ?? GR;
  // ap 段装饰对象（co.a(dis) @ co.java:563-581），由 world 数据层提供
  const props = opts.props ?? [];
  // L 总数
  const normTiles = tiles.map(t => typeof t === 'number' ? { id: t, cols: 1, rows: 1 } : t);
  let G = 0; for (const t of normTiles) G += t.cols * t.rows;
  // co.a(DataInputStream) @ co.java:507：width/height 之后是碰撞位图 Q
  //   [u8 long 数][long × n]；co.d(x,y) 返回 (Q[idx>>6] & 1L<<(idx&63)) == 0
  //   —— 位为 1 = 不可走。以前恒写 0（Q=None）→ 客户端所有格子都能走，
  //   与服务端 isWalkable 不一致 → 服务端坐标落后、碰撞战斗判定失准。
  const blockedFn = typeof opts.blocked === 'function' ? opts.blocked : null;
  let qLen = 0;
  let qBuf = null;
  if (blockedFn) {
    const cells = width * height;
    qLen = Math.max(1, Math.ceil(cells / 64));
    const longs = new Array(qLen).fill(0n);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (!blockedFn(y, x)) continue;
        const idx = y * width + x;
        longs[idx >> 6] |= 1n << BigInt(idx & 63);
      }
    qBuf = Buffer.alloc(qLen * 8);
    // writeBigInt64BE 只接受有符号 64 位；最高位为 1 的位图块必须转成负值写入，
    // 否则 Node 会抛 ERR_OUT_OF_RANGE（实测水塘+边界围栏同块时就会触发 → 服务端崩溃）。
    const MASK = (1n << 64n) - 1n;
    const SIGN = 1n << 63n;
    const FULL = 1n << 64n;
    for (let i = 0; i < qLen; i++) {
      let v = longs[i] & MASK;
      if (v >= SIGN) v -= FULL;
      qBuf.writeBigInt64BE(v, i * 8);
    }
  }
  const parts = [
    i32(id), u8(0), utf(name), i32(0),
    utf(name), utf(''),
    u8(layers), u8(width), u8(height),
    u8(qLen),
  ];
  if (qBuf) parts.push(qBuf);
  for (let l = 0; l < layers; l++)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        parts.push(u8(l === 0 ? (grid(y, x) % G) : 0xff));
  // tiles 支持数字（旧接口，默认1x1）或 {id,cols,rows}（world 数据层）
  const norm = normTiles;
  parts.push(u8(norm.length), u8(G));
  for (const t of norm) {
    parts.push(u8(((t.cols & 0xf) << 4) | (t.rows & 0xf)), u8(24), u8(0), i16(t.id));
  }
  parts.push(u8(0));   // N[][3] 数量 = 0（co.java:551）
  // ap 段：每条 [i16 b=资源id][u8 n][u8 e=格x][u8 f=格y]
  //   n 低6位 = ap.c-1（客户端 c=(n&0x3F)+1，渲染时取 min(c,10) 帧）
  //   n 高2位 == 1 → ap.d=true（0x40）
  //   co.a(ap) @ co.java:418 要求 gx < width(f)、gy < height(e)，越界会丢弃
  parts.push(u8(props.length));
  for (const p of props) {
    const frame = Math.max(1, Math.min(63, Number(p.frame ?? 1)));
    parts.push(
      i16(p.id ?? 0),
      u8((frame - 1) | (p.anim ? 0x40 : 0)),
      u8(p.gx ?? 0), u8(p.gy ?? 0),
    );
  }
  return Buffer.concat(parts);
}


// ── r=13 bit20(0x100000)：ai.j(dis) @ ai.java:3224 —— 下发地面瓦片 PNG（co.y/co.x）──
// ★ 首字节是「short 字段计数」而不是资源数：循环里每条读 3 个 short 且
//   n3 += 3（ai.java:3228-3233），故 count = 资源数 × 3。写成资源数会让客户端错读。
// 格式：[u8 count]
//   每资源: [i16 id][i16 mask1(j=0..11)][i16 mask2(j=12..23)]
//   按 j 升序，仅对置位项写载荷：
//     j == 0 → [i16 长度][PNG] → co.y.put(Integer(id), bytes)        主图
//     j >= 1 → [u8  长度][PNG] → co.x.put(Integer(co.g(id,j)), bytes) 叠加层
// co.java:652 用 y.get(Integer(tileId)) 取主图，id 必须与 coScene 的 tiles 对应。
export function resourceSegment(resources = []) {
  if (!resources.length) return Buffer.from([0]);
  const parts = [u8(resources.length * 3)];
  for (const r of resources) {
    const main = Buffer.isBuffer(r.png) ? r.png : Buffer.alloc(0);
    const overlays = (r.overlays || [])
      .filter(o => o.j >= 1 && o.j <= 23 && Buffer.isBuffer(o.png) && o.png.length)
      .sort((a, b) => a.j - b.j);
    let mask1 = main.length ? 1 : 0;   // j=0 → co.y
    let mask2 = 0;
    for (const o of overlays) {
      if (o.j < 12) mask1 |= 1 << o.j;
      else mask2 |= 1 << (o.j % 12);
    }
    parts.push(i16(r.id), i16(mask1), i16(mask2));
    if (main.length) parts.push(i16(main.length), main);
    for (const o of overlays) parts.push(u8(o.png.length), o.png);
  }
  return Buffer.concat(parts);
}

// ── r=13 bit16：背包物品列表（ai.c(dis) @ ai.java:2806 → ai.b(dis) @ ai.java:2667）──
// 格式：[u8 count][bu × count]
// bu 公共头：l(i16) i(i16) m(UTF) q(UTF) s(u8) r(u8) p(u8) B(i32) j(u8) A(u8) k(i16)
// 之后按 w() 分支（bu.java:942）：r==27→3, r==28→5, 12-25/36→1, 29-31/35→4, 其他→2
// 这里用 type2（r=0，普通物品）的完整字段，字段顺序逐条对齐 ai.b(dis) case 2。
// ── r=13 bit16：背包物品（ai.c(dis) @ ai.java:2806 → ai.b(dis) @ ai.java:2667）──
// 格式：[u8 count][bu × count]
//
// bu 按 `w()`（bu.java:942，由 type/r 决定）分 5 个分支，字段完全不同：
//   type=28          → case5：仅 a
//   type=27          → case3：D,E,F,G,U,n,o,t,u-z,H,I,J,K,b,R,c,d,e,L,M,N,O
//   12..25 || 36     → case1：D..G,n,o,t,u-z,H..K,b..f,[g,h],ag,ah,ai,L,M,N,O
//   29..31 || 35     → case4：D,E,F,G,a,T,U
//   其他             → case2：D..G,n,o,t,u-z,H..K,b..f,[g,h],ag,ah,ai,P
//
// JSON 字段：语义名优先，原名兜底（两种写法都能用）。
//   id←l  slot←i  name←m  desc←q  type←r  expire←k
//   attr1Id←D attr1Val←E attr2Id←F attr2Val←G  count←n  reqLevel←t
//   attr3Id←H attr3Val←I attr4Id←J attr4Val←K  durability←b durabilityMax←R
//   enchantId←ag enchantValue←ah enchantExtra←ai
// 其余原样透传：s p B j A o u v w x y z c d e f g h L M N O P a T U
function pick(it, alias, orig, def = 0) {
  const v = it[alias] ?? it[orig];
  return v ?? def;
}

// 单个 bu 物品记录（严格按 ai.b(DataInputStream) @ ai.java:2667 的读取顺序）。
// 被 bit16 背包、r=42 仓库、r=80 商店等复用——**不要**在别处另写一份。
export function buItem(it = {}) {
  const parts = [];
  const type = pick(it, 'type', 'r', 0);
  // 公共头（所有分支共用）
  parts.push(
    i16(pick(it, 'id', 'l')),
    i16(pick(it, 'slot', 'i')),
    utf(pick(it, 'name', 'm', '')),
    utf(pick(it, 'desc', 'q', '')),
    u8(pick(it, 's', 's', 0) & 0xff),
    u8(type & 0xff),
    u8(pick(it, 'p', 'p', 0) & 0xff),
    i32(pick(it, 'B', 'B', 0)),
    u8(pick(it, 'j', 'j', 0) & 0xff),
    u8(pick(it, 'A', 'A', 0) & 0xff),
    // ★ k=过期时间：客户端 `l2 == -1 → 永久`，否则 now ± l2（分钟/天）（ai.java:2686-2689）。
    //   默认必须 -1；写 0 会让「now + 0」= 立即过期。
    i16(pick(it, 'expire', 'k', -1)),
  );

  // 分支体（严格按 ai.b 的读取顺序）
  if (type === 28) {
    parts.push(u8(pick(it, 'a', 'a', 1) & 0xff));                    // case5
    return Buffer.concat(parts);
  }
  if (type === 29 || type === 30 || type === 31 || type === 35) {
    parts.push(                                                      // case4
      u8(pick(it, 'attr1Id', 'D') & 0xff), i16(pick(it, 'attr1Val', 'E')),
      u8(pick(it, 'attr2Id', 'F') & 0xff), i16(pick(it, 'attr2Val', 'G')),
      u8(pick(it, 'a', 'a', 1) & 0xff),
      u8(pick(it, 'T', 'T', 0) & 0xff),
      u8(pick(it, 'U', 'U', 0) & 0xff),
    );
    return Buffer.concat(parts);
  }

  const isCase3 = type === 27;
  const isCase1 = (!isCase3 && type >= 12 && type <= 25) || type === 36;
  // 以下 case2 / case1 / case3 共享 D..K、b..f、[g,h]、ag/ah/ai
  parts.push(
    u8(pick(it, 'attr1Id', 'D') & 0xff), i16(pick(it, 'attr1Val', 'E')),
    u8(pick(it, 'attr2Id', 'F') & 0xff), i16(pick(it, 'attr2Val', 'G')),
  );
  if (isCase3) parts.push(u8(pick(it, 'U', 'U', 0) & 0xff));          // case3 独有 U
  parts.push(
    i32(pick(it, 'count', 'n', 1)),
    u8(pick(it, 'o', 'o', 0) & 0xff),
    u8(pick(it, 'reqLevel', 't', 0) & 0xff),
    i16(pick(it, 'u', 'u')), i16(pick(it, 'v', 'v')), i16(pick(it, 'w', 'w')),
    i16(pick(it, 'x', 'x')), i16(pick(it, 'y', 'y')), i16(pick(it, 'z', 'z')),
    u8(pick(it, 'attr3Id', 'H') & 0xff), i16(pick(it, 'attr3Val', 'I')),
    u8(pick(it, 'attr4Id', 'J') & 0xff), i16(pick(it, 'attr4Val', 'K')),
    u8(pick(it, 'durability', 'b') & 0xff),
    u8(pick(it, 'durabilityMax', 'R') & 0xff),
    u8(pick(it, 'c', 'c', 0) & 0xff),
    u8(pick(it, 'd', 'd', 0) & 0xff),
    i16(pick(it, 'e', 'e')),
  );
  // ★ case3（type=27 宠物）在 `e` 之后**直接**是 L/M/N/O：
  //   ai.b @ ai.java:2724-2755 的 case3 没有 f/g/h 与 ag/ah/ai。
  //   以前这里把 case1 的字段也写进 case3，宠物 bu 会多 9 字节，
  //   客户端读完整个背包段后位置错位 → 后续 bit 段解析异常 → 退回登录。
  if (isCase3) {
    parts.push(
      u8(pick(it, 'L', 'L', 0) & 0xff),
      i16(pick(it, 'M', 'M')),
      i16(pick(it, 'N', 'N')),
      u8(pick(it, 'O', 'O', 0) & 0xff),
    );
    return Buffer.concat(parts);
  }

  // ★ 必须先用数值判断再写字节：i16() 返回 Buffer，直接比较会恒为假，
  //   导致服务端不写 g/h 而客户端按 f>0 去读 → 越界（12-05 测试抓到）
  const fVal = pick(it, 'f', 'f');
  parts.push(i16(fVal));
  if (fVal > 0) parts.push(u8(pick(it, 'g', 'g', 0) & 0xff), utf(pick(it, 'h', 'h', '')));
  parts.push(
    i16(pick(it, 'enchantId', 'ag')),
    u8(pick(it, 'enchantValue', 'ah') & 0xff),
    i16(pick(it, 'enchantExtra', 'ai')),
  );
  if (isCase1) {
    parts.push(                                                      // case1 独有 L M N O
      u8(pick(it, 'L', 'L', 0) & 0xff),
      i16(pick(it, 'M', 'M')),
      i16(pick(it, 'N', 'N')),
      u8(pick(it, 'O', 'O', 0) & 0xff),
    );
  } else {
    parts.push(i16(pick(it, 'P', 'P')));                             // case2 独有 P
  }
  return Buffer.concat(parts);
}

// bit16 背包段：[u8 count] + count × bu（ai.c(dis) @ ai.java:2806）
export function inventorySegment(items = []) {
  const parts = [u8(Math.min(items.length, 127))];
  for (const it of items) parts.push(buItem(it));
  return Buffer.concat(parts);
}

// ── r=13 bit256：bx[] 实体列表（ai.a(dis,1) @ ai.java:3615 + bx.a(dis,by) @ bx.java:836）──
// 由=1 时 bx.a 只走 (by&1)!=0 分支，然后每个 bx 后跟一个 skins 对象
// （ai.a(dis,false,false) @ ai.java:3630：readInt()<=0 → null，给 i32(0) 即可）。
// ★ 外观就在这里：bx2.i(by2) @ bx.java:860 把位域解成 bt/bv/bu，
//   bx.h() @ bx.java:67 设置造型变体 a&3。bit1 的 playerEntity 不读这些字段。
export function bxListResponse(players = []) {
  const parts = [u16(players.length)];
  for (const p of players) {
    const gender = p.gender ?? 0, race = p.race ?? 0, klass = p.klass ?? 0;
    const face = p.face ?? 0;
    // ★ by2 是位域：bx.i(by2) @ bx.java:577 解出 bt/bv/bu
    //   bt=by2>>7&1(性别) bv=by2>>4&7(种族) bu=by2&0xF(职业)
    // 和 loginFullResponse 的 bx 位域同一套（bx.java:73 那条是另一重载，只解 a&3）
    // 怪物实体用 bt=0/bv=1..4，地图上按 npc_9013..9020.spr 渲染（bi.l/bi.m）。
    const look = p.look ?? (((gender & 1) << 7) | ((race & 7) << 4) | (klass & 0xf));
    const [bz, bA] = packFaceCoords(face, p.bz, p.bA);
    parts.push(
      i32(p.id ?? 1),             // bk：实体 id（须与 bit1 playerEntity 一致）
      i32(p.bF ?? -1),            // bF：队长 pid；-1 = 未组队（客户端 ai.g() 组队依据）
      u8(p.x ?? 8), u8(p.y ?? 6), // bp/bq 格子坐标（bx.b(byte,byte) @ bx.java:582）
      i32(bz), i32(bA), i32(p.by ?? 0), // bz / bA / n4(by)：face 打进 bz/bA 高位
      u8(look),                   // by2 → bx.i() 位域：性别/种族/职业 或怪物造型
      u8(p.bn ?? 0),              // by3 → bn
      i32(p.bB ?? 0),             // n5 → bB（0 会被客户端改成 4524361）
      i32(p.bC ?? 0),             // bC
      u8(p.bD ?? 0), u8(0), u8((p.bx ?? face) & 3), // bD / 未用 / by4 → bx 造型
      i32(0),                     // skins：readInt()<=0 → null
    );
  }
  return Buffer.concat(parts);
}

// ── r=13 bit9(512)：bx 名字列表（ai.a(dis,2) → bx.a(dis,2) @ bx.java:836）──
// ★ 与 bit8 的 by=1 格式不同：by=2 跳过坐标/外观块，只读
//   bk(i32) bl(UTF) bm(UTF) bw(u8) bG(i32) bH(UTF) bI(u8) bo(u8)，
//   之后 ai.a(dis,false,false) 的 skins i32。
// 之前复用 bxListResponse(by=1) 导致有角色时整段错位（等级>5 首次暴露）。
export function bxNameListResponse(players = []) {
  const parts = [u16(players.length)];
  for (const p of players) {
    parts.push(
      i32(p.id ?? 1),          // bk，必须 >0
      utf(p.name ?? ''),
      utf(p.title ?? ''),      // bm
      u8(p.level ?? 1),        // bw
      i32(p.bG ?? 0),
      utf(p.bH ?? ''),
      u8(p.bI ?? 0),
      u8(p.bo ?? 0),
      // ★ 这里不能再写 i32(0)：bx.a(dis, by&2) @ bx.java:836 的 by&2 分支
      //   读完 bI/bo 就结束，没有尾部 int。多写 4 字节会让后续 bit10/13 全部错位，
      //   客户端 ai.n 抛异常返回 6 → 直接退回选人页面（真机已复现）。
    );
  }
  return Buffer.concat(parts);
}

// ── r=13 bit19(524288)：ai.k(dis) @ ai.java:3266 —— 下发 ap 装饰多帧 PNG（co.w）──
// co.a() @ co.java:224 用 w.get(Short(ap.b)).get(Byte(ap.c)) 取当前帧。
// 格式：[u8 short字段数 = 记录数×2]（ai.k 开头 if (n2<2) return 0，空段回 u8 0）
//   每条: [i16 id][i16 帧掩码 bit1..10]
//         按 j=1..10 升序，对置位帧写 [i16 长度][PNG] → co.w[id][j]
//   [u8 M] 第二段 co.v/co.u 记录数（给 0 = 空）
// coScene 的 ap 段 id 必须与这里一致，否则装饰不显示。
export function propSegment(props = [], spriteArt = []) {
  if (!props.length && !spriteArt.length) return Buffer.from([0]);
  const parts = [u8((props.length * 2) & 0xff)];
  for (const p of props) {
    const frames = (p.frames || [])
      // model：创作台导出的 .spr 字节（优先于 PNG）
      .filter(f => f.j >= 1 && f.j <= 10
        && ((Buffer.isBuffer(f.model) && f.model.length)
          || (Buffer.isBuffer(f.png) && f.png.length)))
      .sort((a, b) => a.j - b.j);
    let mask = 0;
    for (const f of frames) mask |= 1 << f.j;
    parts.push(i16(p.id), i16(mask));
    for (const f of frames) {
      const data = Buffer.isBuffer(f.model) && f.model.length ? f.model : f.png;
      parts.push(i16(data.length), data);
    }
  }
  // 第二段：co.v / co.u（ar 的 `/building/` 路径用它们加载子图）
  // 每条：i16 id + u8 v长度 + v（帧矩形表）+ i16 u长度 + u（PNG）
  parts.push(u8(Math.min(spriteArt.length, 255)));
  for (const a of spriteArt) {
    const v = Buffer.isBuffer(a.v) ? a.v : Buffer.alloc(0);
    const u = Buffer.isBuffer(a.u) ? a.u : Buffer.alloc(0);
    parts.push(i16(a.id ?? 0), u8(v.length & 0xff), v, i16(u.length), u);
  }
  return Buffer.concat(parts);
}

// ── r=107 任务/成就列表（ai.o @ ai.java:3750 → bm）──
// 结构：[u8 107][i16 status][u8 模式][ n2 条 ]
//   每条公共: a(i16) b(u8)
//   模式==1 时追加: c d e (UTF×3) f(u8) g(i32) h(UTF) i(u8) m j k l (i32×4) n(UTF)
//   模式!=1 时只追加: n(UTF)
export function taskListResponse(tasks = [], mode = 1) {
  // ★ 修正（12-05 续）：ai.o @3750 的 `n2 = readShort()` 就是**条目数**，
  //   不是独立的 status。正确布局：[107][i16 count][u8 mode] + count 条。
  const parts = [u8(107), i16(tasks.length), u8(mode === 1 ? 1 : 0)];
  for (const t of tasks) {
    parts.push(i16(t.a ?? 0), u8(t.b ?? 0));
    if (mode === 1) {
      // a(i16) b(u8) c/d/e(UTF×3) f(u8) g(i32) h(UTF) i(u8)
      // m/j/k/l(i32×4) n(UTF)
      parts.push(
        utf(t.c ?? ''), utf(t.d ?? ''), utf(t.e ?? ''),
        u8(t.f ?? 0), i32(t.g ?? 0), utf(t.h ?? ''), u8(t.i ?? 0),
        i32(t.m ?? 0), i32(t.j ?? 0), i32(t.k ?? 0), i32(t.l ?? 0),
        utf(t.n ?? ''),
      );
    } else {
      parts.push(utf(t.n ?? ''));
    }
  }
  return Buffer.concat(parts);
}

// ── r=20 通用列表项（ai.x @ ai.java:4613 → be）──
// 结构：[u8 20][i16 status][u8 count][ 每条: a(u8) c(UTF) b(i32) ]
// 注意：这是 be 结构，**不是** bu 物品结构（12-05 曾误用 inventorySegment）
export function beListResponse(items = []) {
  // ★ 客户端邮件窗 `o` 的参数构造只按「联系人行」（be.a == -1）建 b[]，
  //   渲染/按键时却无条件访问 b[0]/b[1]/b[2]（o.java:115-121 / 214-232）。
  //   如果一条联系人行都没有：n=0 → b.length=1 → 画第二行就
  //   ArrayIndexOutOfBoundsException，整个游戏退出（真机已复现）。
  //   固定补两条联系人行，保证 b.length=3；它们点开不带邮件 id（返回 -1）。
  // ★ 只补两条还不够：`o.i` 固定 11（o.java:21），方向键可以把选中项
  //   `a` 推到 10，而 `o.a(n)` 用 `n2=n-3; if (n2 > d.length)`（> 而不是 >=）
  //   取 d[n2] —— 当列表只有 1 封邮件时 a=6 就 `d[3]` 越界，游戏退出。
  //   最少要 d.length >= 8：邮件行 + 8 条联系人行，a 最大 10 → d[7] 安全。
  const contacts = [
    { a: -1, c: '客服', b: 0 },
    { a: -1, c: 'GM', b: 0 },
    { a: -1, c: '举报', b: 0 },
    { a: -1, c: '帮助', b: 0 },
    { a: -1, c: '建议', b: 0 },
    { a: -1, c: '充值', b: 0 },
    { a: -1, c: '公告', b: 0 },
    { a: -1, c: '其他', b: 0 },
  ];
  // 真邮件放最前面，避免玩家为了看邮件先翻过 8 条联系人。
  const rows = [...items, ...contacts];
  const parts = [u8(20), i16(0), u8(Math.min(rows.length, 127))];
  for (const it of rows) {
    parts.push(u8(it.a ?? 0), utf(it.c ?? ''), i32(it.b ?? 0));
  }
  return Buffer.concat(parts);
}

// ── r=27 战斗报告（ai.r @ ai.java:3961 → bf / String[]）──
// 结构：[u8 27][i16 status][u8 模式][i16 n]
//   模式1: 每条 a(i32) b(UTF) c(i16) i(i16)
//   模式2/3: 每条 3×UTF
export function battleReportResponse(rows = [], mode = 1) {
  const parts = [u8(27), i16(0), u8(mode), i16(rows.length)];
  for (const r of rows) {
    if (mode === 1) {
      parts.push(i32(r.a ?? 0), utf(r.b ?? ''), i16(r.c ?? 0), i16(r.i ?? 0));
    } else {
      parts.push(utf(r[0] ?? ''), utf(r[1] ?? ''), utf(r[2] ?? ''));
    }
  }
  return Buffer.concat(parts);
}

// ── r=23 列表（ai.s @ ai.java:4080 → l.a(dis,by,false) @ l.java:31）──
// 结构：[u8 23][i16 status][u8 by3][u8 nArray][i16 s2][i16 s3][u8 n]
//   每条（bl=false）：b(i16) d(UTF) k(u8)
export function list23Response(rows = [], by3 = 0, head = [0, 0, 0]) {
  const parts = [u8(23), i16(0), u8(by3), u8(head[0] ?? 0), i16(head[1] ?? 0), i16(head[2] ?? 0),
    u8(Math.min(rows.length, 127))];
  for (const r of rows) parts.push(i16(r.b ?? 0), utf(r.d ?? ''), u8(r.k ?? 0));
  return Buffer.concat(parts);
}

// ── r=24 图鉴详情（ai.t @ ai.java:4109）──
// ★ 修正（12-05 续）：ai.t 在读完 [u8 24][i16 status][u8 by3] 后**一定会**调用
//   l.a(dis, by3, true) @ l.java:31 再读一条记录；旧实现只发 3 字节会 EOF。
// by3==0：b(i16) d(UTF) k(u8) c(u8) e(UTF) f(UTF) g(UTF) l(u8) imgLen(i16)+img
// by3==1：b(i16) d(UTF) k(u8) c(u8) e(UTF) h(UTF) i(UTF) j(UTF)
export function list24Response(by3 = 0, row = {}) {
  const parts = [u8(24), i16(0), u8(by3 & 0xff)];
  parts.push(i16(row.b ?? 0), utf(row.d ?? ''), u8(row.k ?? 0), u8(row.c ?? 0), utf(row.e ?? ''));
  if ((by3 & 0xff) === 0) {
    parts.push(utf(row.f ?? ''), utf(row.g ?? ''), u8(row.l ?? 0), i16(0));  // 无图
  } else {
    parts.push(utf(row.h ?? ''), utf(row.i ?? ''), utf(row.j ?? ''));
  }
  return Buffer.concat(parts);
}

// ── r=47 竞技场对手列表（ai.j(byte[],Vector) @ ai.java:2468 → aq）──
// ★ 修正：分发器 case 47 → ai.j(byte[],Vector)（class b 竞技场窗口）。
// 之前按 r=43 处理是把 case 号看串了；r=43 实际是宠物/角色详情实体。
// 注意：结构里有 3 个「读后丢弃」的 i32（源码中 ((DataInputStream)object).readInt(); 无赋值）
export function mailListResponse(mails = [], head = 47) {
  const parts = [u8(head), i16(0), u8(Math.min(mails.length, 127))];
  for (const m of mails) {
    parts.push(
      i32(m.a ?? 0), u8(m.b ?? 0), utf(m.c ?? ''),      // id / 状态 / 标题
      i16(m.e ?? 0), i16(m.f ?? 0),                     // e f
      i32(m.g ?? 0), i32(m.h ?? 0), i32(m.i ?? 0),
      i32(0),                                            // ★ 丢弃字段
      utf(m.j ?? ''), i16(m.k ?? 0),
      i32(0),                                            // ★ 丢弃字段
      utf(m.l ?? ''), i16(m.m ?? 0),
      i32(0),                                            // ★ 丢弃字段
      utf(m.n ?? ''), i16(m.o ?? 0), u8(m.p ?? 0),
      utf(m.d ?? ''),                                    // 发件人
      i32(m.q ?? 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=44 宠物属性详情（ai.k(byte[],Vector) @ ai.java:2515 → int[12]，bd 窗口）──
// [u8 44][i16 status] 然后 u8, i16×6, i32×3, u8×2
// ── r=44 宠物融合结果（ai.k @ ai.java:2515）──
// [44][i16 status] + 1B + 6×i16 + 3×i32 + 2B；与 mailDetailResponse 同构，
// 但语义是融合后的宠物属性（bd.a(int[]) 刷新窗口）。
export function petFusionResponse(v = []) {
  return mailDetailResponse(v, 44);
}

export function mailDetailResponse(v = [], head = 44) {
  const parts = [u8(head), i16(0), u8(v[0] ?? 0)];
  for (let i = 1; i <= 6; i++) parts.push(i16(v[i] ?? 0));
  for (let i = 7; i <= 9; i++) parts.push(i32(v[i] ?? 0));
  parts.push(u8(v[10] ?? 0), u8(v[11] ?? 0));
  return Buffer.concat(parts);
}

// ── bv 实体（ai.a(DataInputStream, Vector) @ ai.java:2281）──
// 用于 r=45 雇佣兵列表等「带完整属性的玩家/NPC 实体」。
// 44 个标量字段 + 嵌套 bz[]（技能，ai.q @3541）+ aq[](int[])
// 嵌套数组默认发 0 条，结构对齐后可填。
export function bvEntity(e = {}) {
  // ★ 注意：这里客户端是 bv/bu/bt 各 readByte() 一次，**不解位域**
  //   （和 r=60 的 bx.i(by2) 位域打包不同，不要混用）
  const parts = [
    i32(e.id ?? 0),        // bk
    i32(e.ba ?? 0),        // ba
    u8(e.bj ?? 1),         // bj
    utf(e.name ?? ''),     // bl
    u8((e.race ?? 0) & 0xff),   // bv 种族
    u8((e.klass ?? 0) & 0xff),  // bu 职业
    u8((e.gender ?? 0) & 0xff), // bt 性别
    u8(e.level ?? 1),      // bw
    i32(e.bz ?? 0), i32(e.by ?? 0),
    i32(e.hp ?? 100),      // U
    i16(e.mp ?? 50),       // V
    i32(e.maxHp ?? 100),   // aC
    i16(e.maxMp ?? 50),    // aD
    i32(e.i ?? 0), u8(e.j ?? 0),
    i32(e.k ?? 0), i32(e.l ?? 0), i32(e.s ?? 0), i32(e.t ?? 0), i32(e.u ?? 0),
    i32(e.m ?? 0), i32(e.n ?? 0), i32(e.o ?? 0), i32(e.p ?? 0), i32(e.q ?? 0),
    i32(e.r ?? 0),
    i16(e.v ?? 0), i16(e.w ?? 0),
    i32(e.x ?? 0), i32(e.y ?? 0), i32(e.z ?? 0), i32(e.A ?? 0), i32(e.B ?? 0),
    i32(0),                // aa
    i32(e.aj ?? 0), i32(e.ag ?? 0), i32(e.ah ?? 0), i32(e.ai ?? 0),
    u8(e.al ?? 0),
    utf(e.ak ?? ''),       // ak
    i32(0),                // ★ 读后丢弃
    u8(0),                 // bz[] 条数（技能，暂空）
    u8(0),                 // aq[] 条数
  ];
  return Buffer.concat(parts);
}

// ── r=45/46/47 实体列表（ai.e(byte[],Vector) @ ai.java:2262）──
// [u8 r][i16 status][u8 ?][u8 count][bv × count]
export function bvListResponse(r, rows = []) {
  const parts = [u8(r), i16(0), u8(0), u8(Math.min(rows.length, 127))];
  for (const e of rows) parts.push(bvEntity(e));
  return Buffer.concat(parts);
}

// ── r=46 雇佣/解雇操作（ai.d(byte[],Vector) @ ai.java:2235）──
// [u8 46][i16 status][u8 ?][u8 count] + 每条 bk(i32) bl(UTF) bu(u8) bw(u8)
export function simplePlayerListResponse(r, rows = []) {
  const parts = [u8(r), i16(0), u8(0), u8(Math.min(rows.length, 127))];
  for (const e of rows) {
    parts.push(i32(e.id ?? 0), utf(e.name ?? ''),
      u8((e.klass ?? 0) & 0xff), u8(e.level ?? 1));
  }
  return Buffer.concat(parts);
}

// ── r=25 玩家搜索（ai.q(byte[],Vector) @ ai.java:3869 → p）──
// [u8 25][i16 n] + 每条: a(i32) m(i32) i(UTF) n(i32) e(UTF) d(UTF)
//                       j k l (i32×3) h(UTF) o(i32) bl(bool→r=1)
// 注意：这里 count 前**没有** <0 判错误分支（与 r=26 不同）
export function searchListResponse(rows = []) {
  const parts = [u8(25), i16(rows.length)];
  for (const r of rows) {
    parts.push(
      i32(r.a ?? 0), i32(r.m ?? 0), utf(r.i ?? ''), i32(r.n ?? 0),
      utf(r.e ?? ''), utf(r.d ?? ''),
      i32(r.j ?? 0), i32(r.k ?? 0), i32(r.l ?? 0),
      utf(r.h ?? ''), i32(r.o ?? 0),
      u8(r.bl ? 1 : 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=26 玩家详情列表（ai.c(byte[]) @ ai.java:3919 → p）──
// [u8 26][i16 n] + 每条: a(i32) b(UTF) c(**i64/readLong**) d(UTF) e(UTF)
//                       f(u8) g(u8) h(UTF) i(UTF) j k l m n o(i32×6) p q(i16×2)
// 循环后还有 bc = readInt()  ← 容易漏
function i64(v) {
  const b = Buffer.alloc(8);
  b.writeBigInt64BE(BigInt((v ?? 0) | 0));
  return b;
}
export function playerDetailListResponse(rows = [], bc = 0) {
  const parts = [u8(26), i16(rows.length)];
  for (const r of rows) {
    parts.push(
      i32(r.a ?? 0), utf(r.b ?? ''), i64(r.c ?? 0),
      utf(r.d ?? ''), utf(r.e ?? ''),
      u8(r.f ?? 0), u8(r.g ?? 0),
      utf(r.h ?? ''), utf(r.i ?? ''),
      i32(r.j ?? 0), i32(r.k ?? 0), i32(r.l ?? 0),
      i32(r.m ?? 0), i32(r.n ?? 0), i32(r.o ?? 0),
      i16(r.p ?? 0), i16(r.q ?? 0),
    );
  }
  parts.push(i32(bc));
  return Buffer.concat(parts);
}

// ── r=85 国家成员列表（ai.A(byte[],Vector) @ ai.java:5040 → bx）──
// [u8 85][i16 n][i32 J] + 每条 bk(i32) bl(UTF) bw(u8) bu(u8) bI(u8) bM(u8)
// ★ 条件字段：`if (av.aQ == 3 || av.aQ == 4) bx2.bz = readInt()`。
//   av.aQ 默认 0（av.java:1686），只有用户在特定菜单选择后才变成 3/4
//   （bi.java:11979-11991）。默认路径下不发 bz；若在 3/4 状态下打开该列表会错位，
//   这是已知边界，需要客户端侧确认后再补。
// ★ 注意 J(i32) 在循环**之前**，即使 n=0 也必须发。
export function nationMemberResponse(members = [], nationId = 0) {
  const parts = [u8(85), i16(members.length), i32(nationId)];
  for (const m of members) {
    parts.push(
      i32(m.id ?? 0), utf(m.name ?? ''),
      u8(m.level ?? 1), u8((m.klass ?? 0) & 0xff),
      u8(m.bI ?? 0), u8(m.bM ?? 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=28 操作确认（ai.b(byte[]) @ ai.java:3901）──
// ★ av.bi = readUTF() 是**无条件**的（在 s2<0 判断之前），所以 msg 必须一直发，即使空串
// 结构：[u8 28][i16 status][UTF msg][u8 code]
// code: 1/2/3 → 客户端弹确认框或改状态；0 → default 不动作
export function confirmResponse(msg = '', code = 0, status = 0) {
  return Buffer.concat([u8(28), i16(status), utf(msg), u8(code)]);
}

// ═══════════════════════════════════════════════════════════════════════
// 第五批：角色详情 / 仓库 / 技能 / 装备（12-05 续）
// ═══════════════════════════════════════════════════════════════════════

// bx.a(DataInputStream, byte=3) @ bx.java:836 —— 完整实体（两个分支都走）
// 读取顺序（★ 每个 read 都要写，包括丢弃字段）：
//   bk(i32, >0) bF(i32) bp/bq(u8×2 格坐标) bz/bA/by(i32×3)
//   by2(u8 外观位域) bn(u8) bB(i32) bC(i32) bD(u8) _丢弃(u8) by4(u8)
//   bl(UTF 名) bm(UTF 称号) bw(u8 等级) bG(i32) bH(UTF) bI(u8) bo(u8)
// 由 bx.i(by2) @ bx.java:577 解位域：bt=>>7&1 性别、bv=>>4&7 种族、bu=&0xF 职业。
export function bxDetailEntity(e = {}) {
  const gender = e.gender ?? 0, race = e.race ?? 0, klass = e.klass ?? 0;
  const face = e.face ?? 0;
  const look = ((gender & 1) << 7) | ((race & 7) << 4) | (klass & 0xf);
  const [bz, bA] = packFaceCoords(face, e.bz, e.bA);
  return Buffer.concat([
    i32(e.id ?? 1),
    i32(e.bF ?? 1),
    u8(e.gx ?? 8), u8(e.gy ?? 6),          // bp / bq
    i32(bz), i32(bA), i32(e.by ?? 0),
    u8(look),                              // by2 → bx.i 位域
    u8(e.bn ?? 0),
    i32(e.bB ?? 0),
    i32(e.bC ?? 0),
    u8(e.bD ?? 0),
    u8(0),                                 // 读取后丢弃
    u8(face & 3),                          // by4 → bx.bx（不是渲染造型；造型在 bz/bA 高位）
    utf(e.name ?? ''),
    utf(e.title ?? ''),                    // bm
    u8(e.level ?? 1),                      // bw
    i32(e.bG ?? 0),
    utf(e.bH ?? ''),
    u8(e.bI ?? 0),
    u8(e.bo ?? 0),
  ]);
}

// ── r=40 装备列表（ai.B(byte[],Vector) @ ai.java:5536）──
// [u8 40][i16 status][i16 n] + 每条 bx.a(dis,3) + bM(u8)
// 与 ai.B 一致：bx.a 返回 null（id<=0）时客户端跳过 bM，所以 id 必须 >0。
export function equipmentListResponse(rows = []) {
  const parts = [u8(40), i16(0), i16(rows.length)];
  for (const e of rows) parts.push(bxDetailEntity(e), u8(e.bM ?? 0));
  return Buffer.concat(parts);
}

// ── r=41 角色详情（ai.p(byte[]) @ ai.java:5651）──
// [u8 41][i16 status] + bx.a(dis,3) + aA(i32) bI(u8) ar(i32) aH(UTF)
//                     + aE(i32) aF(i32) + 背包 ai.c(dis)（u8 count + bu[]）
// ai.p 把 bx 拷进 bv 后挂上 am，客户端用它刷新角色面板/好友详情。
export function profileResponse(p = {}, items = []) {
  return Buffer.concat([
    u8(41), i16(0),
    bxDetailEntity(p),
    i32(p.aA ?? 0),
    u8(p.bI ?? 0),
    i32(p.ar ?? 0),
    utf(p.aH ?? ''),
    i32(p.aE ?? 0),
    i32(p.aF ?? 0),
    inventorySegment(items),
  ]);
}

// ── r=42 仓库（ai.y(byte[],Vector) @ ai.java:4788）──
// [u8 42][i16 status][u8 仓库类型][u8 count] + count × bu
// 返回值（仓库类型）3 时客户端会打开 cg(154) 仓库窗口；物品槽位 i>=50。
export function warehouseResponse(mode = 0, items = []) {
  const parts = [u8(42), i16(0), u8(mode & 0xff), u8(Math.min(items.length, 127))];
  for (const it of items) parts.push(buItem(it));
  return Buffer.concat(parts);
}

// ── r=55 技能列表（ai.C(byte[],Vector) @ ai.java:5561）──
// [u8 55][i16 status][i16 n] + 每条 bk(i32) bl(UTF) bz(i32)
export function rankRowsResponse(rows = []) {
  const parts = [u8(55), i16(0), i16(rows.length)];
  for (const s of rows) {
    parts.push(i32(s.id ?? s.bk ?? 0), utf(s.name ?? s.bl ?? ''), i32(s.value ?? s.bz ?? 0));
  }
  return Buffer.concat(parts);
}

// 旧名保留（外部脚本/测试可能引用）；语义见 rankings.js：r=55 是排行榜行，不是技能表。
export const skillListResponse = rankRowsResponse;

// ── r=21 攻击/指令结果（ai.e(byte[],StringBuffer) @ ai.java:4638）──
// [u8 21][i16 status][i16 n] + n × 12 字节 ce 命令（ce.b(byte[12]) @ ce.java:2184）
// ★ 空 payload 是 bug：客户端会 readShort() 取 n，EOF → 异常 → 返回 -1。
export function combatCommandResponse(commands = [], r = 21) {
  const parts = [u8(r), i16(0), i16(commands.length)];
  for (const c of commands) parts.push(c);
  return Buffer.concat(parts);
}

// ── r=22 物品操作结果（ai.f(byte[],StringBuffer) @ ai.java:4670）──
// [u8 22][i16 status][i32 q][u8 动作][i16 n] + n×12 字节 + [u8 有物品? + bu]
// 动作 2/3/4 分别显示 av.d(501)/502/499。
export function itemOpResponse(opts = {}) {
  const { q = 0, action = 0, commands = [], item = null } = opts;
  const parts = [u8(22), i16(0), i32(q), u8(action & 0xff), i16(commands.length)];
  for (const c of commands) parts.push(c);
  parts.push(u8(item ? 1 : 0));
  if (item) parts.push(buItem(item));
  return Buffer.concat(parts);
}

// ── r=80 商店/购买列表（ai.g(byte[],StringBuffer) @ ai.java:4729）──
// ★ status 是 i32（不是 i16）！[u8 80][i32 status][u8 u][u8 count]
//   + 每条 bu + 3×i32（客户端分别赋给 bu.V/W/X 或 bu.Y）
// `ai.j(n2)` 决定三个 i32 是拆成 V/W/X 还是只给 Y；这里按默认路径拆三份。
export function shopListResponse(items = [], u = 0) {
  const parts = [u8(80), i32(0), u8(u & 0xff), u8(Math.min(items.length, 127))];
  for (const it of items) {
    parts.push(buItem(it), i32(it.v1 ?? 0), i32(it.v2 ?? 0), i32(it.v3 ?? 0));
  }
  return Buffer.concat(parts);
}

// ── r=105 商店/农场/建筑（ai.p(byte[],Vector) @ ai.java:3798）──
// status 是模式：
//   1 = 建造/生产计时列表（t 对象）
//   2 = cs 列表（每项 cs.a(dis) @ cs.java:131）
//   3 = 单个 cs 详情 + 全局 bi.e/bi.h 时间
// cs.a(dis) 读取顺序：
//   a,c,b(u8×3) p(i32) s(u8; s<0 直接 return) t,u(i32) _丢弃(i32) v(i32)
//   w(UTF) _丢弃(i32) x(i32) y(UTF) B(i32) z(i32) A(i32)
function csRecord(it = {}) {
  const parts = [
    u8(it.a ?? 0), u8(it.c ?? 0), u8(it.b ?? 0),
    i32(it.p ?? 0),
    u8(it.s ?? 0),
  ];
  if ((it.s ?? 0) >= 0) {
    parts.push(
      i32(it.t ?? 0), i32(it.u ?? 0), i32(0), i32(it.v ?? 0),
      utf(it.w ?? ''), i32(0), i32(it.x ?? 0), utf(it.y ?? ''),
      i32(it.B ?? 0), i32(it.z ?? 0), i32(it.A ?? 0),
    );
  }
  return Buffer.concat(parts);
}
export function shopFarmResponse(status = 2, rows = [], label = null) {
  if (status === 2) {
    const parts = [u8(105), i16(2), u8(Math.min(rows.length, 127))];
    for (const r of rows) parts.push(csRecord(r));
    return Buffer.concat(parts);
  }
  if (status === 1) {
    // t 对象：[u8 n][每条 a,c,g(u8)+n4(i32)] + a(UTF) b(u8) c(i32)
    const parts = [u8(105), i16(1), u8(Math.min(rows.length, 127))];
    for (const r of rows) parts.push(u8(r.a ?? 0), u8(r.c ?? 0), u8(r.g ?? 0), i32(r.seconds ?? 0));
    const tail = label || rows[0] || {};
    parts.push(utf(tail.label ?? ''), u8(tail.b ?? 0), i32(tail.totalSeconds ?? 0));
    return Buffer.concat(parts);
  }
  // status===3：单条 cs + bi.e(u8) + bi.h 秒数(i32)
  const it = rows[0] || {};
  return Buffer.concat([
    u8(105), i16(3),
    u8(it.c ?? 0), u8(it.b ?? 0), u8(it.a ?? 0), u8(it.g ?? 0), u8(it.h ?? 0),
    i32(it.i ?? 0), utf(it.k ?? ''), i32(it.j ?? 0), utf(it.l ?? ''),
    i32(0), i32(it.o ?? 0), i32(it.seconds ?? 0), i32(it.f ?? 0), i32(it.d ?? 0),
    u8(it.biE ?? 0), i32(it.biHSeconds ?? 0),
  ]);
}

// ── r=83 国家/聊天频道详情（ai.a(byte[],bf) @ ai.java:4918）──
// [u8 83][u8 模式][i16 status] … 模式 3 最简单：5 个 UTF 文本
// 模式 1 是 bf 大结构，模式 2 走 ai.a(dis,bf) @ ai.java:3715（L/M 两个数组）。
// 这里实现模式 3（公告/频道文本），模式 1/2 需要真实国家数据再补。
export function nationTextResponse(lines = [], mode = 3) {
  const parts = [u8(83), u8(mode), i16(0)];
  if (mode === 3) {
    for (let i = 0; i < 5; i++) parts.push(utf(lines[i] ?? ''));
  }
  return Buffer.concat(parts);
}

/**
 * r=83&type=2 国家建筑列表（ai.a(byte[],bf) @ ai.java:4918 → case 2 →
 * ai.a(DataInputStream,bf) @ ai.java:3715）。
 *
 * [83][u8 mode=2][i16 status]
 * [u8 L count] × [u8 slot][u8 type][u8 level][i32 remainingSeconds]
 * [u8 M count] × [u8 type][u8 level][i16 gold][i16 silver][i32 copper]
 *                [i16 iron][i16 wood][i16 stone][i32 timeSeconds]
 *                [u8 reqType][u8 reqLevel]
 *
 * 客户端 ck.java:556-558 的建筑槽位顺序：
 *   51 王宫 52 民居 53 武器店 54 防具店 55 道具店 56 宠物训练所
 *   57 战士训练所 58 骑士训练所 59 魔法研究所/技能所 60 猎人训练所
 *   62 萨满训练所 64 伐木场 65 石料厂 66 铁矿厂 68 军营 70 炼金术士 72 祭坛
 */
export function nationBuildingResponse(buildings = [], requirements = []) {
  const parts = [u8(83), u8(2), i16(0)];
  const bs = buildings.slice(0, 255);
  parts.push(u8(bs.length));
  for (const b of bs) {
    parts.push(
      u8(b.slot ?? 0), u8(b.type ?? b.id ?? 0), u8(b.level ?? 0),
      i32(b.remaining ?? 0),
    );
  }
  const ms = requirements.slice(0, 255);
  parts.push(u8(ms.length));
  for (const r of ms) {
    parts.push(
      u8(r.type ?? 0), u8(r.level ?? 0),
      i16(r.gold ?? 0), i16(r.silver ?? 0), i32(r.copper ?? 0),
      i16(r.iron ?? 0), i16(r.wood ?? 0), i16(r.stone ?? 0),
      i32(r.time ?? 0), u8(r.reqType ?? 0), u8(r.reqLevel ?? 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=84 国家成员/申请列表（ai.a(byte[],Vector,int[]) @ ai.java:5002）──
// [u8 84][i16 status][i16 n] + 每条 a(i32) b(UTF) i(i32) e(i32) f(i32) g(i32)
//   + n2(u8) by2(u8) B(i32) C(i32) z(i32) A(i32)
export function nationInfoResponse(rows = [], tail = {}) {
  const parts = [u8(84), i16(0), i16(rows.length)];
  for (const r of rows) {
    parts.push(i32(r.a ?? 0), utf(r.b ?? ''), i32(r.i ?? 0), i32(r.e ?? 0), i32(r.f ?? 0), i32(r.g ?? 0));
  }
  parts.push(
    u8(tail.n2 ?? 0), u8(tail.by2 ?? 0),
    i32(tail.B ?? 0), i32(tail.C ?? 0), i32(tail.z ?? 0), i32(tail.A ?? 0),
  );
  return Buffer.concat(parts);
}

// ── r=87 属性/键值列表（ai.D(byte[],Vector) @ ai.java:5587）──
// ★ 这里的 count 就在 status 位置：int n2 = readShort(); if (n2<0) …
// [u8 87][i16 n] + n × [i32 value][UTF name]
export function attributeListResponse(rows = []) {
  const parts = [u8(87), i16(rows.length)];
  for (const r of rows) parts.push(i32(r.value ?? r.a ?? 0), utf(r.name ?? r.b ?? ''));
  return Buffer.concat(parts);
}

// ── r=88/89 文本消息（ai.b/ai.c(byte[],StringBuffer) @ ai.java:4155/4170）──
// 两个方法逐字节相同：[u8 r][i16 status][UTF msg]
export function textMessageResponse(r = 88, msg = '') {
  return Buffer.concat([u8(r), i16(0), utf(msg)]);
}

// ═══════════════════════════════════════════════════════════════════════
// 修正批 + 第六批：应答结构补齐（12-05 续）
// 依据 bi.b(byte[]) 分发器的真实 case → ai.X 解析器映射（见 MANIFEST §31）
// ═══════════════════════════════════════════════════════════════════════

// ── r=15/106 移动/场景动作应答（ai.a(byte[],Vector,StringBuffer) @ ai.java:4476）──
// ★ 之前回空 payload 是错的：解析器要读一串结构，EOF → 异常 → 返回 -1。
// [15][i16 status][i16 命令数] + n×12B + 背包(u8 count+bu) + 技能(u8 count+…)
//   + bx 实体(ai.a(dis,true,true)，i32<=0 → null) + [u8 额外条数 + 每条]
export function moveAckResponse(r = 15) {
  return Buffer.concat([
    u8(r), i16(0), i16(0),   // 状态 + 0 条命令
    u8(0),                   // ai.c(dis) 空背包
    u8(0),                   // ai.a(dis,true) 空技能
    i32(0),                  // bx 实体 bk<=0 → null（解析器不会继续读）
    u8(0),                   // 额外文本条数
  ]);
}

// ── r=76/108 商店/商人列表（ai.d(byte[]) @ ai.java:4027 → cb）──
// ★ status 是 i32！结构：[r][i32 status][u8 u][u8 n]
//   每条：bu + aj(i16) ak(UTF) al(u8) am(i16) an(UTF) ao(u8) ap(i16)
//         aq(UTF) ar(u8) as/at/au(i32×3)
export function merchantListResponse(r = 76, items = []) {
  // ★ 分发器 case 76/108：`if (var1_5 == 0) 显示无商品`，所以有商品时
  //   ai.d 的返回值 M 必须 > 0，否则解析完也不打开 cc 商店窗口。
  const parts = [u8(r), i32(items.length ? 1 : 0), u8(0), u8(Math.min(items.length, 127))];
  for (const it of items) {
    parts.push(
      buItem(it),
      i16(it.aj ?? 0), utf(it.ak ?? ''), u8(it.al ?? 0),
      i16(it.am ?? 0), utf(it.an ?? ''), u8(it.ao ?? 0),
      i16(it.ap ?? 0), utf(it.aq ?? ''), u8(it.ar ?? 0),
      i32(it.as ?? 0), i32(it.at ?? 0), i32(it.au ?? 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=43 宠物/角色详情实体（ai.a(dis,true,false) @ ai.java:3632，由 ai.j @5757 调用）──
// ★ 不是 bu 列表。读取顺序固定；末尾接 ai.a(dis,false) 技能向量（u8 count + 每条
//   u8 w + bz），这里发 0 条。
export function bvDetailEntity(e = {}) {
  const bzLow = e.bzLow ?? 0, bzHigh = e.bzHigh ?? 0;
  return Buffer.concat([
    i32(e.id ?? 1),                    // bk，必须 >0
    utf(e.name ?? ''),                 // bl
    u8(bzLow & 0xff), u8(bzHigh & 0xff),
    u8(e.aI ?? 0), u8(e.level ?? 1),   // bw
    utf(e.aJ ?? ''),
    i32(e.W ?? 0), i32(e.X ?? 0),
    i16(e.as ?? 0), i16(e.aK ?? 0),
    u8(e.j ?? 0),
    i32(e.b ?? 0), i32(e.k ?? 0), i32(e.l ?? 0),
    i16(e.N ?? 0), i16(e.O ?? 0), i16(e.S ?? 0),
    i16(e.R ?? 0), i16(e.Q ?? 0), i16(e.P ?? 0),
    u8(e.aL ?? 0), u8(e.aM ?? 0), u8(e.aN ?? 0),
    u8(e.aO ?? 0), u8(e.aP ?? 0), u8(e.aQ ?? 0),
    i16(e.aT ?? 0), i16(e.aU ?? 0), i16(e.aV ?? 0), i16(e.aZ ?? 0),
    i16(e.aY ?? 0), i16(e.aX ?? 0), i16(e.aW ?? 0),
    i32(e.c ?? 0), i32(e.e ?? 0), i32(e.g ?? 0),
    i32(e.d ?? 0), i32(e.f ?? 0), i32(e.h ?? 0),
    utf(e.al ?? ''), utf(e.am ?? ''), utf(e.an ?? ''),
    u8(e.aR ?? 0), u8(e.aS ?? 0),
    i32(e.U ?? 0), i16(e.V ?? 0),
    i16(e.aq0 ?? 0), i16(e.aq1 ?? 0), i16(e.aq2 ?? 0), i16(e.aq3 ?? 0),
    // 技能列表：u8 条数 + bz 记录（ai.a(dis,false) @ ai.java:3706）。
    // 宠物技能窗/战斗自动技能都读这里；以前固定 0 → 宠物技能永远为空。
    // ai.a(dis,false) @ ai.java:3511：先读槽位 u8，再读 bz 记录；
    // 少这个槽位字节会让后续字段全部错位（客户端 r13 解析失败退回选角）。
    u8(Math.min(Array.isArray(e.skills) ? e.skills.length : 0, 28)),
    ...(Array.isArray(e.skills)
      ? e.skills.slice(0, 28).flatMap((sk, i) => [u8(sk.w ?? i), bzRecord(sk)])
      : []),
  ]);
}
export function petDetailResponse(e = {}) {
  return Buffer.concat([u8(43), i16(0), bvDetailEntity(e)]);
}

// ── bz 技能记录（ai.q(DataInputStream) @ ai.java:3541）──
export function bzRecord(s = {}) {
  return Buffer.concat([
    i16(s.a ?? 0), u8(s.b ?? 0), u8(s.c ?? 0), utf(s.d ?? ''), utf(s.e ?? ''),
    i16(s.o ?? 0), u8(s.f ?? 0), u8(s.g ?? 0), u8(s.h ?? 0), u8(s.i ?? 0),
    u8(s.j ?? 0), u8(s.k ?? 0), u8(s.l ?? 0), u8(s.n ?? 0),
    i16(s.p ?? 0), u8(s.m ?? 0), u8(s.q ?? 0), i16(s.r ?? 0),
    u8(s.s ?? 0), u8(s.t ?? 0), i16(s.u ?? 0), u8(s.v ?? 0),
  ]);
}

// ── r=79 技能详情列表（ai.i @5747 → ai.c(byte[],Vector,StringBuffer) @2824）──
// ★ status 是 i32：[79][i32 status][u8 u][u8 n] + 每条 bz + u8 + 3×i32
export function skillDetailResponse(rows = [], u = 0) {
  const parts = [u8(79), i32(0), u8(u & 0xff), u8(Math.min(rows.length, 127))];
  for (const s of rows) {
    parts.push(bzRecord(s), u8(s.w ?? 0), i32(s.x ?? 0), i32(s.y ?? 0), i32(s.z ?? 0));
  }
  return Buffer.concat(parts);
}

// ── r=93 物品详情列表（ai.a(Vector,byte[]) @ ai.java:6345）──
// [93][i16 status][u8 分类][u8 n] + 每条 bu + i32 ae + UTF(丢弃) + u8 aa + 3×i32
// ★ status 会被分发器 case 93 用来选 ao(87/88/89) 列表界面（1/2/3），
//   不能用 0；默认回请求 type。
export function itemDetailResponse(rows = [], category = 1, status = 1) {
  const parts = [u8(93), i16(status), u8(category & 0xff), u8(Math.min(rows.length, 127))];
  for (const it of rows) {
    parts.push(
      buItem(it), i32(it.ae ?? 0), utf(''),
      u8(it.aa ?? 0), i32(it.ab ?? 0), i32(it.ac ?? 0), i32(it.ad ?? 0),
    );
  }
  return Buffer.concat(parts);
}

// ── r=94 操作结果（ai.q(byte[]) @ ai.java:6408）──
// [94][i16 status][i32 n3][u8 by2][i16 n] + n×12B + [u8 有物品? bu]
export function commandResultResponse(opts = {}) {
  const { n3 = 0, action = 1, commands = [], item = null } = opts;
  const parts = [u8(94), i16(0), i32(n3), u8(action & 0xff), i16(commands.length)];
  for (const c of commands) parts.push(c);
  parts.push(u8(item ? 1 : 0));
  if (item) parts.push(buItem(item));
  return Buffer.concat(parts);
}

// ── r=95 拍卖/寄售列表（ai.G(byte[],Vector) @ ai.java:6458）──
// [95][i16 status][u8 by2][u8 n] + 每条 i32 a, i16 h, i16 d, i32 e,f,g
//   by2==1 → UTF c；by2==2 → UTF b；其它 → UTF c + UTF b
export function auctionListResponse(rows = [], by2 = 0) {
  const parts = [u8(95), i16(0), u8(by2 & 0xff), u8(Math.min(rows.length, 127))];
  for (const r of rows) {
    parts.push(i32(r.a ?? 0), i16(r.h ?? 0), i16(r.d ?? 0),
      i32(r.e ?? 0), i32(r.f ?? 0), i32(r.g ?? 0));
    if (by2 === 1) parts.push(utf(r.c ?? ''));
    else if (by2 === 2) parts.push(utf(r.b ?? ''));
    else parts.push(utf(r.c ?? ''), utf(r.b ?? ''));
  }
  return Buffer.concat(parts);
}

// ── r=96 宝石/合成列表（ai.H(byte[],Vector) @ ai.java:6495）──
// [96][i16 status][u8 by2] + by2==0: u8 n + n×(i32 a, UTF b, u8 d)
//                            by2==1: i32 a, UTF b, UTF c
export function gemListResponse(opts = {}) {
  const { rows = [], single = null } = opts;
  if (single) {
    return Buffer.concat([
      u8(96), i16(0), u8(1),
      i32(single.a ?? 0), utf(single.b ?? ''), utf(single.c ?? ''),
    ]);
  }
  const parts = [u8(96), i16(0), u8(0), u8(Math.min(rows.length, 127))];
  for (const r of rows) parts.push(i32(r.a ?? 0), utf(r.b ?? ''), u8(r.d ?? 0));
  return Buffer.concat(parts);
}

// ── r=97 进入商店（ai.a(byte[]) @ ai.java:2592）──
// [97][i16 status][i32 n][i32 n2]（n=商店/结果码，n2 用于 ai.F 移除列表项）
export function shopEnterResponse(n = 0, n2 = -1) {
  return Buffer.concat([u8(97), i16(0), i32(n), i32(n2)]);
}

// ── r=98 离开商店（ai.a(byte[],StringBuffer) @ ai.java:2612）──
// [98][i16 status][i32 n]
export function shopLeaveResponse(n = 0) {
  return Buffer.concat([u8(98), i16(0), i32(n)]);
}

// ── r=77 地图/属性更新（ai.l(byte[]) @ ai.java:4586 → ai.m(dis) @3352）──
// [77][i16 status][u8 n] + n×(u8,u8,i32,i32,i32)
export function mapUpdateResponse(rows = []) {
  const parts = [u8(77), i16(0), u8(Math.min(rows.length, 127))];
  for (const r of rows) {
    parts.push(u8(r.a ?? 0), u8(r.b ?? 0), i32(r.c ?? 0), i32(r.d ?? 0), i32(r.e ?? 0));
  }
  return Buffer.concat(parts);
}

// ── r=81 物品使用结果（ai.u(byte[],Vector) @ ai.java:4185）──
// ★ count 就在 status 位置：[81][i16 count] + count×bu
export function itemUseResponse(items = []) {
  const parts = [u8(81), i16(items.length)];
  for (const it of items) parts.push(buItem(it));
  return Buffer.concat(parts);
}

// ── r=92 技能操作结果（ai.k(byte[],StringBuffer) @ ai.java:6333）──
// ★ msg 无条件读：[92][i16 status][UTF msg][u8 by2][i16 n] + n×12B
export function skillOpResponse(msg = '', action = 0, commands = []) {
  const parts = [u8(92), i16(0), utf(msg), u8(action & 0xff), i16(commands.length)];
  for (const c of commands) parts.push(c);
  return Buffer.concat(parts);
}

// ── r=48 排行列表（ai.i(byte[],Vector) @ ai.java:2433）──
// [48][i16 status][u8 first][u8 n] + n×(i32, UTF, i32, UTF)
export function rankPairListResponse(rows = [], first = 0) {
  const parts = [u8(48), i16(0), u8(first & 0xff), u8(Math.min(rows.length, 127))];
  for (const r of rows) {
    parts.push(i32(r.a ?? 0), utf(r.b ?? ''), i32(r.c ?? 0), utf(r.d ?? ''));
  }
  return Buffer.concat(parts);
}

// ── r=49 竞技场信息（ai.n(byte[],Vector) @ ai.java:3006）──
// [49][i16 count][i32 n3][i32 aT] + 每条 i32 + bu
export function arenaInfoResponse(items = [], n3 = 0, aT = 0) {
  const parts = [u8(49), i16(items.length), i32(n3), i32(aT)];
  for (const it of items) parts.push(i32(it.n4 ?? 0), buItem(it.item ?? it));
  return Buffer.concat(parts);
}

// ── r=51 竞技场详情（ai.m(byte[],Vector) @ ai.java:2976）──
export function arenaDetailResponse(d = {}) {
  return Buffer.concat([
    u8(51), i16(0),
    i16(d.k ?? 0), u8(d.a ?? 0), u8(d.b ?? 0),
    i32(d.c ?? 0), i32(d.d ?? 0), utf(d.j ?? ''),
    i32(d.e ?? 0), i32(d.f ?? 0), i32(d.g ?? 0), i32(d.h ?? 0), i32(d.i ?? 0),
  ]);
}

// ── r=52 排行对（ai.l(byte[],Vector) @ ai.java:2951）──
// [52][i16 status][i32 n] + n×(i32, UTF)
export function rankListResponse(rows = []) {
  const parts = [u8(52), i16(0), i32(rows.length)];
  for (const r of rows) parts.push(i32(r.a ?? 0), utf(r.b ?? ''));
  return Buffer.concat(parts);
}

// ── r=30/36 战斗回合（ai.m(byte[]) @ ai.java:4835）──
// [30][u8 回合 by3][i32 bid][i16 秒][u8 aA] + ai.o(dis):
//   i16 n + n×12B ce + n×UTF 文案 + 1 字节 + ai.u(dis): u8 n + …
// aA=12 时客户端直接 return 0（不消费动作表）；真实回合用 aA=5。
export function battleRoundResponse(opts = {}) {
  const records = opts.records || [];
  const labels = opts.labels || [];
  const parts = [
    u8(opts.head ?? 30), u8((opts.round ?? 1) & 0xff), i32(opts.bid ?? 0),
    i16(opts.seconds ?? 30), u8(opts.aA ?? 5), i16(records.length),
  ];
  for (const r of records) parts.push(r);
  for (let i = 0; i < records.length; i++) parts.push(utf(labels[i] ?? ''));
  parts.push(u8(0));   // ai.m 在 ai.o 之后固定 readByte
  parts.push(u8(0));   // ai.u：0 条聊天
  return Buffer.concat(parts);
}

// ce 战斗行动记录（12 字节，ce.b(byte[]) @ ce.java:2184 的 case 70/71）：
//   [70][e=出手槽位][f=目标槽位][g=动作类型][h=命中数][i16 i][i16 j][i16 k]
export function ceActionHeader({ actor = 0, target = 0, g = 1, hits = 1, i = 0, j = 0, k = 0 } = {}) {
  const b = Buffer.alloc(12);
  b[0] = 70;
  b[1] = actor & 0xff;
  b[2] = target & 0xff;
  b[3] = g & 0xff;
  b[4] = hits & 0xff;
  b.writeInt16BE(i | 0, 5);
  b.writeInt16BE(j | 0, 7);
  b.writeInt16BE(k | 0, 9);
  return b;
}

// 命中记录：[71][e=出手][f=目标][g=动作 id|暴击高位][h=0][i16 HP 变化(负=伤害)][i16 j][i16 k]
export function ceHit({ actor = 0, target = 0, action = 11, crit = false, delta = 0, j = 0, k = 0 } = {}) {
  const b = Buffer.alloc(12);
  b[0] = 71;
  b[1] = actor & 0xff;
  b[2] = target & 0xff;
  b[3] = ((action & 0x7f) | (crit ? 0x80 : 0)) & 0xff;
  b[4] = 0;
  b.writeInt16BE(delta | 0, 5);
  b.writeInt16BE(j | 0, 7);
  b.writeInt16BE(k | 0, 9);
  return b;
}

// 兼容旧调用：空回合
// r=30/36 的「无会话」兜底：字段序必须与 ai.m(byte[]) @ ai.java:4835 一致，
// 且 round/bid 要**回显请求**：客户端 `bi.z.f = by3`（回合）从 0 开始会让
// 回合制逻辑（技能冷却、30 回合上限）全部错位；`s2=0` 还会让战斗计时立刻超时。
// 相位 aA 用引擎约定的 5=本轮继续（GameBattle.e()：1/2/3/4/5）。
export function battleActionResponse(opts = {}) {
  const o = typeof opts === 'number' ? { head: opts } : opts;
  return battleRoundResponse({
    head: o.head ?? o.r ?? 30,
    round: o.round ?? 1,
    bid: o.bid ?? 0,
    seconds: o.seconds ?? 30,
    aA: o.phase ?? o.aA ?? 5,
    records: [],
  });
}

// ── r=54 区服登录（ai.g(byte[]) @ ai.java:4280）──
// [54][i16 status][UTF au] + ai.d(dis) 角色列表
// 角色列表：[u8 n] + n×(i32 id, UTF name, i32 bz, i32 bA, i32 by,
//                   u8 外观位域, u8 等级 bw, u8 bf)
export function zoneLoginResponse(opts = {}) {
  const players = opts.players || [];
  const parts = [u8(opts.head ?? 54), i16(opts.status ?? 0), utf(opts.message ?? '')];
  if ((opts.status ?? 0) >= 0) {
    parts.push(u8(Math.min(players.length, 127)));
    for (const p of players) {
      const gender = p.gender ?? 0, race = p.race ?? 0, klass = p.klass ?? 0;
      const look = ((gender & 1) << 7) | ((race & 7) << 4) | (klass & 0xf);
      const [bz, bA] = packFaceCoords(p.face ?? 0, p.bz, p.bA);
      parts.push(
        i32(p.id ?? 1), utf(p.name ?? ''), i32(bz), i32(bA), i32(p.by ?? 0),
        u8(look), u8(p.level ?? 1), u8(p.bf ?? 0),
      );
    }
  }
  return Buffer.concat(parts);
}

// ── r=64 删除角色（ai.F(byte[],Vector) @ ai.java:5723）──
// [64][i16 status][i32 角色id]
export function removePlayerResponse(id = 0) {
  return Buffer.concat([u8(64), i16(0), i32(id)]);
}

// ── r=69 注册验证码/辅助数据（ai.b(byte[],Vector,StringBuffer) @ ai.java:6314）──
// [69][i16 status][i32 n] + n 字节（客户端原样存进 vector[0]）
export function captchaResponse(bytes = Buffer.alloc(0)) {
  return Buffer.concat([u8(69), i16(0), i32(bytes.length), bytes]);
}

// ── r=91 技能信息（ai.a(byte[],Vector) @ ai.java:1702）──
// 模式 0：[91][i16 0][u8 n] + n×(i16 a, UTF c, UTF b, i16 e, u8 f,g,h)
// 模式 1：[91][i16 1][i16 a][UTF d]
// 模式 2：[91][i16 2][i16 a][UTF d][u8 n] + n×(i16, UTF)
// 模式 3：[91][i16 3][i16 a][UTF d][UTF k]
export function skillInfoResponse(mode = 1, entries = [], extra = {}) {
  const parts = [u8(91), i16(mode)];
  if (mode === 0) {
    parts.push(u8(Math.min(entries.length, 127)));
    for (const e of entries) {
      parts.push(i16(e.a ?? 0), utf(e.c ?? ''), utf(e.b ?? ''),
        i16(e.e ?? 0), u8(e.f ?? 0), u8(e.g ?? 0), u8(e.h ?? 0));
    }
  } else if (mode === 1) {
    parts.push(i16(extra.a ?? 0), utf(extra.d ?? ''));
  } else if (mode === 2) {
    parts.push(i16(extra.a ?? 0), utf(extra.d ?? ''), u8(entries.length));
    for (const e of entries) parts.push(i16(e.i ?? 0), utf(e.j ?? ''));
  } else {
    parts.push(i16(extra.a ?? 0), utf(extra.d ?? ''), utf(extra.k ?? ''));
  }
  return Buffer.concat(parts);
}

// ── r=58 会话校验（ai.v(byte[],Vector) @ ai.java:4370）──
// [58][i16 status][bool][bool][UTF][UTF]；status<0 时只读 UTF
export function sessionCheckResponse(status = 0, message = '', flags = [false, false], texts = ['', '']) {
  const parts = [u8(58), i16(status)];
  if (status < 0) parts.push(utf(message));
  else parts.push(u8(flags[0] ? 1 : 0), u8(flags[1] ? 1 : 0), utf(texts[0] ?? ''), utf(texts[1] ?? ''));
  return Buffer.concat(parts);
}

// ── r=35 NPC 交互/战斗开始（ai.z(byte[],Vector) @ ai.java:4876）──
// [35][i16 status][i32 n2][u8 by2][i16 s3][i16 s4][u8 by3]
//   + ai.p(dis) @3442：u8 count + count×bv（内联精简实体，字段见下）
export function battleBvEntity(e = {}) {
  const look = ((e.gender ?? 0) & 1) << 7 | ((e.race ?? 0) & 7) << 4 | ((e.klass ?? 0) & 0xf);
  return Buffer.concat([
    i32(e.id ?? 1),           // bk
    u8(e.bj ?? 2),            // bj（2=普通实体）
    utf(e.name ?? ''),
    i32(e.bz ?? 0), i32(e.bA ?? 0),
    i32(e.by ?? 0),
    u8(look),                 // by3 → bx.i 位域
    u8(e.a ?? 0),             // by4 → bv.a
    u8(e.level ?? 1),         // by5 → bw
    i32(e.hp ?? 100),         // n7 → U
    i32(e.maxHp ?? 100),      // n8 → aC
    i16(e.mp ?? 50),          // s2 → V
    i16(e.maxMp ?? 50),       // s3 → aD
    i16(e.ap ?? 0),           // s4 → ap
    u8(e.j ?? 0),             // by6 → j
  ]);
}
export function battleStartResponse(opts = {}) {
  const rows = opts.rows || [];
  const parts = [
    u8(35), i16(opts.status ?? 1),
    i32(opts.battleId ?? 1), u8(opts.mode ?? 1), i16(opts.l ?? 0), i16(opts.seconds ?? 60),
    // ★ 第 7 个字节是 ai.aA（ai.z @ ai.java:4905 末尾 aA = readByte）。
    //   客户端 bi.b case 32/35：aA==5 → 状态 28 → 交互式战斗场景（ab → 状态 21）；
    //   aA!=5 → 状态 25（只等 r33 的快速结算）。之前这里写死 0，所以“一进战斗就直接结算”。
    u8(opts.aA ?? 5),
    u8(Math.min(rows.length, 127)),
  ];
  for (const e of rows) parts.push(battleBvEntity(e));
  return Buffer.concat(parts);
}

// ── r=57 版本校验（ai.i(byte[]) @ ai.java:4337）──
// [57][i16 status][UTF bb][UTF 丢弃][UTF bc]
export function versionCheckResponse(bb = '', bc = '') {
  return Buffer.concat([u8(57), i16(0), utf(bb), utf(''), utf(bc)]);
}

// ── r=68 账号操作（ai.h(byte[],StringBuffer) @ ai.java:5411）──
// 最小成功结构（by2=1、s3=0 → 解析器最后 return 11）：
//   [68][i16 1][i32 丢弃][u8 by2][i16 s3][i32 n3][i32 n4][i16 s4=0]
//   [背包 u8 0][u8 n5=0][i32 n5=0]
export function accountOpResponse() {
  return Buffer.concat([
    u8(68), i16(1),
    i32(0), u8(1), i16(0), i32(0), i32(0), i16(0),
    u8(0), u8(0), i32(0),
  ]);
}

// ── r=90 地图切换（ai.b(byte[],Vector) @ ai.java:1770）──
// 0<status<=10：[90][i16 mapId][u8 aj条数] + aj×(...)
//              + i16 短数组条数 + n×4×i16 + u8 是否有附加块
// 这里发空 aj、空短数组、无附加块；客户端 cj.c() 返回 null → 不渲染，不会崩。
export function mapSwitchResponse(mapId = 1, entries = [], extra = null) {
  const parts = [u8(90), i16(mapId), u8(Math.min(entries.length, 127))];
  for (const e of entries) {
    parts.push(
      i16(e.c ?? 0), utf(e.g ?? ''), i16(e.e ?? 0), i16(e.f ?? 0),
      u8(0), u8(0), u8(e.h ?? 0), u8(e.i ?? 0),
    );
  }
  parts.push(i16(0), u8(extra ? 1 : 0));
  if (extra) {
    parts.push(i16(extra.a?.length ?? 0), extra.a ?? Buffer.alloc(0),
      i16(extra.b?.length ?? 0), extra.b ?? Buffer.alloc(0));
  }
  return Buffer.concat(parts);
}

// ── r=50 婚姻/结婚信息（分发器 case 50 按 bi.C 选解析器）──
// bi.C==1 → ai.f(byte[],Vector) @2354：[50][i16 status][u8 ?][i16 s2][i16 s3]
// bi.C==0 → ai.h(byte[],Vector) @2407：[50][i16 n][u8 ?] + n×(i32 a, UTF b, UTF c, i16 d)
// bi.C==2/3 → ai.g(byte[],Vector) @2376：
//   [50][i16 n][u8 ?][i32 ?] + n×(i32 b, i32 丢弃, UTF e, i32 丢弃, UTF f, u8 d, u8 c, UTF a)
export function marriageBriefResponse(s2 = 0, s3 = 0) {
  return Buffer.concat([u8(50), i16(0), u8(0), i16(s2), i16(s3)]);
}
export function marriageInfoResponse(rows = []) {
  const parts = [u8(50), i16(rows.length), u8(0)];
  for (const r of rows) {
    parts.push(i32(r.a ?? 0), utf(r.b ?? ''), utf(r.c ?? ''), i16(r.d ?? 0));
  }
  return Buffer.concat(parts);
}
export function marriageListResponse(rows = []) {
  const parts = [u8(50), i16(rows.length), u8(0), i32(0)];
  for (const r of rows) {
    parts.push(
      i32(r.b ?? 0), i32(0), utf(r.e ?? ''), i32(0), utf(r.f ?? ''),
      u8(r.d ?? 0), u8(r.c ?? 0), utf(r.a ?? ''),
    );
  }
  return Buffer.concat(parts);
}

// ── r=20 通用列表的双分支（ai.bg = 请求 type，见 ai.a(int,byte,int) @1934）──
// type==100 → 分发器 case 20 走 ai.x（be 列表，邮件/系统消息）
// 其它      → ai.w @4568 → ai.b(dis,Vector) @2631（cf 列表）
// cf 每条：a,b(i32) c,e,f(UTF) l,m,n,o,p,q,h(i32) k(i16) s(u8)
//          丢弃 i64、r(i64)、hasT(u8) + 可选 bu
export function cfListResponse(rows = []) {
  const parts = [u8(20), i16(0), u8(Math.min(rows.length, 127))];
  for (const r of rows) {
    parts.push(
      i32(r.a ?? 0), i32(r.b ?? 0),
      utf(r.c ?? ''), utf(r.e ?? ''), utf(r.f ?? ''),
      i32(r.l ?? 0), i32(r.m ?? 0), i32(r.n ?? 0), i32(r.o ?? 0),
      i32(r.p ?? 0), i32(r.q ?? 0), i32(r.h ?? 0),
      i16(r.k ?? 0), u8(r.s ?? 0),
      Buffer.alloc(8),                     // 读取后丢弃的 long
      big64(r.r ?? 0),                     // r = 获得时间（ms，客户端按 月/日 时:分 渲染）
    );
    parts.push(u8(r.item ? 1 : 0));
    if (r.item) parts.push(buItem(r.item));
  }
  return Buffer.concat(parts);
}

// ── r=33 战斗结算/结束（ai.h(byte[],StringBuffer) @ ai.java:5411）──
// 结构（按源码读取顺序）：
//   [33][i16 status][i32 丢弃][u8 by2][i16 s3][i32 经验][i32 金币]
//   [i16 命令字节数 + bytes]（ce.a 解出 ce[]，按 12 字节一条）
//   [背包 u8 count + bu...][u8 n5 标记][i32 n5]
// by2=1、s3=0 → 解析器走 `return 11`（结束战斗回地图）。
// 这里发最小成功包：0 条命令、空背包、无坐标/计时附加段。
export function battleEndResponse(opts = {}) {
  const {
    status = 1, by2 = 1, s3 = 0, exp = 0, gold = 0,
    commandBytes = Buffer.alloc(0), inventory = [],
  } = opts;
  return Buffer.concat([
    u8(33), i16(status),
    i32(0),                       // 读取后丢弃
    u8(by2 & 0xff), i16(s3),      // by2 / s3
    i32(exp), i32(gold),          // n3 / n4
    i16(commandBytes.length), commandBytes,
    inventorySegment(inventory),  // ai.c(dis)
    u8(0),                        // n5 标记
    i32(0),                       // n5 值
  ]);
}

// ── 地图物件 ba（bit13 段，ai.n case 8192 → ba.a(dis, 1, false)）──
// 证据：ba.a(DataInputStream, byte, boolean) @ ba.java:137，by&1 分支字段顺序；
//       bp.a(ba) @ bp.java:806 把 ba 转成可交互物件；
//       ba.f() @ ba.java:280：玩家与之曼哈顿距离 ≤1 且 ba.b==3 时自动触发。
//
// ⚠ 尾部的 H 数组只在「首个物件」读取（源码里 n2 被复用为循环变量）。
//   这里每个物件都写 u8(0)：n5=0 时 n2 保持 0，后续物件同样读到 0，流保持对齐。
//
// actions（j/i/k/l/m/n）：战斗怪列表 → bp(9) → ce.b(byte x, byte y, owner, monsterId)
//   { id: monsterId, name, x: tileX, y: tileY, m: 0(条件), n: 0 }
// options（p/o/q/r）：bp.a(bp, short) 条目
// extra  （t/s/u/v）：bp(40) 条目
export function baSegment(objects = []) {
  // 数量是 readShort（不是 byte）：ba.a @ ba.java:137 `n = dataInputStream.readShort()`
  const parts = [i16(Math.min(objects.length, 32767))];
  for (const o of objects) {
    const dir = (o.dir ?? 0) & 0xf;
    const type = (o.type ?? 0) & 0xf;
    parts.push(
      i16(o.id ?? 1),                 // bk
      utf(o.name ?? ''),              // bl
      u8(o.kind ?? 2),                // bj
      u8(o.x ?? 0),                   // bp
      u8(o.y ?? 0),                   // bq
      u8((type << 4) | dir),          // C(高4位) / bo(低4位)
      i16(o.sprite ?? 0),             // bz
      u8(o.b ?? 3),                   // b  (3 = 靠近自动触发)
      u8(o.J === false ? 0 : 1),      // J
      u8(0),                          // 未使用
      u8(o.F === false ? 0 : 1),      // F
      u8(o.B ? 1 : 0),                // B
      u8(o.w ?? 0), u8(o.x2 ?? 0), u8(o.y2 ?? 0),
      utf(o.d ?? ''),                 // d
    );
    const acts = o.actions || [];
    parts.push(u8(acts.length));
    for (const a of acts) {
      parts.push(i16(a.id ?? 0), utf(a.name ?? ''), i16(a.x ?? 0), i16(a.y ?? 0), i16(a.m ?? 0), u8(a.n ?? 0));
    }
    const opts = o.options || [];
    parts.push(u8(opts.length));
    for (const a of opts) {
      parts.push(i16(a.id ?? 0), utf(a.name ?? ''), i16(a.q ?? 0), u8(a.r ?? 0));
    }
    const extra = o.extra || [];
    parts.push(u8(extra.length));
    for (const a of extra) {
      parts.push(i16(a.id ?? 0), utf(a.name ?? ''), i16(a.u ?? 0), u8(a.v ?? 0));
    }
    parts.push(utf(o.e ?? ''), utf(o.f ?? ''), utf(o.g ?? ''));
    parts.push(u8(0));                // H 条件表长度 0
  }
  return Buffer.concat(parts);
}

// ── r13 bit16(65536)：怪物组表（ai.i(dis) @ ai.java:3202）──
// 结构：u8 组数；每组 i16 组id + u8 bC + u8 成员数 + 成员×(i16 怪物定义id + u8 bE)。
// 客户端 ai.C(组id) → 战斗状态 27；ai.A(组id) 用 bD 里的定义 id 去 bF（bit17）取怪物。
export function monsterGroupsSegment(groups = []) {
  const parts = [u8(Math.min(groups.length, 255))];
  for (const g of groups) {
    const members = g.members || [];
    parts.push(i16(g.id ?? 1), u8(g.bC ?? 0), u8(Math.min(members.length, 255)));
    for (const m of members) {
      parts.push(i16(m.id ?? 0), u8(m.flag ?? 0));
    }
  }
  return Buffer.concat(parts);
}

// ── r13 bit17(131072)：怪物定义表 + 外观/模型表（ai.h + ai.a(dis,false) @ ai.java:3140）──
// ai.h：u8 条数；每条
//   i16 bk + UTF 名字 + i32 bz + i32 bA + u8 外观(h) + u8 bt + u8 bv + u8 bw(等级)
//   + u8 ax + i32 U(HP) + i16 V(MP) + i16 i + u8 j
//   + i16×15 (k,l,s,t,u,p,q,r,v,w,x,y,z,A,B)
//   + 4×(i16 au + u8 av + u8 aw) + u8 ay + u8 az + i16 C
// 之后是 bz 外观表：u8 0（空表即可，客户端 bi.a(vector) 保护 null）。
export function monsterDefsSegment(defs = []) {
  const parts = [u8(Math.min(defs.length, 255))];
  for (const d of defs) {
    const look = d.look ?? 0;   // bx.h(byte)：只取低 2 位造型变体
    parts.push(
      i16(d.id ?? 0),
      utf(d.name ?? 'Monster'),
      i32(d.bz ?? 20),          // 战斗模型 id（/ani/<id>，JAR 内 0..37/60..63/99）
      i32(d.bA ?? 0),
      u8(look), u8(d.bt ?? 0), u8(d.bv ?? 1), u8(d.level ?? 1),
      u8(d.ax ?? 0),
      i32(d.hp ?? 100),
      i16(d.mp ?? 0), i16(d.i ?? 0), u8(d.j ?? 0),
    );
    // 15 个 short（战斗属性）：顺序 k,l,s,t,u,p,q,r,v,w,x,y,z,A,B
    // ★ k=伤害下限(75)、l=伤害上限(76)。客户端 cr.a(int,int) 会做
    //   `n + rand(n2-n+1)`；若 k == l+1，随机区间长度 n2-n+1 == 0 → 客户端
    //   ArithmeticException: / by zero → 整个游戏线程停住（选「攻击」时崩溃）。
    //   这里强制保证 k <= l，配置写反也不会崩客户端。
    const shorts = (d.shorts || []).slice(0, 15);
    while (shorts.length < 15) shorts.push(0);
    if (shorts[0] > shorts[1]) [shorts[0], shorts[1]] = [shorts[1], shorts[0]];
    for (let k = 0; k < 15; k++) parts.push(i16(shorts[k] ?? 0));
    // 4 组动作/效果
    const acts = d.acts || [];
    for (let k = 0; k < 4; k++) {
      const a = acts[k] || {};
      parts.push(i16(a.au ?? 0), u8(a.av ?? 0), u8(a.aw ?? 0));
    }
    parts.push(u8(d.ay ?? 0), u8(d.az ?? 0), i16(d.C ?? 0));
  }
  parts.push(u8(0));   // bz 外观表：空
  return Buffer.concat(parts);
}

// ── 地图 tick（响应头 15）：客户端原生“服务器驱动移动/战斗”通道 ──
// 证据：bi.b case 15/106 → ai.a(byte[],Vector,StringBuffer) @ ai.java:4476
//   [u8 15][i16 status][i16 记录数] + 记录×12 字节 +
//   ai.c(dis) 背包(u8 0) + ai.a(dis,true) 外观表(u8 0) +
//   ai.a(dis,true,true) 宠物(i32 0) + u8 聊天条数
// 记录 = ce.b(byte[]) @ ce.java:2184 的 12 字节格式。
//
// type 50（ce.java:2240）：[50][i32 l=实体id][i32 m][u8 e][i16 i]
//   ce.e() case 50 @ ce.java:1665：e==2 时 ai.az=i(怪物组id)，返回事件位 8；
//   随后 ai.a 里 `(n3&8)!=0 && ai.C(az)==0` → return 27 → 客户端进入本地战斗（状态 27）。
// 空地图 tick：0 条事件。用于「战斗结束后客户端 r=35&tid=-1 的收尾轮询」
// （bi.y(int) @ bi.java:10340 状态 45 → ai.b(-1,null)）。不返回空 tick 的话，
// 客户端会把它当成新的战斗开始包（head=35）而反复重进战斗。
export function mapTickEmptyResponse() {
  return Buffer.concat([
    u8(15), i16(0), i16(0),
    u8(0), u8(0), i32(0), u8(0),
  ]);
}

export function mapTickBattleResponse(playerId = 1, groupId = 1) {
  const rec = Buffer.alloc(12);
  rec[0] = 50;
  rec.writeInt32BE(playerId >>> 0, 1);   // l：发起实体（玩家）
  rec.writeInt32BE(0, 5);                // m
  rec[9] = 2;                            // e=2 → 战斗事件（ce.b: e=byArray[9]）
  rec.writeInt16BE(groupId, 10);         // i：怪物组 id（ai.az；bytes10-11）
  return Buffer.concat([
    u8(15), i16(0), i16(1),
    rec,
    u8(0),       // 背包
    u8(0),       // 外观表
    i32(0),      // 宠物
    u8(0),       // 聊天
  ]);
}

/** ce type4：设置实体绝对格坐标（ce.java:1137 case 4 → bx.b(e,f)）。 */
export function cePositionCommand(playerId = 1, gx = 0, gy = 0) {
  return Buffer.concat([
    i32(playerId >>> 0),      // 共享 l（命令 bytes1..4）
    u8(4),                    // type 4 = 绝对坐标
    i32(0),                   // m（bytes5..8）
    u8(gx & 0xff),            // e（byte9）= 格 x
    u8(gy & 0xff),            // f（byte10）= 格 y
    u8(0),                    // 填充到 12 字节
  ]);
}
