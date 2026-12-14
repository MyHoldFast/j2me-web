import type { GameMap, BaObject, Mob, MonsterDef, MonsterGroup, PropPlacement } from './types';
import type { GameMapV2 } from './v2';
import { TILE_PX } from './catalog';

export function createBaObject(id: number, x: number, y: number): BaObject {
  return {
    id, name: '新NPC', kind: 0, type: 1, x, y, b: 0, J: true, F: true,
    sprite: 212, d: '新NPC', e: '对话', f: '你好。', g: '欢迎。',
  };
}

export function createMob(id: number, x: number, y: number, groupId: number): Mob {
  return { id, name: '新怪物', sprite: 401, range: 1, x, y, level: 1, groupId, w: 1 };
}

export function createProp(x: number, y: number, id = 9001): PropPlacement {
  return { id, gx: x, gy: y, frame: 1, anim: false };
}

export function createMonsterGroup(id: number): MonsterGroup {
  return { id, bC: 0, members: [] };
}

export function createMonsterDef(id: number): MonsterDef {
  return {
    id, name: '新怪物', bz: 401, bA: 0, look: 0, bt: 0, bv: 1, level: 1, ax: 0,
    hp: 30, mp: 0, i: 0, j: 0,
    shorts: [3, 6, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
    acts: [], ay: 0, az: 0, C: 0,
  };
}

/** 以现有地图为模板新建（清空实体，保留地形）。 */
export function createMapFrom(base: GameMap, id: number): GameMap {
  const map: GameMap = structuredClone(base);
  map.id = id;
  map.name = `新地图 ${id}`;
  map.mapX = (base.mapX ?? 0) + 30;
  map.mapY = (base.mapY ?? 0) + 30;
  map.npcs = [];
  map.bas = [];
  map.mobs = [];
  map.props = [];
  map.monsterGroups = [];
  map.monsterDefs = [];
  map.entry = { x: TILE_PX * 2, y: TILE_PX * 2, dir: 0 };
  map.spawn = { ...map.entry };
  return map;
}

/** V2 地图模板：只保留地形/属性，清空摆放与引用。 */
export function createMapV2From(base: GameMapV2, id: number): GameMapV2 {
  // base 可能是 immer draft proxy；structuredClone 不能克隆 Proxy，JSON 往返最稳。
  const map: GameMapV2 = JSON.parse(JSON.stringify(base)) as GameMapV2;
  map.id = id;
  map.name = `新地图 ${id}`;
  map.world = {
    x: (base.world?.x ?? 0) + 30,
    y: (base.world?.y ?? 0) + 30,
    levelMin: base.world?.levelMin ?? 1,
    levelMax: base.world?.levelMax ?? 10,
  };
  map.placements = { npcs: [], objects: [], mobs: [], props: [], portals: [] };
  map.entry = { x: TILE_PX * 2, y: TILE_PX * 2, dir: 0 };
  map.spawn = { ...map.entry };
  map.legacy = {};
  return map;
}

export function nextId(items: Array<{ id: number }>): number {
  return Math.max(0, ...items.map(i => Number(i.id) || 0)) + 1;
}
