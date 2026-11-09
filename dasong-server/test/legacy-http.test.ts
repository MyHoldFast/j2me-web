import {afterEach, describe, expect, it} from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {openDb} from '../src/storage/db.js';
import {Repo} from '../src/storage/repository.js';
import {createServer} from '../src/protocol/http.js';
import {LegacyGateway} from '../src/protocol/legacy-gateway.js';
import {encodeLegacyHttpBatch} from '../src/protocol/legacy-codec.js';

const resources: Array<{server: http.Server; db: any; dir: string}> = [];

afterEach(() => {
  for (const resource of resources.splice(0)) {
    resource.server.close();
    resource.db.close();
    fs.rmSync(resource.dir, {recursive: true, force: true});
  }
});

function request(server: http.Server, body: Buffer) {
  const address = server.address() as {port: number};
  return new Promise<{status: number; headers: http.IncomingHttpHeaders; body: Buffer}>((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: address.port, path: '/legacy/wp/login', method: 'POST'}, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(Buffer.from(chunk)));
      res.on('end', () => resolve({status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks)}));
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('legacy HTTP replay gateway', () => {
  it('returns a deterministic miss without inventing a response', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dasong-legacy-http-'));
    const db = openDb(path.join(dir, 'game.sqlite'));
    const server = createServer(new Repo(db), 'test');
    resources.push({server, db, dir});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const body = Buffer.from([0, 0, 0x72, 0x3e, 0x6c, 0x6f, 0x67, 0x69, 0x6e, 0x0a]);
    const result = await request(server, body);
    expect(result.status).toBe(204);
    expect(result.headers['x-legacy-replay']).toBe('miss');
    expect(result.headers['x-legacy-request-sha256']).toBe(crypto.createHash('sha256').update(body).digest('hex'));
    expect(result.body).toEqual(Buffer.alloc(0));
  });

  it('replays an exact authorized response by request digest', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dasong-legacy-replay-'));
    const db = openDb(path.join(dir, 'game.sqlite'));
    const body = Buffer.from([0, 0, 1, 2, 3]);
    const digest = crypto.createHash('sha256').update(body).digest('hex');
    const replayFile = path.join(dir, 'replays.jsonl');
    const response = Buffer.from([0xff, 0xfe]);
    fs.writeFileSync(replayFile, JSON.stringify({requestSha256: digest, responseBase64: response.toString('base64')}) + '\n');
    const server = createServer(new Repo(db), 'test', new LegacyGateway(replayFile));
    resources.push({server, db, dir});
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const result = await request(server, body);
    expect(result.status).toBe(200);
    expect(result.headers['x-legacy-replay']).toBe('hit');
    expect(result.body).toEqual(response);
  });

  it('inspects an encoded bootstrap without exposing credentials', () => {
    const gateway = new LegacyGateway();
    const encoded = encodeLegacyHttpBatch(['alice\x1fsecret\x1eds', '1.11.0.N73\x1dUA\x1d1', '#maps 60', '#chs']);
    expect(gateway.inspect(encoded.payload)).toEqual({parse: 'ok', lineCount: 4, kinds: ['unknown', 'unknown', 'unknown', 'unknown']});
  });
});
