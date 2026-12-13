// 新 Web 客户端 / GM / 客服用的 HTTP JSON API（与 J2ME 的 /m/h 协议并存）。
//
// 目的：把「账号登录 → token」从 J2ME 的 IP 绑定里独立出来，
// 让 WebSocket / 新 Web 前端 / 管理后台有正常的凭据体系。
import { sessionTokens } from './sessionTokens.js';
import { presence } from './presence.js';
import { handleLiveOpsApi } from './liveopsApi.js';
import { world } from './world.js';
import { RateLimiter } from './rateLimit.js';
import { clientIp } from './net.js';

const MAX_JSON_BODY = 64 * 1024;
let authLimiter = null;
let authLimiterMax = 0;

function loginLimiter(config = {}) {
  const max = Number(config.authRatePerMin) > 0 ? Number(config.authRatePerMin) : 10;
  if (!authLimiter || authLimiterMax !== max) {
    authLimiter = new RateLimiter({ windowMs: 60_000, max });
    authLimiterMax = max;
  }
  return authLimiter;
}

function corsHeaders(req, config = {}) {
  // 显式 '*' 才放通所有来源；空配置 = 只允许同源（不发 ACAO）。
  // 配置了白名单时，只有请求 Origin 命中才回该 Origin，不再「回退到第一个」。
  const allowed = config.corsOrigin == null ? '*' : String(config.corsOrigin);
  const origin = req.headers?.origin || '';
  let value = '';
  if (allowed === '*') value = '*';
  else if (origin) {
    const list = allowed.split(',').map(s => s.trim()).filter(Boolean);
    if (list.includes(origin)) value = origin;
  }
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Session-Token',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
  if (value) headers['Access-Control-Allow-Origin'] = value;
  return headers;
}

