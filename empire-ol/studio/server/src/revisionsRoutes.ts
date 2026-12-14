import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WorldV2 } from '@empire/studio-shared';
import { validateWorld } from '@empire/studio-shared';
import { WorldConflictError, type WorldStore } from './store.js';
import { diffJson, RevisionStore } from './revisions.js';
import { previewR13, previewR90 } from './preview.js';
import { config } from './config.js';
import { publicBranding } from './branding.js';

// P0：发布门禁 = validate + 写 revision + 热重载 + r13/r90 冒烟 + diff。
// revision 是文件型快照；回滚就是按快照重写 world.json 再 reload。
// 游戏端 /__admin/reload 默认只允许本机，设置 EMPIRE_ADMIN_TOKEN 后必须带令牌。

interface Golden {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  r13?: { bytes: number; mapId: number; x: number; y: number; dir: number; hex: string };
  r90?: { bytes: number; hex: string };
  at: string;
}

export async function reloadGameServer(): Promise<{ ok: boolean; url?: string; error?: string; response?: unknown }> {
  const bases = [...new Set([
    config.gameServer,
    'http://127.0.0.1:18790',
    'http://127.0.0.1:8910',
  ])].map(s => s.replace(/\/+$/, ''));
  const errors: string[] = [];
  for (const base of bases) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch(`${base}/__admin/reload?persist=1`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: config.adminToken ? { 'x-admin-token': config.adminToken } : {},
        });
        const text = await res.text();
        let body: unknown = text;
        try { body = JSON.parse(text); } catch { /* keep text */ }
        if (res.ok) return { ok: true, url: base, response: body };
        errors.push(`${base}: HTTP ${res.status} ${text.slice(0, 160)}`);
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      errors.push(`${base}: ${(e as Error).message}`);
    }
  }
  return { ok: false, error: errors.join(' | ') };
}

async function captureGoldens(mapId: number): Promise<Golden> {
  const pid = process.env.EMPIRE_SMOKE_PID || '9001';
  let r90: Golden['r90'];
  let r90Error: string | undefined;
  try {
    const r = await previewR90(String(mapId), pid, { maps: [] } as unknown as WorldV2);
    if (r.bytes > 0) r90 = { bytes: r.bytes, hex: r.hex.slice(0, 256) };
    else r90Error = 'r90 空响应';
  } catch (e) {
    r90Error = (e as Error).message;
  }
  let r13: Golden['r13'];
  let r13Error: string | undefined;
  try {
    const r = await previewR13(String(mapId), '0', pid);
    if (r.head.mapId === mapId && r.bytes > 0) {
      r13 = { bytes: r.bytes, mapId: r.head.mapId, x: r.head.x, y: r.head.y, dir: r.head.dir, hex: r.hex };
    } else {
      r13Error = `r13 头不匹配（map=${r.head.mapId}）`;
    }
  } catch (e) {
    // 没有在线会话时 r13 会返回错误文本；不是发布阻塞项，r90 仍可做冒烟。
    r13Error = (e as Error).message;
  }
  return {
    ok: !!r90,
    skipped: !r90,
    error: r90Error ? `r90: ${r90Error}${r13Error ? `；r13: ${r13Error}` : ''}` : undefined,
    r13,
    r90,
    at: new Date().toISOString(),
  };
}

let gameProbe: { at: number; value: { reachable: boolean; latencyMs?: number; error?: string } } | null = null;

