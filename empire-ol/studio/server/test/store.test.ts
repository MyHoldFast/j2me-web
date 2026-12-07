import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorldStore } from '../src/store';
import { makeWorld } from './fixtures';

let dir: string;
let file: string;
let store: WorldStore;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-store-'));
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  file = path.join(dir, 'world.json');
  fs.writeFileSync(file, JSON.stringify(makeWorld(), null, 2));
  store = new WorldStore(file, path.join(dir, 'backups'));
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('WorldStore', () => {
  it('读取 world.json', () => {
    expect(store.load().maps[0].name).toBe('测试村');
  });

  it('保存前创建备份，并原子写入', () => {
    const state = store.load();
    state.maps[0].name = '改名后';
    const r = store.save(state);
    expect(r.backup).toMatch(/^world-.*-save\.json$/);
    expect(store.load().maps[0].name).toBe('改名后');
    expect(store.listBackups().length).toBe(1);
  });

  it('非法数据拒绝保存', () => {
    const state = store.load();
    state.maps[0].grid = [[0]];
    expect(() => store.save(state)).toThrow(/校验/);
    expect(store.listBackups().length).toBe(0);
  });

  it('恢复备份', () => {
    const state = store.load();
    const before = state.maps[0].name;
    state.maps[0].name = '新名字';
    store.save(state);
    const backup = store.listBackups()[0].name;
    const r = store.restore(backup);
    expect(r.state.maps[0].name).toBe(before);
    expect(store.load().maps[0].name).toBe(before);
  });

  it('拒绝路径穿越的备份名', () => {
    expect(() => store.readBackup('../../etc/passwd')).toThrow();
  });
});
