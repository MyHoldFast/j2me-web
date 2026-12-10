// 路由骨架：按命令字分发。
// 已实现的 handler 返回有证据的字节结构；未实现的按协议信封返回最小成功包
// （响应类型码 = 请求 r 号，status=0，空 payload），避免客户端卡死。

import { errorResponse } from './protocol.js';
import { runGuards, guardsFor, guardMode } from './middleware.js';
import { withValidation } from './validate.js';

const handlers = new Map();
const validatorState = { onBad: null };
let fallback = null;

export function setFallback(fn) { fallback = fn; }

/** 出包异常时的回调（index.js 拿它写 capture，便于事后查是哪个 handler 出的坏包） */
export function setValidatorLogger(fn) { validatorState.onBad = fn; }

/**
 * 注册 handler。
 * @param {string} cmd 'r30' 这类
 * @param {Function} handler (params, ctx) => Buffer
 * @param {{guards?:Function[]}} [opts] 额外守卫（默认按 middleware.GUARDS 查表）
 */
export function register(cmd, handler, opts = {}) {
  const m = String(cmd).match(/^r(\d+)$/);
  const r = m ? Number(m[1]) : 0;
  // 出包自校验包一层：异常/非法包 → 最小成功包（详见 validate.js）
  const wrapped = withValidation(handler, r, diag => validatorState.onBad?.(diag));
  handlers.set(String(cmd), { handler: wrapped, guards: opts.guards ?? guardsFor(r), r });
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
  const entry = handlers.get(cmd);
  if (entry) {
    // ── 条件校验（Rhynn 的 ClientCondition 对应物）──
    // 脏包在这里就被挡住，不会一路走到 handler 深处炸布局数组
    const reject = runGuards(entry.guards, params);
    if (reject && guardMode() !== 'warn') {
      return {
        cmd, handled: false, rejected: true,
        status: 200,
        body: errorResponse(entry.r, reject.code, reject.message),
        reject,
      };
    }
    if (reject) {
      // warn 模式：记一笔，但仍然交给 handler（兼容灰度）
      validatorState.onBad?.({ r: entry.r, kind: 'guard_warn', reason: reject.message });
    }
    return { cmd, handled: true, body: entry.handler(params, ctx) };
  }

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
