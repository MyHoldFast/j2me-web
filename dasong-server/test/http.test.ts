import {describe, expect, it, afterEach} from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDb} from '../src/storage/db.js';
import {Repo} from '../src/storage/repository.js';
import {createServer} from '../src/protocol/http.js';

const resources: Array<{server: http.Server; db: any; dir: string}> = [];

afterEach(() => {
  for (const resource of resources.splice(0)) {
    resource.server.close();
    resource.db.close();
    fs.rmSync(resource.dir, {recursive: true, force: true});
  }
});

function runningServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dasong-http-'));
  const db = openDb(path.join(dir, 'game.sqlite'));
  const server = createServer(new Repo(db), 'test');
  resources.push({server, db, dir});
  return new Promise<http.Server>((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function request(server: http.Server, command: string, payload: Record<string, unknown>, token?: string, headers: Record<string, string> = {}) {
  const address = server.address() as {port: number};
  return new Promise<{status: number; body: any}>((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: address.port, path: '/v1/command', method: 'POST',
      headers: {'content-type': 'application/json', ...(token ? {authorization: `Bearer ${token}`} : {}), ...headers},
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => resolve({status: res.statusCode ?? 0, body: JSON.parse(body)}));
    });
    req.on('error', reject);
    req.end(JSON.stringify({command, payload}));
  });
}

describe('local HTTP revival flow', () => {
  it('completes registration, character, movement, combat and save', async () => {
    const server = await runningServer();
    expect((await request(server, 'register', {name: 'local-user', password: 'local-pass'})).status).toBe(200);
    const login = await request(server, 'login', {name: 'local-user', password: 'local-pass'});
    const token = login.body.data.token;
    const created = await request(server, 'characters.create', {name: 'hero'}, token, {'idempotency-key': 'create-1'});
    expect(created.status).toBe(200);
    const id = created.body.data.id;
    expect((await request(server, 'characters.select', {id}, token)).status).toBe(200);
    expect((await request(server, 'world.move', {dx: 1, dy: 0}, token)).body.data.x).toBe(3);
    expect((await request(server, 'npc.talk', {id: 'guide'}, token)).body.data.npcId).toBe('guide');
    expect((await request(server, 'combat.start', {}, token)).status).toBe(200);
    expect((await request(server, 'combat.turn', {}, token, {'idempotency-key': 'turn-1'})).body.data.enemyHp).toBe(20);
    expect((await request(server, 'save', {}, token)).body.data.saved).toBe(true);
    expect((await request(server, 'load', {}, token)).body.data.x).toBe(3);
  });

  it('rejects commands without a selected character', async () => {
    const server = await runningServer();
    await request(server, 'register', {name: 'local-user', password: 'local-pass'});
    const login = await request(server, 'login', {name: 'local-user', password: 'local-pass'});
    const result = await request(server, 'world.move', {dx: 1, dy: 0}, login.body.data.token);
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('CONFLICT');
  });
});
