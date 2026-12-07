import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WorldStore, TILE_CATALOG, PROP_CATALOG } from '../src/world.js';
import { mobToBaObject } from '../src/handlers.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'world-'));

test('默认地图结构完整', () => {
  const w = new WorldStore(tmp());
  const m = w.getMap(1);
  assert.equal(m.width, 16);
  assert.equal(m.height, 12);
  assert.equal(m.grid.length, 12);
  assert.equal(m.grid[0].length, 16);
  assert.ok(m.spawn && m.npcs.length > 0);
});

test('瓦片目录含全部实测地面瓦片', () => {
  const ids = TILE_CATALOG.map(t => t.id);
  for (const id of [362, 399, 401, 407, 447, 491, 492, 516, 517]) {
    assert.ok(ids.includes(id), `缺瓦片 ${id}`);
  }
  assert.ok(PROP_CATALOG.some(p => p.kind === 'building'));   // APK 实抽 sprite
  assert.ok(PROP_CATALOG.some(p => p.files.length > 1));      // 宝石多帧
});

test('tileSet 展开 cols/rows 给协议层', () => {
  const w = new WorldStore(tmp());
  const m = w.getMap(1);
  const set = w.tileSet(m);
  assert.equal(set.length, m.tiles.length);
  assert.ok(set.every(t => t.cols >= 1 && t.rows >= 1));
});

test('移动更新服务端权威坐标并持久化', () => {
  const dir = tmp();
  const w = new WorldStore(dir);
  w.move(1, 240, 168, 1);
  assert.deepEqual(w.getMap(1).spawn, { x: 240, y: 168, dir: 1 });
  const w2 = new WorldStore(dir);   // 重新加载
  assert.equal(w2.getMap(1).spawn.x, 240);
});

test('首次构造即落盘 world.json（后端可编辑入口）', () => {
  const dir = tmp();
  new WorldStore(dir);
  assert.ok(fs.existsSync(path.join(dir, 'world.json')));
});

test('默认地图 ap 装饰对象合法（id 在目录内、格坐标不越界）', () => {
  const w = new WorldStore(tmp());
  const m = w.getMap(1);
  assert.ok(m.props.length > 0);
  const ids = new Set(PROP_CATALOG.map(p => p.id));
  for (const p of m.props) {
    assert.ok(ids.has(p.id), `未知装饰资源 ${p.id}`);
    assert.ok(p.gx >= 0 && p.gx < m.width && p.gy >= 0 && p.gy < m.height,
              '越界会被 co.a(ap) @ co.java:418 丢弃');
    assert.ok(p.frame >= 1 && p.frame <= 10, '帧号须落在 ai.k 的 1..10');
  }
});

test('propResources 读出多帧 PNG 供 ai.k 下发', () => {
  const w = new WorldStore(tmp());
  const res = w.propResources(w.getMap(1));
  assert.ok(res.length > 0);
  for (const r of res) {
    assert.ok(r.frames.length > 0);
    for (const f of r.frames) {
      assert.ok(f.j >= 1 && f.j <= 10);
      assert.equal(f.png.subarray(0, 4).toString('hex'), '89504e47', '必须是 PNG');
    }
  }
});


test('默认状态含两张地图，getMap 按 id 分流', () => {
  const w = new WorldStore(tmp());
  assert.equal(w.state.maps.length, 2);
  const m1 = w.getMap(1), m2 = w.getMap(2);
  assert.equal(m1.id, 1);
  assert.equal(m2.id, 2);
  assert.notEqual(m1.name, m2.name);
  assert.ok(m2.grid.length === 12 && m2.grid[0].length === 16);
});

