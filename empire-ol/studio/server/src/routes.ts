import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  MODEL_IDS, PROP_CATALOG, TILE_CATALOG, TILE_PX, validateWorld,
} from '@empire/studio-shared';
import type {
  AssetListing, FramesManifest, StudioMeta, ValidationResult, WorldV2,
} from '@empire/studio-shared';
import { config } from './config.js';
import { publicBranding } from './branding.js';
import { WorldConflictError, type WorldStore } from './store.js';
import { previewR13, previewR90 } from './preview.js';
import { restartGameServer, runGameTests } from './ops.js';
import { fetchWorldMaps, buildCatalogPatch, mergeCatalogPatch, reverseMap } from './pgImport.js';
import {
  deletePack, importApkBuffer, importApkPath, listPacks, readCustomProps, readPack, registerSlicedProp, reuseProp, reuseTileResource,
} from './resources.js';

type Body = { state?: unknown; name?: string; baseEtag?: string };

function framesManifest(): FramesManifest {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(config.framesDir, 'manifest.json'), 'utf8')) as {
      apk?: string;
      containers?: Record<string, Array<{ name: string; png: string }>>;
      audio?: string[];
    };
    return {
      apk: raw.apk ?? null,
      containers: Object.entries(raw.containers ?? {}).map(([id, list]) => ({
        id,
        count: list.length,
        frames: list.map(f => ({
          name: f.name,
          url: '/studio/assets/frames/' + f.png.replace(/^apk\/frames\//, '').split('/').map(encodeURIComponent).join('/'),
        })),
      })),
      audio: (raw.audio ?? []).map(name => ({
        name,
        url: '/studio/assets/frames/audio/' + encodeURIComponent(name),
      })),
    };
  } catch {
    return { apk: null, containers: [], audio: [] };
  }
}

function listAssets(dir: string): Array<{ name: string; bytes: number; url: string }> {
  const out: Array<{ name: string; bytes: number; url: string }> = [];
  const walk = (sub: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(dir, sub), { withFileTypes: true }); }
    catch { return; }
    for (const e of entries) {
      const rel = path.join(sub, e.name);
      if (e.isDirectory()) { walk(rel); continue; }
      if (!/\.(png|jpe?g|gif)$/i.test(e.name)) continue;
      try {
        out.push({
          name: rel,
          bytes: fs.statSync(path.join(dir, rel)).size,
          url: '/studio/assets/server/' + rel.split(path.sep).map(encodeURIComponent).join('/'),
        });
      } catch { /* ignore */ }
    }
  };
  walk('');
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const meta = (): StudioMeta => ({
  tiles: TILE_CATALOG,
  props: [...PROP_CATALOG, ...readCustomProps()],
  models: MODEL_IDS,
  consts: {
    tilePx: TILE_PX,
    baB: { npc: 0, monster: 3 },
    defIdAvoid: [9000, 9999],
    slotZones: { bag: [0, 19], shop: [20, 49], warehouse: [50, 255] },
  },
  frames: framesManifest(),
  skills: {
    note: '官方 APK / 助手 APK 都没有内置技能表：技能列表与详情由服务端下发（r=55 / r=79）。这里编辑的是本地服务端的参考数据。',
  },
});

