import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { encodeRgbaPng } from '../src/art/png.js';
import { registerSlicedProp } from '../src/resources.js';
import { config } from '../src/config.js';
import { registerRoutes } from '../src/routes.js';
import { WorldStore } from '../src/store.js';

// 资源库依赖 manifest 分页与文件白名单；这里锁住“只看 manifest、不扫盘”的契约。
let app: FastifyInstance;
let packId = '';

beforeAll(async () => {
  app = Fastify();
  await registerRoutes(app, new WorldStore(config.worldFile, config.backupDir));
  const packs = (await app.inject({ method: 'GET', url: '/studio/api/resources' })).json().packs as Array<{ id: string; count: number }>;
  packId = packs[0]?.id ?? '';
});

afterAll(async () => { await app.close(); });

describe('studio resources', () => {
  it('分页列出 manifest 条目，并按 category 过滤', async () => {
    expect(packId).toBeTruthy();
    const res = await app.inject({
      method: 'GET',
      url: `/studio/api/resources/${encodeURIComponent(packId)}/entries?category=sprite&limit=3`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBeGreaterThan(0);
    expect(body.entries).toHaveLength(3);
    expect(body.entries.every((e: { category: string }) => e.category === 'sprite')).toBe(true);
    expect(body.entries[0].width).toBeGreaterThan(0);
    expect(body.entries[0].height).toBeGreaterThan(0);
  });

  it('只服务 manifest 内的文件，带正确 content-type', async () => {
    const body = (await app.inject({
      method: 'GET',
      url: `/studio/api/resources/${encodeURIComponent(packId)}/entries?category=sprite&limit=1`,
    })).json();
    const file = body.entries[0].file as string;
    const res = await app.inject({
      method: 'GET',
      url: `/studio/api/resources/${encodeURIComponent(packId)}/file/${encodeURIComponent(file)}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.rawPayload.length).toBeGreaterThan(0);
  });

  it('拒绝 manifest 之外的文件名（路径穿越 / 未知文件）', async () => {
    for (const bad of ['../../server/.data/world.json', 'not-in-manifest.png']) {
      const res = await app.inject({
        method: 'GET',
        url: `/studio/api/resources/${encodeURIComponent(packId)}/file/${encodeURIComponent(bad)}`,
      });
      expect(res.statusCode).toBe(404);
    }
  });
});

describe('slice registration', () => {
  it('把裁好的 PNG 写盘并登记成装饰，尺寸从 PNG 头读取', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-slice-'));
    const propsFile = path.join(dir, 'props.json');
    try {
      const png = encodeRgbaPng(2, 3, new Uint8Array(2 * 3 * 4).fill(128));
      const r = registerSlicedProp(png, 'demo.png', 'demo slice', { assetsDir: dir, propsFile });
      expect(r.id).toBeGreaterThan(9007);
      expect(r.entry).toMatchObject({ w: 2, h: 3, desc: 'demo slice', files: [r.file] });
      expect(fs.existsSync(path.join(dir, r.file))).toBe(true);
      const props = JSON.parse(fs.readFileSync(propsFile, 'utf8')) as Array<{ id: number; w: number; h: number }>;
      expect(props[0]).toMatchObject({ id: r.id, w: 2, h: 3 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('拒绝非 PNG', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-slice-'));
    try {
      expect(() => registerSlicedProp(Buffer.from('not a png'), 'bad.png', 'bad', { assetsDir: dir, propsFile: path.join(dir, 'props.json') }))
        .toThrow(/PNG/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
