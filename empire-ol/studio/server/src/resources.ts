// APK 资源导入与复用。
//
// - 只抽取图片/音频，按原始路径分类（tile/sprite/monster/character/item/map/ui/audio/misc）。
// - 输出到 studio/resources/<packId>/files/，文件名扁平化，manifest 里保留 APK 原始路径。
// - 复用：
//     reuseProp()          → 复制到 server/assets 并写入 .data/props.json（游戏服务端启动时合并）
//     reuseTileResource()  → 复制到 server/assets，返回 {id,file} 供地图 resources 使用
//
// 安全：所有路径都通过 manifest 解析；输出名由服务端生成，不使用 APK 内的路径写盘。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  PropCatalogEntry, ResourceCategory, ResourceEntry, ResourcePack, ReusedProp, ReusedTileResource,
} from '@empire/studio-shared';
import { config } from './config.js';

const execFileAsync = promisify(execFile);

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|mid|midi)$/i;
const MAX_FILES = 10000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

interface ManifestFile extends ResourcePack {
  files: string[];
}

function packDir(id: string): string {
  return path.join(config.resourcesDir, id);
}

function packManifestPath(id: string): string {
  return path.join(packDir(id), 'manifest.json');
}

export function readPack(id: string): ManifestFile | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(packManifestPath(id), 'utf8')) as ManifestFile;
    if (!raw || raw.id !== id || !Array.isArray(raw.entries)) return null;
    return { ...raw, files: Array.isArray(raw.files) ? raw.files : [] };
  } catch {
    return null;
  }
}

export function listPacks(): ResourcePack[] {
  try {
    return fs.readdirSync(config.resourcesDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('.'))
      .flatMap(d => {
        const p = readPack(d.name);
        return p ? [stripFiles(p)] : [];
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } catch {
    return [];
  }
}

function stripFiles(p: ManifestFile): ResourcePack {
  const { files: _files, ...rest } = p;
  return rest;
}

export async function importApkPath(apkPath: string, displayName?: string, all = false): Promise<ResourcePack> {
  // 兼容 Finder/他人传来的带尾部空格文件名：原样与 trim 各试一次
  const candidates = [path.resolve(apkPath), path.resolve(apkPath.trim())];
  const abs = candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile()) || candidates[0];
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error(`APK 不存在：${abs}`);
  }
  if (!/\.(apk|zip)(\.\d+)?$/i.test(abs.trim())) throw new Error('只支持 .apk / .zip 文件');
  return importFromPath(abs, (displayName || path.basename(abs)).trim(), all);
}

