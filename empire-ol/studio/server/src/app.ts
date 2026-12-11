import fs from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { WorldStore } from './store.js';
import { registerRoutes } from './routes.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.STUDIO_LOG_LEVEL || 'info' },
    bodyLimit: 256 * 1024 * 1024,
  });

  // APK 上传：原始二进制
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });

  const store = new WorldStore(config.worldFile, config.backupDir);
  await registerRoutes(app, store);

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
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/studio/',
      decorateReply: false,
      maxAge: '7d',
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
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
