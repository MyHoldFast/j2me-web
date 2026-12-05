// 路由骨架：按命令字分发。
// 已实现的 handler 返回有证据的字节结构；未实现的按协议信封返回最小成功包
// （响应类型码 = 请求 r 号，status=0，空 payload），避免客户端卡死。

const handlers = new Map();
let fallback = null;

export function setFallback(fn) { fallback = fn; }

export function register(cmd, handler) {
  handlers.set(String(cmd), handler);
}

function extractCmd(params, url) {
  // 真实协议用 r=<命令号>（见 analysis/protocol-commands.md）
  if (params.r != null) return `r${params.r}`;
  // 兼容测试用的 cmd 字段
  if (params.cmd != null) return String(params.cmd);
  if (params.type != null && params.op != null) return `${params.type}/${params.op}`;
  const path = String(url || '').split('?')[0];
  const m = path.match(/\/m\/h\/([^/?]+)/);
  return m ? m[1] : '(unknown)';
}

export function handle(params, url, config, ctx = {}) {
  const cmd = extractCmd(params, url);
  const handler = handlers.get(cmd);
  if (handler) return { cmd, handled: true, body: handler(params, ctx) };

  if (config.unknownPolicy === 'error') {
    return { cmd, handled: false, status: 500, body: Buffer.alloc(0) };
  }
  if (config.unknownPolicy === 'echo') {
    return { cmd, handled: false, status: 200, body: Buffer.from(JSON.stringify(params)) };
  }
  // empty 策略：用协议信封回最小成功包（比裸空 200 更可能让客户端继续）
  const body = fallback ? fallback(params, ctx) : Buffer.alloc(0);
  return { cmd, handled: false, status: 200, body };
}
