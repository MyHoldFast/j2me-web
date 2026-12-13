// B 线交付：NPC 菜单的字节层对拍 + 条目生成规则。
// 证据：
//   解析器 ba.a(DataInputStream, byte mask, boolean) @ ba.java:137-240（bit13 用 mask=1）
//   菜单构造 bp.a(...) @ bp.java:835-935（五组条目）
//   type-31 执行 ai.C(p) @ bp.java:285-296；type-40 执行 bi.a(t) @ bp.java:300-324 → bi.java:5605+
//   可见性闸门 bp.a(short,byte)：q==0 恒可见，否则 az.h(q)==r @ bp.java:1394 / az.java:426
//   条目可用条件 ba.b(ba,n)：p>0 且 o 文本非空 @ ba.java:403-418
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baSegment, packText } from '../src/protocol.js';
import { WorldStore } from '../src/world.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(HERE, '..', 'content', 'world.v2.json');

/** 复刻客户端 DataInputStream 读取序列（Java readUTF = modified-UTF8, u16 长度）。 */
class DIS {
  constructor(buf) { this.b = buf; this.p = 0; }
  readByte() { const v = this.b.readInt8(this.p); this.p += 1; return v; }
  readUByte() { const v = this.b.readUInt8(this.p); this.p += 1; return v; }
  readBoolean() { return this.readByte() !== 0; }
  readShort() { const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  readUTF() {
    const n = this.b.readUInt16BE(this.p); this.p += 2;
    const s = this.b.subarray(this.p, this.p + n).toString('utf8'); this.p += n; return s;
  }
}

/** ba.a(dis, 1, false) 的 JS 复刻，字段名保持与混淆一致。 */
function parseBa(dis) {
  const n = dis.readShort();
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = { bk: dis.readShort() };
    o.bl = dis.readUTF();
    o.bj = dis.readByte();
    o.bp = dis.readByte();
    o.bq = dis.readByte();
    const nib = dis.readByte();
    o.bo = nib & 0xf; o.C = (nib >> 4) & 0xf;
    o.bz = dis.readShort();
    o.b = dis.readByte();
    o.J = dis.readByte() === 1;
    dis.readByte();                       // 客户端读掉不使用
    o.F = dis.readByte() === 1;
    o.B = dis.readBoolean();
    o.w = dis.readByte(); o.x = dis.readByte(); o.y = dis.readByte();
    o.d = dis.readUTF();
    const na = dis.readByte();            // i/j/k/l/m/n 组
    o.rows6 = [];
    for (let j = 0; j < na; j++) {
      o.rows6.push({ j: dis.readShort(), i: dis.readUTF(), k: dis.readShort(), l: dis.readShort(), m: dis.readShort(), n: dis.readByte() });
    }
    const nb = dis.readByte();            // p/o/q/r 组（type-31 菜单）
    o.options = [];
    for (let j = 0; j < nb; j++) {
      o.options.push({ p: dis.readShort(), o: dis.readUTF(), q: dis.readShort(), r: dis.readByte() });
    }
    const nc = dis.readByte();            // t/s/u/v 组（type-40 内置窗口）
    o.extra = [];
    for (let j = 0; j < nc; j++) {
      o.extra.push({ t: dis.readShort(), s: dis.readUTF(), u: dis.readShort(), v: dis.readByte() });
    }
    o.e = dis.readUTF();
    o.f = dis.readUTF();
    o.g = dis.readUTF();
    const nh = dis.readByte();            // H 条件/掉落表
    o.hCount = nh;
    for (let j = 0; j < nh; j++) {
      dis.readShort();                    // H[j]
      dis.readByte(); dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
      dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
      dis.readByte(); dis.readByte(); dis.readInt(); dis.readShort();
      dis.readInt(); dis.readInt();       // af, ag
    }
    out.push(o);
  }
  return out;
}

test('baSegment 与客户端 ba.a(dis,1) 逐字节吻合（不多不少）', () => {
  const buf = baSegment([{
    id: 8102, name: '守林人', kind: 0, type: 1, x: 12, y: 9, b: 0, J: true, F: true,
    sprite: 2, w: 1, x2: 2, y2: 3, dir: 2,
    d: '守林人标题', e: '对话正文', f: '第二段', g: '名牌',
    options: [{ id: 1, name: '荒野狼群', q: 0, r: 0 }],
    extra: [{ id: 49, name: '家园仓库', u: 0, v: 0 }],
  }]);
  const dis = new DIS(buf);
  const [o] = parseBa(dis);
  assert.equal(dis.p, buf.length, `字节必须恰好消费完：consumed=${dis.p}/${buf.length}`);
  assert.equal(o.bk, 8102);
  assert.equal(o.bl, '守林人');
  assert.equal(o.bp, 12); assert.equal(o.bq, 9);
  assert.equal(o.bo, 2, '低 4 位是朝向');
  assert.equal(o.d, '守林人标题');
  assert.deepEqual([o.e, o.f, o.g], ['对话正文', '第二段', '名牌']);
  assert.deepEqual(o.options, [{ p: 1, o: '荒野狼群', q: 0, r: 0 }]);
  assert.deepEqual(o.extra, [{ t: 49, s: '家园仓库', u: 0, v: 0 }]);
});

