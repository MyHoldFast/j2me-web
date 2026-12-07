import { describe, expect, it } from 'vitest';
import { validateWorld } from '@empire/studio-shared';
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
    expect(r.errors.some(e => e.msg.includes('9000-9499'))).toBe(true);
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

  it('NPC b=3 给出“对话后消失”提醒', () => {
    const s = clone();
    s.maps[0].bas[0].b = 3;
    const r = validateWorld(s);
    expect(r.warnings.some(e => e.path.endsWith('.b') && e.msg.includes('消失'))).toBe(true);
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
