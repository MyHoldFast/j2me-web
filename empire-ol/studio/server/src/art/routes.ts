import type { FastifyInstance, FastifyReply } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import type { ArtDraft } from '@empire/studio-shared';
import { renderActor, renderDescription, segmentOf } from './ani.js';
import { encodeRgbaPng, scaleRgba } from './png.js';
import { lintDraft } from './lint.js';
import { buildExport } from './export.js';
import { buildArtJar, findBaseJar, listBuiltJars } from './jar.js';
import type { ArtDraftStore } from './drafts.js';
import type { ArtRegistryService } from './registry.js';

interface Query {
  template?: string;
  model?: string;
  gender?: string;
  partCode?: string;
  frame?: string;
  scale?: string;
}

interface DraftBody {
  id?: string;
  name?: string;
  templateId?: string;
  note?: string;
  width?: number;
  height?: number;
  bitDepth?: number;
  indicesBase64?: string;
}

export interface ArtRouteOptions {
  jarDir: string;
  activeJar: string;
  repoRoot: string;
}

export async function registerArtRoutes(
  app: FastifyInstance,
  reg: ArtRegistryService,
  drafts: ArtDraftStore,
  options: ArtRouteOptions,
): Promise<void> {
  app.get('/studio/api/art/registry', async () => reg.registry());

  app.get<{ Querystring: Query }>('/studio/api/art/template', async (req, reply) => {
    const id = String(req.query.template ?? '');
    const detail = reg.detail(id);
    if (!detail) return reply.code(404).send({ error: `模板不存在：${id}` });
    return detail;
  });

  /**
   * sprite → 动画描述 的反向索引：哪些 desc 的图层引用了这个 sprite（含 7000/8400 段的
   * 4 变体组）。客户端 ar.a() 就是按这些段做部件替换；创作台用它展示真实使用链路。
   */
  app.get<{ Querystring: { sprite?: string } }>('/studio/api/art/usage', async (req, reply) => {
    const sprite = Number(req.query.sprite ?? 0);
    if (!Number.isInteger(sprite) || sprite <= 0) return reply.code(400).send({ error: 'sprite 必须是正整数' });
    const isVariant = (id: number): boolean => {
      if (sprite >= 7000 && sprite < 8000) {
        const base = 7000 + Math.floor((sprite - 7000) / 4) * 4;
        return id >= base && id < base + 4;
      }
      if (sprite >= 8400 && sprite < 9000) {
        const base = 8400 + Math.floor((sprite - 8400) / 4) * 4;
        return id >= base && id < base + 4;
      }
      return id === sprite;
    };
    const descriptions: Array<{
      id: number; frames: number;
      layers: Array<{ key: number; spriteId: number; segment: number }>;
      segments: number[];
    }> = [];
    for (const id of reg.lib.descriptionIds()) {
      const d = reg.lib.description(id);
      if (!d) continue;
      const hits = d.layers.filter(l => isVariant(l.spriteId));
      if (!hits.length) continue;
      descriptions.push({
        id,
        frames: d.frames.length,
        layers: hits.map(l => ({ key: l.key, spriteId: l.spriteId, segment: segmentOf(l.spriteId) })),
        segments: [...new Set(hits.map(l => segmentOf(l.spriteId)))],
      });
    }
    return { sprite, segment: segmentOf(sprite), descriptions, total: descriptions.length };
  });

  app.get<{ Querystring: Query }>('/studio/api/art/preview', async (req, reply) => {
    const id = String(req.query.template ?? '');
    const png = reg.pngFor(id);
    if (!png) return reply.code(404).send({ error: `模板没有可直接预览的图片：${id}` });
    const scale = clampScale(req.query.scale);
    if (scale > 1) {
      try {
        const { decodePngRgba } = await import('./png.js');
        const img = scaleRgba(decodePngRgba(png), scale);
        return pngReply(reply, encodeRgbaPng(img.width, img.height, img.rgba));
      } catch {
        // 无法解码时退回原图
      }
    }
    return pngReply(reply, png);
  });

  app.get<{ Querystring: Query }>('/studio/api/art/actor.png', async (req, reply) => {
    const opts = actorOptions(req.query);
    if (!opts) return reply.code(400).send({ error: 'model 必须是 1..19，gender 0/1，partCode 0..255' });
    const r = renderActor(reg.lib, opts.model, opts.gender, opts.partCode, opts.frame);
    if (!r) return reply.code(404).send({ error: `模型 ${opts.model} 没有可渲染的描述` });
    const scale = clampScale(req.query.scale);
    const img = scale > 1 ? scaleRgba(r.image, scale) : r.image;
    return pngReply(reply, encodeRgbaPng(img.width, img.height, img.rgba));
  });

  app.get<{ Querystring: Query }>('/studio/api/art/actor/meta', async (req, reply) => {
    const opts = actorOptions(req.query);
    if (!opts) return reply.code(400).send({ error: 'model 必须是 1..19，gender 0/1，partCode 0..255' });
    const r = renderActor(reg.lib, opts.model, opts.gender, opts.partCode, opts.frame);
    if (!r) return reply.code(404).send({ error: `模型 ${opts.model} 没有可渲染的描述` });
    return r.meta;
  });

  // ── 玩家基础体（200/300/500/600）与脸部变体 ──
  app.get('/studio/api/art/player/bases', async () => {
    const ids = [200, 300, 500, 600];
    const bases = ids.map(id => {
      const d = reg.lib.description(id);
      if (!d) return null;
      const faceAvailability = [0, 1, 2, 3].map(face => {
        const spriteId = face * 4;
        return {
          face,
          spriteId,
          image: !!reg.lib.image(spriteId),
          records: reg.lib.records(spriteId).length,
          usable: face === 0 ? true : (reg.lib.records(spriteId).length > 0 && !!reg.lib.image(spriteId)),
        };
      });
      return {
        descId: id,
        frames: d.frames.length,
        layers: d.layers.map(l => ({ key: l.key, spriteId: l.spriteId })),
        faceAvailability,
      };
    }).filter(Boolean);
    return {
      bases,
      note: '200/300/500/600 是客户端 bx.a() 使用的玩家基础描述；face 只有 2 bit（bx.i()），JAR 里部分 face 缺 /ani/2k 记录，需要 P2 新建 sprite/描述后才有图。',
    };
  });

  app.get<{ Querystring: Query & { desc?: string; face?: string } }>('/studio/api/art/desc.png', async (req, reply) => {
    const opts = descOptions(req.query);
    if (!opts) return reply.code(400).send({ error: 'desc 非法，partCode 0..255，face 0..3' });
    const r = renderDescription(reg.lib, opts.desc, opts.partCode, opts.frame, opts.face);
    if (!r) return reply.code(404).send({ error: `描述 ${opts.desc} 没有可渲染的帧` });
    const scale = clampScale(req.query.scale);
    const img = scale > 1 ? scaleRgba(r.image, scale) : r.image;
    return pngReply(reply, encodeRgbaPng(img.width, img.height, img.rgba));
  });

  app.get<{ Querystring: Query & { desc?: string; face?: string } }>('/studio/api/art/desc/meta', async (req, reply) => {
    const opts = descOptions(req.query);
    if (!opts) return reply.code(400).send({ error: 'desc 非法，partCode 0..255，face 0..3' });
    const r = renderDescription(reg.lib, opts.desc, opts.partCode, opts.frame, opts.face);
    if (!r) return reply.code(404).send({ error: `描述 ${opts.desc} 没有可渲染的帧` });
    return r.meta;
  });

  /** 4×4 partCode 组合矩阵：partCode = (group << 2) | variant。 */
  app.get<{ Querystring: Query }>('/studio/api/art/parts', async (req, reply) => {
    const model = Number(req.query.model ?? 1);
    const gender = Number(req.query.gender ?? 0) === 1 ? 1 : 0;
    if (!Number.isInteger(model) || model < 1 || model > 19) return reply.code(400).send({ error: 'model 必须是 1..19' });
    const variants = [];
    for (let partCode = 0; partCode < 16; partCode++) {
      const r = renderActor(reg.lib, model, gender, partCode, 0);
      variants.push({
        partCode,
        variant: partCode & 3,
        group: (partCode >> 2) & 3,
        preview: `/studio/api/art/actor.png?model=${model}&gender=${gender}&partCode=${partCode}&frame=0`,
        meta: r?.meta ?? null,
      });
    }
    const base = renderActor(reg.lib, model, gender, 0, 0);
    return {
      model,
      gender,
      descId: (gender ? 700 : 400) + model,
      budget: { bits: 8, variant: [0, 3], group: [0, 3], combos: 16 },
      segments: base?.meta.layers.map(l => ({ spriteId: l.spriteId, segment: l.segment })) ?? [],
      variants,
    };
  });

  app.get('/studio/api/art/drafts', async () => ({ drafts: drafts.list() }));

  app.get<{ Params: { id: string } }>('/studio/api/art/drafts/:id', async (req, reply) => {
    const d = drafts.get(req.params.id);
    if (!d) return reply.code(404).send({ error: '草稿不存在' });
    return d;
  });

  app.post<{ Body: DraftBody }>('/studio/api/art/drafts', async (req, reply) => {
    const body = req.body ?? {};
    const templateId = String(body.templateId ?? '');
    const detail = reg.detail(templateId);
    if (!detail || detail.kind !== 'sprite') return reply.code(400).send({ error: 'templateId 必须指向 sprite 模板' });
    const indices = Buffer.from(String(body.indicesBase64 ?? ''), 'base64');
    if (indices.length !== (detail.width ?? 0) * (detail.height ?? 0)) {
      return reply.code(400).send({ error: `像素数量 ${indices.length} ≠ ${detail.width}×${detail.height}` });
    }
    // 调色板/透明索引/尺寸一律从模板取，客户端改不动。
    const lint = lintDraft(
      { id: detail.id, width: detail.width!, height: detail.height!, bitDepth: detail.bitDepth!, palette: detail.palette, trns: detail.trns, records: detail.records },
      { width: detail.width!, height: detail.height!, bitDepth: detail.bitDepth!, palette: detail.palette, trns: detail.trns, indices },
    );
    try {
      const saved = drafts.save({
        id: body.id,
        name: String(body.name ?? '').trim() || `${templateId} 草稿`,
        templateId,
        note: body.note,
        width: detail.width!,
        height: detail.height!,
        bitDepth: detail.bitDepth!,
        palette: detail.palette,
        trns: detail.trns,
        indicesBase64: indices.toString('base64'),
        lintOk: lint.ok,
      });
      return { saved: true, draft: saved, lint };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.delete<{ Params: { id: string } }>('/studio/api/art/drafts/:id', async (req, reply) => {
    if (!drafts.delete(req.params.id)) return reply.code(404).send({ error: '草稿不存在' });
    return { deleted: true };
  });

  app.post<{ Body: DraftBody }>('/studio/api/art/lint', async (req, reply) => {
    const body = req.body ?? {};
    const detail = reg.detail(String(body.templateId ?? ''));
    if (!detail) return reply.code(404).send({ error: '模板不存在' });
    const indices = Buffer.from(String(body.indicesBase64 ?? ''), 'base64');
    return lintDraft(
      { id: detail.id, width: detail.width ?? 0, height: detail.height ?? 0, bitDepth: detail.bitDepth ?? 8, palette: detail.palette, trns: detail.trns, records: detail.records },
      { width: body.width ?? detail.width ?? 0, height: body.height ?? detail.height ?? 0, bitDepth: body.bitDepth ?? detail.bitDepth ?? 8, palette: detail.palette, trns: detail.trns, indices },
    );
  });

  app.post<{ Body: { ids?: string[] } }>('/studio/api/art/export', async (req, reply) => {
    const ids = (req.body?.ids ?? []).filter(x => typeof x === 'string');
    const list: ArtDraft[] = [];
    for (const id of ids) {
      const d = drafts.get(id);
      if (d) list.push(d);
    }
    if (list.length === 0) return reply.code(400).send({ error: '没有可导出的草稿' });
    const result = buildExport(reg, list);
    if (result.draftCount === 0) {
      return reply.code(400).send({ error: '草稿未通过硬 linter', errors: result.errors });
    }
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename="${result.filename}"`);
    reply.header('X-Art-Exported', String(result.draftCount));
    if (result.errors.length) reply.header('X-Art-Rejected', String(result.errors.length));
    return reply.send(result.buffer);
  });

  // ── P2：把草稿注入 JAR ──

  app.get('/studio/api/art/jar', async () => {
    const base = findBaseJar(options.repoRoot);
    const activeExists = fs.existsSync(options.activeJar);
    const builds = listBuiltJars(options.jarDir).map(b => ({
      name: b.name,
      bytes: b.bytes,
      createdAt: b.createdAt,
      ok: b.report?.ok ?? null,
      verification: b.report?.verification
        ? {
          ok: b.report.verification.ok,
          sprites: b.report.verification.sprites,
          descriptions: b.report.verification.descriptions,
          affectedSpritesVerified: b.report.verification.affectedSpritesVerified,
          errors: b.report.verification.errors,
        }
        : null,
      artifacts: b.report?.artifacts ?? [],
      containers: b.report?.containers?.map(c => ({ container: c.container, beforeBytes: c.beforeBytes, afterBytes: c.afterBytes, replaced: c.replaced })) ?? [],
    }));
    return {
      baseJar: base,
      baseJarBytes: base && fs.existsSync(base) ? fs.statSync(base).size : 0,
      activeJar: options.activeJar,
      activeExists,
      activeBytes: activeExists ? fs.statSync(options.activeJar).size : 0,
      builds,
    };
  });

  app.post<{ Body: { ids?: string[] } }>('/studio/api/art/jar/build', async (req, reply) => {
    const ids = (req.body?.ids ?? []).filter(x => typeof x === 'string');
    const list: ArtDraft[] = [];
    for (const id of ids) {
      const d = drafts.get(id);
      if (d) list.push(d);
    }
    if (!list.length) return reply.code(400).send({ error: '至少选择一份草稿' });
    const baseJar = findBaseJar(options.repoRoot);
    if (!baseJar) return reply.code(400).send({ error: '找不到基础 JAR（可用 EMPIRE_BASE_JAR 指定，或先让游戏端 /empire.jar 生成缓存）' });
    const exported = buildExport(reg, list);
    if (exported.draftCount === 0) {
      return reply.code(400).send({ error: '草稿未通过硬 linter', errors: exported.errors });
    }
    try {
      const report = buildArtJar({ baseJarPath: baseJar, artifacts: exported.artifacts, outputDir: options.jarDir });
      const name = path.basename(report.outputJar);
      return {
        built: report.ok,
        report,
        downloadUrl: `/studio/api/art/jar/download?name=${encodeURIComponent(name)}`,
      };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post<{ Body: { name?: string } }>('/studio/api/art/jar/activate', async (req, reply) => {
    const name = path.basename(String(req.body?.name ?? ''));
    if (!/^[a-zA-Z0-9._-]+\.jar$/.test(name)) return reply.code(400).send({ error: 'JAR 文件名非法' });
    const source = path.join(options.jarDir, name);
    if (!fs.existsSync(source)) return reply.code(404).send({ error: '构建产物不存在' });
    fs.mkdirSync(path.dirname(options.activeJar), { recursive: true });
    fs.copyFileSync(source, options.activeJar);
    fs.writeFileSync(options.activeJar.replace(/\.jar$/, '.meta.json'), JSON.stringify({
      activatedAt: new Date().toISOString(),
      source,
      bytes: fs.statSync(source).size,
    }, null, 2));
    return {
      activated: true,
      activeJar: options.activeJar,
      bytes: fs.statSync(options.activeJar).size,
      note: '游戏端 /empire.jar 会直接返回这份 JAR；客户端需重新下载/清缓存。',
    };
  });

  app.post('/studio/api/art/jar/deactivate', async () => {
    try { fs.rmSync(options.activeJar, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(options.activeJar.replace(/\.jar$/, '.meta.json'), { force: true }); } catch { /* ignore */ }
    return { activated: false, activeJar: options.activeJar };
  });

  app.get<{ Querystring: { name?: string } }>('/studio/api/art/jar/download', async (req, reply) => {
    const name = path.basename(String(req.query.name ?? ''));
    if (!/^[a-zA-Z0-9._-]+\.jar$/.test(name)) return reply.code(400).send({ error: 'JAR 文件名非法' });
    const file = path.join(options.jarDir, name);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: '构建产物不存在' });
    reply.header('Content-Type', 'application/java-archive');
    reply.header('Content-Disposition', `attachment; filename="${name}"`);
    return reply.send(fs.readFileSync(file));
  });
}

function pngReply(reply: FastifyReply, buf: Buffer): FastifyReply {
  reply.header('Content-Type', 'image/png');
  reply.header('Cache-Control', 'no-cache');
  return reply.send(buf);
}

function clampScale(raw: string | undefined): number {
  const n = Number(raw ?? 1);
  return Number.isFinite(n) ? Math.max(1, Math.min(8, Math.floor(n))) : 1;
}

function actorOptions(q: Query): { model: number; gender: 0 | 1; partCode: number; frame: number } | null {
  const model = Number(q.model ?? 1);
  const gender = Number(q.gender ?? 0) === 1 ? 1 : 0;
  const partCode = Number(q.partCode ?? 0);
  const frame = Number(q.frame ?? 0);
  if (!Number.isInteger(model) || model < 1 || model > 19) return null;
  if (!Number.isInteger(partCode) || partCode < 0 || partCode > 255) return null;
  if (!Number.isInteger(frame) || frame < 0) return null;
  return { model, gender: gender as 0 | 1, partCode, frame };
}

function descOptions(q: Query & { desc?: string; face?: string }): { desc: number; partCode: number; frame: number; face?: number } | null {
  const desc = Number(q.desc ?? 0);
  const partCode = Number(q.partCode ?? 0);
  const frame = Number(q.frame ?? 0);
  const face = q.face === undefined || q.face === '' ? undefined : Number(q.face);
  if (!Number.isInteger(desc) || desc <= 0) return null;
  if (!Number.isInteger(partCode) || partCode < 0 || partCode > 255) return null;
  if (!Number.isInteger(frame) || frame < 0) return null;
  if (face !== undefined && (!Number.isInteger(face) || face < 0 || face > 3)) return null;
  return { desc, partCode, frame, face };
}