/** 游戏端探活：5 秒内只探一次，避免 Overview/状态栏轮询打爆游戏端。 */
async function probeGameServer(): Promise<{ reachable: boolean; latencyMs?: number; error?: string }> {
  if (gameProbe && Date.now() - gameProbe.at < 5000) return gameProbe.value;
  const base = config.gameServer.replace(/\/+$/, '');
  const started = Date.now();
  let value: { reachable: boolean; latencyMs?: number; error?: string };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${base}/__admin/health`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: config.adminToken ? { 'x-admin-token': config.adminToken } : {},
    });
    const text = await res.text();
    value = res.ok
      ? { reachable: true, latencyMs: Date.now() - started }
      : { reachable: false, latencyMs: Date.now() - started, error: `HTTP ${res.status} ${text.slice(0, 120)}` };
  } catch (e) {
    value = { reachable: false, error: (e as Error).name === 'AbortError' ? '探活超时' : (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
  gameProbe = { at: Date.now(), value };
  return value;
}

export async function registerRevisionRoutes(
  app: FastifyInstance,
  store: WorldStore,
  revisions: RevisionStore,
): Promise<void> {
  /**
   * 项目状态：总览/顶栏用真实数据，不再硬编码任务、健康检查和版本号。
   * 返回数据指纹、校验摘要、内容计数、revision、游戏端探活与写权限。
   */
  app.get('/studio/api/status', async () => {
    const stamp = store.stamp();
    let validation: { ok: boolean; errors: number; warnings: number; first?: string };
    let counts = { maps: 0, placements: 0, entities: 0, actors: 0, tiles: 0, props: 0 };
    let loadError: string | undefined;
    try {
      const state = store.load();
      const v = validateWorld(state);
      validation = {
        ok: v.ok, errors: v.errors.length, warnings: v.warnings.length,
        first: v.errors[0] ? `${v.errors[0].path} — ${v.errors[0].msg}` : undefined,
      };
      const c = state.catalogs;
      counts = {
        maps: state.maps.length,
        placements: state.maps.reduce((n, m) => n + Object.values(m.placements ?? {}).reduce((k, list) => k + (Array.isArray(list) ? list.length : 0), 0), 0),
        entities: (c.npcs?.length ?? 0) + (c.monsters?.length ?? 0) + (c.items?.length ?? 0)
          + (c.skills?.length ?? 0) + (c.quests?.length ?? 0) + (c.shops?.length ?? 0),
        actors: c.actors?.length ?? 0,
        tiles: c.tiles?.length ?? 0,
        props: c.props?.length ?? 0,
      };
    } catch (e) {
      const msg = (e as Error).message;
      loadError = msg;
      validation = { ok: false, errors: 1, warnings: 0, first: msg };
    }
    const game = await probeGameServer();
    const revs = revisions.list();
    // 运行时 world.json 与内容包谁更新：内容包更新却不生效时，总览/选择器页要明确提示。
    const contentFile = process.env.EMPIRE_CONTENT_FILE
      || path.join(config.repoRoot, 'server', 'content', 'world.v2.json');
    let content: { file: string; exists: boolean; mtime?: string; newerThanRuntime: boolean } = {
      file: contentFile, exists: false, newerThanRuntime: false,
    };
    try {
      const st = fs.statSync(contentFile);
      const runtimeMs = stamp?.mtime ? Date.parse(stamp.mtime) : 0;
      content = {
        file: contentFile,
        exists: true,
        mtime: st.mtime.toISOString(),
        newerThanRuntime: st.mtimeMs > runtimeMs,
      };
    } catch { /* 内容包不存在 */ }
    return {
      project: {
        id: publicBranding.id,
        name: publicBranding.product.name,
        fullName: publicBranding.product.fullName,
        studio: publicBranding.studio.name,
        env: process.env.STUDIO_ENV || 'local',
      },
      data: {
        file: store.dataFile,
        stamp,
        loadError,
        content,
      },
      validation,
      counts,
      revisions: { count: revs.length, active: revisions.active()?.id ?? null },
      game: { url: config.gameServer, ...game },
      auth: { writeRequired: !!config.token },
      ops: { enabled: config.opsEnabled },
    };
  });

  /** 审计流：revision 就是发布日志；按时间倒序，供总览与发布页共用。 */
  app.get('/studio/api/activity', async () => {
    const revs = revisions.list().slice(0, 30).map(r => ({
      id: r.id,
      version: r.version,
      author: r.author,
      note: r.note,
      createdAt: r.createdAt,
      bytes: r.bytes,
      sha256: r.sha256,
    }));
    return { activity: revs };
  });

  app.get('/studio/api/revisions', async () => ({
    active: revisions.active(),
    revisions: revisions.list(),
    gameServer: config.gameServer,
  }));

  app.get<{ Params: { id: string } }>('/studio/api/revisions/:id', async (req, reply) => {
    const rev = revisions.get(req.params.id);
    if (!rev) return reply.code(404).send({ error: 'revision 不存在' });
    return rev;
  });

  app.get<{ Querystring: { from?: string; to?: string } }>('/studio/api/revisions/diff', async (req, reply) => {
    const fromId = String(req.query.from ?? '');
    const toId = String(req.query.to ?? 'current');
    const from = fromId && fromId !== 'current' ? revisions.get(fromId)?.state : store.load();
    const to = toId && toId !== 'current' ? revisions.get(toId)?.state : store.load();
    if (!from || !to) return reply.code(404).send({ error: 'from/to revision 不存在' });
    return { from: fromId || 'current', to: toId, diff: diffJson(from, to) };
  });

  app.post<{ Body: { state?: WorldV2; author?: string; note?: string; strict?: boolean; jar?: string; baseEtag?: string } }>(
    '/studio/api/publish',
    async (req, reply) => {
      const state = req.body?.state ?? store.load();
      // 默认严格：调用方必须显式传 strict:false 才能“门禁失败也签发”。
      const strict = req.body?.strict !== false;
      const validation = validateWorld(state);
      if (!validation.ok) return reply.code(400).send({ published: false, stage: 'validate', ...validation });

      const beforeState = store.load();
      const mapId = state.maps?.[0]?.id ?? 1;
      const beforeGolden = await captureGoldens(mapId);

      let saved;
      try {
        saved = store.save(state, req.body?.baseEtag);
      } catch (e) {
        if (e instanceof WorldConflictError) {
          return reply.code(409).send({
            published: false, stage: 'conflict', conflict: true, error: e.message, current: e.current,
          });
        }
        return reply.code(400).send({ published: false, stage: 'save', error: (e as Error).message });
      }
      const revision = revisions.save({
        state: saved.state,
        author: req.body?.author || 'studio',
        note: req.body?.note || '',
        jar: req.body?.jar ?? null,
      });
      const reload = await reloadGameServer();
      const afterGolden = await captureGoldens(mapId);
      const gate = {
        validate: true,
        diffCount: diffJson(beforeState, saved.state).length,
        reload,
        golden: { before: beforeGolden, after: afterGolden, byteIdentical: !!beforeGolden.r13 && !!afterGolden.r13 && beforeGolden.r13.hex === afterGolden.r13.hex },
        ok: reload.ok && afterGolden.ok,
      };
      if (strict && !gate.ok) {
        // 严格门禁失败：把 world.json 写回发布前状态，再 reload，避免线上停在新内容。
        try { store.save(beforeState); await reloadGameServer(); } catch { /* ignore */ }
        return reply.code(502).send({
          published: false,
          stage: 'gate',
          revision,
          gate,
          error: `发布门禁失败：${reload.ok ? 'r13/r90 冒烟未通过' : '游戏端 reload 失败'}`,
        });
      }
      revisions.activate(revision.id, { reload, golden: afterGolden });
      return {
        published: true,
        revision,
        diff: diffJson(beforeState, saved.state),
        gate,
        stamp: store.stamp(),
      };
    },
  );

  app.post<{ Params: { id: string }; Body: { note?: string } }>(
    '/studio/api/revisions/:id/rollback',
    async (req, reply) => {
      const rev = revisions.get(req.params.id);
      if (!rev) return reply.code(404).send({ error: 'revision 不存在' });
      const current = store.load();
      const validation = validateWorld(rev.state);
      if (!validation.ok) return reply.code(400).send({ restored: false, stage: 'validate', ...validation });
      const mapId = rev.state.maps?.[0]?.id ?? 1;
      const beforeGolden = await captureGoldens(mapId);
      store.save(rev.state);
      const reload = await reloadGameServer();
      const afterGolden = await captureGoldens(mapId);
      revisions.activate(rev.id, { reload, golden: afterGolden });
      return {
        restored: true,
        revision: rev,
        diff: diffJson(current, rev.state),
        gate: {
          reload,
          golden: { before: beforeGolden, after: afterGolden },
          ok: reload.ok && afterGolden.ok,
        },
        note: req.body?.note ?? null,
        stamp: store.stamp(),
      };
    },
  );
}