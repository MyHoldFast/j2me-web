import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { WorldStore } from './store.js';
import { registerRoutes } from './routes.js';
import { RevisionStore } from './revisions.js';
import { registerRevisionRoutes } from './revisionsRoutes.js';
import { ArtRegistryService } from './art/registry.js';
import { ArtDraftStore } from './art/drafts.js';
import { registerArtRoutes } from './art/routes.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.STUDIO_LOG_LEVEL || 'info' },
    bodyLimit: 256 * 1024 * 1024,
  });

  // 可选写操作鉴权（STUDIO-PLAN A5）：设 STUDIO_TOKEN 后，所有写接口需带令牌。
  if (config.token) {
    app.addHook('onRequest', async (req, reply) => {
      if (!req.url.startsWith('/studio/api/')) return;
      if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
      const header = req.headers['x-studio-token'];
      const query = new URL(req.url, 'http://localhost').searchParams.get('token');
      if (header === config.token || query === config.token) return;
      return reply.code(401).send({ error: '写操作需要令牌：在创作台「设置」里填入服务端 STUDIO_TOKEN 的值' });
    });
  }

  // APK 上传：原始二进制
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });

  const store = new WorldStore(config.worldFile, config.backupDir);
  await registerRoutes(app, store);
  const revisions = new RevisionStore(config.revisionDir);
  await registerRevisionRoutes(app, store, revisions);

  const art = new ArtRegistryService({
    aniDir: config.aniDir,
    assetsDir: config.gameAssetsDir,
    tileFile: config.tileFile,
  });
  const drafts = new ArtDraftStore(path.join(config.artDir, 'drafts'));
  await registerArtRoutes(app, art, drafts, {
    jarDir: config.artJarDir,
    activeJar: config.activeJar,
    repoRoot: config.repoRoot,
  });

  // ── 静态资源：游戏素材 / APK 帧 ──
  if (fs.existsSync(config.gameAssetsDir)) {
    await app.register(fastifyStatic, {
      root: config.gameAssetsDir,
      prefix: '/studio/assets/server/',
      decorateReply: false,
      maxAge: '1d',
    });
  }
  if (fs.existsSync(config.framesDir)) {
    await app.register(fastifyStatic, {
      root: config.framesDir,
      prefix: '/studio/assets/frames/',
      decorateReply: false,
      maxAge: '1d',
    });
  }
  // ── 品牌资源：logo / favicon / 客户端标题图 ──
  if (fs.existsSync(config.brandingAssetsDir)) {
    await app.register(fastifyStatic, {
      root: config.brandingAssetsDir,
      prefix: '/studio/branding/',
      decorateReply: false,
      maxAge: '1h',
    });
  }

  if (!fs.existsSync(config.resourcesDir)) fs.mkdirSync(config.resourcesDir, { recursive: true });
  await app.register(fastifyStatic, {
    root: config.resourcesDir,
    prefix: '/studio/assets/resources/',
    decorateReply: false,
    maxAge: '1d',
  });

  // ── React 构建产物 ──
  if (fs.existsSync(config.webDist)) {
    // 入口 HTML 必须每次重新校验：哈希文件名会变，index.html 被浏览器缓存
    // 7 天时用户会一直加载旧 bundle（看起来像“改了没生效”）。
    const indexFile = path.join(config.webDist, 'index.html');
    const sendIndex = async (_req: unknown, reply: { header: (k: string, v: string) => unknown; type: (v: string) => unknown }) => {
      reply.header('Cache-Control', 'no-store, max-age=0');
      reply.type('text/html; charset=utf-8');
      return fs.createReadStream(indexFile);
    };
    app.get('/studio/', sendIndex);
    app.get('/studio/index.html', sendIndex);
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/studio/',
      decorateReply: false,
      index: false,
      maxAge: '7d',
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store, max-age=0');
      },
    });
    app.get('/studio', async (_req, reply) => reply.redirect('/studio/'));
  } else {
    app.get('/studio/', async (_req, reply) => {
      reply.type('text/plain; charset=utf-8').code(503);
      return '创作台前端尚未构建。\n\n  cd studio && npm install && npm run build\n\n然后刷新本页。';
    });
  }

  app.get('/', async (_req, reply) => reply.redirect('/studio/'));

  return app;
}
