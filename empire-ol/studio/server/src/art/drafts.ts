import fs from 'node:fs';
import path from 'node:path';
import type { ArtDraft, ArtDraftMeta, ArtPaletteColor } from '@empire/studio-shared';

export interface SaveDraftInput {
  id?: string;
  name: string;
  templateId: string;
  note?: string;
  width: number;
  height: number;
  bitDepth: number;
  palette: ArtPaletteColor[];
  trns: number[];
  indicesBase64: string;
  lintOk?: boolean;
}

const SAFE_ID = /^[a-zA-Z0-9_-]{1,80}$/;

export class ArtDraftStore {
  constructor(private readonly dir: string) {}

  list(): ArtDraftMeta[] {
    try {
      return fs.readdirSync(this.dir)
        .filter(f => f.endsWith('.json'))
        .map(f => {
          try { return toMeta(JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as ArtDraft); }
          catch { return null; }
        })
        .filter((x): x is ArtDraftMeta => !!x)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    } catch {
      return [];
    }
  }

  get(id: string): ArtDraft | null {
    if (!SAFE_ID.test(id)) return null;
    const file = path.join(this.dir, `${id}.json`);
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) as ArtDraft; }
    catch { return null; }
  }

  save(input: SaveDraftInput): ArtDraft {
    if (!input.templateId.startsWith('sprite:')) throw new Error('只有 sprite 模板可以保存为草稿');
    if (!Number.isInteger(input.width) || input.width <= 0 || input.width > 512) throw new Error('宽度非法');
    if (!Number.isInteger(input.height) || input.height <= 0 || input.height > 512) throw new Error('高度非法');
    const indices = Buffer.from(input.indicesBase64, 'base64');
    if (indices.length !== input.width * input.height) {
      throw new Error(`像素数量 ${indices.length} ≠ ${input.width}×${input.height}`);
    }
    const now = new Date().toISOString();
    const id = input.id && SAFE_ID.test(input.id) ? input.id : newId();
    const existing = input.id ? this.get(input.id) : null;
    const draft: ArtDraft = {
      id,
      name: (input.name || existing?.name || `draft-${id}`).slice(0, 80),
      templateId: input.templateId,
      note: input.note?.slice(0, 500),
      width: input.width,
      height: input.height,
      bitDepth: input.bitDepth,
      palette: input.palette,
      trns: input.trns,
      indicesBase64: input.indicesBase64,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lintOk: input.lintOk,
    };
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, `${id}.json`);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(draft));
    fs.renameSync(tmp, file);
    return draft;
  }

  delete(id: string): boolean {
    if (!SAFE_ID.test(id)) return false;
    try {
      fs.unlinkSync(path.join(this.dir, `${id}.json`));
      return true;
    } catch {
      return false;
    }
  }
}

function newId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `draft-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

function toMeta(d: ArtDraft): ArtDraftMeta {
  return {
    id: d.id, name: d.name, templateId: d.templateId,
    width: d.width, height: d.height, bitDepth: d.bitDepth,
    createdAt: d.createdAt, updatedAt: d.updatedAt, note: d.note, lintOk: d.lintOk,
  };
}