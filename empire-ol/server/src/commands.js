// 客户端命令队列（r=12 / r=15 / r=18 的 d 参数）解码器
//
// 编码链（客户端 → 服务端，全部有反编译源码证据）：
//   ce.a(Vector, true)      @ ce.java:159
//     → ce.a(Enumeration, true) @ ce.java:178  把每个 ce.i() 的 12 字节顺序拼成 byte[]
//     → ce.c(byte[])        @ ce.java:196      压缩
//     → av.d(byte[])                          hex 字符串
//   ai.b(boolean, byte)    @ ai.java:1956     拼进 "r=15&pid=..&d=<hex>&map=..&t=..&up=..&a=..&b=.."
//   ai.a(boolean, byte, ..) @ ai.java:6101      同串另可追加 &cmd= &msg= &teleport= &type=
//
// ce.c 压缩格式（@ ce.java:196）：
//   输出头 4 字节 = 首条命令的 [1..4]（int l，队列内所有命令共享，通常是玩家 pid）
//   之后按 12 字节/条处理：
//     type == 1 → 1 字节 (0xE0 | [5])
//     type == 2 → 1 字节 (0xF0 | [5])
//     其他      → 1 字节 type + 原命令 [5..11] 共 8 字节
//
// 服务端逆：hex → ce.d(byte[]) @ ce.java:226 解压回 12 字节/条
//                → ce.b(byte[]) @ ce.java:2184 字段反序列化
//
// ★ 重要结论：命令里 l 是共享的 pid。**注意 type 4 例外**：
//   `ce.b(e, f, pid, m)`（o=4）带的是**绝对格坐标**，客户端执行时
//   `bx.b(e,f)`（bx.java:583）直接把 bp/bq 设为 e/f，br=bs=*24。
//   真机抓包样本：`04 00000013 00002329 03 04 00` → l=19、m=9001、e=3、f=4。
//   其它类型（物品/数量/参数）仍不臆断成坐标；玩家权威坐标最终由服务端
//   在 r=13 响应头 n4/n5/n6 下发（ai.n case 256 @ ai.java:5109）。

// 字段布局：type → { 字段名: [字节偏移, 宽度] }
// 依据 ce.i() @ ce.java:2474 的写入位置 + ce.b(byte[]) @ ce.java:2184 的读取位置。
// 未列出的 type 仍会解码出 l / args / raw，但 mapped=false（不猜字段）。
const LAYOUTS = {
  1:   { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1] },
  2:   { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1] },
  4:   { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1], g: [11, 1] },
  // ce.java:572 构造 / :2373 反序列化：m 在前，e/f/g 在后
  14:  { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1], g: [11, 1] },
  7:   { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2] },
  9:   { l: [1, 4] },
  10:  { l: [1, 4], e: [5, 1] },
  15:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2], j: [10, 2] },
  16:  { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1], g: [11, 1] },
  17:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], h: [8, 1], i: [9, 2] },
  18:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], h: [8, 1], i: [9, 2] },
  // ce.java:300 构造 / :2391 反序列化：e 在 [9]，i 在 [10..11]，m 在 [5..8]
  12:  { l: [1, 4], m: [5, 4], e: [9, 1], i: [10, 2] },
  // ce.java:313 构造 / :2455 反序列化：l,e,f,g,i,j（无 m）
  20:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2], j: [10, 2] },
  // ce.java:504 / :2336：l,m（邀请 = type33）
  33:  { l: [1, 4], m: [5, 4] },
  // ce.java:2366 / :1707：l,m,e,f（离队 = type36）
  36:  { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1] },
  33:  { l: [1, 4], m: [5, 4] },
  37:  { l: [1, 4], m: [5, 4] },
  41:  { l: [1, 4], m: [5, 4] },   // 国家邀请（ce.f：l=邀请者, m=被邀请者）
  38:  { l: [1, 4], m: [5, 4] },
  39:  { l: [1, 4], e: [5, 1], f: [6, 1], i: [7, 2], j: [9, 2] },
  50:  { l: [1, 4], m: [5, 4], e: [9, 1], i: [10, 2] },
  51:  { e: [1, 1], f: [2, 1] },
  53:  { e: [1, 1] },
  54:  { e: [1, 1], f: [2, 1] },
  55:  { e: [1, 1], f: [2, 1], g: [3, 1], h: [4, 1], i: [5, 2], j: [7, 2], k: [9, 2] },
  56:  { e: [1, 1], f: [2, 1], g: [3, 1] },
  58:  { e: [1, 1], i: [2, 2], j: [4, 2] },
  60:  { e: [1, 1], f: [2, 1], g: [3, 1], h: [4, 1], i: [5, 2], j: [7, 2], k: [9, 2] },
  61:  { e: [1, 1], f: [2, 1], g: [3, 1], h: [4, 1], i: [5, 2], j: [7, 2], k: [9, 2] },
  62:  { e: [1, 1], f: [2, 1], g: [3, 1], i: [4, 2] },
  70:  { e: [1, 1], f: [2, 1], g: [3, 1], h: [4, 1], i: [5, 2], j: [7, 2], k: [9, 2] },
  71:  { e: [1, 1], f: [2, 1], g: [3, 1], h: [4, 1], i: [5, 2], j: [7, 2] },
  120: { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], h: [8, 1], j: [9, 2] },
};

function readField(buf, [off, width]) {
  if (off + width > buf.length) return null;
  if (width === 1) return buf.readInt8(off);        // Java byte（有符号）
  if (width === 2) return buf.readInt16BE(off);     // Java short（有符号）
  if (width === 4) return buf.readInt32BE(off);     // Java int
  return buf.subarray(off, off + width).toString('hex');
}