test('内容包 NPC 不再把商店/任务 id 塞进 type-31 选项', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-npc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const merchant = (m1.bas || []).find(b => b.name === '商人');
  assert.ok(merchant, '地图上应有商人 ba');
  assert.deepEqual(merchant.options, [], '商店 id 不是怪物组 id，进 options 会误开战');
  assert.ok(merchant.shopId, '商店关联仍保留在 shopId 上，走 r94/r97');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('守林人的可打组进 options，且闸门 q 恒为 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-npc2-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const w = new WorldStore(dir);
  // 守林人在 map 2，且同时出现在 placements.npcs 与 placements.objects(kind=npc)：
  // 上面那条循环会跳过前者，所以这里验的正是 objects 分支也生成了菜单条目。
  const m = w.getMap(2);
  const ranger = (m.bas || []).find(b => b.name === '守林人');
  assert.ok(ranger, '地图上应有守林人 ba');
  assert.equal(ranger.options.length, 1, '应有一条切磋/攻击条目');
  assert.equal(ranger.options[0].id, 1);
  assert.equal(ranger.options[0].name, '荒野狼群', '标签取怪物组名');
  for (const map of [w.getMap(1), w.getMap(2)]) {
    for (const b of map.bas || []) {
      for (const op of b.options || []) {
        assert.equal(op.q, 0, `${b.name} 的选项 q 必须为 0，否则被 az.h 闸门吞掉`);
        assert.ok(op.id > 0 && op.name, 'ba.b(ba,n) 要求 p>0 且文本非空');
      }
    }
  }

  // 内容包 → baSegment → 客户端解析器：整条链路必须还原出同样的条目
  const dis = new DIS(baSegment([ranger]));
  const [o] = parseBa(dis);
  assert.equal(dis.p, dis.b.length, '真实内容包的 ba 段字节应恰好消费完');
  assert.deepEqual(o.options, [{ p: 1, o: '荒野狼群', q: 0, r: 0 }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('内置演示图的 NPC 菜单条目符合客户端约束', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-builtin-'));
  const w = new WorldStore(dir);
  const m2 = w.getMap(2);
  const ranger = (m2.bas || []).find(b => b.name === '守林人');
  assert.ok(ranger?.options?.length, '内置图也该有可点的菜单条目');
  for (const op of ranger.options) {
    assert.equal(op.q, 0, 'q≠0 会被 az.h 闸门吞掉');
    assert.ok((m2.monsterGroups || []).some(g => Number(g.id) === Number(op.id)),
      'options.id 必须是本图存在的怪物组 id（客户端拿它调 ai.C 进战）');
  }
  const dis = new DIS(baSegment([ranger]));
  const [o] = parseBa(dis);
  assert.equal(dis.p, dis.b.length);
  assert.equal(o.options[0].p, ranger.options[0].id);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('内置窗口代号经 extra 下发后客户端按 type-40 解出 t', () => {
  const buf = baSegment([{
    id: 8002, name: '荒村长者', kind: 0, options: [],
    extra: [{ id: 44, name: '婚礼列表' }, { id: 49, name: '家园仓库' }, { id: 50, name: '温泉' }],
  }]);
  const dis = new DIS(buf);
  const [o] = parseBa(dis);
  assert.equal(dis.p, buf.length);
  assert.deepEqual(o.extra.map(x => x.t), [44, 49, 50], 't 必须落在 bi.a(short) 分发表上');
  assert.deepEqual(o.extra.map(x => x.s), ['婚礼列表', '家园仓库', '温泉']);
});

test('内容漂移：旧运行时 dump 压住新内容包时必须告警', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-drift-'));
  const file = path.join(dir, 'world.json');
  fs.writeFileSync(file, fs.readFileSync(PACK));
  const old = new Date(Date.now() - 6 * 24 * 3600_000);   // 假装是六天前的 dump
  fs.utimesSync(file, old, old);
  const msg = new WorldStore(dir).driftWarning();
  assert.ok(msg, 'dump 比内容包旧时应给出提示');
  assert.match(msg, /内容包/);
  assert.match(msg, /EMPIRE_CONTENT_FILE/);

  // dump 更新（例如刚从内容包导出）时不该再唠叨
  fs.writeFileSync(file, fs.readFileSync(PACK));
  assert.equal(new WorldStore(dir).driftWarning(), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('打包文本与 readUTF 两条通道不混用（NPC 名用 readUTF）', () => {
  const buf = baSegment([{ id: 1, name: '名字', options: [{ id: 2, name: '条目', q: 0, r: 0 }] }]);
  assert.ok(buf.includes(Buffer.from('名字', 'utf8')), 'ba 文本是 readUTF');
  assert.ok(!buf.includes(packText('名字')), 'ba 文本不应是打包流');
});

test('内容包：商人 shopId=1001 → ba.extra 带商店入口（bp.java:320）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-shopnpc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const host = (m1.bas || []).find(b => b.name === '商人');
  assert.ok(host, '地图 1 应有商人 ba');
  const shopRow = host.extra.find(x => Number(x.id) === 1001);
  assert.ok(shopRow, '商人必须下发商店 extra（id=shopId 1001），否则客户端没有商店入口');
  assert.ok(shopRow.name.includes('商店'), `菜单名应含商店：${shopRow.name}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('内容包：宠物训练师 windows code=37 → ba.extra.t=37（打开 bd 融合窗）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-petnpc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const trainer = (m1.bas || []).find(b => b.name === '宠物训练师');
  assert.ok(trainer, '地图 1 应有宠物训练师 ba');
  assert.deepEqual(trainer.extra, [{ id: 37, name: '宠物融合', u: 0, v: 0 }],
    'code 37 必须进 extra（type-40 → bi.a(short) → new bd()）');
  assert.deepEqual([trainer.x, trainer.y], [3, 2], 'ba 必须发格坐标（内容包是像素 /24）');
  const merchant = (m1.bas || []).find(b => b.name === '商人');
  assert.deepEqual([merchant.x, merchant.y], [5, 4], '商人像素(120,100) → 格(5,4)');

  const dis = new DIS(baSegment([trainer]));
  const [o] = parseBa(dis);
  assert.equal(dis.p, dis.b.length);
  assert.deepEqual(o.extra, [{ t: 37, s: '宠物融合', u: 0, v: 0 }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('登录后心跳补 ce type4 绝对坐标（修客户端 bp/bq 交互目标格）', async () => {
  const { accounts, handleMainLogin, handleHeartbeat } = await import('../src/handlers.js');
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const acc = accounts.findOrCreate(`pos-${tag}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `坐标${tag}`, {});
  const pid = String(made.player.id);
  handleMainLogin({ pid, map: '1' });
  const r = handleHeartbeat({ pid, map: '1' });
  assert.equal(r[0], 12);
  const blobLen = r.readInt16BE(7);
  assert.ok(blobLen >= 13, '心跳应带命令块');
  // 响应头 9 字节后：blob=[u8 chunkLen=12][chunk: l(4)+type(1)+m(4)+e+f+pad]
  assert.equal(r[9], 12, '第一条块长度 12');
  assert.equal(r[14], 4, '块内 type=4');
  assert.equal(r[19], 2, 'e = 格 x(2)');
  assert.equal(r[20], 2, 'f = 格 y(2)');
});

test('内容包：拍卖师 windows code=23 → ba.extra（bi.a(short 23) 市场菜单）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-aucnpc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const host = (m1.bas || []).find(b => b.name === '拍卖师');
  assert.ok(host, '地图 1 应有拍卖师 ba');
  assert.deepEqual(host.extra.map(x => x.id), [23], '23 = 市场菜单（bi.java:5873）');
  assert.deepEqual([host.x, host.y], [2, 5], '像素(48,120) → 格(2,5)');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('内容包：竞技场管理员 windows code=43 → ba.extra（bi.a(short 43) 比武场）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-arenanpc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const host = (m1.bas || []).find(b => b.name === '竞技场管理员');
  assert.ok(host, '地图 1 应有竞技场管理员 ba');
  assert.deepEqual(host.extra.map(x => x.id), [43], '43 = 比武场（bi.java:5790 → r=47）');
  assert.deepEqual([host.x, host.y], [4, 4], '像素(96,96) → 格(4,4)');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('内容包：婚礼司仪 windows 44/45 → ba.extra（客户端婚礼入口）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-wednpc-'));
  fs.writeFileSync(path.join(dir, 'world.json'), fs.readFileSync(PACK));
  const m1 = new WorldStore(dir).getMap(1);
  const host = (m1.bas || []).find(b => b.name === '婚礼司仪');
  assert.ok(host, '地图 1 应有婚礼司仪 ba');
  assert.deepEqual(host.extra.map(x => x.id), [44, 45], '44=婚礼列表 / 45=举办婚礼（bi.java:5665/5716）');
  assert.deepEqual([host.x, host.y], [4, 2], '像素(96,48) → 格(4,2)');
  const dis = new DIS(baSegment([host]));
  const [o] = parseBa(dis);
  assert.deepEqual(o.extra.map(x => x.t), [44, 45]);
  fs.rmSync(dir, { recursive: true, force: true });
});
