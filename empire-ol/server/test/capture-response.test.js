// 响应抓包（12-13）：重放等价验证需要「请求 + 当时的属性响应」配对。
// 背景：现有 /tmp/empire-capture 只有 requests.jsonl，r=33 的 p/hp/ehp 里没有攻防数值，
// 无法反推客户端当时的属性输入 —— 所以必须把响应也落盘。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCapture } from '../src/capture.js';

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'empire-cap-')); }

test('capture.response 落盘 responses.jsonl，字节可原样还原', () => {
  const dir = tmpDir();
  const cap = makeCapture({ captureDir: dir, captureRequests: true });
  const payload = Buffer.from([0x0d, 0x00, 0x01, 0xff, 0x7f]);
  cap({ method: 'GET', url: '/m/h?r=13&pid=1', headers: {} }, Buffer.from(''));
  cap.response('/m/h?r=13&pid=1', 200, payload);

  const res = JSON.parse(fs.readFileSync(path.join(dir, 'responses.jsonl'), 'utf8').trim());
  assert.equal(res.url, '/m/h?r=13&pid=1');
  assert.equal(res.status, 200);
  assert.equal(res.bodyLength, payload.length);
  assert.equal(Buffer.from(res.bodyHex, 'hex').equals(payload), true, '响应字节必须一致');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('开关关闭时不写任何文件', () => {
  const dir = tmpDir();
  const cap = makeCapture({ captureDir: dir, captureRequests: false });
  cap({ method: 'GET', url: '/m/h?r=1', headers: {} }, Buffer.from('x'));
  cap.response('/m/h?r=1', 200, Buffer.from([1]));
  assert.equal(fs.existsSync(path.join(dir, 'requests.jsonl')), false);
  assert.equal(fs.existsSync(path.join(dir, 'responses.jsonl')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
