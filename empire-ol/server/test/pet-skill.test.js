// 宠物技能（12-14）：模板默认技能 → bz 记录 → bvDetailEntity 技能列表，
// 以及客户端自动 AI（cr.b(bv) / cr.e）能否选中该技能。
import test from 'node:test';
import assert from 'node:assert/strict';
import { petSkillRows } from '../src/handlers.js';
import { bvDetailEntity, petBattleEntity } from '../src/protocol.js';
import * as skills from '../src/skills.js';

// 复刻 cr.b(bv) 的宠物分支（cr.java:904-960）+ cr.e 的目标校验（cr.java:2170-2280）：
//   - 只收 bz.c == 3（主动技能）
//   - MP 不足（bv.V < bz.p）跳过
//   - bz.n：十位 1 = 敌方，个位 1 = 单体（21 是己方单体）
// 返回目标槽位或 null。
export function petAutoPick(row, { mp = 10, selfSlot = 14, foeSlot = 0 } = {}) {
  if (!row || Number(row.c) !== 3) return null;
  if (Number(mp) < Number(row.p || 0)) return null;
  const n = Number(row.n) || 0;
  const side = Math.floor(n / 10);
  const digit = n % 10;
  const selfSide = Math.floor(selfSlot / 10);
  const foeSide = Math.floor(foeSlot / 10);
  if (side === 1 && foeSide === selfSide) return null;
  if (side === 1 && digit === 1) return foeSlot;
  return null;
}

test('petSkillRows：荒野幼狼 9001 带 1 个主动技能，字段按客户端语义映射', () => {
  const rows = petSkillRows({ defId: 9001 });
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.a, 3, '9001 默认技能 = 疾风步');
  assert.equal(row.w, 0, '技能槽位 0');
  assert.equal(row.c, 3, 'bz.c=3 主动技能（cr.b 只收 c==3）');
  assert.equal(row.n, 11, 'bz.n=11 敌方单体');
  assert.equal(row.l, 2, 'bz.l=2 远程（疾风步）');
  assert.equal(row.q, 60, 'bz.q=60 技能攻击力');
  const def = skills.skillDef(3);
  assert.equal(row.r, def.powerValue1, 'bz.r = 技能攻击力数值');
  assert.equal(row.p, def.useMP, 'bz.p = MP 消耗');
  assert.ok(row.d.length > 0);
  assert.ok(row.b >= 1, '技能等级');
});

test('宠物自动 AI：MP 足够时选中技能槽 0，不足时退回普攻', () => {
  const row = petSkillRows({ defId: 9001 })[0];
  assert.equal(petAutoPick(row, { mp: 10 }), 0, 'MP 10 >= 8 → 选中敌方槽 0');
  assert.equal(petAutoPick(row, { mp: 7 }), null, 'MP 7 < 8 → 不放技能');
  assert.equal(petAutoPick({ ...row, c: 2 }, { mp: 10 }), null, 'c=2 不会被 cr.b 选中');
  assert.equal(petAutoPick({ ...row, n: 21 }, { mp: 10 }), null, 'n=21 是己方单体，不是敌方');
});

test('petBattleEntity：技能列表写进 bvDetailEntity（不再是固定 0）', () => {
  const rows = petSkillRows({ defId: 9001 });
  const withSkill = petBattleEntity({ defId: 9001, name: '荒野幼狼', maxHp: 80, hp: 80, level: 1, skills: rows });
  const noSkill = petBattleEntity({ defId: 9001, name: '荒野幼狼', maxHp: 80, hp: 80, level: 1, skills: [] });
  assert.ok(withSkill.length > noSkill.length, '带技能时应多出 bz 记录字节');
  const name = Buffer.from(rows[0].d, 'utf8');
  assert.ok(withSkill.includes(name), '实体里应包含技能名');
});

test('bvDetailEntity：多条技能按顺序编码', () => {
  const defs = skills.allSkillDefs().slice(0, 2);
  const rows = defs.map((d, i) => ({
    a: d.id, d: d.name, e: d.kind, b: 1, c: 3,
    o: 0, p: d.useMP, l: d.attackType, n: 11, q: 60, r: d.powerValue1,
    u: 1, w: i,
  }));
  const buf = bvDetailEntity({ id: 9001, name: 'x', skills: rows });
  let at = 0;
  for (const d of defs) {
    const idx = buf.indexOf(Buffer.from(d.name, 'utf8'), at);
    assert.ok(idx > at, '技能名按顺序出现');
    at = idx + 1;
  }
});