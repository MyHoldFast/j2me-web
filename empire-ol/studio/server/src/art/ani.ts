import fs from 'node:fs';
import path from 'node:path';
import type { ArtSegment, ArtSpriteRecord } from '@empire/studio-shared';
import { decodeIndexedPng, decodePngRgba, readMeta, indexedToRgba, type RgbaImage } from './png.js';

// 复刻 ai.c()/ar.a() 的资源寻址与部件替换规则。
// 数据源：JAR 内 /ani/99（三张 (id, offset) 索引表）、/ani/1k（精灵 id 表）、
// /ani/2k（逐精灵帧记录）、/ani/20-37（角色帧图集）、/ani/0-17（动画描述）、
// /ani/60-63（武器/附加图层图集）。

export const ANI_FILES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
  20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37,
  60, 61, 62, 63,
] as const;

interface Table {
  ids: number[];
  offsets: number[];
}

export interface AniLayerDef {
  key: number;
  spriteId: number;
}

export interface AniFrameEntry {
  layerKey: number;
  recordKey: number;
  x: number;
  y: number;
}

export interface AniDescription {
  id: number;
  container: number;
  layers: AniLayerDef[];
  frames: AniFrameEntry[][];
  /** 尾部的 j 表与 patch 数量，解析失败时为 null。 */
  jCount: number | null;
  patchCount: number | null;
  bytes: number;
}

export interface AniSlice {
  buffer: Buffer;
  container: number;
  offset: number;
  length: number;
}

export interface SpriteInfo {
  id: number;
  table: 0 | 2;
  container: number;
  bytes: number;
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  paletteSize: number;
  trnsSize: number;
  segment: ArtSegment;
  records: ArtSpriteRecord[];
}

function readTables(dir: string): Table[] {
  const raw = fs.readFileSync(path.join(dir, '99'));
  const tables: Table[] = [];
  let off = 0;
  for (let t = 0; t < 3; t++) {
    if (off + 2 > raw.length) throw new Error('ani/99 表头越界');
    const count = raw.readUInt16BE(off);
    off += 2;
    if (off + count * 4 > raw.length) throw new Error('ani/99 索引越界');
    const ids: number[] = [];
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(raw.readUInt16BE(off));
      offsets.push(raw.readUInt16BE(off + 2));
      off += 4;
    }
    tables.push({ ids, offsets });
  }
  return tables;
}

function readSpriteIds(dir: string): number[] {
  const raw = fs.readFileSync(path.join(dir, '1k'));
  const count = raw.readUInt16BE(0);
  const ids: number[] = [];
  for (let i = 0; i < count; i++) ids.push(raw.readUInt16BE(2 + i * 2));
  return ids;
}

function readSpriteBlobs(dir: string, ids: number[]): Map<number, Buffer> {
  const raw = fs.readFileSync(path.join(dir, '2k'));
  let off = 0;
  const count = raw.readUInt16BE(off);
  off += 2;
  const blobs = new Map<number, Buffer>();
  for (let i = 0; i < count; i++) {
    const len = raw.readUInt16BE(off);
    off += 2;
    const id = ids[i];
    if (id !== undefined) blobs.set(id, raw.subarray(off, off + len));
    off += len;
  }
  return blobs;
}

export function containerFor(table: 0 | 1 | 2, id: number): number {
  if (table === 2) return id <= 1171 ? 60 : id <= 3399 ? 61 : id <= 6000 ? 62 : 63;
  if (table === 1) {
    if (id >= 3000) return 17;
    if (id >= 2000) return 16;
    if (id >= 1000) return 15;
    if (id >= 800) return 14;
    if (id >= 700) return id <= 707 ? 6 : id <= 712 ? 7 : 8;
    if (id >= 600) return id <= 615 ? 3 : id <= 621 ? 4 : 5;
    if (id >= 500) return id <= 515 ? 0 : id <= 521 ? 1 : 2;
    if (id >= 400) return 11;
    if (id >= 300) return 10;
    if (id >= 200) return 9;
    return id <= 117 ? 12 : 13;
  }
  if (id < 1000) return 25;
  if (id < 2000) return id <= 1118 ? 30 : 31;
  if (id < 3000) return 22;
  if (id < 5000) {
    if (id <= 3330) return 26;
    if (id <= 3554) return 27;
    if (id < 3860) return 28;
    return 29;
  }
  if (id < 6000) return 23;
  if (id < 7000) return 24;
  if (id < 8000) return id <= 7036 ? 20 : 21;
  if (id < 9000) return id <= 8430 ? 36 : 37;
  if (id < 11000) return id <= 10016 ? 32 : 33;
  if (id < 29000) return 34;
  if (id < 30000) return 22;
  return 35;
}