// ce.d(byte[]) @ ce.java:226 的 JS 实现：压缩流 → 12 字节/条
export function inflateQueue(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 5) return [];
  const head = buf.subarray(0, 4);   // 共享的 int l
  const out = [];
  let n = 4;
  while (n < buf.length) {
    const b = buf[n] & 0xff;
    if (b >= 0xc0) {
      n += 1;
      // ce.d: 0xC0..0xDF 直接丢弃；0xE0..0xFF 展开成 type1/2
      if (b < 0xe0) continue;
      const rec = Buffer.alloc(12);
      rec[0] = (b & 0xf0) === 0xe0 ? 1 : 2;
      head.copy(rec, 1);
      rec[5] = b & 0x0f;
      out.push(rec);
      continue;
    }
    if (n + 8 > buf.length) break;   // ce.d: 不足 8 字节直接结束
    const rec = Buffer.alloc(12);
    rec[0] = buf[n];
    head.copy(rec, 1);
    buf.copy(rec, 5, n + 1, n + 8);
    out.push(rec);
    n += 8;
  }
  return out;
}

// ce.b(byte[12]) @ ce.java:2184 的字段还原
export function decodeCommand(raw) {
  const type = raw[0];
  const layout = LAYOUTS[type] || null;
  const fields = {};
  if (layout) {
    for (const [name, spec] of Object.entries(layout)) {
      const v = readField(raw, spec);
      if (v !== null) fields[name] = v;
    }
  }
  return {
    type,
    l: raw.readInt32BE(1),                 // 共享 pid（ce.d 的 head）
    args: raw.subarray(5, 12).toString('hex'),
    fields,
    mapped: layout !== null,
    raw: raw.toString('hex'),
  };
}

// 请求参数 d（hex）→ 结构化命令队列
export function decodeCommandQueue(hex) {
  const text = String(hex ?? '').trim();
  if (!text) return { valid: true, count: 0, pid: null, commands: [], raw: '' };
  if (!/^[0-9a-fA-F]+$/.test(text) || text.length % 2 !== 0 || text.length < 10) {
    return { valid: false, count: 0, pid: null, commands: [], raw: text };
  }
  try {
    const commands = inflateQueue(Buffer.from(text, 'hex')).map(decodeCommand);
    return {
      valid: true,
      count: commands.length,
      pid: commands.length ? commands[0].l : null,
      commands,
      raw: text,
    };
  } catch (e) {
    return { valid: false, count: 0, pid: null, commands: [], raw: text, error: String(e.message || e) };
  }
}

// ── 战斗指令包（r=30/36 的 p 参数）─────────────────────────────────
//
// 证据：ce.b(Vector) @ ce.java:290 —— 每条命令**只取前 4 字节**
//   [type][e][f][g]，N 条就是 N×4 字节，再 av.d() 成 hex。
//   ★ 和 d 参数（心跳队列）不是一个格式：d 走 ce.a(Vector,true) 的压缩流，
//     p 走 ce.b(Vector) 的定长 4 字节。之前把它当"加密队列"是错的。
//
// 4 字节里各 type 的含义（ce.i() @ ce.java:2570+ 与 cr.java 的处理分支）：
//   51 普通攻击  e=出手槽位 f=目标槽位
//   53 防御      e=出手槽位
//   54 逃跑      e=出手槽位 f=?
//   55 使用技能  e=出手槽位 f=? g=技能槽位（bv2.e(g) 取技能）
//   56 使用道具  e=出手槽位 f=目标槽位 g=物品槽位（am.c(g) 取 bu）
//   58 跳过      e=出手槽位（定身/无法行动时客户端自己填的）
export const ORDER_TYPE = {
  ATTACK: 51, DEFEND: 53, ESCAPE: 54, SKILL: 55, ITEM: 56, SKIP: 58,
};

/**
 * 解析 r=30/36 的 p（hex，每条 4 字节）。
 * @returns {{valid:boolean, orders:Array<{type:number,actor:number,target:number,slot:number}>}}
 */
export function decodeBattleOrders(hex) {
  const text = String(hex ?? '').trim();
  if (!text) return { valid: true, orders: [] };
  if (!/^[0-9a-fA-F]+$/.test(text) || text.length % 8 !== 0) {
    return { valid: false, orders: [], raw: text };
  }
  const buf = Buffer.from(text, 'hex');
  const orders = [];
  for (let i = 0; i < buf.length; i += 4) {
    orders.push({
      type: buf[i],
      actor: buf[i + 1],
      target: buf[i + 2],
      slot: buf[i + 3],
    });
  }
  return { valid: true, orders };
}

/** 把一组指令归约成「我方这一回合做什么」（取第一条属于 actorSlot 的） */
export function primaryOrderFor(orders = [], actorSlot = 15) {
  const list = Array.isArray(orders) ? orders : [];
  // 优先取自己槽位的指令；客户端只会给自己发指令，兜底取第一条
  const mine = list.find(o => Number(o.actor) === Number(actorSlot));
  const pick = mine || list[0] || null;
  if (!pick) return null;
  switch (Number(pick.type)) {
    case ORDER_TYPE.ATTACK: return { kind: 'attack', targetSlot: pick.target };
    case ORDER_TYPE.DEFEND: return { kind: 'defend' };
    case ORDER_TYPE.ESCAPE: return { kind: 'escape' };
    case ORDER_TYPE.SKILL: return { kind: 'skill', slot: Number(pick.slot), targetSlot: pick.target };
    case ORDER_TYPE.ITEM: return { kind: 'item', slot: Number(pick.slot), targetSlot: pick.target };
    case ORDER_TYPE.SKIP: return { kind: 'skip' };
    default: return { kind: 'unknown', type: Number(pick.type) };
  }
}
