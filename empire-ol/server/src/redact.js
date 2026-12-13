// 日志/抓包脱敏。
//
// 背景：J2ME 客户端的登录参数在 URL 里（r=60&un=..&pwd=..），旧实现把完整
// req.url 打进控制台、也原样写进 captures/requests.jsonl。公网部署时这等于
// 把账号密码落盘 / 打进日志。
//
// 这里只做「确定性替换」：保留参数名，值换成 ***，方便排障时看出请求带了哪些
// 字段，但看不到凭据。
const SENSITIVE_PARAMS = new Set([
  'pwd', 'password', 'passwd', 'opwd', 'newpwd', 'pwd2',
  'key', 'token', 'session', 'sessionid', 'sid', 's',
  'secondary', 'secret', 'authorization',
]);

const SENSITIVE_HEADERS = new Set([
  'authorization', 'cookie', 'set-cookie',
  'x-session-token', 'x-auth-token', 'proxy-authorization',
]);

/** 脱敏 URL / query 字符串：`?r=60&un=a&pwd=b` → `?r=60&un=a&pwd=***`。 */
export function redactUrl(url = '') {
  return String(url).replace(/([?&])([A-Za-z0-9_]+)=([^&#]*)/g, (m, sep, k, v) => {
    if (!SENSITIVE_PARAMS.has(String(k).toLowerCase())) return m;
    return `${sep}${k}=***`;
  });
}

/** `a=1&pwd=x` 形式的 body 文本（客户端偶尔用 POST body 发送参数）。 */
export function redactParamsText(text = '') {
  const s = String(text);
  const lead = s.startsWith('?') ? '?' : '';
  const body = lead ? s.slice(1) : s;
  return lead + redactUrl(`?${body}`).slice(1);
}

/** 请求头脱敏：凭据类整条替换，其余保留（排障仍能看 Content-Type 等）。 */
export function redactHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) {
    out[k] = SENSITIVE_HEADERS.has(String(k).toLowerCase()) ? '***' : v;
  }
  return out;
}

/** 判断一段参数文本是否含敏感字段（抓包时决定要不要丢弃 bodyHex）。 */
export function hasSensitiveParams(text = '') {
  const s = String(text);
  return /(^|[?&])(pwd|password|passwd|opwd|newpwd|key|token|session|sid|s|secondary)=/i.test(s);
}