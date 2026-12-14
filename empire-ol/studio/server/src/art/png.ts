import zlib from 'node:zlib';

// 最小 PNG 编解码器：只做引擎会消费的格式。
// 支持读：color type 3（索引色，位深 1/2/4/8，带 PLTE/tRNS）、0/2/4/6 的 8/16 位图；
// 支持写：索引色 PNG（锁定调色板与透明索引）与 RGBA PNG（仅预览）。
// 不引入原生依赖，保证创作台在任何 Node 上都能跑。

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

export interface PngMeta extends PngHeader {
  /** PLTE 项数。 */
  paletteSize: number;
  /** tRNS 字节数。 */
  trnsSize: number;
}

export interface PngChunk {
  type: string;
  data: Buffer;
}

export interface IndexedPng {
  header: PngHeader;
  palette: Array<[number, number, number]>;
  /** 每个调色板索引的 alpha；缺省 255。 */
  trns: number[];
  /** 每像素一个索引。 */
  indices: Uint8Array;
}

export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export function isPng(buf: Buffer): boolean {
  return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG);
}

export function parseChunks(buf: Buffer): PngChunk[] {
  if (!isPng(buf)) throw new Error('不是 PNG（签名不匹配）');
  const chunks: PngChunk[] = [];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (off + 12 + len > buf.length) throw new Error(`PNG chunk ${type} 越界`);
    chunks.push({ type, data: buf.subarray(off + 8, off + 8 + len) });
    off += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

export function readMeta(buf: Buffer): PngMeta {
  const chunks = parseChunks(buf);
  const ihdr = chunks.find(c => c.type === 'IHDR');
  if (!ihdr || ihdr.data.length < 13) throw new Error('PNG 缺少 IHDR');
  const plte = chunks.find(c => c.type === 'PLTE');
  const trns = chunks.find(c => c.type === 'tRNS');
  return {
    width: ihdr.data.readUInt32BE(0),
    height: ihdr.data.readUInt32BE(4),
    bitDepth: ihdr.data[8],
    colorType: ihdr.data[9],
    interlace: ihdr.data[12],
    paletteSize: plte ? Math.floor(plte.data.length / 3) : 0,
    trnsSize: trns ? trns.data.length : 0,
  };
}

function decodeHeader(buf: Buffer): { chunks: PngChunk[]; header: PngHeader; bitsPerPixel: number; channels: number } {
  const chunks = parseChunks(buf);
  const ihdr = chunks.find(c => c.type === 'IHDR');
  if (!ihdr || ihdr.data.length < 13) throw new Error('PNG 缺少 IHDR');
  const header: PngHeader = {
    width: ihdr.data.readUInt32BE(0),
    height: ihdr.data.readUInt32BE(4),
    bitDepth: ihdr.data[8],
    colorType: ihdr.data[9],
    interlace: ihdr.data[12],
  };
  if (header.width <= 0 || header.height <= 0) throw new Error('PNG 尺寸非法');
  if (header.interlace !== 0) throw new Error('不支持隔行 PNG');
  const channels =
    header.colorType === 0 ? 1 :
      header.colorType === 2 ? 3 :
        header.colorType === 3 ? 1 :
          header.colorType === 4 ? 2 :
            header.colorType === 6 ? 4 : 0;
  if (!channels) throw new Error(`不支持的 PNG colorType=${header.colorType}`);
  if (![1, 2, 4, 8, 16].includes(header.bitDepth)) throw new Error(`不支持的 PNG bitDepth=${header.bitDepth}`);
  if (header.colorType !== 0 && header.colorType !== 3 && header.bitDepth < 8) {
    throw new Error('仅灰度/索引色允许 <8 位');
  }
  return { chunks, header, bitsPerPixel: channels * header.bitDepth, channels };
}

function unfilter(raw: Buffer, width: number, height: number, bitsPerPixel: number): Buffer {
  const rowBytes = Math.ceil(width * bitsPerPixel / 8);
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const out = Buffer.alloc(rowBytes * height);
  let pos = 0;
  let prev = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y++) {
    if (pos >= raw.length) throw new Error('PNG IDAT 数据不足');
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + rowBytes);
    if (row.length !== rowBytes) throw new Error('PNG 行数据不足');
    pos += rowBytes;
    const cur = Buffer.alloc(rowBytes);
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x] ?? 0;
      const c = x >= bpp ? prev[x - bpp] : 0;
      const v = row[x];
      let value: number;
      switch (filter) {
        case 0: value = v; break;
        case 1: value = v + a; break;
        case 2: value = v + b; break;
        case 3: value = v + ((a + b) >> 1); break;
        case 4: value = v + paeth(a, b, c); break;
        default: throw new Error(`未知 PNG filter=${filter}`);
      }
      cur[x] = value & 0xff;
    }
    cur.copy(out, y * rowBytes);
    prev = cur;
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function idat(chunks: PngChunk[]): Buffer {
  return Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => c.data));
}

