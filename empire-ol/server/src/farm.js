// 农场（最小闭环）：状态 + r105 三模式 + xfarm* 命令。
//
// 客户端证据：
//   · 农场菜单 av.M（bi.java:13074）：「进入农场」933、「生产总览」931、
//     「建设管理」932、「创建农场」934、「拆除农场」935。
//   · 创建：窗口 150 选类型 → `xfarmcreate <1..5>`（bi.java:11948）。
//   · 进入：`ce type4 e=10 f=10 m=0x20000000|pid`（bi.java:19201-19209）。
//   · 生产：`xfarmproduce <slot> <workers> <item1> <item2>`（bi.java:8893）。
//   · 收获：`xfarmharvest <slot>`（bi.java:8895）。
//   · r105 请求：`ai.b(type, tid, pos)` → type 1 生产总览 / 2 建设管理 / 3 建筑详情。
//   · 建筑详情 status=3 的 (a,b,c,g,h,i,j...) 布局见 protocol.shopFarmResponse。
import * as items from './items.js';

export const FARM_BIT = 0x20000000;

// 建筑类型（cs.c / cs.a(int)）：1 池塘、2 矿场、3 森林、4 田地。
export const KIND = {
  1: { name: '池塘', product: { defId: 20002, name: '凝神丹' }, seconds: 30 },
  2: { name: '矿场', product: { defId: 20006, name: '矿洞水晶' }, seconds: 90 },
  3: { name: '森林', product: { defId: 20005, name: '沼泽精华' }, seconds: 60 },
  4: { name: '田地', product: { defId: 20001, name: '金创药' }, seconds: 45 },
};

// 农场类型（窗口 150 的 5 个选项，1..5）。
export const FARM_TYPES = {
  1: { name: '综合农场', kinds: [1, 2, 3, 4] },
  2: { name: '矿场', kinds: [2, 2, 2, 2] },
  3: { name: '农田', kinds: [4, 4, 4, 4] },
  4: { name: '林场', kinds: [3, 3, 3, 3] },
  5: { name: '渔场', kinds: [1, 1, 1, 1] },
};

export function farmMapId(pid) {
  return (FARM_BIT | (Number(pid) || 0)) >>> 0;
}

export function farmOwnerOfMap(mapId) {
  const n = Number(mapId) || 0;
  return (n & FARM_BIT) ? (n & 0x1FFFFFFF) : 0;
}

export function farmOf(player = {}) {
  return player && player.farm && Array.isArray(player.farm.buildings) ? player.farm : null;
}

function now() { return Date.now(); }

export function remainingSeconds(b, t = now()) {
  if (!b || b.state !== 'growing') return 0;
  return Math.max(0, Math.ceil((Number(b.endAt) - t) / 1000));
}

export function create(player, type = 1) {
  if (!player) return { ok: false, reason: 'no_player' };
  const def = FARM_TYPES[Number(type)] || FARM_TYPES[1];
  if (farmOf(player)) return { ok: false, reason: 'already_exists' };
  player.farm = {
    type: Number(type) || 1,
    name: `${player.name || '玩家'}的${def.name}`,
    points: 0,
    createdAt: now(),
    buildings: def.kinds.map((kind, slot) => ({
      slot, kind, level: 1, state: 'idle', endAt: 0, workers: 1,
      product: { ...KIND[kind].product, count: 1 },
    })),
  };
  return { ok: true, farm: player.farm, message: `创建${def.name}成功` };
}

export function remove(player) {
  if (!farmOf(player)) return { ok: false, reason: 'no_farm' };
  delete player.farm;
  return { ok: true, message: '农场已拆除' };
}

export function buildingAt(farm, slot) {
  if (!farm) return null;
  return farm.buildings.find(b => Number(b.slot) === Number(slot)) || null;
}

export function produce(player, slot, { workers = 1 } = {}) {
  const farm = farmOf(player);
  if (!farm) return { ok: false, reason: 'no_farm' };
  const b = buildingAt(farm, slot);
  if (!b) return { ok: false, reason: 'no_building' };
  if (b.state === 'growing' && remainingSeconds(b) > 0) {
    return { ok: false, reason: 'busy', remaining: remainingSeconds(b) };
  }
  const kind = KIND[b.kind] || KIND[4];
  b.state = 'growing';
  b.workers = Math.max(1, Number(workers) || 1);
  b.endAt = now() + Number(kind.seconds) * 1000;
  b.product = { ...kind.product, count: 1 };
  farm.points = Number(farm.points) || 0;
  return {
    ok: true, message: `开始生产：${kind.product.name}`,
    slot: b.slot, seconds: kind.seconds, endAt: b.endAt,
  };
}

