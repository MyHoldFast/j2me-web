import { describe, expect, it } from 'vitest';
import type { WorldV2 } from '@empire/studio-shared';
import {
  compileActors, migrateWorld, nextActorId, projectActorToMonster, projectActorToNpc,
  syncActorsFromLegacy, validateWorldV2,
} from '@empire/studio-shared';
import { makeWorld } from './fixtures';

function v2(): WorldV2 {
  return migrateWorld(makeWorld()).world;
}

describe('P1 统一角色目录', () => {
  it('迁移时从旧 npcs/monsters 建立 actors', () => {
    const world = v2();
    const actors = world.catalogs.actors ?? [];
    expect(actors.length).toBe(world.catalogs.npcs.length + world.catalogs.monsters.length);
    expect(actors.some(a => a.kind === 'npc')).toBe(true);
    expect(actors.some(a => a.kind === 'monster')).toBe(true);
    const npc = world.catalogs.npcs[0];
    const actor = actors.find(a => a.kind === 'npc' && a.id === npc.id);
    expect(actor?.appearance?.descId).toBe(npc.sprite);
  });

  it('投影保持旧结构：NPC sprite、怪物 bz/level/hp/shorts', () => {
    const world = v2();
    const actor = world.catalogs.actors!.find(a => a.kind === 'monster')!;
    actor.appearance = { ...(actor.appearance ?? {}), descId: 402 };
    actor.monster = { ...(actor.monster ?? {}), level: 7, hp: 123 };
    compileActors(world.catalogs);
    const mon = world.catalogs.monsters.find(m => m.id === actor.id)!;
    expect(mon.bz).toBe(402);
    expect(mon.level).toBe(7);
    expect(mon.hp).toBe(123);
    expect(mon.shorts.length).toBe(15);

    const npc = world.catalogs.actors!.find(a => a.kind === 'npc')!;
    npc.appearance = { ...(npc.appearance ?? {}), descId: 213 };
    compileActors(world.catalogs);
    expect(world.catalogs.npcs.find(n => n.id === npc.id)!.sprite).toBe(213);
  });

  it('旧页面改 npcs/monsters 会同步回 actors', () => {
    const world = v2();
    const npc = world.catalogs.npcs[0];
    npc.name = '改名后的 NPC';
    npc.sprite = 214;
    const mon = world.catalogs.monsters[0];
    mon.hp = 77;
    syncActorsFromLegacy(world.catalogs);
    const a = world.catalogs.actors!.find(x => x.kind === 'npc' && x.id === npc.id)!;
    expect(a.name).toBe('改名后的 NPC');
    expect(a.appearance?.descId).toBe(214);
    const m = world.catalogs.actors!.find(x => x.kind === 'monster' && x.id === mon.id)!;
    expect(m.monster?.hp).toBe(77);
  });

  it('删除 actor 后重新迁移不会从旧目录复活', () => {
    const world = v2();
    const victim = world.catalogs.actors!.find(a => a.kind === 'npc')!;
    world.catalogs.actors = world.catalogs.actors!.filter(a => a.id !== victim.id || a.kind !== victim.kind);
    compileActors(world.catalogs);
    expect(world.catalogs.npcs.some(n => n.id === victim.id)).toBe(false);
    const again = migrateWorld(world).world;
    expect((again.catalogs.actors ?? []).some(a => a.kind === 'npc' && a.id === victim.id)).toBe(false);
  });

  it('校验 actor id 唯一与怪物伤害区间', () => {
    const world = v2();
    const base = world.catalogs.actors![0];
    world.catalogs.actors!.push({ ...structuredClone(base) });
    let r = validateWorldV2(world);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.path.includes('catalogs.actors'))).toBe(true);

    world.catalogs.actors = [structuredClone(base)];
    const mon = world.catalogs.actors[0];
    mon.kind = 'monster';
    mon.monster = { ...(mon.monster ?? {}), shorts: [9, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    r = validateWorldV2(world);
    expect(r.ok).toBe(false);
    expect(r.errors.some(e => e.msg.includes('伤害下限'))).toBe(true);
  });

  it('nextActorId 避开旧目录和 actors', () => {
    const world = v2();
    const id = nextActorId(world.catalogs);
    expect(world.catalogs.actors!.some(a => a.id === id)).toBe(false);
    expect(world.catalogs.npcs.some(n => n.id === id)).toBe(false);
    expect(world.catalogs.monsters.some(m => m.id === id)).toBe(false);
  });

  it('projectActorToNpc/Monster 可直接用于导出', () => {
    const world = v2();
    const npc = world.catalogs.actors!.find(a => a.kind === 'npc')!;
    const mon = world.catalogs.actors!.find(a => a.kind === 'monster')!;
    expect(projectActorToNpc(npc).id).toBe(npc.id);
    expect(projectActorToMonster(mon).bz).toBe(mon.appearance?.descId);
  });

  it('旧 world 的内置装饰会升级到切片后的单帧资源', () => {
    const world = v2();
    const gate = world.catalogs.props.find(p => Number(p.id) === 9004)!;
    gate.w = 104;
    gate.h = 80;
    gate.files = ['real_gate_1.png'];
    const upgraded = migrateWorld(world).world;
    const next = upgraded.catalogs.props.find(p => Number(p.id) === 9004)!;
    expect(next.w).toBe(52);
    expect(next.h).toBe(80);
    expect(next.files).toEqual(['sprites/gate_left_1.png', 'sprites/gate_left_2.png', 'sprites/gate_left_3.png', 'sprites/gate_left_4.png']);
    const sheet = upgraded.catalogs.props.find(p => Number(p.id) === 9001)!;
    expect(sheet.files).toEqual([]);
    expect(sheet.unsupported).toBeTruthy();
  });
});