export async function registerRoutes(app: FastifyInstance, store: WorldStore): Promise<void> {
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/studio/api/')) {
      reply.header('Cache-Control', 'no-store');
      reply.header('Access-Control-Allow-Origin', '*');
      reply.header('Access-Control-Allow-Headers', 'Content-Type, x-studio-token, x-apk-name, x-apk-all');
      reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    }
  });

  app.options('/studio/api/*', async (_req, reply) => reply.code(204).send());

  app.get('/studio/api/health', async () => ({ ok: true, dataFile: store.dataFile }));

  // 品牌配置：前端启动时读取，换品牌只需改 branding/branding.json（+ 重启）。
  app.get('/studio/api/branding', async () => publicBranding);

  app.get('/studio/api/state', async () => {
    const r = store.loadWithMigration();
    // 并入 APK 导入的装饰目录（.data/props.json），地图编辑器能直接引用
    const custom = readCustomProps();
    const props = [...r.state.catalogs.props];
    for (const p of custom) {
      if (!props.some(x => Number(x.id) === Number(p.id))) props.push(p);
    }
    r.state.catalogs.props = props;
    return {
      state: r.state, dataFile: store.dataFile, backups: store.listBackups(),
      migrated: r.migrated, migrationWarnings: r.warnings,
      // 乐观并发控制的基线；保存时原样带回 baseEtag。
      stamp: store.stamp(),
    };
  });

  app.get('/studio/api/meta', async () => meta());

  // 等级经验：内置表来自 server/src/data/exp-table.json；创作台只覆盖 catalogs.levelCurve。
  app.get('/studio/api/level-curve', async () => {
    try {
      const raw = JSON.parse(fs.readFileSync(config.expTableFile, 'utf8')) as Record<string, unknown>;
      const table = Object.entries(raw)
        .map(([level, exp]) => ({ level: Number(level), exp: Number(exp) }))
        .filter(x => Number.isInteger(x.level) && x.level > 0 && Number.isFinite(x.exp) && x.exp > 0)
        .sort((a, b) => a.level - b.level);
      return { table, maxLevel: table.length ? table[table.length - 1].level : 0, source: config.expTableFile };
    } catch (e) {
      return { table: [], maxLevel: 0, source: config.expTableFile, error: (e as Error).message };
    }
  });

  // P4：从游戏端 PG/内存反向导入地图；只返回 V2 草稿，不直接覆盖 world.json。
  app.post('/studio/api/maps/import-pg', async () => {
    const fetched = await fetchWorldMaps();
    if (fetched.error) return { ok: false, source: fetched.source, maps: [], warnings: [], errors: [fetched.error] };
    let catalogs;
    try { catalogs = store.load().catalogs; }
    catch (e) { return { ok: false, source: fetched.source, maps: [], warnings: [], errors: [(e as Error).message] }; }
    const patch = buildCatalogPatch(fetched.catalogs, catalogs);
    // 先补目录再解析地图，否则运行时的 8200/8103 会被当成“未知引用”丢掉。
    const resolved = mergeCatalogPatch(catalogs, patch.patch);
    const warnings: string[] = [];
    const maps = [];
    for (const row of fetched.maps) {
      try {
        const r = reverseMap(row, resolved);
        maps.push(r.map);
        warnings.push(...r.warnings);
      } catch (e) {
        warnings.push(`地图 ${row.id ?? '?'} 反向导入失败：${(e as Error).message}`);
      }
    }
    warnings.push(...patch.warnings);
    return {
      ok: maps.length > 0, source: fetched.source, url: fetched.url,
      maps, catalogPatch: patch.patch, catalogAdded: patch.added, warnings, errors: [],
    };
  });

  app.get('/studio/api/assets', async (): Promise<AssetListing> => ({
    server: listAssets(config.gameAssetsDir),
    frames: framesManifest(),
  }));

  app.post<{ Body: Body }>('/studio/api/validate', async req => {
    const state = req.body?.state ?? store.load();
    return validateWorld(state);
  });

  app.post<{ Body: Body }>('/studio/api/save', async (req, reply) => {
    try {
      const result = store.save(req.body?.state, req.body?.baseEtag);
      return {
        saved: true, backup: result.backup, ...validateWorld(result.state),
        state: result.state, stamp: result.stamp,
      };
    } catch (e) {
      if (e instanceof WorldConflictError) {
        return reply.code(409).send({
          saved: false, conflict: true, error: e.message, current: e.current,
        });
      }
      const validation = (e as { validation?: ValidationResult }).validation;
      if (validation) return reply.code(400).send({ saved: false, ...validation });
      return reply.code(400).send({ saved: false, errors: [{ path: '(root)', msg: (e as Error).message, severity: 'error' }], warnings: [], ok: false });
    }
  });

  app.post('/studio/api/backup', async () => ({
    backup: store.backup('manual'),
    backups: store.listBackups(),
  }));

  app.get('/studio/api/backups', async () => ({ backups: store.listBackups() }));

  app.post<{ Body: Body }>('/studio/api/restore', async (req, reply) => {
    const name = path.basename(String(req.body?.name ?? ''));
    if (!name) return reply.code(400).send({ error: '缺少备份名' });
    try {
      const r = store.restore(name);
      return { restored: true, ...validateWorld(r.state), state: r.state, backup: r.backup, stamp: r.stamp };
    } catch (e) {
      return reply.code(400).send({ restored: false, error: (e as Error).message });
    }
  });

  app.post<{ Body: Body }>('/studio/api/import', async (req, reply) => {
    const state = req.body?.state as WorldV2 | undefined;
    const result = validateWorld(state);
    return reply.code(result.ok ? 200 : 400).send({ ...result, state });
  });

  app.get('/studio/api/export', async (_req, reply) => {
    const state = store.load();
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="world.json"');
    return JSON.stringify(state, null, 2);
  });

  app.get<{ Querystring: { map?: string; pid?: string; b?: string } }>(
    '/studio/api/preview/r13',
    async (req, reply) => {
      const { map = '1', pid = '9001', b = '0' } = req.query;
      try { return await previewR13(map, b, pid); }
      catch (e) { return reply.code(502).send({ error: (e as Error).message }); }
    },
  );

  app.get<{ Querystring: { map?: string; pid?: string } }>(
    '/studio/api/preview/r90',
    async (req, reply) => {
      const { map = '1', pid = '9001' } = req.query;
      try {
        const state = store.load();
        return await previewR90(map, pid, state);
      } catch (e) { return reply.code(502).send({ error: (e as Error).message }); }
    },
  );

  // ── APK 资源包 ──
  app.get('/studio/api/resources', async () => ({
    packs: listPacks(),
    resourcesDir: config.resourcesDir,
  }));

  // 资源库：分页列出包内条目（默认 200，最多 500）。只在 manifest 内查，不扫盘。
  app.get<{
    Params: { id: string };
    Querystring: { category?: string; q?: string; offset?: string; limit?: string };
  }>('/studio/api/resources/:id/entries', async (req, reply) => {
    const pack = readPack(req.params.id);
    if (!pack) return reply.code(404).send({ error: '资源包不存在' });
    const needle = String(req.query.q ?? '').trim().toLowerCase();
    const category = String(req.query.category ?? 'all');
    let entries = pack.entries;
    if (category !== 'all') entries = entries.filter(e => e.category === category);
    if (needle) entries = entries.filter(e => `${e.file} ${e.path}`.toLowerCase().includes(needle));
    const total = entries.length;
    const start = Math.max(0, Math.trunc(Number(req.query.offset ?? 0)) || 0);
    const take = Math.min(500, Math.max(1, Math.trunc(Number(req.query.limit ?? 200)) || 200));
    return {
      pack: {
        id: pack.id, name: pack.name, count: pack.count,
        categories: pack.categories, createdAt: pack.createdAt, source: pack.source,
      },
      entries: entries.slice(start, start + take),
      total,
      offset: start,
      limit: take,
    };
  });

  // 图集切片：前端把裁好的单帧 PNG 上传，后端登记成装饰（props.json）。
  app.post<{ Body: { pngBase64?: string; name?: string; desc?: string } }>(
    '/studio/api/resources/slice-prop',
    async (req, reply) => {
      const b64 = String(req.body?.pngBase64 ?? '');
      if (!b64) return reply.code(400).send({ error: '缺少 pngBase64' });
      let buf: Buffer;
      try { buf = Buffer.from(b64, 'base64'); } catch { return reply.code(400).send({ error: 'PNG base64 非法' }); }
      if (!buf.length) return reply.code(400).send({ error: 'PNG 为空' });
      if (buf.length > 8 * 1024 * 1024) return reply.code(413).send({ error: '单帧 PNG 不能超过 8 MB' });
      try {
        const reused = registerSlicedProp(buf, String(req.body?.name ?? 'slice.png'), req.body?.desc);
        return { reused, props: readCustomProps() };
      } catch (e) {
        return reply.code(400).send({ error: (e as Error).message });
      }
    },
  );

  // 资源库缩略图/原始文件：文件名必须命中 manifest，避免路径穿越。
  app.get<{ Params: { id: string; file: string } }>('/studio/api/resources/:id/file/:file', async (req, reply) => {
    const pack = readPack(req.params.id);
    if (!pack) return reply.code(404).send({ error: '资源包不存在' });
    const file = req.params.file;
    if (!pack.entries.some(e => e.file === file)) return reply.code(404).send({ error: '文件不在资源包内' });
    try {
      const data = fs.readFileSync(path.join(config.resourcesDir, req.params.id, 'files', file));
      const ext = path.extname(file).toLowerCase();
      const type = ext === '.png' ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
          : ext === '.webp' ? 'image/webp'
            : ext === '.gif' ? 'image/gif'
              : ext === '.xml' ? 'application/xml; charset=utf-8'
                : ext === '.json' ? 'application/json; charset=utf-8'
                  : 'application/octet-stream';
      reply.header('Cache-Control', 'public, max-age=86400');
      return reply.type(type).send(data);
    } catch {
      return reply.code(404).send({ error: '文件不存在' });
    }
  });

  app.post<{ Body: { path?: string; name?: string; all?: boolean } }>('/studio/api/resources/import', async (req, reply) => {
    try {
      const apkPath = String(req.body?.path ?? '');
      if (!apkPath) return reply.code(400).send({ error: '缺少 APK 路径' });
      const pack = await importApkPath(apkPath, req.body?.name, !!req.body?.all);
      return { pack, packs: listPacks() };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/studio/api/resources/import-upload', async (req, reply) => {
    try {
      const name = decodeURIComponent(String(req.headers['x-apk-name'] ?? 'upload.apk'));
      if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: '需要 application/octet-stream 请求体' });
      const pack = await importApkBuffer(req.body, name, req.headers['x-apk-all'] === '1');
      return { pack, packs: listPacks() };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.delete<{ Params: { id: string } }>('/studio/api/resources/:id', async (req, reply) => {
    if (!deletePack(req.params.id)) return reply.code(404).send({ error: '资源包不存在' });
    return { deleted: true, packs: listPacks() };
  });

  app.post<{ Body: { packId?: string; file?: string } }>('/studio/api/resources/prop', async (req, reply) => {
    try {
      const r = reuseProp(String(req.body?.packId ?? ''), String(req.body?.file ?? ''));
      return { reused: r, props: [...PROP_CATALOG, ...readCustomProps()] };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post<{ Body: { packId?: string; file?: string; tileId?: number } }>('/studio/api/resources/tile', async (req, reply) => {
    try {
      const r = reuseTileResource(
        String(req.body?.packId ?? ''),
        String(req.body?.file ?? ''),
        Number(req.body?.tileId),
      );
      return { resource: r };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/studio/api/ops/test', async () => runGameTests());

  app.post('/studio/api/ops/restart', async () => restartGameServer());

  app.setErrorHandler((err, req, reply) => {
    const e = err as Error & { statusCode?: number };
    if (req.url.startsWith('/studio/api/')) {
      reply.code(e.statusCode ?? 500).send({ error: e.message });
      return;
    }
    reply.send(err);
  });
}
