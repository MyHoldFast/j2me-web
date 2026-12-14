import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { AniLibrary, containerFor } from './ani.js';
import { readZip, createZip } from './zip.js';
import { decodePngRgba, readMeta } from './png.js';

// P2：把导出的精灵图写回 JAR。
// 做法：按容器（ani/20-37）重新拼接所有 sprite 切片 → 重建 /ani/99 第 0 张偏移表
// → 替换 JAR 内的 ani/<container> 与 ani/99 → 再读回 JAR 做结构校验。
// 这解决「PNG 重编码后长度变化导致原地覆盖错位」的问题。

export interface Artifact {
  spriteId: number;
  png: Buffer;
  draftId?: string;
  templateId?: string;
}

export interface ContainerReport {
  container: number;
  beforeBytes: number;
  afterBytes: number;
  replaced: number[];
  offsetChanges: Array<{ id: number; before: number; after: number }>;
}

export interface JarBuildReport {
  ok: boolean;
  baseJar: string;
  baseJarBytes: number;
  outputJar: string;
  outputBytes: number;
  sha256: string;
  artifacts: Array<{ spriteId: number; bytes: number; sha256: string }>;
  containers: ContainerReport[];
  table0Entries: number;
  table0Updated: number;
  verification: {
    ok: boolean;
    sprites: number;
    descriptions: number;
    warnings: string[];
    affectedSpritesVerified: number;
    errors: string[];
  };
  warnings: string[];
  createdAt: string;
}

interface Tables {
  tables: Array<{ ids: number[]; offsets: number[] }>;
}

function parse99(buf: Buffer): Tables {
  const tables: Tables['tables'] = [];
  let off = 0;
  for (let t = 0; t < 3; t++) {
    if (off + 2 > buf.length) throw new Error('ani/99 表头越界');
    const count = buf.readUInt16BE(off);
    off += 2;
    if (off + count * 4 > buf.length) throw new Error('ani/99 索引越界');
    const ids: number[] = [];
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(buf.readUInt16BE(off));
      offsets.push(buf.readUInt16BE(off + 2));
      off += 4;
    }
    tables.push({ ids, offsets });
  }
  return { tables };
}

function serialize99(t: Tables): Buffer {
  const parts: Buffer[] = [];
  for (const table of t.tables) {
    const head = Buffer.alloc(2);
    head.writeUInt16BE(table.ids.length, 0);
    parts.push(head);
    for (let i = 0; i < table.ids.length; i++) {
      const row = Buffer.alloc(4);
      if (table.ids[i] > 0xffff || table.offsets[i] > 0xffff) {
        throw new Error(`ani/99 偏移超出 u16：id=${table.ids[i]} offset=${table.offsets[i]}`);
      }
      row.writeUInt16BE(table.ids[i], 0);
      row.writeUInt16BE(table.offsets[i], 2);
      parts.push(row);
    }
  }
  return Buffer.concat(parts);
}

export interface BuildJarOptions {
  baseJarPath: string;
  artifacts: Artifact[];
  outputDir: string;
}

export function buildArtJar(options: BuildJarOptions): JarBuildReport {
  const { baseJarPath, artifacts, outputDir } = options;
  const warnings: string[] = [];
  if (!artifacts.length) throw new Error('没有可写入 JAR 的美术资产');
  if (!fs.existsSync(baseJarPath)) throw new Error(`找不到基础 JAR：${baseJarPath}`);
  const baseJar = fs.readFileSync(baseJarPath);
  const entries = readZip(baseJar);
  const byName = new Map(entries.map(e => [e.name, e]));
  const table99 = byName.get('ani/99');
  if (!table99) throw new Error('基础 JAR 缺少 ani/99');
  const parsed = parse99(table99.data);
  const table0 = parsed.tables[0];
  const idToIndex = new Map<number, number>();
  table0.ids.forEach((id, i) => idToIndex.set(id, i));

  const replacements = new Map<number, Artifact>();
  for (const a of artifacts) {
    if (!idToIndex.has(a.spriteId)) throw new Error(`sprite ${a.spriteId} 不在 ani/99 第 0 张表中`);
    const meta = readMeta(a.png);
    if (meta.colorType !== 3) throw new Error(`sprite ${a.spriteId} 不是索引色 PNG`);
    replacements.set(a.spriteId, a);
  }

  const byContainer = new Map<number, number[]>();
  for (const id of table0.ids) {
    const c = containerFor(0, id);
    if (!byContainer.has(c)) byContainer.set(c, []);
    byContainer.get(c)!.push(id);
  }

  const containers: ContainerReport[] = [];
  const changedEntries = new Map<string, Buffer>();
  let updated = 0;

  for (const [container, ids] of byContainer) {
    const hit = ids.filter(id => replacements.has(id));
    if (!hit.length) continue;
    const name = `ani/${container}`;
    const fileEntry = byName.get(name);
    if (!fileEntry) throw new Error(`基础 JAR 缺少 ${name}`);
    const original = fileEntry.data;
    const chunks: Buffer[] = [];
    let cursor = 0;
    const offsetChanges: ContainerReport['offsetChanges'] = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const idx = idToIndex.get(id)!;
      const start = table0.offsets[idx];
      const nextId = ids[i + 1];
      const nextIdx = nextId !== undefined ? idToIndex.get(nextId)! : undefined;
      const end = nextIdx !== undefined && table0.offsets[nextIdx] > start ? table0.offsets[nextIdx] : original.length;
      const before = table0.offsets[idx];
      const replacement = replacements.get(id);
      const data = replacement ? replacement.png : original.subarray(start, Math.min(end, original.length));
      if (replacement) {
        table0.offsets[idx] = cursor;
        updated++;
        offsetChanges.push({ id, before, after: cursor });
      } else if (table0.offsets[idx] !== cursor) {
        offsetChanges.push({ id, before, after: cursor });
        table0.offsets[idx] = cursor;
        updated++;
      }
      chunks.push(Buffer.from(data));
      cursor += data.length;
      if (cursor > 0xffff) throw new Error(`容器 ani/${container} 重建后超过 65535 字节，ani/99 的 u16 偏移放不下`);
    }
    const rebuilt = Buffer.concat(chunks);
    changedEntries.set(name, rebuilt);
    containers.push({
      container,
      beforeBytes: original.length,
      afterBytes: rebuilt.length,
      replaced: hit,
      offsetChanges,
    });
  }

  if (!changedEntries.size) throw new Error('没有任何容器需要重建');
  changedEntries.set('ani/99', serialize99(parsed));

  const outEntries = entries.map(e => ({
    name: e.name,
    data: changedEntries.get(e.name) ?? e.data,
  }));
  const jar = createZip(outEntries, { deflate: true });

  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const outputJar = path.join(outputDir, `empire-art-${stamp}.jar`);
  fs.writeFileSync(outputJar, jar);

  const verification = verifyJar(jar, artifacts);
  const report: JarBuildReport = {
    ok: verification.ok,
    baseJar: baseJarPath,
    baseJarBytes: baseJar.length,
    outputJar,
    outputBytes: jar.length,
    sha256: crypto.createHash('sha256').update(jar).digest('hex'),
    artifacts: artifacts.map(a => ({
      spriteId: a.spriteId,
      bytes: a.png.length,
      sha256: crypto.createHash('sha256').update(a.png).digest('hex'),
    })),
    containers,
    table0Entries: table0.ids.length,
    table0Updated: updated,
    verification,
    warnings,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(outputJar.replace(/\.jar$/, '.report.json'), JSON.stringify(report, null, 2));
  return report;
}

