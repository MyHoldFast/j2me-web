// 接任务的原生入口（12-13 B 线收尾）。
// 证据链：
//   bit14 → ba.a(dis, mask=2)：`ai.a(az)` 注册进 ai.bH + ba.c 当菜单源（ba.java:236-243）
//   az 全量字段序：az.java:304-410（bl=false）
//   ce type12/e=82 → az.a((byte)m, i)（ce.java:1155-1166）
//   12 字节布局：ce.b(byte[]) `case 12` @ ce.java:2206-2212
//     [0]=type [1..4]=l(i32) [5..8]=m(i32) [9]=e(u8) [10..11]=i(i16)
//   mask 语义：bit1(2)=接任务、bit3(8)=完成/交付（az.java:350-400）
import test from 'node:test';
import assert from 'node:assert/strict';
import { missionRow, missionSegment, ceMissionCommand } from '../src/protocol.js';
import { accounts, handleMap, handleHeartbeat } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as quests from '../src/quests.js';
import * as activities from '../src/activities.js';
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

/** az.a(dis, false) 全量复刻 */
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

/** ce.b(byte[12]) 的 case 12 复刻 */
function parseCe12(chunk) {
  assert.equal(chunk.length, 12, '一条 ce 命令必须恰好 12 字节');
  // 命令块里可能混着多种 type（12 任务 / 14 背包 / 50 进场），这里只解析不挑类型
  return {
    type: chunk[0],
    l: chunk.readInt32BE(1),
    m: chunk.readInt32BE(5),
    e: chunk.readUInt8(9),
    i: chunk.readInt16BE(10),
  };
}

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  handleMap({ pid: String(p.id), map: String(map.id) });
  push.clearMissions(String(p.id));
  return { pid: String(p.id), player: accounts.findPlayer(p.id) };
}

/** 从心跳响应里取出 ce 命令（[u8 12][i32 tick][i16 实体数][i16 命令长度][块…]，头 9B）。 */
function heartbeatCommands(buf) {
  assert.equal(buf[0], 12, 'head 必须仍是 12（ai.k @ ai.java:4438）');
  const dis = new DIS(buf);
  dis.readUByte(); dis.readInt(); dis.readShort();
  const total = dis.readShort();
  const cmds = [];
  while (dis.p < 9 + total) {
    const blockLen = dis.readUByte();
    for (let off = 0; off + 12 <= blockLen; off += 12) {
      cmds.push(parseCe12(dis.b.subarray(dis.p + off, dis.p + off + 12)));
    }
    dis.p += blockLen;
  }
  return cmds;
}

test('ceMissionCommand 与 ce.b(byte[12]) case 12 布局一致', () => {
  const cmd = parseCe12(ceMissionCommand(7, 1001, 2));
  assert.deepEqual(cmd, { type: 12, l: 7, m: 2, e: 82, i: 1001 });
  assert.deepEqual(parseCe12(ceMissionCommand(7, 1004, 8)).m, 8);
});

test('missionRow 与 az.a(dis,false) 全量解析逐字节吻合', () => {
  const buf = missionRow({ id: 1001, name: '狼患', desc: '击败 3 只荒野狼' });
  const dis = new DIS(buf);
  const az = parseAzFull(dis);
  assert.equal(dis.p, buf.length, `字节必须恰好消费完：${dis.p}/${buf.length}`);
  assert.equal(az.a, 1001);
  assert.equal(az.b, '狼患');
  assert.equal(az.c, '击败 3 只荒野狼');
  assert.equal(az.T, false, 'T 影响菜单是否跳过，默认 false');
});

test('missionSegment 按 NPC 分组，实体 id 与 bit13 的 bk 对齐', () => {
  const buf = missionSegment([{ id: 8002, quests: [{ id: 1003, name: '长者委托', desc: '' }] }]);
  const dis = new DIS(buf);
  assert.equal(dis.readShort(), 1, '实体数');
  assert.equal(dis.readShort(), 8002, 'bk = NPC 实体 id');
  assert.equal(dis.readUByte(), 1, '该 NPC 的任务条数');
  const az = parseAzFull(dis);
  assert.equal(az.a, 1003);
  assert.equal(dis.p, buf.length);
});

test('接任务后下一次心跳夹带 ce type12/e82/m2（客户端自己入 aj）', () => {
  const a = newPlayer('mission-accept');
  const def = quests.allQuestDefs()[0];
  assert.ok(quests.accept(a.player, def.id).ok);
  accounts.updatePlayer(a.pid, { quests: a.player.quests });

  const cmds = heartbeatCommands(handleHeartbeat({ pid: a.pid, map: String(map.id) }));
  const m = cmds.find(c => c.type === 12 && c.e === 82 && c.i === def.id);
  assert.ok(m, `应有一条 type12/e82 且任务 id=${def.id} 的命令：${JSON.stringify(cmds)}`);
  assert.equal(m.m, 2, 'mask=2 → az.a 的接任务分支');
  assert.equal(m.l, Number(a.pid), 'l 必须是客户端存在的实体（自己）');

  // 一次性：第二次心跳不再重复下发
  const again = heartbeatCommands(handleHeartbeat({ pid: a.pid, map: String(map.id) }));
  assert.ok(!again.some(c => c.type === 12 && c.e === 82 && c.i === def.id), '命令不重复');
});

