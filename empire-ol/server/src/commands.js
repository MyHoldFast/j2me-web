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
// ★ 重要结论：命令里 l 是共享的 pid，其余字段是物品/数量/参数，
//   没有 x/y 坐标。玩家权威坐标由服务端在 r=13 响应头 n4/n5/n6 下发
//   （ai.n(byte[]) case 256 @ ai.java:5109 → ai.g.J/K/L）。
//   所以这里只做结构化解码，不把任何字段臆断成坐标。

// 字段布局：type → { 字段名: [字节偏移, 宽度] }
// 依据 ce.i() @ ce.java:2474 的写入位置 + ce.b(byte[]) @ ce.java:2184 的读取位置。
// 未列出的 type 仍会解码出 l / args / raw，但 mapped=false（不猜字段）。
const LAYOUTS = {
  1:   { l: [1, 4], e: [5, 1] },
  2:   { l: [1, 4], e: [5, 1] },
  4:   { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1], g: [11, 1] },
  7:   { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2] },
  9:   { l: [1, 4] },
  10:  { l: [1, 4], e: [5, 1] },
  15:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2], j: [10, 2] },
  16:  { l: [1, 4], m: [5, 4], e: [9, 1], f: [10, 1], g: [11, 1] },
  17:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], h: [8, 1], i: [9, 2] },
  18:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], h: [8, 1], i: [9, 2] },
  20:  { l: [1, 4], e: [5, 1], f: [6, 1], g: [7, 1], i: [8, 2], j: [10, 2] },
  33:  { l: [1, 4], m: [5, 4] },
  37:  { l: [1, 4], m: [5, 4] },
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
