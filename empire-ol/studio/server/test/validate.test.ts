import { describe, expect, it } from 'vitest';
import { migrateWorld, validateWorld, validateWorldV2 } from '@empire/studio-shared';
import type { WorldState } from '@empire/studio-shared';
import { makeWorld } from './fixtures';

function clone(): WorldState {
  return structuredClone(makeWorld());
}

describe('validateWorld', () => {
  it('默认世界通过校验', () => {
    const r = validateWorld(makeWorld());
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('grid 宽度与 width 不一致会报错', () => {
    const s = clone();
    s.maps[0].width = 20;
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.includes('.grid[0]'))).toBe(true);
  });

  it('入口越界会报错', () => {
    const s = clone();
    s.maps[0].entry = { x: 9999, y: 48, dir: 0 };
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.endsWith('.entry'))).toBe(true);
  });

  it('怪物定义 id 落在 9000-9999 会报错', () => {
    const s = clone();
    s.maps[0].monsterDefs[0].id = 9001;
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('9000-9999'))).toBe(true);
  });

  it('伤害下限 > 上限会报错（客户端除零）', () => {
    const s = clone();
    s.maps[0].monsterDefs[0].shorts = [9, 3, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0];
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('除零'))).toBe(true);
  });

  it('怪物引用不存在的战斗组会报错', () => {
    const s = clone();
    s.maps[0].mobs[0].groupId = 999;
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.endsWith('.groupId'))).toBe(true);
  });

  it('地图模型与战斗模型不一致给出提醒', () => {
    const s = clone();
    s.maps[0].mobs[0].sprite = 999;
    const r = validateWorld(s);
    expect(r.warnings.some(e => e.msg.includes('形象会变'))).toBe(true);
  });

  it('V1 迁移：怪物地图模型写入 placement.model，背包移出地图', () => {
    const s = clone();
    const m = migrateWorld(s).world;
    expect(m.maps[0]).not.toHaveProperty('inventory');
    expect(m.playerDefaults.inventory?.length).toBe(1);
    expect(m.maps[0].placements.mobs[0].model).toBe(401);
    expect(m.version).toBe(2);
  });

  it('V2 地图内出现背包字段会报错（玩家数据属于账号）', () => {
    const m = migrateWorld(clone()).world;
    (m.maps[0] as unknown as Record<string, unknown>).inventory = [];
    const r = validateWorldV2(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.endsWith('.inventory'))).toBe(true);
  });

  it('传送门目标地图不存在会报错', () => {
    const m = migrateWorld(clone()).world;
    m.maps[0].placements.portals.push({
      portalId: 1, x: 1, y: 1, targetMapId: 999, targetX: 48, targetY: 48,
    });
    m.catalogs.portals.push({ id: 1, name: '领土之门', gatePropId: 9004, animation: 'pulse' });
    const r = validateWorldV2(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('目标地图 999'))).toBe(true);
  });

  it('商店引用不存在的物品模板会报错', () => {
    const m = migrateWorld(clone()).world;
    m.catalogs.shops.push({ id: 1, name: '测试商店', mapId: 1, items: [{ itemId: 99999, price: 1 }] });
    const r = validateWorldV2(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('99999'))).toBe(true);
  });

  it('仓库槽位 <50 给出提醒', () => {
    const s = clone();
    s.maps[0].warehouse = [{ id: 1, slot: 3, name: 'x' }];
    const r = validateWorld(s);
    expect(r.warnings.some(e => e.path.includes('warehouse[0].slot'))).toBe(true);
  });

  it('怪物组成员引用必须存在', () => {
    const s = clone();
    s.maps[0].monsterGroups[0].members = [{ id: 77777, flag: 0 }];
    const r = validateWorld(s);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('77777'))).toBe(true);
  });
});

describe('V2 关卡/任务/碰撞扩展', () => {
  it('levelCurve 等级重复会报错', () => {
    const m = migrateWorld(clone()).world;
    m.catalogs.levelCurve = [{ level: 1, exp: 100 }, { level: 1, exp: 200 }];
    const r = validateWorldV2(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.includes('levelCurve[1].level'))).toBe(true);
  });

  it('walk 尺寸必须与地图一致', () => {
    const m = migrateWorld(clone()).world;
    m.maps[0].walk = Array.from({ length: m.maps[0].height }, () => Array(m.maps[0].width).fill(true));
    expect(validateWorldV2(m).ok).toBe(true);
    m.maps[0].walk[0] = [true];
    const r = validateWorldV2(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.includes('.walk[0]'))).toBe(true);
  });

  it('任务前置/目标/链可被校验引用', () => {
    const m = migrateWorld(clone()).world;
    m.catalogs.quests = [
      { id: 2001, name: 'A', type: 'kill', targetDefIds: [5001], count: 1, prerequisites: [2002], reward: { exp: 1 } },
      { id: 2002, name: 'B', type: 'kill', targetDefIds: [5001], count: 1, reward: { exp: 1 } },
    ];
    expect(validateWorldV2(m).ok).toBe(true);
    m.catalogs.quests[0].prerequisites = [9999];
    expect(validateWorldV2(m).ok).toBe(false);
  });
});
