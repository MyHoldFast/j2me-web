import test from 'node:test';
import assert from 'node:assert/strict';
import * as social from '../src/social.js';
import { dispatchXCommand } from '../src/xcommands.js';

// 证据：game-strings.json 733「Magic Research」/1129「Provide scientific and
// technological research」；客户端 xcountrybuild/xcountryupgrade/
// xcountrybuilingremove（bi.java:12681/12709/1382）。这是国家建筑，不是公会科技。

test('国家建筑：客户端 xcountrybuild/upgrade/remove 走国家国库', () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const leader = { id: `bld-${tag}`, nationId: null, name: '国王' };
  const created = social.createNation(leader, `建筑国-${tag}`);
  assert.equal(created.ok, true);

  const n = social.nationOf(leader);
  n.treasury = 10000;

  const built = dispatchXCommand(leader, 'xcountrybuild 9 1 true');
  assert.equal(built.handled, true);
  assert.equal(built.result.ok, true, built.result.reason);
  assert.equal(built.result.building.key, 'magic', '9 = 魔法研究所/技能所');
  assert.equal(built.result.building.level, 1);
  assert.equal(n.treasury, 8800, '1 级花费 1200');

  const upgraded = dispatchXCommand(leader, 'xcountryupgrade 9 true');
  assert.equal(upgraded.result.ok, true, upgraded.result.reason);
  assert.equal(upgraded.result.building.level, 2);
  assert.equal(n.treasury, 6400, '2 级升级花费 2400');

  const removed = dispatchXCommand(leader, 'xcountrybuilingremove 9');
  assert.equal(removed.result.ok, true, removed.result.reason);
  assert.equal(removed.result.removed, '9');
  assert.equal(social.nationBuildings(n).length, 0);
  assert.equal(n.treasury, 7600, '拆除退还 1200');
});

test('国家建筑：非官员不能建造/升级/拆除', () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const leader = { id: `bld2-${tag}`, nationId: null };
  const member = { id: `mem-${tag}`, nationId: null };
  const created = social.createNation(leader, `权限国-${tag}`);
  assert.equal(created.ok, true);
  const n = social.nationOf(leader);
  n.treasury = 10000;
  member.nationId = n.id;

  for (const cmd of ['xcountrybuild 9 1 true', 'xcountryupgrade 9 true', 'xcountrybuilingremove 9']) {
    const res = dispatchXCommand(member, cmd);
    assert.equal(res.result.ok, false, cmd);
    assert.equal(res.result.reason, 'no_permission', cmd);
  }
  assert.equal(n.treasury, 10000, '无权限不能扣国库');
});

test('国家建筑：国库不足 / 未建造 / 等级上限', () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const leader = { id: `bld3-${tag}`, nationId: null };
  const created = social.createNation(leader, `边界国-${tag}`);
  assert.equal(created.ok, true);
  const n = social.nationOf(leader);

  n.treasury = 0;
  const poor = dispatchXCommand(leader, 'xcountrybuild 9 1 true');
  assert.equal(poor.result.ok, false);
  assert.equal(poor.result.reason, 'not_enough_treasury');

  n.treasury = 1000000;
  const missing = dispatchXCommand(leader, 'xcountryupgrade 9');
  assert.equal(missing.result.ok, false);
  assert.equal(missing.result.reason, 'not_built');

  assert.equal(social.buildNationBuilding(leader, 9, 10).ok, true);
  const max = dispatchXCommand(leader, 'xcountryupgrade 9');
  assert.equal(max.result.ok, false);
  assert.equal(max.result.reason, 'max_level');
});