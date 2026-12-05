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
    // 未识别的请求是否落盘抓包（逆向期必须开）
    captureRequests: bool(env.EMPIRE_CAPTURE_REQUESTS, true),
    // 未实现命令的响应策略：empty(空 200) / error(500) / echo(回显 body)
    unknownPolicy: env.EMPIRE_UNKNOWN_POLICY || 'empty',
    logLevel: env.EMPIRE_LOG_LEVEL || 'info',
  };
}