/** ai.c() 对少数容器做的 +1/+2 修正。 */
function idCorrection(container: number): number {
  return container === 33 || container === 1 || container === 4 || container === 7 || container === 13
    ? 1
    : container === 2 || container === 5 || container === 8 ? 2 : 0;
}

/** ar.a(short) 的索引段。 */
export function segmentOf(id: number): ArtSegment {
  if (id < 1000) return 0;
  if (id < 2000) return 1000;
  if (id < 3000) return 2000;
  if (id < 5000) return 3000;
  if (id < 6000) return 5000;
  if (id < 7000) return 6000;
  if (id < 8000) return 7000;
  if (id < 9000) return 8000;
  if (id < 10000) return 9000;
  if (id < 11000) return 10000;
  if (id < 13000) return 11000;
  if (id < 23000) return 13000;
  if (id < 28000) return 23000;
  if (id < 29000) return 28000;
  if (id < 30000) return 29000;
  return 30000;
}

/** 按 ar.a(byte model, int partCode, boolean gender) 的规则替换某图层引用的 sprite。 */
export function applyPart(model: number, partCode: number, spriteId: number): {
  id: number;
  hidden: boolean;
  segment: ArtSegment;
} {
  const segment = segmentOf(spriteId);
  const variant = partCode & 3;
  const group = (partCode >> 2) & 3;
  let out = spriteId;
  if (segment === 7000) {
    out = spriteId + variant;
  } else if (segment === 8000) {
    const is84 = spriteId >= 8400;
    if (group === 0) {
      if (spriteId !== 8044) return { id: spriteId, hidden: true, segment };
    } else if (is84) {
      out = spriteId + (group - 1);
    }
  } else if (segment === 3000 && (model === 6 || model === 7) && group > 0) {
    out = 8400 + (model << 2) + (group - 1);
  }
  return { id: out, hidden: false, segment };
}

export class AniLibrary {
  readonly dir: string;
  private tables: Table[] | null = null;
  private spriteIds: number[] | null = null;
  private blobs: Map<number, Buffer> | null = null;
  private files = new Map<number, Buffer>();
  private images = new Map<number, RgbaImage | null>();
  private descriptions = new Map<number, AniDescription | null>();
  private spriteInfoCache: SpriteInfo[] | null = null;
  readonly warnings: string[] = [];

  constructor(aniDir: string) {
    this.dir = aniDir;
  }

  get available(): boolean {
    return fs.existsSync(path.join(this.dir, '99')) && fs.existsSync(path.join(this.dir, '1k')) && fs.existsSync(path.join(this.dir, '2k'));
  }

  private ensure(): void {
    if (this.tables) return;
    if (!this.available) throw new Error(`找不到 JAR ani 资源：${this.dir}`);
    this.tables = readTables(this.dir);
    this.spriteIds = readSpriteIds(this.dir);
    this.blobs = readSpriteBlobs(this.dir, this.spriteIds);
  }

  file(n: number): Buffer {
    let buf = this.files.get(n);
    if (!buf) {
      buf = fs.readFileSync(path.join(this.dir, String(n)));
      this.files.set(n, buf);
    }
    return buf;
  }

