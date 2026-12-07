import type { WorldState, GameMap } from '@empire/studio-shared';

const GRID = [
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0],
];

export function makeMap(): GameMap {
  return {
    id: 1,
    name: '测试村',
    width: 6,
    height: 6,
    layers: 1,
    tiles: [{ id: 399, cols: 7, rows: 2, kind: 'grass' }],
    grid: GRID.map(r => [...r]),
    entry: { x: 48, y: 48, dir: 0 },
    spawn: { x: 48, y: 48, dir: 0 },
    bas: [{
      id: 8002, name: '长者', kind: 0, type: 1, x: 3, y: 3, b: 0, sprite: 212,
      d: '长者', e: '对话', f: '小心。', g: '你好。',
    }],
    mobs: [{ id: 1001, name: '狼', sprite: 401, x: 4, y: 4, range: 1, level: 2, groupId: 1, w: 1 }],
    props: [],
    monsterGroups: [{ id: 1, bC: 0, members: [{ id: 5001, flag: 0 }] }],
    monsterDefs: [{
      id: 5001, name: '狼', bz: 401, level: 2, hp: 30, shorts: [3, 6, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
    }],
    inventory: [{ id: 101, slot: 0, name: '药', type: 0, n: 1 }],
    equipment: [],
    warehouse: [{ id: 102, slot: 50, name: '存', type: 0, n: 1 }],
    shopItems: [{ id: 103, slot: 20, name: '卖', type: 0, n: 1 }],
    skills: [{ id: 1, name: '基础剑术', value: 1 }],
    mapX: 70,
    mapY: 120,
    levelMin: 1,
    levelMax: 10,
  };
}

export function makeWorld(): WorldState {
  return { maps: [makeMap()] };
}