/** 读回 JAR：解压全部 ani 文件 → 用 AniLibrary 再解析一遍 → 检查替换后的精灵像素。 */
function verifyJar(jar: Buffer, artifacts: Artifact[]): JarBuildReport['verification'] {
  const errors: string[] = [];
  let temp = '';
  try {
    const entries = readZip(jar); // 会校验每个条目 CRC
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'art-jar-'));
    for (const e of entries) {
      if (!e.name.startsWith('ani/')) continue;
      const rel = e.name.slice('ani/'.length);
      if (!/^[0-9]+$/.test(rel) && !/^[12]k$/.test(rel)) continue; // 只写 ani 数字文件与 1k/2k，避免路径穿越
      fs.writeFileSync(path.join(temp, rel), e.data);
    }
    const lib = new AniLibrary(temp);
    const sprites = lib.sprites();
    const descriptions = lib.descriptionIds().filter(id => !!lib.description(id)).length;
    let verified = 0;
    for (const a of artifacts) {
      const original = lib.image(a.spriteId);
      if (!original) {
        errors.push(`读回后 sprite ${a.spriteId} 无法出图`);
        continue;
      }
      const expected = decodePngRgba(a.png);
      if (original.width !== expected.width || original.height !== expected.height) {
        errors.push(`sprite ${a.spriteId} 尺寸不一致：${original.width}×${original.height} ≠ ${expected.width}×${expected.height}`);
        continue;
      }
      if (!sameRgba(original.rgba, expected.rgba)) {
        errors.push(`sprite ${a.spriteId} 像素与导出 PNG 不一致`);
        continue;
      }
      verified++;
    }
    if (lib.warnings.length) errors.push(...lib.warnings.slice(0, 10));
    return {
      ok: errors.length === 0 && verified === artifacts.length,
      sprites: sprites.length,
      descriptions,
      warnings: lib.warnings,
      affectedSpritesVerified: verified,
      errors,
    };
  } catch (e) {
    return { ok: false, sprites: 0, descriptions: 0, warnings: [], affectedSpritesVerified: 0, errors: [(e as Error).message] };
  } finally {
    if (temp) {
      try { fs.rmSync(temp, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
}

function sameRgba(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 选一个已经 patch 过服务器地址的基础 JAR。优先显式覆盖，再取最新缓存。 */
export function findBaseJar(repoRoot: string, explicit?: string): string | null {
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  if (process.env.EMPIRE_BASE_JAR) candidates.push(process.env.EMPIRE_BASE_JAR);
  try {
    const cache = path.join(repoRoot, 'server', '.cache');
    const list = fs.readdirSync(cache)
      .filter(f => f.endsWith('.jar') && !f.startsWith('.'))
      .map(f => ({ f: path.join(cache, f), m: fs.statSync(path.join(cache, f)).mtimeMs }))
      .sort((a, b) => b.m - a.m);
    candidates.push(...list.map(x => x.f));
  } catch { /* ignore */ }
  candidates.push(
    path.join(repoRoot, 'build', 'empire-final.jar'),
    path.join(repoRoot, 'build', 'empire-zh-latest.jar'),
    path.join(repoRoot, 'deploy', 'data', 'empire-src.jar'),
  );
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).size > 1000) return c;
  }
  return null;
}

export function listBuiltJars(dir: string): Array<{ name: string; bytes: number; createdAt: string; report?: JarBuildReport }> {
  try {
    return fs.readdirSync(dir)
      .filter(f => f.endsWith('.jar'))
      .map(f => {
        const full = path.join(dir, f);
        const st = fs.statSync(full);
        let report: JarBuildReport | undefined;
        try { report = JSON.parse(fs.readFileSync(full.replace(/\.jar$/, '.report.json'), 'utf8')) as JarBuildReport; } catch { /* ignore */ }
        return { name: f, bytes: st.size, createdAt: st.mtime.toISOString(), report };
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } catch {
    return [];
  }
}