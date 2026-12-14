import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent, loadContentPack } from '../src/contentPack.js';
import { WorldStore } from '../src/world.js';
import { accounts, playerFor, handleHeartbeat, handleSkillInfo } from '../src/handlers.js';
import { decodeCommandQueue } from '../src/commands.js';
import * as quests from '../src/quests.js';
import * as activities from '../src/activities.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(HERE, '..', 'content', 'world.v2.json');

test('内容包：示例 V2 通过校验，覆盖全部内容类别', () => {
  const r = loadContentPack(PACK);
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.ok(r.stats.maps >= 2);
  assert.ok(r.stats.monsters >= 5);
  assert.ok(r.stats.skills >= 3);
  assert.ok(r.stats.quests >= 4);
  assert.ok(r.stats.activities >= 2);
  assert.ok(r.stats.shops >= 1);
});

test('内容校验：任务/掉落引用不存在的物品会报错', () => {
  const content = JSON.parse(fs.readFileSync(PACK, 'utf8'));
  content.catalogs.quests = [{
    id: 9001, name: '坏任务', type: 'kill', count: 1,
    targetDefIds: [999999], reward: { items: [{ defId: 888888, count: 1 }] },
  }];
  content.catalogs.monsters[0].drops = [{ defId: 777777, chance: 1000 }];
  const r = validateContent(content);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.includes('999999')));
  assert.ok(r.errors.some(e => e.includes('888888')));
  assert.ok(r.errors.some(e => e.includes('777777')));
});

test('EMPIRE_CONTENT_FILE 可直接加载内容包', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-content-env-'));
  const old = process.env.EMPIRE_CONTENT_FILE;
  process.env.EMPIRE_CONTENT_FILE = PACK;
  try {
    const w = new WorldStore(dir);
    assert.equal(w.contentStats().version, 2);
    assert.ok(w.getMap(1).quests.length >= 4);
  } finally {
    if (old == null) delete process.env.EMPIRE_CONTENT_FILE;
    else process.env.EMPIRE_CONTENT_FILE = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('V2 加载：完整技能/任务/活动进入运行时地图', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-content-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const w = new WorldStore(dir);
  const map = w.getMap(1);
  assert.ok(map.quests.length >= 4);
  assert.equal(map.activities.length, 2);
  assert.ok(map.skills[0].power1, '完整 GameSkill 字段');
  assert.equal(w.contentStats().version, 2);
  // 12-13 内容扩充：枯木沼泽 / 废弃矿洞与后续任务链
  assert.ok(w.getMap(3), 'map 3 存在');
  assert.ok(w.getMap(4), 'map 4 存在');
  assert.ok(w.getMap(5), 'map 5 存在');
  assert.ok(w.getMap(8), 'map 8 存在');
  assert.ok(w.getMap(3).monsterGroups.length >= 4);
  // 8 张外景图覆盖 1..30+ 等级段（另有 121 家园是室内图，不参与等级曲线）
  assert.equal(w.allMaps().length, 9);
  assert.equal(w.getMap(121).name, '家园');
  const bands = w.allMaps().filter(m => Number(m.id) < 100)
    .map(m => [Number(m.levelMin) || 1, Number(m.levelMax) || 1]);
  assert.equal(bands.length, 8);
  assert.equal(bands[0][0], 1);
  assert.ok(Math.max(...bands.map(b => b[1])) >= 30);
  for (let i = 1; i < bands.length; i++) {
    assert.ok(bands[i][0] >= bands[i - 1][0], `map${i + 1} 起始等级不应低于上一图`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

function queueHex(pid, build) {
  const parts = [];
  const head = Buffer.alloc(4);
  head.writeInt32BE(pid, 0);
  for (const cmd of build) {
    const b = Buffer.alloc(8);
    b[0] = cmd.type;
    for (let i = 0; i < 7; i++) b[1 + i] = (cmd.bytes || [])[i] ?? 0;
    parts.push(b);
  }
  return Buffer.concat([head, ...parts]).toString('hex');
}

function type15(bytes) {
  return { type: 15, bytes };
}

// ce type4：「Enter event map」原始路径（ce.java:600）：
// m=目标 id（5..8）、e=行.f（9）、f=行.g（10）、g（11）。
function type4(target, e = 0, f = 0, g = 0) {
  const b = Buffer.alloc(7);
  b.writeInt32BE(target, 0);
  b[4] = e & 0xff; b[5] = f & 0xff; b[6] = g & 0xff;
  return { type: 4, bytes: [...b] };
}

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold: 100 });
  return { un, pid: String(p.id), player: playerFor(p.id, { inventory: [], equipment: [] }) };
}

test('心跳动作：ce type4 按 m 可接任务、领活动奖励', () => {
  activities.setActivityDefs([]);   // 内置活动
  const { pid, player } = newPlayer('act');
  // 原客户端「Enter event map」：type4，m=行.e（目标 id），e/f 是行里的 f/g。
  const accept = queueHex(Number(pid), [type4(1001, 0, 0, 0)]);
  const q = decodeCommandQueue(accept);
  assert.equal(q.valid, true);
  assert.equal(q.commands[0].type, 4);
  assert.equal(q.commands[0].fields.m, 1001);
  handleHeartbeat({ pid, map: '1', d: accept });
  assert.equal(quests.stateOf(player, 1001)?.state, 'active');

  // 领活动 10001（内置）：金币 100 + 物品
  const before = Number(player.gold) || 0;
  const claim = queueHex(Number(pid), [type4(10001)]);
  handleHeartbeat({ pid, map: '1', d: claim });
  assert.equal(activities.stateOf(player, 10001)?.state, 'claimed');
  assert.ok((Number(player.gold) || 0) > before);
});

test('r91 活动窗口返回任务+活动条目', () => {
  const { pid } = newPlayer('r91');
  const b = handleSkillInfo({ pid, type: '0', map: '1' });
  assert.equal(b[0], 91);
  assert.equal(b.readInt16BE(1), 0);
  assert.ok(b[3] > 0, '条目数 > 0');
});

test('content:check 默认目标是作者内容包，不是 .data 运行时 dump', () => {
  // 回归（12-13）：DEFAULT_FILE 曾指向 server/.data/world.json，那是服务端落盘的运行态，
  // quests/activities 被运行期覆盖 → `npm run content:check` 报 stats.quests=0 的假绿灯。
  const saved = process.env.EMPIRE_CONTENT_FILE;
  delete process.env.EMPIRE_CONTENT_FILE;
  try {
    const r = loadContentPack();
    assert.equal(path.basename(r.file), 'world.v2.json', `默认校验了 ${r.file}`);
    assert.ok(r.ok, r.errors.join('\n'));
    assert.ok(r.stats.quests >= 4, '默认目标必须看得见内容包里的任务');
    assert.ok(r.stats.activities >= 2, '默认目标必须看得见内容包里的活动');
  } finally {
    if (saved != null) process.env.EMPIRE_CONTENT_FILE = saved;
  }
});