function readPalette(chunks: PngChunk[]): { palette: Array<[number, number, number]>; trns: number[] } {
  const plte = chunks.find(c => c.type === 'PLTE');
  if (!plte) throw new Error('索引色 PNG 缺少 PLTE');
  const palette: Array<[number, number, number]> = [];
  for (let i = 0; i + 2 < plte.data.length; i += 3) {
    palette.push([plte.data[i], plte.data[i + 1], plte.data[i + 2]]);
  }
  const trnsChunk = chunks.find(c => c.type === 'tRNS');
  const trns: number[] = new Array(palette.length).fill(255);
  if (trnsChunk) {
    for (let i = 0; i < Math.min(trnsChunk.data.length, palette.length); i++) trns[i] = trnsChunk.data[i];
  }
  return { palette, trns };
}

export function decodeIndexedPng(buf: Buffer): IndexedPng {
  const { chunks, header } = decodeHeader(buf);
  if (header.colorType !== 3) throw new Error(`不是索引色 PNG（colorType=${header.colorType}）`);
  const { palette, trns } = readPalette(chunks);
  const raw = zlib.inflateSync(idat(chunks));
  const data = unfilter(raw, header.width, header.height, header.bitDepth);
  const rowBytes = Math.ceil(header.width * header.bitDepth / 8);
  const indices = new Uint8Array(header.width * header.height);
  const maxIndex = palette.length - 1;
  for (let y = 0; y < header.height; y++) {
    const row = data.subarray(y * rowBytes, (y + 1) * rowBytes);
    for (let x = 0; x < header.width; x++) {
      let idx: number;
      if (header.bitDepth === 8) idx = row[x];
      else if (header.bitDepth === 4) idx = (row[x >> 1] >> (x & 1 ? 0 : 4)) & 0x0f;
      else if (header.bitDepth === 2) idx = (row[x >> 2] >> (6 - ((x & 3) << 1))) & 0x03;
      else idx = (row[x >> 3] >> (7 - (x & 7))) & 0x01;
      if (idx > maxIndex) throw new Error(`像素索引 ${idx} 超出调色板 ${palette.length}`);
      indices[y * header.width + x] = idx;
    }
  }
  return { header, palette, trns, indices };
}

export function indexedToRgba(img: IndexedPng): RgbaImage {
  const out = new Uint8Array(img.header.width * img.header.height * 4);
  for (let i = 0; i < img.indices.length; i++) {
    const p = img.palette[img.indices[i]] ?? [0, 0, 0];
    out[i * 4] = p[0];
    out[i * 4 + 1] = p[1];
    out[i * 4 + 2] = p[2];
    out[i * 4 + 3] = img.trns[img.indices[i]] ?? 255;
  }
  return { width: img.header.width, height: img.header.height, rgba: out };
}