test('战斗后怪物消失：NPC b=0 常驻，怪物 b=3 由 ba.e() 隐藏', () => {
  const w = new WorldStore(tmp());
  for (const map of w.state.maps) {
    for (const b of map.bas || []) {
      if (Number(b.kind) === 0) assert.equal(Number(b.b), 0, `${map.name}/${b.name} 是 NPC，b 必须为 0`);
      if (Number(b.kind) === 1) assert.equal(Number(b.b), 3, `${map.name}/${b.name} 是怪物，b 必须为 3`);
    }
  }
  // 原版逻辑：ba.f()/ai.ag() 只对 b==3 的目标调用 e()（隐藏 1000 帧后重生）。
  const mobs = w.getMap(1).mobs;
  assert.ok(mobs.length > 0, '默认地图应有怪物');
  assert.equal(mobToBaObject(mobs[0], 1).b, 3, '怪物 ba 必须 b=3');
});

test('第二张地图有独立 NPC 与装饰', () => {
  const w = new WorldStore(tmp());
  const m2 = w.getMap(2);
  assert.ok(m2.npcs.some(n => n.name === '守林人'));
  assert.ok(m2.bas.some(b => b.name === '守林人'));
  assert.ok(m2.mobs.some(m => m.groupId === 3));
  assert.ok(m2.props.length > 0);
  assert.ok(w.propResources(m2).length > 0);
});

test('V2 内容模型：全局实体 + 地图引用展开为运行时地图', () => {
  const dir = tmp();
  const v2 = {
    version: 2,
    catalogs: {
      tiles: [{ id: 399, cols: 7, rows: 2, kind: 'grass' }],
      props: [{ id: 9004, w: 104, h: 80, kind: 'gate', desc: '门', files: ['real_gate_1.png'] }],
      npcs: [{ id: 8002, name: '长者', sprite: 212, kind: 0, dialogue: { g: '你好' } }],
      objects: [],
      monsters: [{ id: 5001, name: '狼', bz: 401, level: 2, hp: 30, shorts: [] }],
      monsterGroups: [{ id: 1, members: [{ id: 5001 }] }],
      items: [{ id: 101, name: '药' }],
      equipment: [],
      skills: [],
      shops: [{ id: 1, name: '店', mapId: 1, items: [{ itemId: 101, price: 5, count: 2 }] }],
      portals: [{ id: 1, name: '门', gatePropId: 9004, animation: 'pulse' }],
    },
    maps: [{
      id: 1, name: '测试', width: 6, height: 6,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 6 }, () => Array(6).fill(0)),
      entry: { x: 48, y: 48, dir: 0 }, world: { x: 1, y: 2, levelMin: 1, levelMax: 5 },
      placements: {
        npcs: [{ npcId: 8002, x: 24, y: 24 }],
        objects: [{ kind: 'npc', refId: 8002, x: 3, y: 3 }],
        mobs: [{ instanceId: 1, groupId: 1, x: 4, y: 4, range: 1, model: 401 }],
        props: [],
        portals: [{ portalId: 1, x: 2, y: 2, targetMapId: 2, targetX: 96, targetY: 96 }],
      },
    }, {
      id: 2, name: '第二图', width: 6, height: 6,
      tiles: [{ id: 399, cols: 7, rows: 2 }],
      grid: Array.from({ length: 6 }, () => Array(6).fill(0)),
      entry: { x: 96, y: 96, dir: 0 }, world: { x: 2, y: 2, levelMin: 1, levelMax: 5 },
      placements: { npcs: [], objects: [], mobs: [], props: [], portals: [] },
    }],
    playerDefaults: { inventory: [{ id: 101, name: '药', slot: 0, n: 1 }] },
  };
  fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(v2, null, 2));
  const w = new WorldStore(dir);
  const m = w.getMap(1);
  assert.equal(m.npcs[0].name, '长者');
  assert.equal(m.bas[0].b, 0, 'NPC ba 必须是 b=0');
  assert.equal(m.mobs[0].sprite, 401);
  assert.equal(m.shopItems[0].v1, 5, '商店价格来自 ShopRef');
  assert.equal(m.inventory[0].id, 101, '玩家初始背包来自 playerDefaults');
  assert.equal(m.portals[0].targetMapId, 2);
  assert.ok(m.props.some(p => p.id === 9004 && p.gx === 2 && p.gy === 2), '传送门自动补 gate');
  assert.equal(w.portalAt(1, 48, 48).targetMapId, 2);
  assert.equal(w.portalAt(1, 24, 24), null);
});
