import test from 'node:test';
import assert from 'node:assert/strict';
import * as social from '../src/social.js';
import { dispatchXCommand } from '../src/xcommands.js';
import { handleNationText, accounts } from '../src/handlers.js';

// 证据：game-strings.json 733「Magic Research」/1129「Provide scientific and
// technological research」；客户端 ck.r[]={51..72}（ck.java:556-557）；
// xcountrybuild/xcountryupgrade/xcountrybuilingremove（bi.java:12681/12709/1382）。
// 这是国家建筑，不是公会科技。

test('国家建筑：客户端 xcountrybuild/upgrade/remove 走国家国库', () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const leader = { id: `bld-${tag}`, nationId: null, name: '国王' };
  const created = social.createNation(leader, `建筑国-${tag}`);
  assert.equal(created.ok, true);

  const n = social.nationOf(leader);
  n.treasury = 10000;

  // 客户端参数：xcountrybuild <槽位> <建筑类型>；槽位 8 = 魔法研究所(59)
  const built = dispatchXCommand(leader, 'xcountrybuild 8 59 true');
  assert.equal(built.handled, true);
  assert.equal(built.result.ok, true, built.result.reason);
  assert.equal(built.result.building.key, 'magic', '59 = 魔法研究所/技能所');
  assert.equal(built.result.building.slot, 8);
  assert.equal(built.result.building.level, 1);
  assert.equal(n.treasury, 8800, '1 级花费 1200');

  const upgraded = dispatchXCommand(leader, 'xcountryupgrade 8 true');
  assert.equal(upgraded.result.ok, true, upgraded.result.reason);
  assert.equal(upgraded.result.building.level, 2);
  assert.equal(n.treasury, 6400, '2 级升级花费 2400');

  const removed = dispatchXCommand(leader, 'xcountrybuilingremove 8');
  assert.equal(removed.result.ok, true, removed.result.reason);
  assert.equal(removed.result.removed, '59');
  assert.equal(social.nationBuildings(n).length, 0);
  assert.equal(n.treasury, 7600, '拆除退还 1200');
});

test('r=83 type=2 建筑列表：L[] 槽位/类型/等级 + M[] 升级需求可被客户端解析', () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(`bld-r83-${tag}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `建筑列表${tag}`, {});
  assert.equal(made.ok, true);
  const leader = made.player;
  social.createNation(leader, `建筑列表国-${tag}`);
  const n = social.nationOf(leader);
  n.treasury = 10000;
  assert.equal(social.buildNationBuilding(leader, 59, 1).ok, true);

  const b = handleNationText({ pid: String(leader.id), type: '2' });
  assert.equal(b[0], 83);
  assert.equal(b[1], 2, 'mode 2 = 建筑列表');
  assert.equal(b.readInt16BE(2), 0, 'status');

  let p = 4;
  const lCount = b[p++];
  assert.equal(lCount, 1, '只发已建成的建筑');
  const slot = b[p++], type = b[p++], level = b[p++];
  const remaining = b.readInt32BE(p); p += 4;
  assert.equal(slot, 8, '魔法研究所槽位');
  assert.equal(type, 59, '魔法研究所类型');
  assert.equal(level, 1);
  assert.equal(remaining, 0);

  const mCount = b[p++];
  assert.equal(mCount, 15, '客户端建筑窗 15 个槽位');
  let magic = null;
  for (let i = 0; i < mCount; i++) {
    const row = {
      type: b[p++], level: b[p++],
      gold: b.readInt16BE(p), silver: b.readInt16BE(p + 2), copper: b.readInt32BE(p + 4),
      iron: b.readInt16BE(p + 8), wood: b.readInt16BE(p + 10), stone: b.readInt16BE(p + 12),
      time: b.readInt32BE(p + 14), reqType: b[p + 18], reqLevel: b[p + 19],
    };
    p += 20;
    if (row.type === 59) magic = row;
  }
  assert.ok(magic, 'M[] 必须包含魔法研究所');
  assert.equal(magic.level, 2, '下一级');
  assert.equal(magic.gold, 0);
  assert.equal(magic.silver, 24, '2 级总价 2400 铜 = 24 银');
  assert.equal(magic.copper, 0);
  assert.equal(magic.time, 120, '升级时间 120s');
  assert.equal(p, b.length, '建筑列表字节完全消费');

  const info = handleNationText({ pid: String(leader.id), type: '1' });
  assert.equal(info[0], 83);
  assert.equal(info[1], 1, 'mode 1 = 总览');
  assert.equal(info.readInt16BE(2), 0);
  assert.equal(info.readInt32BE(4), 0, '空总览不让客户端错位');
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

  for (const cmd of ['xcountrybuild 8 59 true', 'xcountryupgrade 8 true', 'xcountrybuilingremove 8']) {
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
  const poor = dispatchXCommand(leader, 'xcountrybuild 8 59 true');
  assert.equal(poor.result.ok, false);
  assert.equal(poor.result.reason, 'not_enough_treasury');

  n.treasury = 1000000;
  const missing = dispatchXCommand(leader, 'xcountryupgrade 8');
  assert.equal(missing.result.ok, false);
  assert.equal(missing.result.reason, 'not_built');

  assert.equal(social.buildNationBuilding(leader, 59, 10).ok, true);
  const max = dispatchXCommand(leader, 'xcountryupgrade 8');
  assert.equal(max.result.ok, false);
  assert.equal(max.result.reason, 'max_level');
});
test('客户端建筑窗命令走 &msg=（实机：xcountrybuild 0 59）', async () => {
  const { handleMove } = await import('../src/handlers.js');
  const chat = await import('../src/chat.js');
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(`bld-msg-${tag}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `建筑命令${tag}`, {});
  const leader = made.player;
  social.createNation(leader, `命令国-${tag}`);
  const n = social.nationOf(leader);
  n.treasury = 5000;

  // 客户端 bi.e() → ai.aP → ai.java:2019 走 &msg=，不是 &cmd=
  const { packText } = await import('../src/protocol.js');
  const msgHex = packText('xcountrybuild 0 59').toString('hex');
  const r = handleMove({ pid: String(leader.id), map: '1', msg: msgHex, t: '1', d: '' });
  assert.equal(r[0], 15);
  const magic = social.nationBuildings(n).find(b => b.key === 'magic');
  assert.ok(magic, 'msg 里的 xcountrybuild 必须被执行');
  assert.equal(magic.level, 1);
  assert.equal(n.treasury, 3800, '1 级 1200');

  const world = chat.historyOf('chat:global', 30).map(x => x.text).join('\n');
  assert.ok(!world.includes('xcountrybuild'), '命令不应被当成聊天广播');
});

