// 任务进度增量（ce type12 / e=99）与 az 目标字段语义（12-13 补验）。
// 证据：
//   ce.java:1160-1164 `else if (e == 99) ai.a(entity, i, m)`；
//   ai.java:785-838 遍历 az.aj，命中 `az2.p == 目标id` → `az2.s += 增量`（上限 99），
//   并刷新 "x任务名 目标文本(当前/需求)"；
//   即 p=目标id、q=目标文本、r=需求、s=当前（目标2/3 同构：t/u/v/w、x/y/z/A）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ceMissionProgress, missionRow } from '../src/protocol.js';
import { accounts, handleMap, handleHeartbeat } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as quests from '../src/quests.js';
import * as push from '../src/push.js';

const map = world.getMap(1);

class DIS {
  constructor(buf) { this.b = buf; this.p = 0; }
  readByte() { const v = this.b.readInt8(this.p); this.p += 1; return v; }
  readUByte() { const v = this.b.readUInt8(this.p); this.p += 1; return v; }
  readBoolean() { return this.readByte() !== 0; }
  readShort() { const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  readInt() { const v = this.b.readInt32BE(this.p); this.p += 4; return v; }
  readUTF() {
    const n = this.b.readUInt16BE(this.p); this.p += 2;
    const s = this.b.subarray(this.p, this.p + n).toString('utf8'); this.p += n; return s;
  }
}

/** az.a(dis, bl=true) 轻格式复刻（bit3 用） */
function parseAzLight(dis) {
  const o = {};
  o.a = dis.readShort(); o.b = dis.readUTF(); o.c = dis.readUTF();
  o.p = dis.readInt(); o.q = dis.readUTF();
  o.r = dis.readByte(); o.s = dis.readByte();
  o.t = dis.readInt(); o.u = dis.readUTF();
  o.v = dis.readByte(); o.w = dis.readByte();
  o.x = dis.readInt(); o.y = dis.readUTF();
  o.z = dis.readByte(); o.A = dis.readByte();
  o.V = dis.readShort(); o.W = dis.readUTF(); o.X = dis.readUTF();
  o.Y = dis.readByte(); o.Z = dis.readByte();
  o.aa = dis.readShort(); o.ab = dis.readUTF();
  o.ac = dis.readByte(); o.ad = dis.readByte();
  o.ae = dis.readBoolean();
  o.af = dis.readInt(); o.ag = dis.readInt();
  o.ar = dis.readInt(); o.as = dis.readInt();
  o.at = dis.readInt(); o.au = dis.readInt();
  return o;
}

/** az.a(dis, false) 全量复刻（bit14 定义用） */
function parseAzFull(dis) {
  const o = {};
  o.a = dis.readShort(); o.b = dis.readUTF(); o.c = dis.readUTF();
  o.d = dis.readByte(); o.e = dis.readByte(); o.f = dis.readInt(); o.g = dis.readShort();
  o.h = dis.readByte(); o.i = dis.readByte(); o.j = dis.readInt(); o.k = dis.readShort();
  o.l = dis.readByte(); o.m = dis.readByte(); o.n = dis.readInt(); o.o = dis.readShort();
  o.p = dis.readInt(); o.q = dis.readUTF();
  o.r = dis.readByte(); o.s = dis.readByte();
  o.t = dis.readInt(); o.u = dis.readUTF(); o.v = dis.readByte(); o.w = dis.readByte();
  o.x = dis.readInt(); o.y = dis.readUTF(); o.z = dis.readByte(); o.A = dis.readByte();
  o.B = dis.readInt(); o.al = dis.readUTF(); o.C = dis.readByte();
  o.D = dis.readInt(); o.am = dis.readUTF(); o.E = dis.readByte();
  o.F = dis.readInt(); o.an = dis.readUTF(); o.G = dis.readByte();
  o.H = dis.readInt(); o.ao = dis.readUTF(); o.I = dis.readByte();
  o.J = dis.readShort(); o.K = dis.readShort(); o.L = dis.readShort();
  o.M = dis.readUTF(); o.N = dis.readUTF(); o.O = dis.readUTF(); o.P = dis.readUTF(); o.Q = dis.readUTF();
  o.R = dis.readBoolean(); o.S = dis.readBoolean(); o.T = dis.readBoolean(); o.U = dis.readBoolean();
  o.V = dis.readShort(); o.W = dis.readUTF(); o.X = dis.readUTF();
  o.Y = dis.readByte(); o.Z = dis.readByte(); o.aa = dis.readShort(); o.ab = dis.readUTF();
  o.ac = dis.readByte(); o.ad = dis.readByte(); o.ae = dis.readBoolean();
  o.ap = dis.readShort(); dis.readByte(); dis.readByte();
  o.aq = dis.readShort(); o.ah = dis.readShort(); o.ai = dis.readShort();
  o.af = dis.readInt(); o.ag = dis.readInt(); o.ar = dis.readInt();
  o.as = dis.readInt(); o.at = dis.readInt(); o.au = dis.readInt();
  return o;
}

/** 从心跳命令块里取 12B 命令 */
function commandsOf(buf) {
  assert.equal(buf[0], 12);
  const dis = new DIS(buf);
  dis.readUByte(); dis.readInt(); dis.readShort();
  const total = dis.readShort();
  const out = [];
  while (dis.p < 9 + total) {
    const len = dis.readUByte();
    for (let off = 0; off + 12 <= len; off += 12) {
      const c = dis.b.subarray(dis.p + off, dis.p + off + 12);
      out.push({ type: c[0], l: c.readInt32BE(1), m: c.readInt32BE(5), e: c.readUInt8(9), i: c.readInt16BE(10) });
    }
    dis.p += len;
  }
  return out;
}

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  const pid = String(p.id);
  handleMap({ pid, map: String(map.id) });
  push.clearMissions(pid); push.clearProgress(pid);
  return { pid, player: accounts.findPlayer(pid) };
}

