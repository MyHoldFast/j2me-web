// 日志/抓包脱敏：URL、参数 body、请求头都不能出现凭据明文。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  redactUrl, redactParamsText, redactHeaders, hasSensitiveParams,
} from '../src/redact.js';
import { makeCapture } from '../src/capture.js';

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'empire-redact-')); }

test('redactUrl：敏感参数值替换，其它参数/顺序不变', () => {
  const url = '/m/h?r=60&un=alice&pwd=s3cret&key=abc&s=deadbeef&map=1';
  const out = redactUrl(url);
  assert.equal(out, '/m/h?r=60&un=alice&pwd=***&key=***&s=***&map=1');
  assert.equal(out.includes('s3cret'), false);
  assert.equal(out.includes('deadbeef'), false);
  // 没有敏感参数时原样返回
  assert.equal(redactUrl('/m/h?r=13&pid=7'), '/m/h?r=13&pid=7');
});

test('redactParamsText：body 参数串同样脱敏（保留前导 ?）', () => {
  assert.equal(redactParamsText('r=60&un=a&pwd=x'), 'r=60&un=a&pwd=***');
  assert.equal(redactParamsText('?r=60&un=a&pwd=x'), '?r=60&un=a&pwd=***');
  assert.equal(hasSensitiveParams('r=60&un=a&pwd=x'), true);
  assert.equal(hasSensitiveParams('r=13&pid=7'), false);
});

test('redactHeaders：凭据头整条打码，普通头保留', () => {
  const h = redactHeaders({
    authorization: 'Bearer abc', cookie: 'sid=1', 'x-session-token': 't',
    'content-type': 'audio/midi', host: 'example.com',
  });
  assert.equal(h.authorization, '***');
  assert.equal(h.cookie, '***');
  assert.equal(h['x-session-token'], '***');
  assert.equal(h['content-type'], 'audio/midi');
  assert.equal(h.host, 'example.com');
});

test('抓包开启时也不落凭据：URL/body/headers 都脱敏', () => {
  const dir = tmpDir();
  const cap = makeCapture({ captureDir: dir, captureRequests: true });
  cap({
    method: 'GET',
    url: '/m/h?r=60&un=alice&pwd=s3cret&key=key123',
    headers: { authorization: 'Bearer tok', 'user-agent': 'J2ME' },
  }, Buffer.from('r=60&un=alice&pwd=s3cret&key=key123'));
  cap.response('/m/h?r=60&un=alice&pwd=s3cret', 200, Buffer.from([60, 0, 0]));

  const req = fs.readFileSync(path.join(dir, 'requests.jsonl'), 'utf8');
  const res = fs.readFileSync(path.join(dir, 'responses.jsonl'), 'utf8');
  for (const text of [req, res]) {
    assert.equal(text.includes('s3cret'), false, '不能出现密码明文');
    assert.equal(text.includes('key123'), false, '不能出现会话 key');
    assert.equal(text.includes('Bearer tok'), false, '不能出现 Authorization');
  }
  const rec = JSON.parse(req.trim());
  assert.match(rec.url, /pwd=\*\*\*/);
  assert.equal(rec.bodyHex, '', '敏感 body 不保留 hex（否则可还原）');
  assert.match(rec.bodyText, /pwd=\*\*\*/);
  assert.equal(rec.headers.authorization, '***');
  assert.equal(rec.headers['user-agent'], 'J2ME');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('非敏感 body 保留原始 hex（逆向/排障需要）', () => {
  const dir = tmpDir();
  const cap = makeCapture({ captureDir: dir, captureRequests: true });
  const body = Buffer.from([0x00, 0xff, 0x10]);
  cap({ method: 'POST', url: '/m/h?r=13&pid=1', headers: {} }, body);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'requests.jsonl'), 'utf8').trim());
  assert.equal(rec.bodyHex, body.toString('hex'));
  fs.rmSync(dir, { recursive: true, force: true });
});