// WebSocket 网关：与 J2ME 的 HTTP 协议并存，共用同一套 router/handlers。
//
// 控制帧（客户端 → 服务端，JSON text）：
//   {type:'login', un, pwd}                    账号登录，返回 welcome + token
//   {type:'auth', token}                       用已有 token 重连
//   {type:'req', id, r, params}                发起一次游戏请求，二进制回包
//   {type:'subscribe', channels:[...]}         订阅 chat:/presence:/system: 频道
//   {type:'unsubscribe', channels:[...]}
//   {type:'chat', channel, text}               最小聊天（广播，不落库）
//   {type:'presence'}                          在线状态
//   {type:'ping'} → {type:'pong'}
//
// 游戏回包（服务端 → 客户端，binary）：
//   [u32 id][u32 bodyLen][body]
//   body 就是 HTTP /m/h 的原始响应字节，客户端可直接交给 bi.b() 解析。
//
// 设计取舍：
//   - 不把 HTTP 拆掉：原版 J2ME 客户端继续可用。
//   - 连接认证用 token，不再依赖 IP；重连时 token 可继续用。
//   - 单进程 presence/连接表；多实例需要 Redis pub/sub + 网关路由。
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { handle } from './router.js';
import { accounts } from './handlers.js';
import { sessionTokens } from './sessionTokens.js';
import { presence } from './presence.js';
import { RateLimiter } from './rateLimit.js';
import { clientIp } from './net.js';
import { filterChat, mutedUntil, record as recordChat } from './chat.js';

const DEFAULT_MAX_MESSAGE = 256 * 1024;
const DEFAULT_RATE_PER_SEC = 30;
const DEFAULT_AUTH_PER_MIN = 10;
const HEARTBEAT_MS = 30_000;

function publicPlayers(uid) {
  return accounts.playersOf(uid).map(p => ({
    id: Number(p.id), name: p.name, level: Number(p.level ?? 1),
  }));
}

function originAllowed(origin, config = {}, host = '') {
  // 空配置 = 只允许同源（生产默认）；'*' = 不校验（仅开发/内网）。
  const raw = config.wsOrigin;
  const allowed = raw == null ? '*' : String(raw);
  if (allowed === '*') return true;
  if (allowed === '') {
    // 同源模式：非浏览器客户端（J2ME 走 HTTP，不会带 Origin）放行；
    // 带 Origin 的浏览器必须与 Host 一致。
    if (!origin) return true;
    try {
      return new URL(origin).host === String(host || '');
    } catch {
      return false;
    }
  }
  // 显式白名单：必须带 Origin 且命中。
  if (!origin) return false;
  return allowed.split(',').map(s => s.trim()).filter(Boolean).includes(origin);
}

function rejectUpgrade(socket, status = '403 Forbidden') {
  try {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  } catch { /* ignore */ }
  try { socket.destroy(); } catch { /* ignore */ }
}