export async function importApkBuffer(buf: Buffer, filename: string, all = false): Promise<ResourcePack> {
  if (!/\.(apk|zip)(\.\d+)?$/i.test(filename)) throw new Error('只支持 .apk / .zip 文件');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-apk-'));
  const tmp = path.join(tmpDir, 'upload.apk');
  try {
    fs.writeFileSync(tmp, buf);
    return await importFromPath(tmp, filename, all);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function importFromPath(apkPath: string, displayName: string, all = false): Promise<ResourcePack> {
  const { stdout } = await execFileAsync('unzip', ['-Z1', apkPath], { maxBuffer: 64 * 1024 * 1024 });
  const names = String(stdout).split('\n').map(s => s.trim()).filter(n => n && !n.endsWith('/'));
  // 默认只抽图片/音频；all=true 时导入 APK 内全部文件（dex/so/xml/配置等）
  const selected = (all ? names : names.filter(n =>
    IMAGE_EXT.test(n) || AUDIO_EXT.test(n) || /^assets\/ani\/\d+$/.test(n))).slice(0, MAX_FILES);
  if (selected.length === 0) {
    throw new Error('包里没有可导入的图片/音频资源');
  }

  const id = uniquePackId(displayName);
  const dir = packDir(id);
  const filesDir = path.join(dir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  const entries: ResourceEntry[] = [];
  let total = 0;
  for (const [i, entry] of selected.entries()) {
    if (total >= MAX_TOTAL_BYTES) break;
    let data: Buffer;
    try {
      const r = await execFileAsync('unzip', ['-p', apkPath, entry], {
        maxBuffer: MAX_FILE_BYTES + 1024,
        encoding: 'buffer',
      });
      data = r.stdout as unknown as Buffer;
    } catch {
      continue; // 单条损坏/超大不影响整包
    }
    if (!Buffer.isBuffer(data) || data.length === 0 || data.length > MAX_FILE_BYTES) continue;
    const kind = sniffKind(data);
    const isAni = /^assets\/ani\/\d+$/.test(entry);
    if (!all && isAni && !kind) continue;   // 仅媒体模式：CFB/未知格式留给动画帧工具
    const safeExt = kind ?? (path.posix.extname(entry).replace('.', '') || 'bin');
    const baseName = isAni ? `ani-${path.posix.basename(entry)}.${safeExt}` : path.posix.basename(entry);
    const flat = `${String(i).padStart(4, '0')}-${sanitizeName(baseName)}`;
    fs.writeFileSync(path.join(filesDir, flat), data);
    total += data.length;
    const dims = kind === 'png' || kind === 'jpg' ? imageSize(data) : null;
    entries.push({
      file: flat,
      path: entry,
      category: isAni && kind ? 'sprite' : categorize(entry, kind),
      bytes: data.length,
      ...(dims ? { width: dims.width, height: dims.height } : {}),
    });
  }

  if (entries.length === 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error('没有成功抽取到任何资源');
  }

  const categories: Partial<Record<ResourceCategory, number>> = {};
  for (const e of entries) categories[e.category] = (categories[e.category] ?? 0) + 1;

  const pack: ManifestFile = {
    id,
    name: displayName,
    source: apkPath,
    createdAt: new Date().toISOString(),
    count: entries.length,
    categories,
    entries,
    files: entries.map(e => e.file),
  };
  fs.writeFileSync(packManifestPath(id), JSON.stringify(pack, null, 2));
  return stripFiles(pack);
}

export function deletePack(id: string): boolean {
  const p = readPack(id);
  if (!p) return false;
  fs.rmSync(packDir(id), { recursive: true, force: true });
  return true;
}

/** 把资源包内的一张图复制到游戏素材目录，并登记为可下发的装饰（ap）。 */
export function reuseProp(packId: string, file: string): ReusedProp {
  const { pack, entry, src } = resolveEntry(packId, file);
  fs.mkdirSync(config.gameAssetsDir, { recursive: true });
  const target = uniqueAssetName(`apk_${pack.id}_${entry.file}`);
  fs.copyFileSync(src, path.join(config.gameAssetsDir, target));
  const props = readCustomProps();
  const id = Math.max(9007, ...props.map(p => Number(p.id) || 0)) + 1;
  const prop: PropCatalogEntry = {
    id,
    w: entry.width ?? 24,
    h: entry.height ?? 24,
    kind: 'apk',
    desc: `APK 导入 · ${path.posix.basename(entry.path)}`,
    files: [target],
  };
  props.push(prop);
  writeCustomProps(props);
  return { id, file: target, entry: prop };
}

/** 把前端裁好的一张 PNG 切片登记为装饰（props.json），供地图调色板直接使用。 */
export function registerSlicedProp(
  buf: Buffer,
  filename: string,
  desc?: string,
  opts?: { assetsDir?: string; propsFile?: string },
): ReusedProp {
  if (!buf || buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('切片必须是 PNG');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height) throw new Error('PNG 尺寸非法');
  const assetsDir = opts?.assetsDir ?? config.gameAssetsDir;
  const propsFile = opts?.propsFile ?? config.customPropsFile;
  fs.mkdirSync(assetsDir, { recursive: true });
  const safe = sanitizeName(filename) || 'slice.png';
  const name = /\.png$/i.test(safe) ? safe : `${safe}.png`;
  const target = uniqueAssetName(`slice_${name}`, assetsDir);
  fs.writeFileSync(path.join(assetsDir, target), buf);
  const props = readCustomProps(propsFile);
  const id = Math.max(9007, ...props.map(p => Number(p.id) || 0)) + 1;
  const prop: PropCatalogEntry = {
    id,
    w: width,
    h: height,
    kind: 'slice',
    desc: desc || `切片 · ${filename}`,
    files: [target],
  };
  props.push(prop);
  writeCustomProps(props, propsFile);
  return { id, file: target, entry: prop };
}

/** 把资源包内的一张图复制到游戏素材目录，作为地图地面贴图的 override。 */
export function reuseTileResource(packId: string, file: string, tileId: number): ReusedTileResource {
  if (!Number.isInteger(tileId) || tileId < 0) throw new Error('tileId 无效');
  const { entry, src } = resolveEntry(packId, file);
  fs.mkdirSync(config.gameAssetsDir, { recursive: true });
  const target = uniqueAssetName(`apk_tile_${sanitizeName(packId)}_${entry.file}`);
  fs.copyFileSync(src, path.join(config.gameAssetsDir, target));
  return { id: tileId, file: target };
}

export function readCustomProps(file = config.customPropsFile): PropCatalogEntry[] {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8')) as PropCatalogEntry[];
    return Array.isArray(list) ? list.filter(p => Number.isInteger(Number(p.id))) : [];
  } catch {
    return [];
  }
}

function writeCustomProps(props: PropCatalogEntry[], file = config.customPropsFile): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(props, null, 2));
  fs.renameSync(tmp, file);
}