function json(req, res, config, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    ...corsHeaders(req, config),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, max = MAX_JSON_BODY) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > max) {
      reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
      return;
    }
    const chunks = [];
    let total = 0;
    req.on('data', c => {
      total += c.length;
      if (total > max) {
        reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    const v = JSON.parse(buf.toString('utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw Object.assign(new Error('invalid json'), { code: 'BAD_JSON' });
  }
}

function tokenOf(req) {
  const auth = String(req.headers?.authorization || '');
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return String(req.headers?.['x-session-token'] || '').trim();
}

function publicPlayer(p) {
  return {
    id: Number(p.id),
    name: p.name,
    level: Number(p.level ?? 1),
    hp: Number(p.hp ?? 0),
    mp: Number(p.mp ?? 0),
    map: Number(p.map ?? 1),
    gold: Number(p.gold ?? 0),
    exp: Number(p.exp ?? 0),
  };
}

function requireAdmin(req, res, config) {
  const rec = sessionTokens.verify(tokenOf(req));
  if (!rec || rec.role !== 'admin') {
    json(req, res, config, 403, { ok: false, error: '需要管理员权限' });
    return null;
  }
  return rec;
}

/**
 * 处理 /api/*、/healthz、/readyz。
 * @returns {boolean} true 表示已接管响应
 */
export function handleHttpApi(req, res, pathname, config = {}, deps = {}) {
  const accounts = deps.accounts;
  if (!pathname.startsWith('/api/') && pathname !== '/healthz' && pathname !== '/readyz') {
    return false;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req, config));
    res.end();
    return true;
  }

  if (pathname === '/healthz' || pathname === '/readyz') {
    json(req, res, config, 200, {
      ok: true,
      service: 'emberwild-server',
      uptimeSec: Math.floor(process.uptime()),
      now: Date.now(),
      players: accounts?.stats?.().players ?? null,
      tokens: sessionTokens.stats(),
      presence: presence.stats(),
      content: world.contentStats(),
    });
    return true;
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const ip = clientIp(req, config);
    const rl = loginLimiter(config).hit(`auth:${ip}`);
    if (!rl.ok) {
      json(req, res, config, 429, { ok: false, error: '登录过于频繁，请稍后再试', retryAfterMs: rl.retryAfterMs });
      return true;
    }
    readJson(req).then(body => {
      const un = String(body.un ?? body.username ?? '').trim();
      const pwd = String(body.pwd ?? body.password ?? '');
      if (!un || !pwd) {
        json(req, res, config, 400, { ok: false, error: '账号和密码不能为空' });
        return;
      }
      const acc = accounts.findOrCreate(un, pwd);
      if (!acc.ok) {
        json(req, res, config, 401, { ok: false, error: acc.error || '登录失败', code: acc.code ?? -1 });
        return;
      }
      const token = sessionTokens.issue({
        uid: acc.uid, un, role: acc.role,
        ttlMs: config.tokenTtlMs,
      });
      const players = accounts.playersOf(acc.uid).map(publicPlayer);
      json(req, res, config, 200, {
        ok: true, token: token.token, expiresAt: token.expiresAt,
        uid: String(acc.uid), un, role: token.role, players,
      });
    }).catch(e => {
      json(req, res, config, e.code === 'TOO_LARGE' ? 413 : 400, { ok: false, error: e.code === 'TOO_LARGE' ? '请求体过大' : '请求格式错误' });
    });
    return true;
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = tokenOf(req);
    if (token) sessionTokens.revoke(token);
    json(req, res, config, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/me' && req.method === 'GET') {
    const rec = sessionTokens.verify(tokenOf(req));
    if (!rec) {
      json(req, res, config, 401, { ok: false, error: '未登录或 token 已失效' });
      return true;
    }
    const players = accounts.playersOf(rec.uid).map(publicPlayer);
    json(req, res, config, 200, {
      ok: true, uid: rec.uid, un: rec.un, role: rec.role,
      pid: rec.pid, expiresAt: rec.expiresAt, players,
    });
    return true;
  }

  if (pathname === '/api/presence' && req.method === 'GET') {
    const rec = sessionTokens.verify(tokenOf(req));
    if (!rec) {
      json(req, res, config, 401, { ok: false, error: '未登录或 token 已失效' });
      return true;
    }
    json(req, res, config, 200, {
      ok: true,
      online: presence.onlineCount(),
      pids: rec.role === 'admin' ? presence.onlinePids() : [],
    });
    return true;
  }

  if (pathname === '/api/admin/players' && req.method === 'GET') {
    if (!requireAdmin(req, res, config)) return true;
    const url = new URL(req.url, 'http://localhost');
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '50', 10) || 50));
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const online = new Set(presence.onlinePids());
    let all = accounts.state.players || [];
    if (q) all = all.filter(p => String(p.id).includes(q) || String(p.name || '').toLowerCase().includes(q));
    const total = all.length;
    const rows = all.slice((page - 1) * pageSize, page * pageSize).map(p => ({
      ...publicPlayer(p),
      online: online.has(String(p.id)),
    }));
    json(req, res, config, 200, { ok: true, total, page, pageSize, rows });
    return true;
  }

  if (pathname === '/api/admin/broadcast' && req.method === 'POST') {
    if (!requireAdmin(req, res, config)) return true;
    readJson(req).then(body => {
      const channel = String(body.channel || 'system:global');
      const text = String(body.text || '').slice(0, 500);
      if (!text) {
        json(req, res, config, 400, { ok: false, error: 'text 不能为空' });
        return;
      }
      const sent = presence.broadcast(channel, {
        type: 'notice', channel, text, at: Date.now(),
      });
      json(req, res, config, 200, { ok: true, sent });
    }).catch(() => json(req, res, config, 400, { ok: false, error: '请求格式错误' }));
    return true;
  }

  // 运营/社交/经济/GM 的 JSON API（见 liveopsApi.js）。
  if (handleLiveOpsApi(req, res, pathname, config, {
    accounts, json, readJson, tokenOf, sessionTokens, presence,
  })) return true;

  json(req, res, config, 404, { ok: false, error: 'not found' });
  return true;
}

export { tokenOf as sessionTokenOf, corsHeaders };