test('ceMissionProgress 布局：[1..4]=l [5..8]=增量 [9]=99 [10..11]=目标id', () => {
  const b = ceMissionProgress(7, 5001, 2);
  assert.equal(b.length, 12);
  assert.equal(b[0], 12);
  assert.equal(b.readInt32BE(1), 7);
  assert.equal(b.readInt32BE(5), 2, '增量放 m(i32)');
  assert.equal(b.readUInt8(9), 99, 'e=99 是进度增量分支');
  assert.equal(b.readInt16BE(10), 5001, 'i=目标 id');
});

test('missionRow 的目标字段：p=目标id / q=文本 / r=需求 / s=当前', () => {
  const b = missionRow({ id: 1001, name: '初次狩猎', desc: '击败 3 只', p: 5001, q: '荒野狼', r: 3, s: 2 });
  const dis = new DIS(b);
  dis.readShort(); dis.readUTF(); dis.readUTF();      // a b c
  dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
  dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
  dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
  assert.equal(dis.readInt(), 5001, 'p = 目标 id');
  assert.equal(dis.readUTF(), '荒野狼', 'q = 目标文本');
  assert.equal(dis.readByte(), 3, 'r = 需求数量');
  assert.equal(dis.readByte(), 2, 's = 当前进度');
});

test('击杀推进后心跳下发 e=99（按目标 id 增量）', () => {
  const a = newPlayer('prog');
  const def = quests.allQuestDefs().find(q => q.type === 'kill' && (q.targetDefIds || []).length);
  assert.ok(def, '需要一条击杀任务');
  assert.ok(quests.accept(a.player, def.id).ok);
  push.clearProgress(a.pid);
  push.clearMissions(a.pid);          // 只验进度那条

  const target = Number(def.targetDefIds[0]);
  quests.onKill(a.player, [target]);
  accounts.updatePlayer(a.pid, { quests: a.player.quests });

  const cmds = commandsOf(handleHeartbeat({ pid: a.pid, map: String(map.id) }));
  const hit = cmds.find(c => c.type === 12 && c.e === 99 && c.i === target);
  assert.ok(hit, `应下发 e=99/target=${target}：${JSON.stringify(cmds)}`);
  assert.equal(hit.m, 1, '增量 1');
  assert.equal(hit.l, Number(a.pid), 'l 必须是客户端存在的实体');

  // 合并：同一目标再打一只，一次心跳只发一条、增量累加
  quests.onKill(a.player, [target]);
  const merged = commandsOf(handleHeartbeat({ pid: a.pid, map: String(map.id) }))
    .filter(c => c.type === 12 && c.e === 99 && c.i === target);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].m, 1);
});

test('bit3 任务列表带真实目标/进度（不是全 0）', () => {
  const a = newPlayer('prog-list');
  const def = quests.allQuestDefs().find(q => q.type === 'kill' && (q.count || 0) > 1);
  assert.ok(quests.accept(a.player, def.id).ok);
  for (const t of def.targetDefIds || []) quests.onKill(a.player, [t]);
  accounts.updatePlayer(a.pid, { quests: a.player.quests });

  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '8' });
  const flags = buf.readInt32BE(29);
  const dis = new DIS(buf);
  dis.readUByte(); dis.readInt(); dis.readInt(); dis.readInt(); dis.readInt();
  dis.readInt(); dis.readInt(); dis.readInt(); dis.readInt();
  // flags 里若带 value 2（玩家自身段），先按客户端顺序跳过它
  if (flags & 2) {
    dis.p += 4 + 12 + 4 + 2 + 2 + 2 + 1 + 20 + 4 + 8 + 4 + 1 + 16 + 1 + 8 + 1 + 8 + 3 + 3 + 8;
    dis.p += 2 + dis.b.readUInt16BE(dis.p);   // 玩家名
    dis.p += 4;                               // skins
  }
  const n = dis.readUByte();
  assert.ok(n >= 1, '至少要有一条已接任务');
  const az = parseAzLight(dis);
  assert.equal(az.a, def.id);
  assert.equal(az.p, Number(def.targetDefIds[0]), 'p 是目标 id');
  assert.equal(az.r, Math.min(99, def.count), 'r 是需求数量');
  assert.ok(az.s >= 1, 's 是当前进度，应已推进');
  assert.ok(az.q.length > 0, 'q 是目标文本（怪物/物品名）');
});
test('任务行带奖励：J=经验 / K=银币 / L=铜币 / 物品奖励 4 组', () => {
  const b = missionRow({
    id: 1001, name: '初次狩猎', desc: '击败 3 只', p: 5001, q: '荒野狼', r: 3, s: 1,
    exp: 100, silver: 20, copper: 30, rep: 5, contrib: 6,
    items: [{ id: 513, name: '红宝石', count: 2 }],
  });
  const dis = new DIS(b);
  const az = parseAzFull(dis);
  assert.equal(dis.p, b.length, '字节必须恰好消费完');
  assert.equal(az.J, 100, 'J = 经验');
  assert.equal(az.K, 20, 'K = 银币');
  assert.equal(az.L, 30, 'L = 铜币');
  assert.equal(az.B, 513, '物品奖励第 1 组 id');
  assert.equal(az.al, '红宝石', '物品奖励第 1 组名称');
  assert.equal(az.C, 2, '物品奖励第 1 组数量');
  assert.equal(az.ah, 5, 'ah = 声望值');
  assert.equal(az.ai, 6, 'ai = 国家贡献度');
});
