#!/usr/bin/env node
// 上线硬化自检：用「生产默认值」起一个真实进程，验证安全开关确实生效。
//
//   node tools/verify-hardening.mjs
//
// 覆盖：
//   1. /debug/state 默认 404；
//   2. 抓包默认关闭（不生成 requests.jsonl）；
//   3. 控制台日志不会出现 r=60 的 pwd 明文；
//   4. 生产默认 CORS 同源（不带 ACAO）；
//   5. WS 生产默认拒绝跨站 Origin；
//   6. 开启 EMPIRE_DEBUG_STATE=1 后：无 token 403、管理员 token 200。
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '..', 'server');
const PORT = Number(process.env.EMPIRE_HARDENING_PORT || 18794);
const HOST = '127.0.0.1';
const DATA_DIR = mkdtempSync(path.join(tmpdir(), 'empire-hardening-'));
const CAPTURE_DIR = path.join(DATA_DIR, 'captures');

let failures = 0;
function ok(cond, msg, extra = '') {
  if (cond) console.log(`ok  : ${msg}`);
  else { failures += 1; console.error(`FAIL: ${msg}${extra ? ` (${extra})` : ''}`); }
}

function req(pathname, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const b = body == null ? null : Buffer.from(body);
    const r = http.request({
      host: HOST, port: PORT, path: pathname, method,
      headers: { ...(b ? { 'Content-Length': b.length } : {}), ...headers },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    if (b) r.write(b);
    r.end();
  });
}

function startServer(extraEnv = {}) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      EMPIRE_SERVER_PORT: String(PORT),
      EMPIRE_DATA_DIR: DATA_DIR,
      EMPIRE_CAPTURE_DIR: CAPTURE_DIR,
      EMPIRE_WORLD_SOURCE: 'content',
      // 不碰本机 PG；强制 JSON 后端，验证失败也不污染生产库。
      EMPIRE_PG_URL: 'postgres://empire:empire@127.0.0.1:1/empire',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', d => log.push(String(d)));
  child.stderr.on('data', d => log.push(String(d)));
  return { child, log };
}

async function waitReady(child, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child.exitCode != null) throw new Error(`server exited early: ${child.exitCode}`);
    try {
      const res = await fetch(`http://${HOST}:${PORT}/healthz`);
      if (res.ok) return;
    } catch { /* not up */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('server did not become ready');
}

async function stopServer(s) {
  s.child.kill('SIGTERM');
  await new Promise(resolve => {
    if (s.child.exitCode != null) return resolve();
    s.child.once('exit', resolve);
    setTimeout(() => { try { s.child.kill('SIGKILL'); } catch {} resolve(); }, 5000);
  });
}

/** 原始 WS 握手，返回首行状态码（避免引入 ws 依赖）。 */
function wsHandshake(origin) {
  return new Promise(resolve => {
    const socket = net.connect(PORT, HOST, () => {
      socket.write([
        'GET /ws HTTP/1.1',
        `Host: ${HOST}:${PORT}`,
        `Origin: ${origin}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13',
        '', '',
      ].join('\r\n'));
    });
    let buf = '';
    const done = () => {
      const m = buf.match(/^HTTP\/1\.1 (\d{3})/);
      socket.destroy();
      resolve(m ? Number(m[1]) : 0);
    };
    socket.on('data', d => { buf += String(d); if (buf.includes('\r\n')) done(); });
    socket.on('error', () => { socket.destroy(); resolve(0); });
    socket.setTimeout(3000, () => { socket.destroy(); resolve(0); });
  });
}

async function main() {
  console.log(`== verify-hardening port=${PORT} data=${DATA_DIR} ==`);
  let s = startServer();
  await waitReady(s.child);

  // 1) debug 默认关闭
  const dbg = await req('/debug/state');
  ok(dbg.status === 404, '/debug/state 默认 404', String(dbg.status));

  // 2) 抓包默认关闭
  const un = `hard-${Date.now().toString(36)}`;
  const PWD = 'PlainSecret-123';
  const login = await req(`/m/h?r=60&un=${un}&pwd=${encodeURIComponent(PWD)}&v=1`);
  ok(login.status === 200 && login.body[0] === 60, 'r60 登录成功', String(login.status));
  ok(existsSync(path.join(CAPTURE_DIR, 'requests.jsonl')) === false, '抓包默认关闭（无 requests.jsonl）');

  // 3) 日志脱敏
  const text = s.log.join('');
  ok(text.includes(PWD) === false, '控制台日志不含 pwd 明文');
  ok(/pwd=\*\*\*/.test(text), '控制台日志中 pwd 已打码', text.match(/r=60[^\n]*/)?.[0] || '');

  // 4) 生产 CORS 默认同源
  const cors = await req('/healthz', { headers: { Origin: 'https://evil.test' } });
  ok(cors.status === 200, '/healthz 正常');
  ok(!('access-control-allow-origin' in cors.headers), '生产默认不回 ACAO',
    JSON.stringify(cors.headers['access-control-allow-origin'] || ''));

  // 5) WS 生产默认拒绝跨站 Origin
  const wsCode = await wsHandshake('https://evil.test');
  ok(wsCode === 403, 'WS 跨站 Origin 被拒', String(wsCode));

  await stopServer(s);

  // 6) 开启 debug 后：无 token 403、admin 200
  s = startServer({ EMPIRE_DEBUG_STATE: '1', EMPIRE_ADMIN_USERS: `admin-${un}` });
  await waitReady(s.child);

  const anon = await req('/debug/state');
  ok(anon.status === 403, 'debug 开启后无 token 仍 403', String(anon.status));

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ un: `admin-${un}`, pwd: 'AdminPass-123' }),
  });
  ok(adminLogin.status === 200, '管理员 /api/auth/login 成功', String(adminLogin.status));
  const adminBody = JSON.parse(adminLogin.body.toString('utf8'));
  ok(adminBody.role === 'admin', '管理员角色正确', String(adminBody.role));

  const withToken = await req('/debug/state', { headers: { Authorization: `Bearer ${adminBody.token}` } });
  ok(withToken.status === 200, '管理员 token 可读 /debug/state', String(withToken.status));
  const parsed = JSON.parse(withToken.body.toString('utf8'));
  ok('battles' in parsed && 'sessions' in parsed, 'debug 载荷结构正确');

  const user = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ un: `user-${un}`, pwd: 'UserPass-123' }),
  });
  const userBody = JSON.parse(user.body.toString('utf8'));
  const asUser = await req('/debug/state', { headers: { Authorization: `Bearer ${userBody.token}` } });
  ok(asUser.status === 403, '普通玩家 token 不能读 debug', String(asUser.status));

  await stopServer(s);

  if (failures) {
    console.error(`\n${failures} 项失败`);
    process.exit(1);
  }
  console.log('\n全部通过');
}

main().catch(e => { console.error(e); process.exit(1); });