// 内置默认内容（不加载 content/world.v2.json 时）也要有完整技能词条，
// 否则 skills.resolveSkill 会退回默认伤害，单机/新环境体验会突然变弱。
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from '../src/world.js';

test('内置默认技能带 power1/powerValue1（与内容包一致）', () => {
  const skills = world.allMaps().flatMap(m => m.skills || []);
  assert.ok(skills.length > 0, '内置默认应有技能');
  for (const s of skills) {
    assert.ok(Number(s.power1) > 0, `技能 ${s.id} 缺 power1`);
    assert.ok(Number(s.powerValue1) > 0, `技能 ${s.id} 缺 powerValue1`);
    assert.ok(String(s.kind || s.name), `技能 ${s.id} 缺名称/类型`);
  }
});