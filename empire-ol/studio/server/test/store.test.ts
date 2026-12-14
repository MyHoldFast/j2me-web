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

  it('同一秒内连续保存不会覆盖备份', () => {
    const a = store.load();
    a.maps[0].name = '连存 A';
    const r1 = store.save(a);
    const b = store.load();
    b.maps[0].name = '连存 B';
    const r2 = store.save(b);
    expect(r1.backup).not.toBe(r2.backup);
    expect(store.listBackups().length).toBe(2);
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

  it('stamp 随文件内容变化，用于并发基线', () => {
    const first = store.stamp();
    expect(first?.etag).toMatch(/^[0-9a-f]{32}$/);
    expect(first?.bytes).toBeGreaterThan(0);
    const state = store.load();
    state.maps[0].name = '并发测试';
    const saved = store.save(state);
    expect(saved.stamp?.etag).not.toBe(first?.etag);
    expect(store.stamp()?.etag).toBe(saved.stamp?.etag);
  });

  it('baseEtag 不一致时拒绝覆盖并带回当前指纹', () => {
    const stale = store.stamp()!;
    const state = store.load();
    state.maps[0].name = '别的会话';
    const saved = store.save(state);
    expect(saved.stamp?.etag).not.toBe(stale.etag);

    const mine = store.load();
    mine.maps[0].name = '我的修改';
    expect(() => store.save(mine, stale.etag)).toThrow(/其他会话/);
    // 原文件没有被覆盖
    expect(store.load().maps[0].name).toBe('别的会话');
  });

  it('baseEtag 一致时正常保存；不传则兼容旧调用', () => {
    const current = store.stamp()!;
    const state = store.load();
    state.maps[0].name = '并发安全保存';
    const r = store.save(state, current.etag);
    expect(store.load().maps[0].name).toBe('并发安全保存');
    expect(r.stamp?.etag).toBe(store.stamp()?.etag);
    expect(() => store.save({ ...state, maps: state.maps }, undefined)).not.toThrow();
  });

  it('actor 外观改动保存后投影进 npcs/monsters，重启读取不回退', () => {
    const state = store.load();
    expect(state.catalogs.actors?.length).toBeGreaterThan(0);
    const npc = state.catalogs.actors!.find(a => a.kind === 'npc')!;
    const mon = state.catalogs.actors!.find(a => a.kind === 'monster')!;
    npc.appearance = { ...(npc.appearance ?? {}), descId: 219 };
    mon.appearance = { ...(mon.appearance ?? {}), descId: 405 };
    store.save(state);

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw.catalogs.npcs.find((n: { id: number }) => n.id === npc.id).sprite).toBe(219);
    expect(raw.catalogs.monsters.find((m: { id: number }) => m.id === mon.id).bz).toBe(405);

    const reloaded = store.load();
    expect(reloaded.catalogs.npcs.find(n => n.id === npc.id)?.sprite).toBe(219);
    expect(reloaded.catalogs.actors?.find(a => a.kind === 'npc' && a.id === npc.id)?.appearance?.descId).toBe(219);
  });
});