test('交付任务后下发 mask=8（完成位 + ai.E(2)）', () => {
  const a = newPlayer('mission-claim');
  const def = quests.allQuestDefs().find(d => d.type === 'kill') || quests.allQuestDefs()[0];
  assert.ok(quests.accept(a.player, def.id).ok);
  // 推进到可交付
  for (let i = 0; i < (def.count || 1) + 1; i++) {
    for (const t of def.targetDefIds || []) quests.onKill(a.player, [t]);
  }
  const st = quests.stateOf(a.player, def.id);
  assert.equal(st.state, 'done', `应已完成：${JSON.stringify(st)}`);
  accounts.updatePlayer(a.pid, { quests: a.player.quests });
  push.clearMissions(a.pid);                     // 只验交付那一条

  assert.ok(quests.claim(a.player, def.id).ok);
  accounts.updatePlayer(a.pid, { quests: a.player.quests });
  const cmds = heartbeatCommands(handleHeartbeat({ pid: a.pid, map: String(map.id) }));
  const m = cmds.find(c => c.type === 12 && c.e === 82 && c.i === def.id);
  assert.ok(m, JSON.stringify(cmds));
  assert.equal(m.m, 8, 'mask=8 → 完成/交付分支');
});

test('首次 r13（map=-1,b=2304）也必须带 bit14 任务定义段', () => {
  const buf = handleMap({ pid: '1', map: '-1', b: '2304' });
  const flags = buf.readInt32BE(29);
  assert.ok(flags & 16384, '首次全量段必须含 bit14，否则客户端 ba.c 永远为空');
});

test('bit14 真下发任务定义（NPC 挂的 questIds）', () => {
  const a = newPlayer('mission-ba2');
  const buf = handleMap({ pid: a.pid, map: String(map.id), b: '16384' });
  assert.equal(buf[0], 13);
  const flags = buf.readInt32BE(29);
  assert.ok(flags & 16384, 'flags 必须含 bit14');

  const ents = (map.bas || []).filter(b => (b.questIds || []).length);
  assert.ok(ents.length > 0, '内置图的 NPC 应挂 questIds');

  const dis = new DIS(buf);
  dis.readUByte(); dis.readInt(); dis.readInt(); dis.readInt(); dis.readInt();
  dis.readInt(); dis.readInt(); dis.readInt(); dis.readInt();
  if (flags & 2) {                                  // 玩家段（value 2）在 bit14 之前
    dis.p += 4 + 12 + 4 + 2 + 2 + 2 + 1 + 20 + 4 + 8 + 4 + 1 + 16 + 1 + 8 + 1 + 8 + 3 + 3 + 8;
    dis.p += 2 + dis.b.readUInt16BE(dis.p);
    dis.p += 4;
  }
  const n = dis.readShort();
  const seen = [];
  const groups = [];
  for (let i = 0; i < n; i++) {
    const bk = dis.readShort();
    const cnt = dis.readUByte();
    groups.push({ bk, cnt });
    for (let j = 0; j < cnt; j++) {
      const az = parseAzFull(dis);
      seen.push({ bk, questId: az.a, name: az.b, p: az.p, r: az.r });
    }
  }
  assert.ok(seen.length > 0, 'bit14 至少下发一条任务定义');
  const first = seen[0];
  assert.ok(ents.some(e => Number(e.id) === Number(first.bk)), 'bk 必须等于某个挂任务的 NPC id');
  assert.ok(first.questId > 0 && first.name, '任务行要有 id 和名字');
  assert.ok(first.p > 0, 'p 必须是目标 id（不是进度）');
  // ★ 末尾必须是 8999 空 NPC：客户端 bit14 合并完会无条件打开最后一个
  //   ba 的对话（ai.java:5790），8999 让 bp.a(ba) 返回 null，避免进图弹窗。
  const last = groups[groups.length - 1];
  assert.deepEqual(last, { bk: 8999, cnt: 0 }, 'bit14 末尾必须是空锚点 8999');
});

test('客户端 ce type12/e82/m6（接任务）→ 服务端 quests 落库', () => {
  const a = newPlayer('mission-client-accept');
  const def = quests.allQuestDefs().find(d => Number(d.id) === 1001) || quests.allQuestDefs()[0];
  const results = activities.dispatchCommands(a.player, [{
    type: 12, fields: { l: Number(a.pid), m: 6, e: 82, i: Number(def.id) },
  }]);
  assert.equal(results.length, 1, '必须有一条处理结果，调用方才会持久化');
  assert.equal(results[0].ok, true, JSON.stringify(results[0]));
  const st = quests.stateOf(a.player, def.id);
  assert.equal(st.state, 'active', '接任务后服务端状态必须是 active');
});
