// 安全默认值 + CORS/WS 同源策略 + /debug/state 保护。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { originAllowed } from '../src/wsGateway.js';
import { corsHeaders, sessionTokenOf } from '../src/httpApi.js';
import { sessionTokens } from '../src/sessionTokens.js';
import { createServer } from '../src/index.js';

test('安全默认：抓包关闭、debug 关闭；生产 CORS/WS 默认同源', () => {
  const dev = loadConfig({});
  assert.equal(dev.captureRequests, false, '抓包默认必须关闭');
  assert.equal(dev.debugState, false, '/debug/state 默认关闭');
  assert.equal(dev.wsOrigin, '*', '开发默认放宽');
  assert.equal(dev.corsOrigin, '*');

  const prod = loadConfig({ NODE_ENV: 'production' });
  assert.equal(prod.isProd, true);
  assert.equal(prod.captureRequests, false);
  assert.equal(prod.debugState, false);
  assert.equal(prod.wsOrigin, '', '生产默认只允许同源');
  assert.equal(prod.corsOrigin, '');

  // 显式配置优先于环境默认
  const explicit = loadConfig({
    NODE_ENV: 'production', EMPIRE_WS_ORIGIN: 'https://play.example.com',
    EMPIRE_CORS_ORIGIN: 'https://play.example.com', EMPIRE_CAPTURE_REQUESTS: '1',
    EMPIRE_DEBUG_STATE: '1',
  });
  assert.equal(explicit.wsOrigin, 'https://play.example.com');
  assert.equal(explicit.corsOrigin, 'https://play.example.com');
  assert.equal(explicit.captureRequests, true);
  assert.equal(explicit.debugState, true);
});

test('originAllowed：* / 同源 / 白名单 / 非浏览器', () => {
  assert.equal(originAllowed('https://evil.test', { wsOrigin: '*' }), true);
  assert.equal(originAllowed('https://play.test', { wsOrigin: '' }, 'play.test'), true);
  assert.equal(originAllowed('https://evil.test', { wsOrigin: '' }, 'play.test'), false);
  assert.equal(originAllowed(undefined, { wsOrigin: '' }, 'play.test'), true, '无 Origin 的 CLI 放行');
  assert.equal(originAllowed('https://a.test', { wsOrigin: 'https://a.test,https://b.test' }, 'x'), true);
  assert.equal(originAllowed('https://c.test', { wsOrigin: 'https://a.test' }, 'x'), false);
  assert.equal(originAllowed(undefined, { wsOrigin: 'https://a.test' }, 'x'), false, '显式白名单要求 Origin');
});

test('corsHeaders：空配置不发 ACAO；白名单只回命中来源', () => {
  const none = corsHeaders({ headers: { origin: 'https://evil.test' } }, { corsOrigin: '' });
  assert.equal('Access-Control-Allow-Origin' in none, false);

  const any = corsHeaders({ headers: { origin: 'https://evil.test' } }, { corsOrigin: '*' });
  assert.equal(any['Access-Control-Allow-Origin'], '*');

  const allow = corsHeaders(
    { headers: { origin: 'https://play.test' } },
    { corsOrigin: 'https://play.test,https://admin.test' },
  );
  assert.equal(allow['Access-Control-Allow-Origin'], 'https://play.test');

  const deny = corsHeaders(
    { headers: { origin: 'https://evil.test' } },
    { corsOrigin: 'https://play.test' },
  );
  assert.equal('Access-Control-Allow-Origin' in deny, false, '未命中不回退到第一个白名单');
});

async function withServer(config, fn) {
  const server = createServer({
    ...loadConfig({}),
    host: '127.0.0.1',
    port: 0,
    publicAddr: '127.0.0.1:0',
    captureRequests: false,
    logLevel: 'silent',
    ...config,
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('/debug/state：默认 404；开启后无 admin token 403，有 token 200', async () => {
  await withServer({ debugState: false }, async (base) => {
    const res = await fetch(`${base}/debug/state`);
    assert.equal(res.status, 404);
  });

  await withServer({ debugState: true }, async (base) => {
    const denied = await fetch(`${base}/debug/state`);
    assert.equal(denied.status, 403);

    const userTok = sessionTokens.issue({ uid: 'u-debug', role: 'player' });
    const asUser = await fetch(`${base}/debug/state`, {
      headers: { Authorization: `Bearer ${userTok.token}` },
    });
    assert.equal(asUser.status, 403, '普通玩家 token 不够');

    const adminTok = sessionTokens.issue({ uid: 'u-admin', role: 'admin' });
    const ok = await fetch(`${base}/debug/state`, {
      headers: { Authorization: `Bearer ${adminTok.token}` },
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.ok('battles' in body && 'sessions' in body);
    assert.equal('Access-Control-Allow-Origin' in Object.fromEntries(ok.headers), false);
  });
});

test('sessionTokenOf 读取 Bearer 与 X-Session-Token', () => {
  assert.equal(sessionTokenOf({ headers: { authorization: 'Bearer  a b ' } }), 'a b');
  assert.equal(sessionTokenOf({ headers: { 'x-session-token': ' t1 ' } }), 't1');
  assert.equal(sessionTokenOf({ headers: {} }), '');
});