function parseJson(data) {
  try {
    const v = JSON.parse(data.toString('utf8'));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/**
 * 把 WebSocket 网关挂到已有的 http.Server 上。
 * @param {import('node:http').Server} server
 * @param {object} config
 * @returns {WebSocketServer}
 */
export function attachWebSocket(server, config = {}) {
  const wsPath = String(config.wsPath || '/ws');
  const maxMessage = Number(config.wsMaxMessageBytes) > 0
    ? Number(config.wsMaxMessageBytes) : DEFAULT_MAX_MESSAGE;
  const msgRate = new RateLimiter({
    windowMs: 1000,
    max: Number(config.wsRatePerSec) > 0 ? Number(config.wsRatePerSec) : DEFAULT_RATE_PER_SEC,
  });
  const authRate = new RateLimiter({
    windowMs: 60_000,
    max: Number(config.authRatePerMin) > 0 ? Number(config.authRatePerMin) : DEFAULT_AUTH_PER_MIN,
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: maxMessage });

  server.on('upgrade', (req, socket, head) => {
    const path = String(req.url || '').split('?')[0];
    if (path !== wsPath) {
      rejectUpgrade(socket, '404 Not Found');
      return;
    }
    if (!originAllowed(req.headers.origin, config, req.headers.host)) {
      rejectUpgrade(socket, '403 Forbidden');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws, req) => {
    const conn = {
      id: crypto.randomUUID(),
      ws,
      ip: clientIp(req, config),
      session: null,
      subscriptions: new Set(),
      lastChatAt: 0,
      alive: true,
      send(obj) {
        if (ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
      },
      sendError(code, message, id = null) {
        conn.send({ type: 'error', id, code, message });
      },
      sendBinary(id, body) {
        if (ws.readyState !== 1) return;
        const head = Buffer.alloc(8);
        head.writeUInt32BE(Number(id) >>> 0, 0);
        head.writeUInt32BE(body.length, 4);
        ws.send(Buffer.concat([head, body]), { binary: true });
      },
    };
    presence.add(conn);
    ws.isAlive = true;

    function broadcastPresence(event, pid = conn.session?.pid) {
      if (!pid) return;
      const p = accounts.findPlayer(pid);
      presence.broadcast('presence:global', {
        type: 'presence', event, pid: String(pid),
        name: p?.name ?? conn.session?.un ?? '',
        online: presence.onlineCount(),
        at: Date.now(),
      });
    }

    function welcome(rec, token) {
      conn.session = {
        uid: String(rec.uid), un: rec.un ?? '', role: rec.role ?? 'player',
        pid: rec.pid == null ? null : String(rec.pid), token,
      };
      if (conn.session.pid && accounts.findPlayer(conn.session.pid)) {
        presence.bindPid(conn, conn.session.pid);
      }
      conn.send({
        type: 'welcome',
        protocol: 1,
        uid: conn.session.uid,
        un: conn.session.un,
        role: conn.session.role,
        pid: conn.session.pid,
        token,
        expiresAt: rec.expiresAt,
        players: publicPlayers(conn.session.uid),
      });
      if (conn.session.pid) broadcastPresence('online', conn.session.pid);
    }

    function requireAuth() {
      if (conn.session) return true;
      conn.sendError(401, '请先登录');
      return false;
    }

    function handleLogin(msg) {
      const rl = authRate.hit(`ws-auth:${conn.ip}`);
      if (!rl.ok) {
        conn.sendError(429, '登录过于频繁，请稍后再试');
        return;
      }
      const un = String(msg.un ?? msg.username ?? '').trim();
      const pwd = String(msg.pwd ?? msg.password ?? '');
      if (!un || !pwd) {
        conn.sendError(400, '账号和密码不能为空');
        return;
      }
      const acc = accounts.findOrCreate(un, pwd);
      if (!acc.ok) {
        conn.sendError(acc.code ?? -1, acc.error || '登录失败');
        return;
      }
      const issued = sessionTokens.issue({
        uid: acc.uid, un, role: acc.role, ttlMs: config.tokenTtlMs,
      });
      welcome(issued, issued.token);
    }

    function handleTokenAuth(msg) {
      const token = String(msg.token || '');
      const rec = sessionTokens.verify(token);
      if (!rec) {
        conn.sendError(401, 'token 无效或已过期');
        return;
      }
      welcome(rec, token);
    }

    function handleRequest(msg) {
      if (!requireAuth()) return;
      const id = Number(msg.id);
      if (!Number.isFinite(id) || id < 0 || id > 0xffffffff) {
        conn.sendError(400, 'id 必须是 0..2^32-1 的数字');
        return;
      }
      const r = Number(msg.r);
      if (!Number.isFinite(r) || r <= 0) {
        conn.sendError(400, 'r 必须是正整数命令号');
        return;
      }
      const params = msg.params && typeof msg.params === 'object' ? { ...msg.params } : {};
      params.r = String(r);
      const pid = params.pid == null ? null : String(params.pid);
      if (pid) {
        const p = accounts.findPlayer(pid);
        if (!p || String(p.uid) !== String(conn.session.uid)) {
          conn.sendError(-113, 'pid 不属于当前会话');
          return;
        }
      }
      const previousPid = conn.session.pid;
      const result = handle(params, wsPath, config, {
        host: config.publicAddr,
        ip: conn.ip,
        token: conn.session.token,
        auth: conn.session,
        transport: 'ws',
      });
      if (pid) {
        conn.session.pid = pid;
        sessionTokens.bindPid(conn.session.token, pid);
        presence.bindPid(conn, pid);
        // 只在 pid 变化时广播，避免每次 r13/r12 都刷在线事件。
        if (previousPid !== pid) broadcastPresence('online', pid);
      }
      conn.sendBinary(id, result.body);
    }

    function handleSubscribe(msg) {
      if (!requireAuth()) return;
      const list = Array.isArray(msg.channels) ? msg.channels : (msg.channel ? [msg.channel] : []);
      const ok = [];
      for (const raw of list.slice(0, 20)) {
        const ch = String(raw || '').trim();
        if (!/^(chat|presence|system):[A-Za-z0-9_:-]{1,64}$/.test(ch)) continue;
        if (ch.startsWith('system:') && !['admin', 'cs'].includes(conn.session.role)) continue;
        presence.subscribe(conn, ch);
        ok.push(ch);
      }
      conn.send({ type: 'subscribed', channels: ok });
    }

    function handleUnsubscribe(msg) {
      if (!requireAuth()) return;
      const list = Array.isArray(msg.channels) ? msg.channels : (msg.channel ? [msg.channel] : []);
      for (const raw of list.slice(0, 20)) presence.unsubscribe(conn, String(raw || ''));
      conn.send({ type: 'unsubscribed', channels: list.map(String) });
    }

    function handleChat(msg) {
      if (!requireAuth()) return;
      const channel = String(msg.channel || 'chat:global');
      if (!/^chat:[A-Za-z0-9_:-]{1,64}$/.test(channel)) {
        conn.sendError(400, '不支持的聊天频道');
        return;
      }
      const now = Date.now();
      if (conn.session.pid) {
        const until = mutedUntil(conn.session.pid, now);
        if (until) {
          conn.sendError(403, `已被禁言，剩余 ${Math.ceil((until - now) / 1000)} 秒`);
          return;
        }
      }
      const filtered = filterChat(msg.text);
      if (!filtered.ok) {
        const reason = filtered.reason === 'blocked' ? '包含敏感词' : '聊天内容必须是 1..200 字';
        conn.sendError(400, reason);
        return;
      }
      if (now - conn.lastChatAt < 1000) {
        conn.sendError(429, '发言过快');
        return;
      }
      conn.lastChatAt = now;
      const p = conn.session.pid ? accounts.findPlayer(conn.session.pid) : null;
      const text = filtered.text;
      const event = {
        type: 'chat', channel,
        from: {
          uid: conn.session.uid,
          pid: conn.session.pid,
          name: p?.name ?? conn.session.un,
          role: conn.session.role,
        },
        text, at: now,
      };
      recordChat(channel, event);
      presence.broadcast(channel, event);
    }

    ws.on('pong', () => { ws.isAlive = true; conn.alive = true; });
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        conn.sendError(400, '控制帧必须是 JSON text；游戏回包才是 binary');
        return;
      }
      if (data.length > maxMessage) {
        conn.sendError(413, '消息过大');
        return;
      }
      const rl = msgRate.hit(conn.id);
      if (!rl.ok) {
        conn.sendError(429, '消息过于频繁');
        return;
      }
      const msg = parseJson(data);
      if (!msg) {
        conn.sendError(400, 'JSON 格式错误');
        return;
      }
      switch (msg.type) {
        case 'login': handleLogin(msg); break;
        case 'auth': handleTokenAuth(msg); break;
        case 'req': handleRequest(msg); break;
        case 'subscribe': handleSubscribe(msg); break;
        case 'unsubscribe': handleUnsubscribe(msg); break;
        case 'chat': handleChat(msg); break;
        case 'presence':
          if (!requireAuth()) break;
          conn.send({
            type: 'presence',
            online: presence.onlineCount(),
            pids: conn.session.role === 'admin' ? presence.onlinePids() : [],
          });
          break;
        case 'ping': conn.send({ type: 'pong', at: Date.now() }); break;
        case 'logout':
          if (conn.session?.token) sessionTokens.revoke(conn.session.token);
          conn.send({ type: 'bye' });
          try { ws.close(1000, 'logout'); } catch { /* ignore */ }
          break;
        default:
          conn.sendError(400, `未知消息类型: ${String(msg.type)}`);
      }
    });

    ws.on('close', () => {
      const pid = conn.session?.pid;
      presence.remove(conn);
      // 同一 pid 可能还有别的连接（多设备/重连），最后一个断开才广播离线。
      if (pid && !presence.byPid.has(String(pid))) broadcastPresence('offline', pid);
    });
    ws.on('error', () => { /* close 会清理 */ });

    conn.send({
      type: 'hello',
      protocol: 1,
      server: config.publicAddr || '',
      auth: ['login', 'token'],
      now: Date.now(),
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { try { ws.terminate(); } catch { /* ignore */ } continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* ignore */ }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}

export { originAllowed };
