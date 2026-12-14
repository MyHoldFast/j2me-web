import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WorldV2 } from '@empire/studio-shared';
import { RevisionStore, diffJson } from '../src/revisions.js';

const state = (name: string) => ({ version: 2, maps: [{ id: 1, name }] } as unknown as WorldV2);

describe('P0 revisions', () => {
  it('save/list/get/activate 且版本递增', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-rev-'));
    const store = new RevisionStore(dir);
    const a = store.save({ state: state('a'), note: 'first' });
    const b = store.save({ state: state('b'), note: 'second' });
    expect(b.version).toBe(a.version + 1);
    expect(store.list().map(x => x.id)).toEqual([b.id, a.id]);
    expect(store.get(a.id)?.note).toBe('first');
    expect(store.get('../../etc/passwd')).toBeNull();
    const active = store.activate(b.id, { reload: { ok: true } });
    expect(active.id).toBe(b.id);
    expect(store.active()?.id).toBe(b.id);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('diffJson 报出对象/数组/新增/删除', () => {
    const a = { maps: [{ id: 1, name: 'A' }], catalogs: { npcs: [{ id: 1 }] } };
    const b = { maps: [{ id: 1, name: 'B' }, { id: 2 }], catalogs: { npcs: [] } };
    const d = diffJson(a, b);
    expect(d.some(x => x.path === '$.maps[0].name' && x.kind === 'changed')).toBe(true);
    expect(d.some(x => x.path === '$.maps[1]' && x.kind === 'added')).toBe(true);
    expect(d.some(x => x.path === '$.catalogs.npcs[0]' && x.kind === 'removed')).toBe(true);
  });
});