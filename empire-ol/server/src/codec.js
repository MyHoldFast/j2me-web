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
