import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { WorldV2 } from '@empire/studio-shared';

// P0：文件型内容版本库。替代 PG content_revisions 的最小可用实现：
//   revisions/<id>.json   完整 world 快照 + 作者/备注/创建时间
//   active.json           当前线上 revision 指针
//   backups/              WorldStore 自己的保存前备份（已有）

export interface RevisionMeta {
  id: string;
  version: number;
  author: string;
  note: string;
  createdAt: string;
  bytes: number;
  sha256: string;
  jar?: string | null;
}

export interface Revision extends RevisionMeta {
  state: WorldV2;
}

export interface ActiveRevision {
  id: string;
  activatedAt: string;
  reload?: unknown;
  golden?: unknown;
}

const SAFE_ID = /^rev-[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/;

export class RevisionStore {
  constructor(private readonly dir: string) {}

  list(): RevisionMeta[] {
    try {
      return fs.readdirSync(this.dir)
        .filter(f => /^rev-.*\.json$/.test(f))
        .map(f => {
          try {
            const rev = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as Revision;
            return toMeta(rev);
          } catch { return null; }
        })
        .filter((x): x is RevisionMeta => !!x)
        .sort((a, b) => b.version - a.version);
    } catch {
      return [];
    }
  }

  get(id: string): Revision | null {
    if (!SAFE_ID.test(id)) return null;
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, `${id}.json`), 'utf8')) as Revision;
    } catch {
      return null;
    }
  }

  save(opts: { state: WorldV2; author?: string; note?: string; jar?: string | null }): Revision {
    fs.mkdirSync(this.dir, { recursive: true });
    const prev = this.list()[0];
    const version = (prev?.version ?? 0) + 1;
    const id = newId();
    const raw = JSON.stringify(opts.state);
    const rev: Revision = {
      id,
      version,
      author: (opts.author || 'studio').slice(0, 80),
      note: (opts.note || '').slice(0, 500),
      createdAt: new Date().toISOString(),
      bytes: Buffer.byteLength(raw),
      sha256: crypto.createHash('sha256').update(raw).digest('hex'),
      jar: opts.jar ?? null,
      state: opts.state,
    };
    const file = path.join(this.dir, `${id}.json`);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(rev));
    fs.renameSync(tmp, file);
    this.#prune(60);
    return rev;
  }

  active(): ActiveRevision | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, 'active.json'), 'utf8')) as ActiveRevision;
    } catch {
      return null;
    }
  }

  activate(id: string, extra: { reload?: unknown; golden?: unknown } = {}): ActiveRevision {
    if (!SAFE_ID.test(id)) throw new Error('revision id 非法');
    const rec: ActiveRevision = {
      id,
      activatedAt: new Date().toISOString(),
      reload: extra.reload,
      golden: extra.golden,
    };
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, 'active.json');
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(rec, null, 2));
    fs.renameSync(tmp, file);
    return rec;
  }

  #prune(keep: number): void {
    const list = this.list();
    for (const old of list.slice(keep)) {
      try { fs.unlinkSync(path.join(this.dir, `${old.id}.json`)); } catch { /* ignore */ }
    }
  }
}

function newId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `rev-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

function toMeta(rev: Revision): RevisionMeta {
  return {
    id: rev.id,
    version: rev.version,
    author: rev.author,
    note: rev.note,
    createdAt: rev.createdAt,
    bytes: rev.bytes,
    sha256: rev.sha256,
    jar: rev.jar,
  };
}

export interface DiffEntry {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before?: unknown;
  after?: unknown;
}

/** 递归 JSON diff；数组按 index 比较，最多返回 max 条。 */
export function diffJson(a: unknown, b: unknown, max = 300): DiffEntry[] {
  const out: DiffEntry[] = [];
  const walk = (x: unknown, y: unknown, p: string): void => {
    if (out.length >= max) return;
    if (x === y) return;
    if (x === undefined) { out.push({ path: p, kind: 'added', after: y }); return; }
    if (y === undefined) { out.push({ path: p, kind: 'removed', before: x }); return; }
    if (typeof x !== 'object' || x === null || typeof y !== 'object' || y === null) {
      out.push({ path: p, kind: 'changed', before: x, after: y });
      return;
    }
    if (Array.isArray(x) || Array.isArray(y)) {
      const ax = Array.isArray(x) ? x : [];
      const ay = Array.isArray(y) ? y : [];
      const n = Math.max(ax.length, ay.length);
      for (let i = 0; i < n && out.length < max; i++) walk(ax[i], ay[i], `${p}[${i}]`);
      return;
    }
    const ox = x as Record<string, unknown>;
    const oy = y as Record<string, unknown>;
    const keys = new Set([...Object.keys(ox), ...Object.keys(oy)]);
    for (const k of keys) {
      if (out.length >= max) break;
      walk(ox[k], oy[k], p ? `${p}.${k}` : k);
    }
  };
  walk(a, b, '$');
  return out;
}