function resolveEntry(packId: string, file: string): { pack: ManifestFile; entry: ResourceEntry; src: string } {
  const pack = readPack(packId);
  if (!pack) throw new Error('资源包不存在');
  const entry = pack.entries.find(e => e.file === file);
  if (!entry) throw new Error('资源不存在');
  const src = path.resolve(packDir(packId), 'files', entry.file);
  const root = path.resolve(packDir(packId), 'files');
  if (!src.startsWith(root + path.sep) || !fs.existsSync(src)) throw new Error('资源文件缺失');
  return { pack, entry, src };
}

function uniquePackId(displayName: string): string {
  const base = sanitizeName(path.basename(displayName).replace(/\.(apk|zip)(\.\d+)?$/i, '')) || 'apk';
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  let id = `${base}-${stamp}`;
  let n = 2;
  while (fs.existsSync(packDir(id))) id = `${base}-${stamp}-${n++}`;
  return id;
}

function uniqueAssetName(name: string, dir = config.gameAssetsDir): string {
  let candidate = name;
  let n = 2;
  const ext = path.extname(name);
  const stem = candidate.slice(0, candidate.length - ext.length);
  while (fs.existsSync(path.join(dir, candidate))) candidate = `${stem}-${n++}${ext}`;
  return candidate;
}

function sniffKind(buf: Buffer): 'png' | 'jpg' | 'gif' | 'webp' | null {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
}

function categorize(p: string, sniffed?: string | null): ResourceCategory {
  const s = p.toLowerCase();
  const ext = path.posix.extname(s);
  const isImage = !!sniffed || IMAGE_EXT.test(s);
  if (AUDIO_EXT.test(s)) return 'audio';
  if (isImage) {
    if (/(^|\/)(mipmap|drawable|res\/color|res\/anim)/.test(s)) return 'ui';
    if (/(^|\/)(ani|spr|frames?|animation)/.test(s)) return 'sprite';
    if (/(tile|terrain|ground)/.test(s)) return 'tile';
    if (/(monster|mob|enemy|boss)/.test(s)) return 'monster';
    if (/(character|role|player|npc|char)/.test(s)) return 'character';
    if (/(item|icon|equip|weapon|armor)/.test(s)) return 'item';
    if (/(map|world|scene|background|bg)/.test(s)) return 'map';
    return 'misc';
  }
  if (['.xml', '.html', '.txt', '.json', '.properties', '.ini', '.conf', '.md', '.csv', '.yml', '.yaml'].includes(ext)) return 'text';
  if (['.dex', '.jar', '.class', '.smali', '.kotlin_module'].includes(ext)) return 'code';
  if (['.so', '.a', '.odex', '.oat', '.vdex'].includes(ext)) return 'lib';
  if (['.zip', '.apk', '.7z', '.gz', '.tar', '.br', '.xz'].includes(ext)) return 'archive';
  if (['.dat', '.bin', '.arsc', '.img', '.pak', '.res'].includes(ext)) return 'binary';
  return 'binary';
}

/** 读取 PNG / JPEG / GIF / WebP 的像素尺寸；失败返回 null。 */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  try {
    // PNG
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // GIF
    if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    // WebP
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const type = buf.toString('ascii', 12, 16);
      if (type === 'VP8X') {
        return {
          width: 1 + (buf.readUIntLE(24, 3) & 0xffffff),
          height: 1 + (buf.readUIntLE(27, 3) & 0xffffff),
        };
      }
      if (type === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
      }
      if (type === 'VP8 ') {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
      return null;
    }
    // JPEG
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}