  slice(table: 0 | 1 | 2, id: number): AniSlice | null {
    this.ensure();
    const t = this.tables![table];
    const container = containerFor(table, id);
    const lookupId = id + idCorrection(container);
    let lo = 0;
    let hi = t.ids.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = t.ids[mid];
      if (v === lookupId) {
        const start = t.offsets[mid];
        let end: number;
        const next = t.ids[mid + 1];
        if (next !== undefined && containerFor(table, next) === containerFor(table, lookupId) && t.offsets[mid + 1] > start) {
          end = t.offsets[mid + 1];
        } else {
          end = this.file(container).length;
        }
        if (end <= start) end = this.file(container).length;
        const buf = this.file(container).subarray(start, end);
        return { buffer: buf, container, offset: start, length: buf.length };
      }
      if (v < lookupId) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  /** 精灵的帧记录（/ani/2k）。 */
  records(id: number): ArtSpriteRecord[] {
    if (!this.available) return [];
    this.ensure();
    const blob = this.blobs!.get(id);
    if (!blob || blob.length < 1) return [];
    const count = blob[0];
    const out: ArtSpriteRecord[] = [];
    for (let i = 0; i < count; i++) {
      const off = 1 + i * 5;
      if (off + 4 >= blob.length) break;
      out.push({
        key: blob[off],
        sx: blob[off + 1],
        sy: blob[off + 2],
        sw: blob[off + 3],
        sh: blob[off + 4],
      });
    }
    return out;
  }

  /** 精灵实际出图：id & 3 的武器/附加图层使用 /ani/60-63 的调色板覆盖。 */
  image(id: number): RgbaImage | null {
    if (!this.available) return null;
    if (this.images.has(id)) return this.images.get(id) ?? null;
    let out: RgbaImage | null = null;
    try {
      const variant = id & 3;
      const composite = variant > 0 && (id < 8000 || id >= 28000);
      if (composite) {
        const base = this.slice(0, id - variant);
        const overlay = this.slice(2, id);
        if (base) {
          const indexed = decodeIndexedPng(base.buffer);
          if (overlay && overlay.length > 0) {
            const count = Math.min(Math.floor(overlay.length / 3), indexed.palette.length);
            for (let i = 0; i < count; i++) {
              indexed.palette[i] = [overlay.buffer[i * 3], overlay.buffer[i * 3 + 1], overlay.buffer[i * 3 + 2]];
            }
          }
          out = indexedToRgba(indexed);
        }
      } else {
        const slice = this.slice(0, id);
        if (slice) out = decodePngRgba(slice.buffer);
      }
    } catch {
      out = null;
    }
    this.images.set(id, out);
    return out;
  }

  description(id: number): AniDescription | null {
    if (!this.available) return null;
    if (this.descriptions.has(id)) return this.descriptions.get(id) ?? null;
    let out: AniDescription | null = null;
    try {
      const slice = this.slice(1, id);
      if (slice) out = parseDescription(id, slice.buffer, slice.container);
    } catch {
      out = null;
    }
    this.descriptions.set(id, out);
    return out;
  }

  /** 所有可作为编辑模板的精灵（图像表），带元数据。 */
  sprites(): SpriteInfo[] {
    if (this.spriteInfoCache) return this.spriteInfoCache;
    if (!this.available) return [];
    this.ensure();
    const out: SpriteInfo[] = [];
    for (const rawId of this.tables![0].ids) {
      const container = containerFor(0, rawId);
      const slice = this.slice(0, rawId);
      if (!slice || slice.length === 0) continue;
      if (!slice.buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
        // 非 4 倍数的 id 是「调色板变体」，出图走 base + /ani/60-63 覆盖，不是独立 PNG。
        if ((rawId & 3) !== 0) continue;
        this.warnings.push(`sprite ${rawId}（ani/${container}@${slice.offset}）不是 PNG 起点`);
        continue;
      }
      try {
        const meta = readMeta(slice.buffer);
        out.push({
          id: rawId,
          table: 0,
          container,
          bytes: slice.length,
          width: meta.width,
          height: meta.height,
          bitDepth: meta.bitDepth,
          colorType: meta.colorType,
          paletteSize: meta.paletteSize,
          trnsSize: meta.trnsSize,
          segment: segmentOf(rawId),
          records: this.records(rawId),
        });
      } catch (e) {
        this.warnings.push(`sprite ${rawId}（ani/${container}@${slice.offset}）不是有效 PNG：${(e as Error).message}`);
      }
    }
    this.spriteInfoCache = out;
    return out;
  }

  /** /ani/60-63 的调色板覆盖数量（不是独立图片，供注册表统计）。 */
  overlayCount(): number {
    if (!this.available) return 0;
    this.ensure();
    return this.tables![2].ids.length;
  }

  /** 文件级元数据（43 个 JAR ani 文件）。 */
  fileInfo(n: number): {
    id: number; bytes: number; kind: 'image-atlas' | 'description' | 'weapon-atlas' | 'index' | 'unknown';
    width?: number; height?: number; bitDepth?: number; colorType?: number; paletteSize?: number; trnsSize?: number;
  } {
    const filePath = path.join(this.dir, String(n));
    if (!fs.existsSync(filePath)) return { id: n, bytes: 0, kind: 'unknown' };
    const buf = this.file(n);
    const kind = n >= 20 && n <= 37 ? 'image-atlas' : n >= 60 && n <= 63 ? 'weapon-atlas' : n <= 17 ? 'description' : 'unknown';
    if (kind === 'image-atlas' || kind === 'weapon-atlas') {
      try {
        const m = readMeta(buf);
        return { id: n, bytes: buf.length, kind, ...m };
      } catch {
        return { id: n, bytes: buf.length, kind: 'unknown' };
      }
    }
    return { id: n, bytes: buf.length, kind };
  }

  /** /ani/99 第 1 张表就是动画描述 id。 */
  descriptionIds(): number[] {
    if (!this.available) return [];
    this.ensure();
    return [...this.tables![1].ids];
  }

  models(): Array<{ model: number; maleDesc: number; femaleDesc: number; maleFrames: number; femaleFrames: number; maleLayers: number; femaleLayers: number }> {
    if (!this.available) return [];
    const out = [];
    for (let model = 1; model <= 19; model++) {
      const male = this.description(400 + model);
      const female = this.description(700 + model);
      if (!male && !female) continue;
      out.push({
        model,
        maleDesc: 400 + model,
        femaleDesc: 700 + model,
        maleFrames: male?.frames.length ?? 0,
        femaleFrames: female?.frames.length ?? 0,
        maleLayers: male?.layers.length ?? 0,
        femaleLayers: female?.layers.length ?? 0,
      });
    }
    return out;
  }

  /** 取描述模板里的像素索引，供编辑器派生。 */
  indexedSprite(id: number): ReturnType<typeof decodeIndexedPng> | null {
    if (!this.available) return null;
    const slice = this.slice(0, id);
    if (!slice) return null;
    try { return decodeIndexedPng(slice.buffer); } catch { return null; }
  }
}

function parseDescription(id: number, buf: Buffer, container: number): AniDescription {
  let p = 0;
  const u8 = (): number => {
    if (p >= buf.length) throw new Error('描述越界');
    return buf[p++];
  };
  const i16 = (): number => {
    if (p + 2 > buf.length) throw new Error('描述越界');
    const v = buf.readInt16BE(p);
    p += 2;
    return v;
  };
  const layerCount = u8();
  const layers: AniLayerDef[] = [];
  for (let i = 0; i < layerCount; i++) layers.push({ key: u8(), spriteId: i16() });
  const frameCount = u8();
  const frames: AniFrameEntry[][] = [];
  for (let i = 0; i < frameCount; i++) {
    const n = u8();
    const entries: AniFrameEntry[] = [];
    for (let j = 0; j < n; j++) {
      if (p + 4 > buf.length) throw new Error('帧记录越界');
      entries.push({
        layerKey: buf[p],
        recordKey: buf[p + 1],
        x: buf.readInt8(p + 2),
        y: buf.readInt8(p + 3),
      });
      p += 4;
    }
    frames.push(entries);
  }
  let jCount: number | null = null;
  let patchCount: number | null = null;
  try {
    jCount = u8();
    for (let i = 0; i < jCount; i++) {
      const n = u8();
      p += 2 + n * 2;
    }
    patchCount = u8();
    p += patchCount * 3;
  } catch {
    jCount = null;
    patchCount = null;
  }
  return { id, container, layers, frames, jCount, patchCount, bytes: buf.length };
}

export interface ActorRenderResult {
  image: RgbaImage;
  meta: {
    model: number;
    gender: 0 | 1;
    partCode: number;
    frameIndex: number;
    frameCount: number;
    width: number;
    height: number;
    descId: number;
    layers: Array<{ key: number; spriteId: number; segment: ArtSegment; replacedTo: number; hidden: boolean }>;
    segments: ArtSegment[];
    drawCalls: number;
  };
}

export interface DescriptionRenderResult {
  image: RgbaImage;
  meta: {
    descId: number;
    face?: number;
    partCode: number;
    frameIndex: number;
    frameCount: number;
    width: number;
    height: number;
    layers: Array<{ key: number; spriteId: number; segment: ArtSegment; replacedTo: number; hidden: boolean }>;
    segments: ArtSegment[];
    drawCalls: number;
  };
}

/** 通用描述渲染：玩家基础体（200/300/500/600）和 NPC/怪物（400/700+model）都走这里。 */
export function renderDescription(
  lib: AniLibrary,
  descId: number,
  partCode: number,
  frameIndex: number,
  face?: number,
  partModel = 0,
): DescriptionRenderResult | null {
  const desc = lib.description(descId);
  if (!desc || desc.frames.length === 0) return null;
  const frame = Math.max(0, Math.min(desc.frames.length - 1, frameIndex));
  const layers = desc.layers.map(l => {
    const applied = applyPart(partModel, partCode, l.spriteId);
    let replacedTo = applied.id;
    let hidden = applied.hidden;
    if (face !== undefined && applied.segment === 0) {
      // bx.a(..., face, ...) 的 0 段规则：face=0 隐藏；face>0 → face*4。
      if (face === 0) hidden = true;
      else {
        replacedTo = face * 4;
        hidden = !lib.records(replacedTo).length || !lib.image(replacedTo);
      }
    }
    return { key: l.key, spriteId: l.spriteId, segment: applied.segment, replacedTo, hidden };
  });
  const layerByKey = new Map(layers.map((l, i) => [l.key, { ...l, index: i, def: desc.layers[i] }]));
  const imageFor = (layerKey: number): { img: RgbaImage | null; records: ArtSpriteRecord[] } => {
    const layer = layerByKey.get(layerKey);
    if (!layer) return { img: null, records: [] };
    if (layer.hidden) return { img: null, records: [] };
    const img = lib.image(layer.replacedTo) ?? lib.image(layer.spriteId);
    const records = lib.records(layer.replacedTo);
    return { img, records: records.length ? records : lib.records(layer.spriteId) };
  };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const fr of desc.frames) {
    for (const entry of fr) {
      const { img, records } = imageFor(entry.layerKey);
      if (!img) continue;
      const rect = pickRect(records, entry.recordKey, img);
      if (!rect) continue;
      minX = Math.min(minX, entry.x);
      minY = Math.min(minY, entry.y);
      maxX = Math.max(maxX, entry.x + rect.sw);
      maxY = Math.max(maxY, entry.y + rect.sh);
    }
  }
  if (!Number.isFinite(minX)) return null;
  const pad = 2;
  const width = Math.max(1, maxX - minX + pad * 2);
  const height = Math.max(1, maxY - minY + pad * 2);
  const rgba = new Uint8Array(width * height * 4);
  let drawCalls = 0;
  for (const entry of desc.frames[frame]) {
    const { img, records } = imageFor(entry.layerKey);
    if (!img) continue;
    const rect = pickRect(records, entry.recordKey, img);
    if (!rect) continue;
    drawCrop(rgba, width, height, img, rect, entry.x - minX + pad, entry.y - minY + pad);
    drawCalls++;
  }
  const segments = [...new Set(layers.filter(l => !l.hidden).map(l => l.segment))].sort((a, b) => a - b);
  return {
    image: { width, height, rgba },
    meta: {
      descId,
      face,
      partCode,
      frameIndex: frame,
      frameCount: desc.frames.length,
      width,
      height,
      layers,
      segments,
      drawCalls,
    },
  };
}

