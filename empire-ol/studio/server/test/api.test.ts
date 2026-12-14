import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures';

// 集成测试：真实 Fastify 应用 + 临时 world.json，覆盖状态、鉴权与并发保护。
let app: Awaited<ReturnType<typeof import('../src/app').buildApp>>;
let dir: string;
let token = 'test-studio-token';

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-api-'));
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'revisions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(makeWorld(), null, 2));

  process.env.EMPIRE_WORLD_FILE = path.join(dir, 'world.json');
  process.env.EMPIRE_BACKUP_DIR = path.join(dir, 'backups');
  process.env.STUDIO_REVISION_DIR = path.join(dir, 'revisions');
  process.env.STUDIO_RESOURCES_DIR = path.join(dir, 'resources');
  process.env.STUDIO_ART_DIR = path.join(dir, 'art');
  process.env.STUDIO_DISABLE_OPS = '1';
  process.env.STUDIO_TOKEN = token;
  process.env.STUDIO_LOG_LEVEL = 'silent';

  const { buildApp } = await import('../src/app');
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('Studio API', () => {
  it('state 返回数据指纹；status 返回真实计数与写权限', async () => {
    const state = await app.inject({ method: 'GET', url: '/studio/api/state' });
    expect(state.statusCode).toBe(200);
    const body = state.json() as { stamp: { etag: string; bytes: number }; state: { maps: unknown[] } };
    expect(body.stamp.etag).toMatch(/^[0-9a-f]{32}$/);
    expect(body.stamp.bytes).toBeGreaterThan(0);
    expect(body.state.maps.length).toBeGreaterThan(0);

    const status = await app.inject({ method: 'GET', url: '/studio/api/status' });
    expect(status.statusCode).toBe(200);
    const s = status.json() as {
      validation: { ok: boolean }; counts: { maps: number; placements: number };
      revisions: { count: number }; auth: { writeRequired: boolean }; data: { stamp: { etag: string } };
    };
    expect(s.validation.ok).toBe(true);
    expect(s.counts.maps).toBeGreaterThan(0);
    expect(s.counts.placements).toBeGreaterThan(0);
    expect(s.revisions.count).toBe(0);
    expect(s.auth.writeRequired).toBe(true);
    expect(s.data.stamp.etag).toBe(body.stamp.etag);
  });

  it('写操作缺少令牌返回 401，带令牌成功', async () => {
    const state = (await app.inject({ method: 'GET', url: '/studio/api/state' })).json() as {
      state: Record<string, unknown>; stamp: { etag: string };
    };
    const denied = await app.inject({
      method: 'POST', url: '/studio/api/save',
      payload: { state: state.state, baseEtag: state.stamp.etag },
    });
    expect(denied.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'POST', url: '/studio/api/save',
      headers: { 'x-studio-token': token },
      payload: { state: state.state, baseEtag: state.stamp.etag },
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { saved: boolean }).saved).toBe(true);
  });

  it('过期 baseEtag 返回 409 且不覆盖文件', async () => {
    const first = (await app.inject({ method: 'GET', url: '/studio/api/state' })).json() as {
      state: { maps: Array<{ name: string }> }; stamp: { etag: string };
    };
    const stale = first.stamp.etag;

    const changed = structuredClone(first.state);
    changed.maps[0].name = '另一个会话';
    const saved = await app.inject({
      method: 'POST', url: '/studio/api/save',
      headers: { 'x-studio-token': token },
      payload: { state: changed, baseEtag: stale },
    });
    expect(saved.statusCode).toBe(200);

    const mine = structuredClone(first.state);
    mine.maps[0].name = '我的修改';
    const conflict = await app.inject({
      method: 'POST', url: '/studio/api/save',
      headers: { 'x-studio-token': token },
      payload: { state: mine, baseEtag: stale },
    });
    expect(conflict.statusCode).toBe(409);
    const body = conflict.json() as { conflict: boolean; current: { etag: string } };
    expect(body.conflict).toBe(true);
    expect(body.current.etag).not.toBe(stale);

    const now = (await app.inject({ method: 'GET', url: '/studio/api/state' })).json() as {
      state: { maps: Array<{ name: string }> };
    };
    expect(now.state.maps[0].name).toBe('另一个会话');
  });

  it('activity 返回 revision 审计流（空时为 []）', async () => {
    const res = await app.inject({ method: 'GET', url: '/studio/api/activity' });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray((res.json() as { activity: unknown[] }).activity)).toBe(true);
  });
});