import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, playerFor, handleMove, handleHeartbeat, handleMail, handleBattleStart } from '../src/handlers.js';
import { world } from '../src/world.js';
import { WorldStore } from '../src/world.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(HERE, '..', 'content', 'world.v2.json');
const map = world.getMap(1);

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  accounts.updatePlayer(p.id, { gold: 100, level: 10 });
  return { pid: String(p.id), player: playerFor(p.id, map) };
}

test('r47 是比武对手列表，不是邮件', () => {
  const a = newPlayer('contest');
  newPlayer('contest2');
  const b = handleMail({ pid: a.pid, r: '47', map: String(map.id) });
  assert.equal(b[0], 47);
  assert.equal(b.readInt16BE(1), 0);
  assert.ok(b[3] >= 1, '至少一个对手');
});

test('竞技场配对：心跳不推 head=35（客户端会丢包），改由 r=35 开局', () => {
  const a = newPlayer('pvp-a');
  const b = newPlayer('pvp-b');
  handleMove({ pid: a.pid, map: String(map.id), cmd: 'xapplymatch' });
  handleMove({ pid: b.pid, map: String(map.id), cmd: 'xapplymatch' });

  // ai.k @ ai.java:4438 `if (head != 12) return 255` → 心跳响应必须是 head=12
  const hb = handleHeartbeat({ pid: a.pid, map: String(map.id) });
  assert.equal(hb[0], 12, '心跳仍是 head=12');

  // 配对结果留给 r=35 使用：tid 填谁都不重要，服务端换成匹配到的对手
  const start = handleBattleStart({ pid: a.pid, map: String(map.id), tid: String(b.pid) });
  assert.equal(start[0], 35, 'r=35 回 head=35');
  assert.equal(start.readInt16BE(1), 1, 'status=1');
});

test('r15 的 d（ce.c）也会分发活动/背包命令', () => {
  const { pid, player } = newPlayer('move-act');
  const head = Buffer.alloc(4);
  head.writeInt32BE(Number(pid), 0);
  const rec = Buffer.alloc(8);
  rec[0] = 4;                        // ce type4
  rec.writeInt32BE(10002, 1);        // m = 活动 id（offsets 5..8）
  const d = Buffer.concat([head, rec]).toString('hex');
  const before = Number(player.gold) || 0;
  handleMove({ pid, map: String(map.id), d });
  assert.equal(player.activities?.['10002']?.state, 'claimed');
  assert.ok(Number(player.gold) > before);
});

test('V2 的 npcs 摆放会生成 ba 实体（带对话/选项）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-npc-ba-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const w = new WorldStore(dir);
  const m = w.getMap(1);
  assert.ok(m.bas.some(x => Number(x.kind) === 0), 'NPC 进入 ba 表');
  const withShop = m.bas.find(x => x.shopId);
  assert.ok(withShop, '商人 NPC 保留 shopId');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('r47 行的 g/h/i 是报名费字段：不收费时必须是 0（不能拿 hp/atk/def 冒充）', () => {
  const a = newPlayer('fee');
  newPlayer('fee2');
  const b = handleMail({ pid: a.pid, r: '47', map: String(map.id) });
  let o = 3; // u8 head + i16 status
  const count = b[o]; o += 1;
  assert.ok(count >= 1, '至少一个对手');
  const readInt32 = () => { const v = b.readInt32BE(o); o += 4; return v; };
  const readInt16 = () => { const v = b.readInt16BE(o); o += 2; return v; };
  const readUtf = () => {
    const n = b.readUInt16BE(o); o += 2;
    const s = b.toString('utf8', o, o + n); o += n; return s;
  };
  readInt32();      // a = pid
  o += 1;           // b = mode
  const name = readUtf();
  const level = readInt16();  // e
  const limit = readInt16();  // f
  const gold = readInt32();   // g
  const silver = readInt32(); // h
  const copper = readInt32(); // i
  assert.ok(name.length > 0);
  assert.ok(level >= 1);
  assert.equal(limit, 0);
  assert.equal(gold, 0, '报名费金币 = 0');
  assert.equal(silver, 0, '报名费银币 = 0');
  assert.equal(copper, 0, '报名费铜币 = 0');
});
