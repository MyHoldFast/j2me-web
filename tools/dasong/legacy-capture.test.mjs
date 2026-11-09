import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createCaptureServer} from './legacy-capture.mjs';

test('captures request metadata and an optional body digest without external networking', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dasong-capture-'));
  const server = createCaptureServer({host: '127.0.0.1', port: 0, outputDir: dir, recordBody: true});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: address.port, path: '/wp/login', method: 'POST'}, res => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('error', reject);
    req.end(Buffer.from([0, 0, 0x72, 0x3e, 0x77, 0x61, 0x6c, 0x6b, 0, 0]));
  });
  await new Promise(resolve => server.close(resolve));
  const lines = (await fs.readFile(path.join(dir, 'requests.jsonl'), 'utf8')).trim().split('\n');
  const record = JSON.parse(lines[0]);
  assert.equal(record.method, 'POST');
  assert.equal(record.path, '/wp/login');
  assert.equal(record.length, 10);
  assert.equal(record.bodyBase64, 'AAByPndhbGsAAA==');
  await fs.rm(dir, {recursive: true, force: true});
});
