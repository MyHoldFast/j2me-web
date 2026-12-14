import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import type { ArtPaletteColor } from '@empire/studio-shared';
import {
  decodeIndexedPng, decodePngRgba, encodeIndexedPng, encodeRgbaPng, readMeta,
} from '../src/art/png.js';
import { AniLibrary, applyPart, renderActor, renderDescription, segmentOf } from '../src/art/ani.js';
import { lintDraft } from '../src/art/lint.js';
import { ArtRegistryService } from '../src/art/registry.js';
import { ArtDraftStore } from '../src/art/drafts.js';
import { buildExport } from '../src/art/export.js';
import { createZip } from '../src/art/zip.js';
import { readZip } from '../src/art/zip.js';
import { buildArtJar, findBaseJar } from '../src/art/jar.js';
import { registerArtRoutes } from '../src/art/routes.js';

const REPO = path.resolve(process.cwd(), '..', '..');
const ANI = path.join(REPO, 'jar', 'ani');
const ASSETS = path.join(REPO, 'server', 'assets');
const TILES = path.join(REPO, 'jar', 'm', '6k');
const hasAni = fs.existsSync(path.join(ANI, '99'));

function palette(n: number): ArtPaletteColor[] {
  return Array.from({ length: n }, (_, i) => ({
    index: i, r: i * 20, g: 255 - i * 10, b: i * 5, a: i === 0 ? 0 : 255,
    hex: '#' + [i * 20, 255 - i * 10, i * 5].map(v => Math.max(0, v).toString(16).padStart(2, '0')).join(''),
  }));
}

describe('png codec', () => {
  it('索引色 PNG 编解码往返保持尺寸/位深/调色板/透明索引/像素', () => {
    const width = 13;
    const height = 9;
    const pal = palette(16);
    const indices = new Uint8Array(width * height);
    for (let i = 0; i < indices.length; i++) indices[i] = i % 16;
    const png = encodeIndexedPng({
      width, height, bitDepth: 4,
      palette: pal.map(p => [p.r, p.g, p.b]),
      trns: pal.map(p => p.a),
      indices,
    });
    const meta = readMeta(png);
    expect(meta).toMatchObject({ width, height, bitDepth: 4, colorType: 3, paletteSize: 16, trnsSize: 16 });
    const decoded = decodeIndexedPng(png);
    expect([...decoded.indices]).toEqual([...indices]);
    expect(decoded.palette.length).toBe(16);
    expect(decoded.trns[0]).toBe(0);
    const rgba = decodePngRgba(png);
    expect(rgba.rgba[3]).toBe(0);
    expect(rgba.rgba[7]).toBe(255);
  });

  it('拒绝把 RGBA 当索引色解码', () => {
    const png = encodeRgbaPng(2, 2, new Uint8Array(16).fill(128));
    expect(() => decodeIndexedPng(png)).toThrow(/不是索引色/);
    expect(decodePngRgba(png).width).toBe(2);
  });
});

describe('lint', () => {
  const template = {
    id: 'sprite:1', width: 4, height: 4, bitDepth: 4, palette: palette(4),
    trns: [0, 255, 255, 255],
    records: [{ key: 1, sx: 0, sy: 0, sw: 4, sh: 4 }],
  };
  const good = new Uint8Array(16).fill(1);

  it('合法草稿通过', () => {
    const r = lintDraft(template, { width: 4, height: 4, bitDepth: 4, palette: template.palette, trns: template.trns, indices: good });
    expect(r.ok).toBe(true);
    expect(r.stats.opaque).toBe(16);
  });

  it('尺寸/位深/调色板/透明索引/越界索引都会拦下', () => {
    expect(lintDraft(template, { width: 5, height: 4, bitDepth: 4, palette: template.palette, trns: template.trns, indices: good }).errors.map(e => e.rule)).toContain('canvas-size');
    expect(lintDraft(template, { width: 4, height: 4, bitDepth: 8, palette: template.palette, trns: template.trns, indices: good }).errors.map(e => e.rule)).toContain('bit-depth');
    const changedPal = template.palette.map(p => ({ ...p, r: p.r + 1 }));
    expect(lintDraft(template, { width: 4, height: 4, bitDepth: 4, palette: changedPal, trns: template.trns, indices: good }).errors.map(e => e.rule)).toContain('palette-lock');
    expect(lintDraft(template, { width: 4, height: 4, bitDepth: 4, palette: template.palette, trns: [255, 255, 255, 255], indices: good }).errors.map(e => e.rule)).toContain('trns-lock');
    const bad = new Uint8Array(16);
    bad[3] = 9;
    expect(lintDraft(template, { width: 4, height: 4, bitDepth: 4, palette: template.palette, trns: template.trns, indices: bad }).errors.map(e => e.rule)).toContain('palette-range');
  });
});

