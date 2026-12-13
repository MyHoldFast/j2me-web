// /companion 静态页（求婚/公会科技/宠物融合的 Web 入口）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/index.js';
import { loadConfig } from '../src/config.js';

test('/companion 返回 HTML，包含求婚/公会科技/宠物融合入口', async () => {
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
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    const html = await res.text();
    for (const word of ['求婚', '公会科技', '宠物融合', '/api/marriages/propose']) {
      assert.ok(html.includes(word), `页面应包含 ${word}`);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});