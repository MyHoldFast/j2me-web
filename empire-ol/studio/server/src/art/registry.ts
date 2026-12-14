import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ArtModelInfo, ArtRegistry, ArtSegment, ArtSpriteRecord,
  ArtTemplateDetail, ArtTemplateKind, ArtTemplateSummary,
} from '@empire/studio-shared';
import { AniLibrary, ANI_FILES, segmentOf } from './ani.js';
import { decodeIndexedPng, readMeta, type IndexedPng } from './png.js';

// 模板库（ART-SYSTEM 5.1）：所有新建美术从模板复制，不让人从空白画布开始。
// 模板来源：JAR 的 43 个 ani 文件 + 逐精灵切片 + 服务端 PNG + 原生 24×24 瓦片。

export interface ArtPaths {
  aniDir: string;
  assetsDir: string;
  tileFile: string;
}

export interface TileInfo {
  index: number;
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  paletteSize: number;
  trnsSize: number;
  png: Buffer;
}

export class ArtRegistryService {
  readonly lib: AniLibrary;
  private tilesCache: TileInfo[] | null = null;
  private assetCache: Array<{ rel: string; meta: ReturnType<typeof readMeta>; bytes: number }> | null = null;
  private summaryCache: ArtTemplateSummary[] | null = null;

  constructor(private readonly paths: ArtPaths) {
    this.lib = new AniLibrary(paths.aniDir);
  }

  get available(): boolean {
    return this.lib.available;
  }

  /** JAR ani 目录里的文件总数（43：18 张图集 + 25 个二进制/索引）。 */
  aniFileCount(): number {
    try {
      return fs.readdirSync(this.paths.aniDir).filter(f => !f.startsWith('.')).length;
    } catch {
      return 0;
    }
  }

  sprites(): ReturnType<AniLibrary['sprites']> {
    return this.lib.sprites();
  }

  tiles(): TileInfo[] {
    if (this.tilesCache) return this.tilesCache;
    const out: TileInfo[] = [];
    try {
      const raw = fs.readFileSync(this.paths.tileFile);
      const count = raw.readUInt16BE(0);
      let off = 2;
      for (let i = 0; i < count; i++) {
        const len = raw.readUInt16BE(off);
        off += 2;
        const png = raw.subarray(off, off + len);
        off += len;
        try {
          const m = readMeta(png);
          out.push({
            index: i, width: m.width, height: m.height, bitDepth: m.bitDepth,
            colorType: m.colorType, paletteSize: m.paletteSize, trnsSize: m.trnsSize, png,
          });
        } catch {
          // 单个瓦片损坏不影响其余模板
        }
      }
    } catch {
      // 没有 m/6k 时只有 ani 模板
    }
    this.tilesCache = out;
    return out;
  }