describe('ani 数据链（需要仓库内 jar/ani）', () => {
  it.skipIf(!hasAni)('解析索引表 / 精灵 / 动画描述', () => {
    const lib = new AniLibrary(ANI);
    expect(lib.available).toBe(true);
    const sprites = lib.sprites();
    expect(sprites.length).toBeGreaterThan(400);
    const s7012 = sprites.find(s => s.id === 7012);
    expect(s7012).toMatchObject({ width: 35, height: 33, bitDepth: 4, segment: 7000 });
    expect(s7012!.records.length).toBe(9);
    const desc = lib.description(406);
    expect(desc?.layers.length).toBe(5);
    expect(desc?.frames.length).toBe(25);
    expect(lib.models().length).toBe(19);
  });

  it.skipIf(!hasAni)('partCode 替换与 ar.a() 规则一致', () => {
    expect(segmentOf(7012)).toBe(7000);
    expect(applyPart(1, 0, 7012)).toMatchObject({ id: 7012, hidden: false });
    expect(applyPart(1, 1, 7012)).toMatchObject({ id: 7013 });
    expect(applyPart(1, 0, 8404)).toMatchObject({ hidden: true });
    expect(applyPart(1, 4, 8404)).toMatchObject({ id: 8404, hidden: false });
    expect(applyPart(1, 8, 8404)).toMatchObject({ id: 8405, hidden: false });
    expect(applyPart(6, 4, 3436)).toMatchObject({ id: 8424 });
    expect(applyPart(7, 8, 3436)).toMatchObject({ id: 8429 });
  });

  it.skipIf(!hasAni)('渲染模型 6 的第一帧，画布与 draw call 合理', () => {
    const lib = new AniLibrary(ANI);
    const r = renderActor(lib, 6, 0, 0, 0);
    expect(r).not.toBeNull();
    expect(r!.meta.frameCount).toBe(25);
    expect(r!.meta.width).toBeGreaterThan(40);
    expect(r!.meta.height).toBeGreaterThan(40);
    expect(r!.meta.drawCalls).toBeGreaterThan(0);
    expect(r!.image.rgba.some(v => v > 0)).toBe(true);
  });

  it.skipIf(!hasAni)('玩家基础体 200/300/500/600 与 face 规则', () => {
    const lib = new AniLibrary(ANI);
    for (const id of [200, 300, 500, 600]) {
      const desc = lib.description(id);
      expect(desc).not.toBeNull();
      const r = renderDescription(lib, id, 0, 0, 1);
      expect(r).not.toBeNull();
      expect(r!.meta.descId).toBe(id);
      expect(r!.meta.drawCalls).toBeGreaterThan(0);
    }
    // face 只影响 0 段：face=1 → sprite 4；face=0 → 隐藏 0 段
    const f1 = renderDescription(lib, 200, 0, 0, 1)!;
    const f0 = renderDescription(lib, 200, 0, 0, 0)!;
    const seg0f1 = f1.meta.layers.filter(l => l.segment === 0);
    const seg0f0 = f0.meta.layers.filter(l => l.segment === 0);
    expect(seg0f1.every(l => l.replacedTo === 4 || l.hidden)).toBe(true);
    expect(seg0f0.every(l => l.hidden)).toBe(true);
    // JAR 里 face 2/3 缺 /ani/2k 记录 → 渲染时该层隐藏，不能假装有图
    const f2 = renderDescription(lib, 200, 0, 0, 2)!;
    expect(f2.meta.layers.filter(l => l.segment === 0).every(l => l.hidden)).toBe(true);
  });

  it.skipIf(!hasAni)('模板库包含精灵/描述/瓦片/素材', () => {
    const reg = new ArtRegistryService({ aniDir: ANI, assetsDir: ASSETS, tileFile: TILES });
    const list = reg.summaries();
    expect(list.some(t => t.id === 'sprite:7012' && t.editable)).toBe(true);
    expect(list.some(t => t.id === 'desc:406' && t.kind === 'description')).toBe(true);
    expect(list.filter(t => t.kind === 'tile').length).toBe(45);
    expect(list.some(t => t.kind === 'asset')).toBe(true);
    const detail = reg.detail('sprite:7012');
    expect(detail?.palette.length).toBeGreaterThan(1);
    expect(Buffer.from(detail!.indicesBase64, 'base64').length).toBe(35 * 33);
    expect(reg.detail('asset:../../etc/passwd')).toBeNull();
    expect(reg.pngFor('asset:../../etc/passwd')).toBeNull();
  });

  it('缺少 ani 目录时模板库降级而不是 500', () => {
    const reg = new ArtRegistryService({ aniDir: '/tmp/definitely-no-ani', assetsDir: ASSETS, tileFile: TILES });
    const r = reg.registry();
    expect(r.aniAvailable).toBe(false);
    expect(r.counts.imageSprites).toBe(0);
    expect(r.models.length).toBe(0);
    expect(r.warnings.some(w => w.includes('找不到 JAR ani'))).toBe(true);
    expect(r.counts.tiles).toBeGreaterThan(0);
  });
});

