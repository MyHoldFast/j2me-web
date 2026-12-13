// 所有可配置项都从环境变量读，带默认值，方便本地起步和后续部署切换。
export function loadConfig(env = process.env) {
  const int = (v, fallback) => {
    const n = Number.parseInt(v ?? '', 10);
    return Number.isFinite(n) ? n : fallback;
  };
  const bool = (v, fallback = false) => {
    if (v == null || v === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
  };
  const port = int(env.EMPIRE_SERVER_PORT, 18790);
  const publicHost = env.EMPIRE_SERVER_HOST || env.EMPIRE_BIND_HOST || '127.0.0.1';
  // 生产开关只影响「安全默认值」，不改变已有显式配置。
  const isProd = /^(1|true|yes|on|production|prod)$/i.test(
    String(env.NODE_ENV || env.EMPIRE_ENV || ''),
  );
  return {
    host: env.EMPIRE_BIND_HOST || '127.0.0.1',
    port,
    // 客户端 patch 后请求会打到 host:port，所以这两个应与上面一致
    publicHost,
    // 下发给客户端的完整地址（r=60 的 zoneAddr / r=59 的服务器列表共用）
    publicAddr: env.EMPIRE_SERVER_HOST_ADDR || `${publicHost}:${port}`,
    // 额外监听端口：客户端 RMS 里可能还存着旧端口，多听几个就不会"连错服务"。
    // 逗号分隔，例如 EMPIRE_SERVER_PORTS=8910,18790
    extraPorts: (env.EMPIRE_SERVER_PORTS || '')
      .split(',').map(x => Number.parseInt(x.trim(), 10))
      .filter(n => Number.isFinite(n) && n > 0 && n !== port),
    captureDir: env.EMPIRE_CAPTURE_DIR || new URL('../captures/', import.meta.url).pathname,
    // 抓包默认关闭（抓包会落请求 URL/body，历史实现还会带 pwd）。
    // 只有本机逆向/排障时显式开：EMPIRE_CAPTURE_REQUESTS=1。
    captureRequests: bool(env.EMPIRE_CAPTURE_REQUESTS, false),
    // 未实现命令的响应策略：empty(空 200) / error(500) / echo(回显 body)
    unknownPolicy: env.EMPIRE_UNKNOWN_POLICY || 'empty',
    logLevel: env.EMPIRE_LOG_LEVEL || 'info',
    // 只有显式信任反代时才读 X-Forwarded-For；否则用 socket 地址做会话绑定。
    trustProxy: bool(env.EMPIRE_TRUST_PROXY, false),

    // /debug/state 默认关闭；开启后仍要求 admin token（见 index.js）。
    debugState: bool(env.EMPIRE_DEBUG_STATE, false),

    // ── WebSocket / JSON API（新 Web 客户端、GM、客服）──────────────
    wsPath: env.EMPIRE_WS_PATH || '/ws',
    // WS Origin 白名单，逗号分隔。
    // 生产（NODE_ENV=production）默认空 = 只允许同源；开发默认 *。
    wsOrigin: env.EMPIRE_WS_ORIGIN != null ? env.EMPIRE_WS_ORIGIN : (isProd ? '' : '*'),
    wsMaxMessageBytes: int(env.EMPIRE_WS_MAX_MESSAGE_BYTES, 256 * 1024),
    wsRatePerSec: int(env.EMPIRE_WS_RATE_PER_SEC, 30),
    authRatePerMin: int(env.EMPIRE_AUTH_RATE_PER_MIN, 10),
    tokenTtlMs: int(env.EMPIRE_TOKEN_TTL_MS, 24 * 60 * 60 * 1000),
    // HTTP JSON API 的 CORS；生产默认空 = 不发 ACAO（只允许同源）。
    corsOrigin: env.EMPIRE_CORS_ORIGIN != null ? env.EMPIRE_CORS_ORIGIN : (isProd ? '' : '*'),
    isProd,
  };
}