test('r=12 心跳的 &msg= 也执行 xcountrybuild（实机入口）', async () => {
  const { handleHeartbeat } = await import('../src/handlers.js');
  const chat = await import('../src/chat.js');
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(`bld-hb-${tag}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `心跳命令${tag}`, {});
  const leader = made.player;
  social.createNation(leader, `心跳国-${tag}`);
  const n = social.nationOf(leader);
  n.treasury = 5000;

  const { packText } = await import('../src/protocol.js');
  const msgHex = packText('xcountrybuild 0 59').toString('hex');
  const r = handleHeartbeat({ pid: String(leader.id), map: '1', msg: msgHex });
  assert.ok(r, '心跳应有响应');
  assert.ok(social.nationBuildings(n).some(b => b.key === 'magic'), 'r=12 的 msg 命令必须执行');
  const world = chat.historyOf('chat:global', 30).map(x => x.text).join('\n');
  assert.ok(!world.includes('xcountrybuild'), '命令不应被当成聊天广播');
});

test('decodeClientText：客户端 &msg= 是 2 字节/字符打包流 hex', async () => {
  const { decodeClientText } = await import('../src/codec.js');
  const { packText } = await import('../src/protocol.js');
  const hex = s => packText(s).toString('hex');
  assert.equal(decodeClientText(hex('xcountrybuild 0 59')), 'xcountrybuild 0 59');
  assert.equal(decodeClientText(hex('你好')), '你好');
  assert.equal(decodeClientText(hex('#accept 婚B')), '#accept 婚B');
  assert.equal(decodeClientText('xcountrybuild 0 59'), 'xcountrybuild 0 59', '明文保持');
});

test('r=15 &cmd= 也是 2 字节/字符打包流 hex（ai.f → ai.java:6105）', async () => {
  const { handleMove } = await import('../src/handlers.js');
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(`bld-cmdhex-${tag}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `命令HEX${tag}`, {});
  const leader = made.player;
  social.createNation(leader, `HEX国-${tag}`);
  const n = social.nationOf(leader);
  n.treasury = 5000;

  const { packText } = await import('../src/protocol.js');
  const cmdHex = packText('xcountrybuild 0 59').toString('hex');
  const r = handleMove({ pid: String(leader.id), map: '1', cmd: cmdHex, t: '1', d: '' });
  assert.equal(r[0], 15);
  assert.ok(social.nationBuildings(n).some(b => b.key === 'magic'), 'hex 编码的 &cmd= 必须解码后执行');
});