describe('导出与路由', () => {
  it('zip 头与条目名正确', () => {
    const zip = createZip([{ name: 'manifest.json', data: '{}' }, { name: 'ani/7012', data: Buffer.from([1, 2, 3]) }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.includes(Buffer.from('manifest.json'))).toBe(true);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  });

  it('zip deflate 读回一致', () => {
    const zip = createZip([{ name: 'a.txt', data: 'hello hello hello' }], { deflate: true });
    const entries = readZip(zip);
    expect(entries[0].name).toBe('a.txt');
    expect(entries[0].data.toString()).toBe('hello hello hello');
  });

  it.skipIf(!hasAni || !findBaseJar(REPO))('P2：把修改后的 sprite 注入 JAR 并读回校验', () => {
    const lib = new AniLibrary(ANI);
    const slice = lib.slice(0, 7012)!;
    const indexed = decodeIndexedPng(slice.buffer);
    indexed.indices[10] = 1;
    const png = encodeIndexedPng({
      width: indexed.header.width,
      height: indexed.header.height,
      bitDepth: indexed.header.bitDepth,
      palette: indexed.palette,
      trns: indexed.trns,
      indices: indexed.indices,
    });
    const base = findBaseJar(REPO)!;
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-jar-'));
    const report = buildArtJar({ baseJarPath: base, artifacts: [{ spriteId: 7012, png }], outputDir: outDir });
    expect(report.ok).toBe(true);
    expect(report.verification.ok).toBe(true);
    expect(report.verification.affectedSpritesVerified).toBe(1);
    expect(report.containers[0].container).toBe(20);
    expect(report.containers[0].offsetChanges.some(x => x.id === 7012)).toBe(true);
    // 输出的 JAR 能被 zip 读取，且 ani/20 长度变化后 ani/99 偏移已更新
    const zip = readZip(fs.readFileSync(report.outputJar));
    const names = new Set(zip.map(e => e.name));
    expect(names.has('ani/20')).toBe(true);
    expect(names.has('ani/99')).toBe(true);
    const newSprite = lib.slice(0, 7012)!;
    expect(newSprite.length).toBeGreaterThan(0);
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it.skipIf(!hasAni)('草稿保存 → linter → 导出资产包', async () => {
    const reg = new ArtRegistryService({ aniDir: ANI, assetsDir: ASSETS, tileFile: TILES });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-art-'));
    const store = new ArtDraftStore(dir);
    const detail = reg.detail('sprite:7012')!;
    const indices = Buffer.from(detail.indicesBase64, 'base64');
    indices[10] = 1;
    const saved = store.save({
      name: '测试草稿', templateId: 'sprite:7012', width: detail.width!, height: detail.height!,
      bitDepth: detail.bitDepth!, palette: detail.palette, trns: detail.trns,
      indicesBase64: indices.toString('base64'), lintOk: true,
    });
    expect(store.list().length).toBe(1);
    expect(store.get(saved.id)?.name).toBe('测试草稿');
    const result = buildExport(reg, [saved]);
    expect(result.draftCount).toBe(1);
    expect(result.errors.length).toBe(0);
    expect(result.buffer.includes(Buffer.from('ani/7012'))).toBe(true);
    expect(result.buffer.includes(Buffer.from('manifest.json'))).toBe(true);
    expect(result.buffer.includes(Buffer.from('anim/401.bin'))).toBe(true);
    expect(store.delete(saved.id)).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.skipIf(!hasAni)('HTTP：registry / preview / actor / drafts / export', async () => {
    const app = Fastify();
    const reg = new ArtRegistryService({ aniDir: ANI, assetsDir: ASSETS, tileFile: TILES });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-art-http-'));
    await registerArtRoutes(app, reg, new ArtDraftStore(dir), {
      jarDir: path.join(dir, 'jars'),
      activeJar: path.join(dir, 'art.jar'),
      repoRoot: REPO,
    });

    const registry = await app.inject({ method: 'GET', url: '/studio/api/art/registry' });
    expect(registry.statusCode).toBe(200);
    expect(registry.json().counts.imageSprites).toBeGreaterThan(400);

    const preview = await app.inject({ method: 'GET', url: '/studio/api/art/preview?template=sprite:7012' });
    expect(preview.statusCode).toBe(200);
    expect(preview.headers['content-type']).toContain('image/png');
    expect(preview.rawPayload.subarray(0, 4).toString('hex')).toBe('89504e47');

    const actor = await app.inject({ method: 'GET', url: '/studio/api/art/actor.png?model=6&gender=0&partCode=4&frame=2' });
    expect(actor.statusCode).toBe(200);
    expect(actor.rawPayload.length).toBeGreaterThan(500);

    const parts = await app.inject({ method: 'GET', url: '/studio/api/art/parts?model=6&gender=0' });
    expect(parts.json().variants.length).toBe(16);

    // sprite → 描述反向索引：7012 与同组 7013 都应该命中 desc 401。
    const usage = await app.inject({ method: 'GET', url: '/studio/api/art/usage?sprite=7012' });
    expect(usage.statusCode).toBe(200);
    expect(usage.json().segment).toBe(7000);
    expect((usage.json().descriptions as Array<{ id: number }>).some(d => d.id === 401)).toBe(true);
    const variantUsage = await app.inject({ method: 'GET', url: '/studio/api/art/usage?sprite=7013' });
    expect((variantUsage.json().descriptions as Array<{ id: number }>).some(d => d.id === 401)).toBe(true);

    const detail = (await app.inject({ method: 'GET', url: '/studio/api/art/template?template=sprite:7012' })).json();
    const indices = Buffer.from(detail.indicesBase64, 'base64');
    indices[0] = 1;
    const saved = await app.inject({
      method: 'POST', url: '/studio/api/art/drafts',
      payload: {
        name: 'HTTP 草稿', templateId: 'sprite:7012', width: detail.width, height: detail.height,
        bitDepth: detail.bitDepth, indicesBase64: indices.toString('base64'),
      },
    });
    expect(saved.statusCode).toBe(200);
    const draftId = saved.json().draft.id;
    const lint = await app.inject({
      method: 'POST', url: '/studio/api/art/lint',
      payload: { templateId: 'sprite:7012', indicesBase64: indices.toString('base64') },
    });
    expect(lint.json().ok).toBe(true);
    const exported = await app.inject({ method: 'POST', url: '/studio/api/art/export', payload: { ids: [draftId] } });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-type']).toBe('application/zip');
    expect(exported.rawPayload.readUInt32LE(0)).toBe(0x04034b50);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});