export function decodePngRgba(buf: Buffer): RgbaImage {
  const { chunks, header, bitsPerPixel, channels } = decodeHeader(buf);
  if (header.colorType === 3) return indexedToRgba(decodeIndexedPng(buf));
  const raw = zlib.inflateSync(idat(chunks));
  const data = unfilter(raw, header.width, header.height, bitsPerPixel);
  const out = new Uint8Array(header.width * header.height * 4);
  const bytesPerSample = header.bitDepth === 16 ? 2 : 1;
  const sample = (rowStart: number, x: number, c: number): number => {
    const off = rowStart + (x * channels + c) * bytesPerSample;
    return data[off] ?? 0;
  };
  const rowBytes = Math.ceil(header.width * bitsPerPixel / 8);
  for (let y = 0; y < header.height; y++) {
    const rowStart = y * rowBytes;
    for (let x = 0; x < header.width; x++) {
      const i = (y * header.width + x) * 4;
      if (header.colorType === 6) {
        out[i] = sample(rowStart, x, 0);
        out[i + 1] = sample(rowStart, x, 1);
        out[i + 2] = sample(rowStart, x, 2);
        out[i + 3] = sample(rowStart, x, 3);
      } else if (header.colorType === 2) {
        out[i] = sample(rowStart, x, 0);
        out[i + 1] = sample(rowStart, x, 1);
        out[i + 2] = sample(rowStart, x, 2);
        out[i + 3] = 255;
      } else if (header.colorType === 4) {
        const g = sample(rowStart, x, 0);
        out[i] = g; out[i + 1] = g; out[i + 2] = g;
        out[i + 3] = sample(rowStart, x, 1);
      } else {
        const g = sample(rowStart, x, 0);
        out[i] = g; out[i + 1] = g; out[i + 2] = g; out[i + 3] = 255;
      }
    }
  }
  return { width: header.width, height: header.height, rgba: out };
}

function packIndices(width: number, height: number, bitDepth: number, indices: Uint8Array): Buffer {
  const rowBytes = Math.ceil(width * bitDepth / 8);
  const out = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (rowBytes + 1);
    out[rowOff] = 0; // filter 0
    for (let x = 0; x < width; x++) {
      const v = indices[y * width + x];
      const bytePos = rowOff + 1 + (x * bitDepth >> 3);
      if (bitDepth === 8) out[bytePos] = v;
      else if (bitDepth === 4) out[bytePos] |= (x & 1) === 0 ? (v << 4) : v;
      else if (bitDepth === 2) out[bytePos] |= v << (6 - ((x & 3) << 1));
      else out[bytePos] |= v << (7 - (x & 7));
    }
  }
  return out;
}

export function encodeIndexedPng(opts: {
  width: number;
  height: number;
  bitDepth: number;
  palette: Array<[number, number, number]>;
  trns?: number[];
  indices: Uint8Array;
}): Buffer {
  const { width, height, bitDepth, palette, indices } = opts;
  if (indices.length !== width * height) throw new Error(`像素数量 ${indices.length} ≠ ${width}×${height}`);
  const max = 1 << bitDepth;
  if (palette.length === 0 || palette.length > max) throw new Error(`调色板 ${palette.length} 项超出 ${bitDepth} 位上限 ${max}`);
  for (const v of indices) if (v >= palette.length) throw new Error(`像素索引 ${v} 超出调色板 ${palette.length}`);
  const trns = opts.trns ?? [];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = 3;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const plte = Buffer.from(palette.flat());
  const chunks = [chunk('IHDR', ihdr), chunk('PLTE', plte)];
  if (trns.length > 0) chunks.push(chunk('tRNS', Buffer.from(trns.slice(0, palette.length))));
  chunks.push(chunk('IDAT', zlib.deflateSync(packIndices(width, height, bitDepth, indices))));
  chunks.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat([PNG_SIG, ...chunks]);
}

export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (rgba.length !== width * height * 4) throw new Error('RGBA 缓冲区尺寸不匹配');
  const rowBytes = width * 4;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowBytes + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * rowBytes, rowBytes).copy(raw, y * (rowBytes + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunks = [
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ];
  return Buffer.concat([PNG_SIG, ...chunks]);
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 把 RGBA 图缩放（最近邻），仅用于预览放大，不改变原始资产。 */
export function scaleRgba(img: RgbaImage, scale: number): RgbaImage {
  if (scale <= 1) return img;
  const { width, height, rgba } = img;
  const out = new Uint8Array(width * scale * height * scale * 4);
  for (let y = 0; y < height * scale; y++) {
    for (let x = 0; x < width * scale; x++) {
      const si = ((y / scale | 0) * width + (x / scale | 0)) * 4;
      const di = (y * width * scale + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return { width: width * scale, height: height * scale, rgba: out };
}