export function harvest(player, slot) {
  const farm = farmOf(player);
  if (!farm) return { ok: false, reason: 'no_farm' };
  const b = buildingAt(farm, slot);
  if (!b) return { ok: false, reason: 'no_building' };
  if (b.state !== 'growing') return { ok: false, reason: 'idle' };
  if (remainingSeconds(b) > 0) {
    return { ok: false, reason: 'not_ready', remaining: remainingSeconds(b) };
  }
  const product = b.product || { ...KIND[b.kind].product, count: 1 };
  const count = Math.max(1, Number(product.count) || 1);
  const row = items.addItem(player, product.defId, count);
  if (row && typeof items.syncPlayerRows === 'function') items.syncPlayerRows(player);
  b.state = 'idle';
  b.endAt = 0;
  farm.points = (Number(farm.points) || 0) + 1;
  return {
    ok: true, message: `收获：${product.name} x${count}`,
    defId: product.defId, name: product.name, count, points: farm.points,
  };
}

// ── r105 三种模式 ────────────────────────────────────────────────────

// status=2 建设管理列表（cs.a(dis) 布局，见 protocol.csRecord）。
export function listRows(farm) {
  if (!farm) return [];
  return farm.buildings.map(b => {
    const kind = KIND[b.kind] || KIND[4];
    const sec = remainingSeconds(b);
    return {
      a: b.slot, c: b.kind, b: b.level, p: sec, s: 0,
      t: 0, u: 0, v: 0, w: '', x: 0, y: '',
      B: 0, z: 0, A: 0,
      // 额外字段供 status=3 使用（csRecord 会忽略多余键）
      kind, kindName: kind.name, state: b.state,
    };
  });
}

// status=1 生产总览（t 对象）。
export function timerRows(farm) {
  if (!farm) return [];
  const rows = farm.buildings.map(b => ({
    a: b.slot, c: b.kind,
    g: b.state === 'growing' ? 1 : 0,
    seconds: remainingSeconds(b),
  }));
  rows.push({
    label: farm.name || '农场',
    b: 0,
    totalSeconds: 0,
  });
  return rows;
}

// status=3 建筑详情（ai.p case 3 布局）。
export function detailRow(farm, slot) {
  if (!farm) return null;
  const b = buildingAt(farm, slot);
  if (!b) return null;
  const kind = KIND[b.kind] || KIND[4];
  const growing = b.state === 'growing';
  return {
    c: b.kind, b: b.level, a: b.slot,
    g: growing ? 1 : 0,
    h: Math.max(1, Number(b.workers) || 1),
    i: 0, j: 0,
    k: '', l: '',
    o: farm.points || 0,
    seconds: remainingSeconds(b),
    f: kind.seconds,
    d: 0,
    biE: 0, biHSeconds: 0,
  };
}

// r13 bit25（0x2000000）农场信息段：ai.g(dis) @ ai.java:3046。
//   u8 count>0 / i32 owner / UTF name / i16 points / u8 aY / u8 aZ / u8 ba /
//   u8 nBuildings / 每栋 u8 kind,u8 level,u8 x,u8 slot,u8 layer,u8 flag
export function segment(farm, ownerPid) {
  if (!farm) {
    return Buffer.from([0]);
  }
  const parts = [];
  const u8 = (v) => Buffer.from([v & 0xff]);
  const i16 = (v) => { const b = Buffer.alloc(2); b.writeInt16BE(v | 0, 0); return b; };
  const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32BE(v | 0, 0); return b; };
  const utf = (s) => {
    const body = Buffer.from(String(s ?? ''), 'utf8');
    const b = Buffer.alloc(2 + body.length);
    b.writeUInt16BE(body.length, 0);
    body.copy(b, 2);
    return b;
  };
  const name = farm.name || '农场';
  parts.push(u8(4));            // aV：农场类型/等级（>0 才会解析）
  parts.push(i32(Number(ownerPid) || 0));
  parts.push(utf(name));
  parts.push(i16(Number(farm.points) || 0));
  parts.push(u8(1));            // aY
  parts.push(u8(0));            // aZ：守卫成功率扣减
  parts.push(u8(0));            // ba：守卫等级
  parts.push(u8(farm.buildings.length));
  // 农场地图是客户端自带的场景，r 对象/层在这里是实测值（ap.e / ap.f）：
  //   layer 1: ap.e=13, layer 2: ap.e=14, layer 8: ap.e=9, layer 9: ap.e=7
  // 客户端 `co.a(n2, by5)` 按「层 + ap.e」把建筑挂上去；用 9000+ 的自造 id
  // 会找不到 r 对象 → 农场上看不到建筑。
  const SLOT_OBJ = [
    { n2: 13, layer: 1 },
    { n2: 14, layer: 2 },
    { n2: 9, layer: 8 },
    { n2: 7, layer: 9 },
  ];
  for (const b of farm.buildings) {
    const obj = SLOT_OBJ[Number(b.slot) % SLOT_OBJ.length];
    parts.push(u8(b.kind));       // by2 → ap.a：建筑类型
    parts.push(u8(b.level));      // by3 → ap.c：等级
    parts.push(u8(b.slot));       // n3  → ap.i：slot（r105 type3 的 pos）
    parts.push(u8(obj.n2));       // n2  → ap.e：场景 r 对象 id
    parts.push(u8(obj.layer));    // by5 → ap.f：场景层
    parts.push(u8(b.state === 'growing' ? 1 : 0)); // by6
  }
  return Buffer.concat(parts);
}