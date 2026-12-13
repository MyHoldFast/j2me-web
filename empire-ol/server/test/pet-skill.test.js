// 宠物技能（12-14）：模板默认技能 → bz 记录 → bvDetailEntity 技能列表。
import test from 'node:test';
import assert from 'node:assert/strict';
import { petSkillRows } from '../src/handlers.js';
import { bvDetailEntity, petBattleEntity } from '../src/protocol.js';
import * as skills from '../src/skills.js';

test('petSkillRows：荒野幼狼 9001 带 1 个主动技能，字段按 bz 记录映射', () => {
  const rows = petSkillRows({ defId: 9001 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].a, 1);
  assert.equal(rows[0].w, 0, '技能槽位 0');
  assert.ok(rows[0].d.length > 0);
  assert.ok(rows[0].u >= 1, '技能等级');
});

test('petBattleEntity：技能列表写进 bvDetailEntity（不再是固定 0）', () => {
  const rows = petSkillRows({ defId: 9001 });
  const withSkill = petBattleEntity({ defId: 9001, name: '荒野幼狼', maxHp: 80, hp: 80, level: 1, skills: rows });
  const noSkill = petBattleEntity({ defId: 9001, name: '荒野幼狼', maxHp: 80, hp: 80, level: 1 });
  assert.ok(withSkill.length > noSkill.length, '带技能时应多出 bz 记录字节');
  const name = Buffer.from(rows[0].d, 'utf8');
  assert.ok(withSkill.includes(name), '实体里应包含技能名');
});

test('bvDetailEntity：多条技能按顺序编码', () => {
  const defs = skills.allSkillDefs().slice(0, 2);
  const rows = defs.map((d, i) => ({
    a: d.id, d: d.name, e: d.kind, b: d.attackType, c: d.round,
    o: d.useMP, p: d.maxLevel, u: 1, w: i,
  }));
  const buf = bvDetailEntity({ id: 9001, name: 'x', skills: rows });
  for (const d of defs) assert.ok(buf.includes(Buffer.from(d.name, 'utf8')));
});