  assets(): Array<{ rel: string; meta: ReturnType<typeof readMeta>; bytes: number }> {
    if (this.assetCache) return this.assetCache;
    const out: Array<{ rel: string; meta: ReturnType<typeof readMeta>; bytes: number }> = [];
    const walk = (sub: string): void => {
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(path.join(this.paths.assetsDir, sub), { withFileTypes: true }); }
      catch { return; }
      for (const e of entries) {
        const rel = sub ? path.posix.join(sub, e.name) : e.name;
        if (e.isDirectory()) { walk(rel); continue; }
        if (!/\.png$/i.test(e.name)) continue;
        try {
          const full = path.join(this.paths.assetsDir, rel);
          const buf = fs.readFileSync(full);
          out.push({ rel, meta: readMeta(buf), bytes: buf.length });
        } catch {
          // 忽略损坏 PNG
        }
      }
    };
    walk('');
    this.assetCache = out.sort((a, b) => a.rel.localeCompare(b.rel));
    return this.assetCache;
  }

  models(): ArtModelInfo[] {
    return this.lib.models();
  }

  /** 列表页模板摘要（不含像素，避免一次下发几 MB）。 */
  summaries(): ArtTemplateSummary[] {
    if (this.summaryCache) return this.summaryCache;
    const out: ArtTemplateSummary[] = [];
    for (const s of this.sprites()) {
      out.push({
        id: `sprite:${s.id}`,
        kind: 'sprite',
        name: `sprite ${s.id}`,
        engineId: s.id,
        width: s.width,
        height: s.height,
        bitDepth: s.bitDepth,
        colorType: s.colorType,
        paletteSize: s.paletteSize,
        trnsSize: s.trnsSize,
        segment: s.segment,
        records: s.records,
        container: s.container,
        source: `jar/ani/${s.container}@${this.lib.slice(0, s.id)?.offset ?? 0}`,
        editable: s.colorType === 3,
        readonlyReason: s.colorType === 3 ? undefined : `colorType=${s.colorType} 不是索引色`,
        note: describeSegment(s.id, s.segment),
      });
    }
    for (const id of this.lib.descriptionIds()) {
      const d = this.lib.description(id);
      if (!d) continue;
      out.push({
        id: `desc:${id}`,
        kind: 'description',
        name: `动画描述 ${id}`,
        engineId: id,
        frameCount: d.frames.length,
        layerCount: d.layers.length,
        container: d.container,
        source: `jar/ani/${d.container}#desc ${id}`,
        editable: false,
        readonlyReason: '动画描述只做模板派生（ART-SYSTEM 5.3），在导出时原样带出',
      });
    }
    for (const n of ANI_FILES) {
      const info = this.lib.fileInfo(n);
      if (info.bytes === 0) continue;
      out.push({
        id: `file:${n}`,
        kind: 'file',
        name: `ani/${n}`,
        engineId: n,
        width: info.width,
        height: info.height,
        bitDepth: info.bitDepth,
        colorType: info.colorType,
        paletteSize: info.paletteSize,
        trnsSize: info.trnsSize,
        source: `jar/ani/${n}`,
        editable: false,
        readonlyReason: '文件级模板只用于核对格式；逐精灵请用 sprite 模板',
        note: info.kind,
      });
    }
    for (const a of this.assets()) {
      out.push({
        id: `asset:${a.rel}`,
        kind: 'asset',
        name: a.rel,
        width: a.meta.width,
        height: a.meta.height,
        bitDepth: a.meta.bitDepth,
        colorType: a.meta.colorType,
        paletteSize: a.meta.paletteSize,
        trnsSize: a.meta.trnsSize,
        source: `server/assets/${a.rel}`,
        editable: a.meta.colorType === 3,
        readonlyReason: a.meta.colorType === 3 ? undefined : '不是索引色 PNG，只能预览',
      });
    }
    for (const t of this.tiles()) {
      out.push({
        id: `tile:${t.index}`,
        kind: 'tile',
        name: `m/6k #${t.index}`,
        engineId: t.index,
        width: t.width,
        height: t.height,
        bitDepth: t.bitDepth,
        colorType: t.colorType,
        paletteSize: t.paletteSize,
        trnsSize: t.trnsSize,
        source: `jar/m/6k#${t.index}`,
        editable: false,
        readonlyReason: '瓦片图集由 /m/6k 容器管理；当前只做对照与导出参考',
      });
    }
    this.summaryCache = out;
    return out;
  }

  registry(): ArtRegistry {
    const templates = this.summaries();
    const warnings = [...this.lib.warnings];
    if (!this.lib.available) warnings.push(`找不到 JAR ani 资源：${this.paths.aniDir}`);
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      root: this.paths.aniDir,
      aniAvailable: this.lib.available,
      counts: {
        aniFiles: this.aniFileCount(),
        imageSprites: templates.filter(t => t.kind === 'sprite').length,
        descriptions: templates.filter(t => t.kind === 'description').length,
        models: this.models().length,
        assets: templates.filter(t => t.kind === 'asset').length,
        tiles: templates.filter(t => t.kind === 'tile').length,
      },
      models: this.models(),
      templates,
      warnings,
    };
  }

  /** 模板详情：像素 + 调色板 + 透明索引，供索引色编辑器加载。 */
  detail(id: string): ArtTemplateDetail | null {
    const parsed = parseTemplateId(id);
    if (!parsed) return null;
    const summary = this.summaries().find(t => t.id === id);
    if (!summary) return null;
    const detail: ArtTemplateDetail = {
      ...summary,
      palette: [],
      trns: [],
      indicesBase64: '',
      previewUrl: `/studio/api/art/preview?template=${encodeURIComponent(id)}`,
    };
    if (parsed.kind === 'sprite') {
      const slice = this.lib.slice(0, parsed.id);
      if (!slice) return null;
      const png = decodeIndexedPng(slice.buffer);
      fillPixels(detail, png);
      detail.layers = undefined;
    } else if (parsed.kind === 'asset') {
      const full = this.resolveAsset(parsed.value);
      if (!full || !fs.existsSync(full)) return null;
      const buf = fs.readFileSync(full);
      const meta = readMeta(buf);
      if (meta.colorType === 3) {
        fillPixels(detail, decodeIndexedPng(buf));
      }
    } else if (parsed.kind === 'tile') {
      const tile = this.tiles().find(t => t.index === parsed.id);
      if (!tile) return null;
      fillPixels(detail, decodeIndexedPng(tile.png));
    } else if (parsed.kind === 'desc') {
      const d = this.lib.description(parsed.id);
      if (!d) return null;
      detail.layers = d.layers.map(l => ({ key: l.key, spriteId: l.spriteId, segment: segmentOf(l.spriteId) }));
      detail.frames = d.frames;
    } else if (parsed.kind === 'file') {
      const info = this.lib.fileInfo(parsed.id);
      if (!info || info.bytes === 0) return null;
      if (info.kind === 'image-atlas' || info.kind === 'weapon-atlas') {
        try { fillPixels(detail, decodeIndexedPng(this.lib.file(parsed.id))); } catch { /* 文件可能是拼接图集 */ }
      }
    }
    return detail;
  }

  /** 直接取模板的原始 PNG（瓦片/素材/精灵，未放大）。 */
  pngFor(id: string): Buffer | null {
    const parsed = parseTemplateId(id);
    if (!parsed) return null;
    if (parsed.kind === 'sprite') {
      const slice = this.lib.slice(0, parsed.id);
      return slice ? Buffer.from(slice.buffer) : null;
    }
    if (parsed.kind === 'asset') {
      const full = this.resolveAsset(parsed.value);
      return full && fs.existsSync(full) ? fs.readFileSync(full) : null;
    }
    if (parsed.kind === 'tile') {
      const tile = this.tiles().find(t => t.index === parsed.id);
      return tile ? Buffer.from(tile.png) : null;
    }
    if (parsed.kind === 'file') {
      if (!this.lib.available) return null;
      const info = this.lib.fileInfo(parsed.id);
      if (!info || info.bytes === 0) return null;
      return Buffer.from(this.lib.file(parsed.id));
    }
    return null;
  }

  /** 精灵的 sha256，供导出 manifest 记录来源。 */
  sourceHash(id: string): string | null {
    const png = this.pngFor(id);
    return png ? crypto.createHash('sha256').update(png).digest('hex') : null;
  }

  /** 资产模板路径必须落在 assets 目录内，防止 ../ 读任意文件。 */
  private resolveAsset(rel: string): string | null {
    if (!rel || rel.includes('\0') || path.isAbsolute(rel)) return null;
    const root = path.resolve(this.paths.assetsDir);
    const full = path.resolve(root, rel);
    return full === root || full.startsWith(root + path.sep) ? full : null;
  }
}