export function renderActor(
  lib: AniLibrary,
  model: number,
  gender: 0 | 1,
  partCode: number,
  frameIndex: number,
): ActorRenderResult | null {
  const descId = (gender ? 700 : 400) + model;
  const r = renderDescription(lib, descId, partCode, frameIndex, undefined, model);
  if (!r) return null;
  return {
    image: r.image,
    meta: {
      model,
      gender,
      partCode: r.meta.partCode,
      frameIndex: r.meta.frameIndex,
      frameCount: r.meta.frameCount,
      width: r.meta.width,
      height: r.meta.height,
      descId,
      layers: r.meta.layers,
      segments: r.meta.segments,
      drawCalls: r.meta.drawCalls,
    },
  };
}

function pickRect(records: ArtSpriteRecord[], key: number, img: RgbaImage): ArtSpriteRecord | null {
  const found = records.find(r => r.key === key) ?? records[0];
  if (!found) return { key, sx: 0, sy: 0, sw: img.width, sh: img.height };
  const sx = Math.max(0, Math.min(found.sx, img.width - 1));
  const sy = Math.max(0, Math.min(found.sy, img.height - 1));
  const sw = Math.max(1, Math.min(found.sw, img.width - sx));
  const sh = Math.max(1, Math.min(found.sh, img.height - sy));
  return { ...found, sx, sy, sw, sh };
}

function drawCrop(
  dst: Uint8Array, dw: number, dh: number, src: RgbaImage,
  rect: ArtSpriteRecord, dx: number, dy: number,
): void {
  for (let y = 0; y < rect.sh; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < rect.sw; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dw) continue;
      const si = ((rect.sy + y) * src.width + (rect.sx + x)) * 4;
      const a = src.rgba[si + 3];
      if (a === 0) continue;
      const di = (ty * dw + tx) * 4;
      if (a === 255) {
        dst[di] = src.rgba[si];
        dst[di + 1] = src.rgba[si + 1];
        dst[di + 2] = src.rgba[si + 2];
        dst[di + 3] = 255;
        continue;
      }
      const alpha = a / 255;
      dst[di] = Math.round(src.rgba[si] * alpha + dst[di] * (1 - alpha));
      dst[di + 1] = Math.round(src.rgba[si + 1] * alpha + dst[di + 1] * (1 - alpha));
      dst[di + 2] = Math.round(src.rgba[si + 2] * alpha + dst[di + 2] * (1 - alpha));
      dst[di + 3] = Math.max(dst[di + 3], a);
    }
  }
}