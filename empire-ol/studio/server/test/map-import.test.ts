import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentCatalog } from '@empire/studio-shared';
import { M6K_TILE_INDEX, TILE_CATALOG } from '@empire/studio-shared';
import { buildCatalogPatch, mergeCatalogPatch, reverseMap } from '../src/pgImport.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const catalogs = {
  tiles: TILE_CATALOG,
  props: [],
  npcs: [{ id: 8002, name: '长者', sprite: 212 }],
  objects: [],
  monsters: [],
  monsterGroups: [],
  items: [],
  equipment: [],
  skills: [],
  shops: [],
  portals: [],
  quests: [],
  activities: [],
} as unknown as ContentCatalog;

describe('P4 map import / tile preview', () => {
  it('TILE_CATALOG 的每个 tile id 都能映射到 /m/6k 序号（APK 自定义资源除外）', () => {
    // 500/510 是 APK 导入的地面资源，601 是无缝石板，均由 map.resources
    // （r13 bit20）提供服务端 PNG，不在 /m/5k；398 是 JAR 原生 48x48 草地。
    const apkResourceTiles = new Set([500, 510, 601]);
    for (const t of TILE_CATALOG) {
      if (apkResourceTiles.has(t.id)) continue;
      expect(M6K_TILE_INDEX[t.id], `tile ${t.id}`).toBeTypeOf('number');
    }
    expect(M6K_TILE_INDEX[447]).toBe(25); // 水
    expect(M6K_TILE_INDEX[399]).toBe(19); // 草地 7x2
  });

  it('硬编码 M6K_TILE_INDEX 与 JAR /m/5k 完全一致（防漂移）', () => {
    const buf = fs.readFileSync(path.join(HERE, '..', '..', '..', 'jar', 'm', '5k'));
    const count = buf.readUInt16BE(0);
    const built: Record<number, number> = {};
    for (let i = 0; i < count; i++) built[buf.readUInt16BE(2 + i * 2)] = i;
    expect(built).toEqual(M6K_TILE_INDEX);
  });

  it('TILE_CATALOG 的 cols×rows 与 /m/6k 实际 PNG 尺寸一致', () => {
    const buf = fs.readFileSync(path.join(HERE, '..', '..', '..', 'jar', 'm', '6k'));
    const count = buf.readUInt16BE(0);
    let off = 2;
    const dims: Array<{ w: number; h: number }> = [];
    for (let i = 0; i < count; i++) {
      const len = buf.readUInt16BE(off);
      off += 2;
      dims.push({ w: buf.readUInt32BE(off + 16), h: buf.readUInt32BE(off + 20) });
      off += len;
    }
    for (const t of TILE_CATALOG) {
      const idx = M6K_TILE_INDEX[t.id];
      if (idx === undefined) continue;
      expect(dims[idx], `tile ${t.id}`).toEqual({ w: t.cols * 24, h: t.rows * 24 });
    }
  });

  it('运行时 bas 的 NPC 反推回 placements.npcs（格 → 像素）', () => {
    const row = {
      id: 1, name: '荒村', width: 16, height: 12,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 12 }, () => Array(16).fill(0)),
      entry: { x: 48, y: 48, dir: 0 },
      mapX: 70, mapY: 120, levelMin: 1, levelMax: 10,
      bas: [
        { id: 8002, name: '长者', kind: 0, x: 7, y: 6 },
        { id: 9999, name: '未知', kind: 0, x: 3, y: 3 },
      ],
      npcs: [], mobs: [], props: [], portals: [], resources: [],
    };
    const r = reverseMap(row, catalogs);
    expect(r.map.placements.npcs).toEqual([{ npcId: 8002, x: 168, y: 144 }]);
    expect(r.warnings.some(w => w.includes('9999'))).toBe(true);
    expect(r.map.world).toEqual({ x: 70, y: 120, levelMin: 1, levelMax: 10 });
  });

  it('运行时 map.walk 碰撞覆盖会一起带回', () => {
    const walk = Array.from({ length: 12 }, () => Array(16).fill(true));
    walk[3][4] = false;
    const row = {
      id: 3, name: '碰撞图', width: 16, height: 12, walk,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 12 }, () => Array(16).fill(0)),
      entry: { x: 48, y: 48, dir: 0 },
      mapX: 0, mapY: 0, levelMin: 1, levelMax: 10,
      bas: [], npcs: [], mobs: [], props: [], portals: [], resources: [],
    };
    const r = reverseMap(row, catalogs);
    expect(r.map.walk?.[3]?.[4]).toBe(false);
    expect(r.map.legacy?.walk).toBeUndefined();
  });

  it('instanceId 不是目录 id 时按 name/kind/sprite 回找物件定义', () => {
    const c2 = {
      ...catalogs,
      objects: [{ id: 7001, name: '告示牌', kind: 2, sprite: 9001, b: 0 }],
    } as unknown as ContentCatalog;
    const row = {
      id: 2, name: '荒村外', width: 16, height: 12,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 12 }, () => Array(16).fill(0)),
      entry: { x: 48, y: 48, dir: 0 },
      mapX: 80, mapY: 130, levelMin: 1, levelMax: 10,
      bas: [
        { id: 600001, name: '告示牌', kind: 2, sprite: 9001, x: 4, y: 5 },
      ],
      npcs: [], mobs: [], props: [], portals: [], resources: [],
    };
    const r = reverseMap(row, c2);
    expect(r.map.placements.objects).toEqual([{ kind: 'object', refId: 7001, x: 4, y: 5, instanceId: 600001 }]);
    expect(r.warnings).toEqual([]);
  });

  it('反向导入只补缺失目录，不覆盖已有定义', () => {
    const current = {
      ...catalogs,
      npcs: [{ id: 8002, name: '本地长者', sprite: 212 }],
    } as unknown as ContentCatalog;
    const imported = {
      ...catalogs,
      npcs: [
        { id: 8002, name: '运行时长者', sprite: 999 },
        { id: 8200, name: '宠物训练师', sprite: 300 },
      ],
    } as unknown as ContentCatalog;
    const r = buildCatalogPatch(imported, current);
    expect(r.added).toBe(1);
    expect(r.patch.npcs?.map(n => n.id)).toEqual([8200]);
    expect(r.warnings.some(w => w.includes('npcs'))).toBe(true);

    const merged = mergeCatalogPatch(structuredClone(current), r.patch);
    expect(merged.npcs.find(n => n.id === 8002)?.name).toBe('本地长者');
    expect(merged.npcs.find(n => n.id === 8200)?.name).toBe('宠物训练师');

    const row = {
      id: 9, name: '新图', width: 16, height: 12,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 12 }, () => Array(16).fill(0)),
      entry: { x: 48, y: 48, dir: 0 },
      mapX: 0, mapY: 0, levelMin: 1, levelMax: 10,
      bas: [{ id: 8200, name: '宠物训练师', kind: 0, x: 4, y: 5 }],
      npcs: [], mobs: [], props: [], portals: [], resources: [],
    };
    const m = reverseMap(row, merged);
    expect(m.map.placements.npcs).toEqual([{ npcId: 8200, x: 96, y: 120 }]);
    expect(m.warnings).toEqual([]);
  });
});