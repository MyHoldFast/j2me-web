import { describe, expect, it } from 'vitest';
import type { GameMapV2 } from '@empire/studio-shared';
import { bakeAutotile, canAutotile, transitionIndex, TRANSITION_TILE_ID } from '@empire/studio-shared';

function mapFixture(): GameMapV2 {
  const grid = Array.from({ length: 4 }, () => Array(4).fill(0));
  grid[1][1] = 14; // 500 组的第一格（399 展开 14 格之后的沙地）
  return {
    id: 1, name: '自动拼贴测试', width: 4, height: 4,
    tiles: [
      { id: 399, cols: 7, rows: 2, kind: 'grass' },
      { id: 500, cols: 4, rows: 2, kind: 'sand' },
    ],
    grid,
    entry: { x: 0, y: 0, dir: 0 },
    world: { x: 0, y: 0, levelMin: 1, levelMax: 10 },
    placements: { npcs: [], objects: [], mobs: [], props: [], portals: [] },
  };
}

function groupBase(map: GameMapV2, id: number): number {
  let base = 0;
  for (const t of map.tiles) {
    if (Number(t.id) === id) return base;
    base += Math.max(1, (t.cols || 1) * (t.rows || 1));
  }
  return -1;
}

describe('地图自动拼贴', () => {
  it('8 方向掩码选过渡格', () => {
    expect(transitionIndex({ n: true, e: false, s: false, w: false, nw: false, ne: false, sw: false, se: false })).toBe(1);
    expect(transitionIndex({ n: false, e: false, s: false, w: true, nw: false, ne: false, sw: false, se: false })).toBe(4);
    expect(transitionIndex({ n: true, e: false, s: false, w: true, nw: false, ne: false, sw: false, se: false })).toBe(0);
    expect(transitionIndex({ n: false, e: false, s: true, w: false, nw: false, ne: false, sw: false, se: true })).toBe(10);
    expect(transitionIndex({ n: false, e: false, s: false, w: false, nw: false, ne: false, sw: false, se: false })).toBeNull();
  });

  it('草地邻接沙地时烘焙 400 过渡组，且幂等', () => {
    const map = mapFixture();
    expect(canAutotile(map)).toBe(true);
    const r = bakeAutotile(map);
    expect(r.transitionGroupAdded).toBe(true);
    expect(map.tiles.some(t => Number(t.id) === TRANSITION_TILE_ID)).toBe(true);
    expect(r.transitionCells).toBe(8);

    const base = groupBase(map, TRANSITION_TILE_ID);
    expect(map.grid[1][0]).toBe(base + 7); // 西侧草地，沙在东
    expect(map.grid[1][2]).toBe(base + 4); // 东侧草地，沙在西
    expect(map.grid[0][1]).toBe(base + 9); // 北侧草地，沙在南
    expect(map.grid[2][1]).toBe(base + 1); // 南侧草地，沙在北
    expect(map.grid[0][0]).toBe(base + 10);
    expect(map.grid[0][2]).toBe(base + 8);
    expect(map.grid[2][0]).toBe(base + 2);
    expect(map.grid[2][2]).toBe(base + 0);

    const again = bakeAutotile(map);
    expect(again.changed).toBe(0);
    expect(again.transitionCells).toBe(8);
  });

  it('存在 398 原生无缝草地时，恢复草地按 2x2 图案铺，不再随机取 399 变化格', () => {
    const map = mapFixture();
    map.tiles.push({ id: 398, cols: 2, rows: 2, kind: 'grass' });
    map.grid[1][1] = 14; // 沙地
    const seamlessBase = groupBase(map, 398);
    bakeAutotile(map);
    // 沙地改回草地；过渡格本身保留，第二次烘焙会把它恢复成草地底色。
    const tBase = groupBase(map, TRANSITION_TILE_ID);
    const transitions: Array<[number, number]> = [];
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        if (map.grid[y][x] >= tBase && map.grid[y][x] < tBase + 12) transitions.push([y, x]);
      }
    }
    expect(transitions.length).toBe(8);
    map.grid[1][1] = 0;
    bakeAutotile(map);
    for (const [y, x] of transitions) expect(map.grid[y][x]).toBe(seamlessBase + (y % 2) * 2 + (x % 2));
    // 远离沙地、原本就是草地的格子不会被无意义重写
    expect(map.grid[3][3]).toBe(0);
  });

  it('沙地改回草地后，过渡格恢复为草地变体', () => {
    const map = mapFixture();
    bakeAutotile(map);
    const base = groupBase(map, TRANSITION_TILE_ID);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        if (map.grid[y][x] >= base && map.grid[y][x] < base + 12) map.grid[y][x] = 0;
      }
    }
    map.grid[1][1] = 0;
    const r = bakeAutotile(map);
    expect(r.transitionCells).toBe(0);
    for (const row of map.grid) {
      for (const idx of row) expect(idx).toBeLessThan(14);
    }
  });
});