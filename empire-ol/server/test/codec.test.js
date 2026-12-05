import test from 'node:test';
import assert from 'node:assert/strict';
import { parseParams, describeRequest } from '../src/codec.js';
import { loadConfig } from '../src/config.js';

test('parseParams 解析 POST body', () => {
  const p = parseParams(Buffer.from('cmd=login&un=tester&pwd=123&ver=1.0.12'));
  assert.equal(p.cmd, 'login');
  assert.equal(p.un, 'tester');
  assert.equal(p.ver, '1.0.12');
});

test('parseParams 处理 URL 编码', () => {
  const p = parseParams('name=%E6%B5%8B%E8%AF%95&x=1');
  assert.equal(p.name, '测试');
  assert.equal(p.x, '1');
});

test('describeRequest 拆分公共字段', () => {
  const d = describeRequest(parseParams('cmd=login&un=a&ver=1.0.12&sessionID=xyz'));
  assert.deepEqual(d.business, { cmd: 'login', un: 'a' });
  assert.equal(d.common.ver, '1.0.12');
  assert.equal(d.common.sessionID, 'xyz');
});

test('config 从环境变量读取', () => {
  const c = loadConfig({ EMPIRE_SERVER_PORT: '9999', EMPIRE_BIND_HOST: '0.0.0.0', EMPIRE_UNKNOWN_POLICY: 'echo' });
  assert.equal(c.port, 9999);
  assert.equal(c.host, '0.0.0.0');
  assert.equal(c.unknownPolicy, 'echo');
  assert.equal(c.publicHost, '0.0.0.0');
});

test('config 默认值（生僻端口 18790，避开 8090 等常见占用）', () => {
  const c = loadConfig({});
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.port, 18790);
  assert.equal(c.publicAddr, '127.0.0.1:18790');
  assert.equal(c.unknownPolicy, 'empty');
});

test('config 端口/地址全走环境变量', () => {
  const c = loadConfig({ EMPIRE_SERVER_PORT: '23456', EMPIRE_SERVER_HOST: '10.0.0.5' });
  assert.equal(c.port, 23456);
  assert.equal(c.publicAddr, '10.0.0.5:23456');
});

test('parseParams 处理 GET 的 url.search（前导 ?）', () => {
  const p = parseParams('?r=59&v=55663&lan=0&scc=&hs=N73');
  assert.equal(p.r, '59');            // 不能变成 '?r'
  assert.equal(p['?r'], undefined);
  assert.equal(p.v, '55663');
  assert.equal(p.hs, 'N73');
  assert.equal(p.scc, '');
});
