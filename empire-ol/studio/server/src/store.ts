import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackupEntry, WorldV2 } from '@empire/studio-shared';
import { migrateWorld, validateWorld, validateWorldV2 } from '@empire/studio-shared';

/** 文件型并发控制：保存时带上一份 etag，文件已被别人改过就拒绝覆盖。 */
export interface WorldStamp {
  etag: string;
  bytes: number;
  mtime: string;
}

export class WorldConflictError extends Error {
  readonly statusCode = 409;
  constructor(readonly current: WorldStamp | null) {
    super('world.json 已被其他会话修改，请先刷新或确认覆盖');
    this.name = 'WorldConflictError';
  }
}

export class WorldStore {
  constructor(
    private readonly file: string,
    private readonly backupDir: string,
  ) {}

  get dataFile(): string {
    return this.file;
  }

  load(): WorldV2 {
    if (!fs.existsSync(this.file)) {
      throw new Error(`找不到世界数据：${this.file}\n请先在游戏服务端跑出 .data/world.json，或用「导入」功能导入一份。`);
    }
    return this.#parse(fs.readFileSync(this.file, 'utf8'));
  }

  /** 读取并返回迁移信息，供前端提示“已自动升级为 V2”。 */
  loadWithMigration(): { state: WorldV2; migrated: boolean; warnings: string[] } {
    const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown;
    const m = migrateWorld(raw);
    const result = validateWorldV2(m.world);
    if (!result.ok) {
      const first = result.errors[0];
      throw new Error(`world.json 未通过校验（${result.errors.length} 个错误）${first ? `：${first.path} — ${first.msg}` : ''}`);
    }
    return { state: m.world, migrated: m.migrated, warnings: m.warnings };
  }

  /** 当前文件指纹；文件不存在时为 null（首次保存不做冲突判断）。 */
  stamp(): WorldStamp | null {
    try {
      const raw = fs.readFileSync(this.file);
      const st = fs.statSync(this.file);
      return {
        etag: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32),
        bytes: raw.length,
        mtime: st.mtime.toISOString(),
      };
    } catch {
      return null;
    }
  }

  /**
   * 保存。baseEtag 存在时做乐观并发检查：
   * 前端加载时的 etag 与当前文件不一致 → WorldConflictError（HTTP 409）。
   */
  save(state: unknown, baseEtag?: string): { state: WorldV2; backup: string | null; stamp: WorldStamp | null } {
    const result = validateWorld(state);
    if (!result.ok) {
      const err = Object.assign(new Error('数据未通过校验'), { validation: result });
      throw err;
    }
    if (baseEtag) {
      const current = this.stamp();
      if (current && current.etag !== baseEtag) throw new WorldConflictError(current);
    }
    const { world } = migrateWorld(state);
    const backup = this.backup('save');
    this.#write(world);
    return { state: world, backup, stamp: this.stamp() };
  }

  #parse(raw: string): WorldV2 {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error(`world.json 不是合法 JSON：${(e as Error).message}`);
    }
    const { world } = migrateWorld(parsed);
    const result = validateWorldV2(world);
    if (!result.ok) {
      const first = result.errors[0];
      throw new Error(`world.json 未通过校验（${result.errors.length} 个错误）${first ? `：${first.path} — ${first.msg}` : ''}`);
    }
    return world;
  }

  backup(reason: string): string | null {
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      if (!fs.existsSync(this.file)) return null;
      const name = `world-${stamp()}-${reason}.json`;
      fs.copyFileSync(this.file, path.join(this.backupDir, name));
      return name;
    } catch {
      return null;
    }
  }

  listBackups(): BackupEntry[] {
    try {
      return fs.readdirSync(this.backupDir)
        .filter(f => f.startsWith('world-') && f.endsWith('.json'))
        .map(f => {
          const st = fs.statSync(path.join(this.backupDir, f));
          return { name: f, bytes: st.size, createdAt: st.mtime.toISOString() };
        })
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    } catch {
      return [];
    }
  }

  readBackup(name: string): WorldV2 {
    const file = this.#backupPath(name);
    if (!file || !fs.existsSync(file)) throw new Error('备份不存在');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    const { world } = migrateWorld(parsed);
    const result = validateWorldV2(world);
    if (!result.ok) {
      const first = result.errors[0];
      throw new Error(`备份未通过校验${first ? `：${first.path} — ${first.msg}` : ''}`);
    }
    return world;
  }

  restore(name: string): { state: WorldV2; backup: string | null; stamp: WorldStamp | null } {
    const state = this.readBackup(name);
    const backup = this.backup('before-restore');
    this.#write(state);
    return { state, backup, stamp: this.stamp() };
  }

  #backupPath(name: string): string | null {
    const base = path.basename(name);
    if (!base.startsWith('world-') || !base.endsWith('.json')) return null;
    const file = path.resolve(this.backupDir, base);
    const root = path.resolve(this.backupDir);
    return file.startsWith(root + path.sep) ? file : null;
  }

  #write(state: WorldV2): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  // 精确到毫秒：同一秒内连续保存不会互相覆盖备份。
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
}
