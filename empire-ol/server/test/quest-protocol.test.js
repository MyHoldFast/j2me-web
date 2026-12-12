// r13 任务两段的字节对拍（12-13 B 线续）。
// 证据：
//   value 4 → ai.n `case 4:` 整块 read 1000B 写入 az.ak（ai.java:5195-5200）
//   value 8 → ai.n `case 8:` u8 条数 + N×az.a(dis, bl=true) 写入 az.aj（ai.java:5158-5192）
//   az 轻格式字段序列：az.java:304-410
//   位语义：bit0=已接 az.d / bit1=已完成 az.a（az.java:356-372、411-424）
//   菜单分支：已接未完成→交付(2)、已接→进度(4)、未接→可接(3)（bp.java:863-870）
import test from 'node:test';
import assert from 'node:assert/strict';
import { questFlagSegment, questListSegment } from '../src/protocol.js';
import { accounts, handleMap } from '../src/handlers.js';
import { world } from '../src/world.js';
import * as quests from '../src/quests.js';

const map = world.getMap(1);

/** az.a(DataInputStream, true) 的 JS 复刻 */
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

function newPlayer(prefix) {
  const un = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(un, 'pw');
  const p = accounts.createPlayer(acc.uid, `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 4)}`).player;
  handleMap({ pid: String(p.id), map: String(map.id) });
  return { pid: String(p.id), player: accounts.findPlayer(p.id) };
}

// ── value 4：任务状态位图 ──────────────────────────────────────────

test('questFlagSegment 是 1000 字节整块，且 2bit 打包与 az.java:411-424 一致', () => {
  const buf = questFlagSegment({ 1001: 'active', 1002: 'done', 1003: 'claimed', 1004: 'available' });
  assert.equal(buf.length, 1000, '客户端 byte[1000] 整块读，长度必须固定');
  const at = id => (buf[id >> 2] >> ((id & 3) << 1)) & 3;
  assert.equal(at(1001), 1, 'active → bit0（已接）');
  assert.equal(at(1002), 1, 'done → 仍是已接（可交付）');
  assert.equal(at(1003), 3, 'claimed → bit0|bit1（已完成，菜单不再列出）');
  assert.equal(at(1004), 0, 'available → 0');
});

test('状态位互不串扰（同一字节内 4 个任务）', () => {
  const buf = questFlagSegment({ 0: 'claimed', 1: 'active', 2: 'available', 3: 'done' });
  // 一个字节装 4 个 id，低位段在前：id0=11、id1=01、id2=00、id3=01
  assert.equal(buf[0] & 0xff, 0b01_00_01_11);
});

// ── value 8：已接任务列表 ─────────────────────────────────────────

test('questListSegment 与 az.a(dis, true) 逐字节吻合（字节恰好消费完）', () => {
  const buf = questListSegment([{ id: 1001, name: '狼患', desc: '击败 3 只荒野狼', p: 2 }]);
  const dis = new DIS(buf);
  const n = dis.readUByte();
  assert.equal(n, 1);
  const az = parseAzLight(dis);
  assert.equal(dis.p, buf.length, `consumed=${dis.p}/${buf.length}`);
  assert.equal(az.a, 1001);
  assert.equal(az.b, '狼患');
  assert.equal(az.c, '击败 3 只荒野狼');
  assert.equal(az.p, 2, '进度写在 i32 p 上');
});

test('列表最多 10 条（az.aj 只有 10 槽）', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ id: 1001 + i, name: `任务${i}`, desc: '' }));
  const buf = questListSegment(rows);
  assert.equal(buf[0], 10);
  const dis = new DIS(buf);
  dis.readUByte();
  for (let i = 0; i < dis.b[0]; i++) parseAzLight(dis);
  assert.equal(dis.p, buf.length);
});

// ── 端到端：接了任务，下一次 r13 就该带上 ─────────────────────────

test('接取任务后 r13 bit2/bit3 下发状态位与列表', () => {
  const a = newPlayer('quest-proto');
  const def = quests.allQuestDefs()[0];
  const r = quests.accept(a.player, def.id);
  assert.ok(r.ok, JSON.stringify(r));
  accounts.updatePlayer(a.pid, { quests: a.player.quests });

  const flags = handleMap({ pid: a.pid, map: String(map.id), b: '4' });
  assert.equal(flags[0], 13);
  // 直接要求响应里含有那一整块 1000B 位图（客户端就是整块 read 的）
  const expected = questFlagSegment({ [def.id]: 'active' });
  assert.equal(expected.length, 1000);
  assert.ok(flags.includes(expected), `bit2 段应含 id=${def.id} 的已接位图块`);

  const list = handleMap({ pid: a.pid, map: String(map.id), b: '8' });
  assert.ok(list.includes(Buffer.from(def.name ?? '任务', 'utf8')), 'bit3 段内应含任务名');
  assert.ok(!list.includes(Buffer.from('商人', 'utf8')), 'value 8 不再是 NPC 列表（NPC 走 bit13 ba）');
});
