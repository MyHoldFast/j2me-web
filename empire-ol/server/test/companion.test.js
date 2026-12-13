// 玩家功能必须在 J2ME 客户端内；/companion 只是历史临时入口，已移除。
// Web 只保留创作台 / 运营 API（/api/*），不再给玩家一个“网页版游戏功能”。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/index.js';
import { loadConfig } from '../src/config.js';

test('/companion 不再作为玩家入口，游戏服务本身仍正常', async () => {
  const server = createServer({
    ...loadConfig({}),
    host: '127.0.0.1',
    port: 0,
    publicAddr: '127.0.0.1:0',
    captureRequests: false,
    logLevel: 'silent',
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/companion`);
    // 游戏路由对未知路径会回一个空协议包（audio/midi），但不能是玩家 HTML 页。
    assert.doesNotMatch(res.headers.get('content-type') || '', /text\/html/);
    const body = await res.text();
    assert.ok(!body.includes('求婚') && !body.includes('公会科技'), '不再提供 Web 玩家入口');
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200, '游戏服务本身仍正常');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});