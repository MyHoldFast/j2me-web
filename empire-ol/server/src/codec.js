// 请求解析：客户端 POST body 是 key=value&... 形式（见 decompiled/a.java:620-660）
// 同时解析 GET query。不做解密——协议本身是明文参数。

export function parseParams(raw) {
  const params = {};
  let text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  // GET 请求传进来的是 url.search（带前导 '?'），不去掉会让第一个 key 变成 "?r"
  // 导致 params.r 为 undefined、路由掉到 fallback。客户端实际用的是 GET。
  if (text.startsWith('?')) text = text.slice(1);
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = i < 0 ? pair : pair.slice(0, i);
    const v = i < 0 ? '' : pair.slice(i + 1);
    try { params[decodeURIComponent(k)] = decodeURIComponent(v); }
    catch { params[k] = v; }
  }
  return params;
}

// 客户端自动注入的公共字段（a.java）
export const COMMON_KEYS = ['ver', 'lid', 'pwd', 'key', 'gc', 'cp', 'ua', 'funstr', 'sessionID', 'scrW', 'uuid'];

export function describeRequest(params) {
  const all = { ...params };
  const common = {};
  for (const k of COMMON_KEYS) if (k in all) { common[k] = all[k]; delete all[k]; }
  return { business: all, common };
}

// 客户端 &msg= / &cmd= 是 `av.c()` 的 **2 字节/字符打包流** 的 hex
// （ai.h(String) @ ai.java:1998 = av.d(av.c(utf8Bytes))；av.c @ av.java:757
//  把 UTF-8 解成 2 字节/字符，ASCII 为 `00 xx`，CJK 为 UTF-16BE）。
// 之前按 UTF-8 解会得到 `\0x\0y`（被控制字符判断拒绝）→ 命令被当聊天丢弃。
export function decodeClientText(raw) {
  const s = String(raw ?? '');
  if (!s || !/^(?:[0-9a-fA-F]{2})+$/.test(s)) return s;
  const buf = Buffer.from(s, 'hex');
  if (buf.length % 2 === 0) {
    const be = Buffer.from(buf); be.swap16();
    const text = be.toString('utf16le');
    if (!text.includes('\uFFFD')
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)
      && /[\x20-\x7e\u00a0-\uffff]/.test(text)) {
      return text;
    }
  }
  return s;
}