function fillPixels(detail: ArtTemplateDetail, png: IndexedPng): void {
  detail.width = png.header.width;
  detail.height = png.header.height;
  detail.bitDepth = png.header.bitDepth;
  detail.colorType = png.header.colorType;
  detail.paletteSize = png.palette.length;
  detail.trnsSize = png.trns.filter((v, i) => v !== 255 && i < png.palette.length).length;
  detail.palette = png.palette.map((p, i) => ({
    index: i, r: p[0], g: p[1], b: p[2], a: png.trns[i] ?? 255,
    hex: '#' + [p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join(''),
  }));
  detail.trns = png.trns.slice(0, png.palette.length);
  detail.indicesBase64 = Buffer.from(png.indices).toString('base64');
}

export function parseTemplateId(id: string): { kind: ArtTemplateKind | 'desc'; value: string; id: number } | null {
  const idx = id.indexOf(':');
  if (idx <= 0) return null;
  const kind = id.slice(0, idx);
  const value = id.slice(idx + 1);
  if (kind === 'sprite' || kind === 'tile' || kind === 'file' || kind === 'desc') {
    const n = Number(value);
    if (!Number.isInteger(n)) return null;
    return { kind, value, id: n };
  }
  if (kind === 'asset') return { kind, value, id: -1 };
  return null;
}

function describeSegment(id: number, seg: ArtSegment): string {
  if (seg === 7000) return `7000 段：partCode 低 2 位控制换款（${id}..${id + 3}）`;
  if (seg === 8000) return `8000 段：partCode 高位组控制显隐/偏移（8044 恒显）`;
  if (seg === 3000) return `3000 段：model 6/7 专用，partCode 高位组切到 8400+`;
  return `${seg} 段：不参与 ar.a() 部件替换`;
}

export function templateIdForSprite(id: number): string {
  return `sprite:${id}`;
}

export function recordsHash(records: ArtSpriteRecord[]): string {
  return records.map(r => `${r.key}:${r.sx},${r.sy},${r.sw},${r.sh}`).join('|');
}