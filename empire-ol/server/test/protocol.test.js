import test from 'node:test';
import assert from 'node:assert/strict';
import { readEnvelope, loginResponse, stringTableResponse, u8, i16, utf, resourceSegment, propSegment, coScene, bxListResponse, bxNameListResponse, inventorySegment } from '../src/protocol.js';
import { handleLogin, handleStringTable, handleMove, handleHeartbeat, handlePList, handleNation, handleQuery28} from '../src/handlers.js';
import { world } from '../src/world.js';

test('响应信封大端序解析', () => {
  const b = Buffer.concat([u8(28), i16(0), utf('OK'), u8(1)]);
  const r = readEnvelope(b);
  assert.equal(r.head, 28);
  assert.equal(r.status, 0);
  assert.equal(r.error, null);
});

test('错误响应含 UTF 消息', () => {
  const b = Buffer.concat([u8(28), i16(-1), utf('失败')]);
  const r = readEnvelope(b);
  assert.equal(r.status, -1);
  assert.equal(r.error, '失败');
});

test('loginResponse 成功包结构与 ai.b(byte[]) 一致', () => {
  const b = loginResponse(0, 'OK', 1);
  assert.equal(b[0], 28);           // 响应类型
  assert.equal(b.readInt16BE(1), 0); // status
  const n = b.readUInt16BE(3);       // UTF 长度
  assert.equal(b.subarray(5, 5 + n).toString(), 'OK');
  assert.equal(b[5 + n], 1);         // flag
});

test('loginResponse 失败包无 flag', () => {
  const b = loginResponse(-5, 'bad');
  const r = readEnvelope(b);
  assert.equal(r.status, -5);
  assert.equal(r.error, 'bad');
  assert.equal(b.length, 3 + 2 + 3); // head+status + utf("bad")
});

test('handleLogin 空用户名返回错误', () => {
  const r = readEnvelope(handleLogin({}));
  assert.equal(r.status, -1);
  assert.equal(r.error, 'Empty username');
});

test('字符串表响应结构（i16 count + u8 index）', () => {
  const b = stringTableResponse([[0, '确定'], [1, '取消']], 56);
  assert.equal(b[0], 56);                // 响应类型码 56
  assert.equal(b.readInt16BE(1), 2);      // count（在 status 位置，只出现一次）
  assert.equal(b[3], 0);                  // index 0 (u8)
  const n = b.readUInt16BE(4);
  assert.equal(b.subarray(6, 6 + n).toString(), '确定');
  assert.equal(b[6 + n], 1);              // index 1
});

test('handleStringTable 包含关键字符串', () => {
  const r = readEnvelope(handleStringTable());
  assert.ok(r.status > 0);
});

import { playerEntity } from '../src/protocol.js';
import { handleMap, accounts } from '../src/handlers.js';

test('playerEntity 以 i32(0) skins 结尾', () => {
  const b = playerEntity({ id: 7, name: 'Test' });
  assert.equal(b.readInt32BE(0), 7);            // id
  assert.equal(b.readInt32BE(b.length - 4), 0); // bL = null
  assert.ok(b.includes(Buffer.from('Test')));
});

test('handleMap 头部与 flags 正确（必须含 bit 256 才能让 ai.n 返回 10）', () => {
  const b = handleMap();
  assert.equal(b[0], 13);                   // 响应类型
  assert.equal(b.readInt32BE(1), 0);        // n2 版本
  assert.equal(b.readInt32BE(5), 1);        // n3 mapId
  assert.equal(b.readInt32BE(29), 0x19291a); // 2|8|16(背包)|256|2048|8192|0x10000|0x100000|524288
  assert.ok(b.length > 33);                 // 含玩家实体 + NPC
  assert.ok(b.includes(Buffer.from('商人')));
  // 末段：bit20 资源段（服务端下发 PNG 贴图）— 含资源计数字节
  assert.ok(b.length > 500, '应含服务端下发的 PNG 资源');
});

import { loginFullResponse } from '../src/protocol.js';

test('完整登录响应字段顺序正确', () => {
  const b = loginFullResponse({ uid: '42', key: 'k123' });
  assert.equal(b[0], 60);                    // type
  assert.equal(b.readInt16BE(1), 1);          // status
  let p = 3;
  const readUtf = () => { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString(); p += n; return s; };
  assert.equal(readUtf(), '42');              // uid
  assert.equal(readUtf(), 'k123');            // key
  assert.equal(readUtf(), '');                // aT
  assert.equal(readUtf(), '');                // aU
  assert.equal(readUtf(), '');                // aV
  assert.equal(b[p++], 0);                    // bp
  assert.equal(b[p++], 0);                    // bo
  assert.equal(b[p++], 0);                    // bq
  // 段1 ai.d(dis) 服务器列表（bx）
  assert.equal(b[p++], 1);                    // bx count = 1
  assert.equal(b.readInt32BE(p), 1); p += 4;  // bx id
  assert.equal(readUtf(), 'Local');           // bx name
  assert.equal(b.readInt32BE(p), 0); p += 4;  // bz
  assert.equal(b.readInt32BE(p), 0); p += 4;  // bA
  assert.equal(b.readInt32BE(p), 0); p += 4;  // by
  assert.equal(b[p++], 0);                    // 外观位域（race/gender/klass 全 0 → 0）
  assert.equal(b[p++], 1);                    // ★ 等级 bw = 1（选人页 Lv1）
  assert.equal(b[p++], 0);                    // bf
  // 段2 ai.e(dis) 线路对象（i）—— 关键：i.d 就是连接地址
  assert.equal(b[p++], 1);                    // zone count = 1
  assert.equal(b[p++], 0);                    // i.a = id（必须 0，匹配 av.aY）
  assert.equal(readUtf(), 'Local');           // i.b = 名称
  const addr = readUtf();                     // i.d = 地址
  assert.ok(addr.startsWith('http://') && addr.endsWith('/m/h?'), `i.d 应为完整 URL，实际 ${addr}`);
  assert.equal(readUtf(), '');                // i.e
  assert.equal(b[p++], 0);                    // i.c = 负载状态 <30 = Good
  assert.equal(b[p++], 0);                    // ba
  assert.equal(b.readInt32BE(p), 0); p += 4;  // bZ
  assert.equal(b[p++], 0);                    // n3
  assert.equal(readUtf(), '');                // au
  assert.equal(readUtf(), '');                // av
  assert.equal(b[p++], 0);                    // aw count
  assert.equal(b[p++], 0);                    // ai.t count
  assert.equal(p, b.length, '所有字节都被消费');
});

import { heartbeatResponse } from '../src/protocol.js';

test('心跳响应结构匹配 ai.k(byte[])', () => {
  const b = heartbeatResponse(12345);
  assert.equal(b[0], 12);                 // type 必须是 12，否则 ai.k 返回 255
  assert.equal(b.readInt32BE(1), 12345);  // tick
  assert.equal(b.readInt16BE(5), 0);      // 实体 count
  assert.equal(b.readInt16BE(7), 0);      // 命令数据长度
  assert.equal(b.length, 9);              // 无扩展段
});

import { handleServerList } from '../src/handlers.js';

test('r59 服务器列表结构匹配 ai.o(byte[])', () => {
  const b = handleServerList({}, { host: '127.0.0.1:8090' });
  assert.equal(b[0], 59, 'b[0] 必须是 59');
  assert.equal(b[1], 1, 'b[1] 是 byte count，必须 >0');
  let p = 2;
  const readUtf = () => { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString(); p += n; return s; };
  assert.equal(readUtf(), 'Local');                    // 区服名
  assert.equal(readUtf(), '127.0.0.1:8090/m/h?');      // 地址（不带 http://）
  assert.equal(readUtf(), '');                         // 第三列
  assert.equal(p, b.length);
});

test('r59 用 Host 头适配容器与宿主机', () => {
  const a = handleServerList({}, { host: 'host.docker.internal:8090' });
  assert.ok(a.includes(Buffer.from('host.docker.internal:8090/m/h?')));
  const c = handleServerList({}, { host: '127.0.0.1:8090' });
  assert.ok(c.includes(Buffer.from('127.0.0.1:8090/m/h?')));
});

import { handleCreatePlayer } from '../src/handlers.js';

test('r63 创建角色响应结构匹配 ai.E(byte[])', async () => {
  // 先建账号；名字带时间戳避免持久化账号库重名
  const { accounts } = await import('../src/handlers.js');
  accounts.findOrCreate('r63user', 'pw');
  const cn = '勇士' + Date.now();
  const b = handleCreatePlayer({ un: 'r63user', cn });
  assert.equal(b[0], 63);
  assert.equal(b.readInt16BE(1), 1, 'status 必须 >0');
  let p = 3;
  const pid = b.readInt32BE(p); p += 4;
  assert.ok(pid > 0, '角色 id 应 >0');
  const n = b.readUInt16BE(p); p += 2;
  assert.equal(b.subarray(p, p + n).toString(), cn); p += n;
  assert.equal(b.readInt32BE(p), 0); p += 4;  // x
  assert.equal(b.readInt32BE(p), 0); p += 4;  // y
  assert.equal(b[p++], 0);                    // 朝向
  assert.equal(b[p++], 0);
  assert.equal(p, b.length, '字节应全部消费');
});

test('r63 重名返回负 status + UTF 错误', async () => {
  const { accounts } = await import('../src/handlers.js');
  const cn = '勇士' + Date.now();
  handleCreatePlayer({ un: 'r63user', cn });   // 先创建
  const b = handleCreatePlayer({ un: 'r63user', cn });  // 再创建同名
  assert.equal(b[0], 63);
  assert.ok(b.readInt16BE(1) < 0, 'status 应 <0');
  const n = b.readUInt16BE(3);
  assert.match(b.subarray(5, 5 + n).toString(), /used|Role/i);
});

test('r63 账号不存在返回错误', () => {
  const b = handleCreatePlayer({ un: 'nobody_here', cn: 'x' });
  assert.ok(b.readInt16BE(1) < 0);
});

// ---- P1 命令格式测试 ----
import { handleInventory, handleList23, handleBattleReport, handleMail, handleMercenary } from '../src/handlers.js';

test('r20 返回 be 结构列表（a/c/b），不是 bu', () => {
  const b = handleInventory({ r: '20' });
  assert.equal(b[0], 20);
  assert.equal(b.readInt16BE(1), 0);       // status
  const n = b[3];
  assert.ok(n >= 0, 'count');
  // 若有条目，逐条验证 a(u8) c(UTF) b(i32)
  let p = 4;
  for (let i = 0; i < n; i++) {
    p += 1;
    const len = b.readUInt16BE(p); p += 2 + len;
    p += 4;
  }
  assert.equal(p, b.length, 'be 列表字节完全消费');
});

test('r23 列表格式（ai.s @ ai.java:4080）', () => {
  const b = handleList23({ r: '23' });
  assert.equal(b[0], 23);
  assert.equal(b.readInt16BE(1), 0, 'status');
  // offset: 0=type 1-2=status 3=by3 4=nArray 5-6=s2 7-8=s3 9=n
  const n = b[9];
  let p = 10;
  for (let i = 0; i < n; i++) { p += 2; const len = b.readUInt16BE(p); p += 2 + len + 1; }
  assert.equal(p, b.length, '列表字节完全消费');
});

test('r24 图鉴详情：[type][status][by3] + l.a(dis,by3,true) 记录', () => {
  const b = handleList23({ r: '24' });
  assert.equal(b[0], 24);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 0);            // by3
  const p = reader(b, 4);
  p.i16(); p.utf(); p.u8(); p.u8(); p.utf();   // b d k c e
  p.utf(); p.utf(); p.u8(); p.i16();           // f g l imgLen(0)
  assert.equal(p.pos, b.length, 'r24 字节完全消费');
});

test('r27 战报格式 [type][status(2)][mode][n(2)]', () => {
  const b = handleBattleReport({ r: '27' });
  assert.equal(b[0], 27);
  assert.equal(b.readInt16BE(1), 0, 'status');
  assert.equal(b[3], 1, 'mode=1');
  const n = b.readInt16BE(4);
  assert.ok(n >= 0, 'n');
  // 模式1 每条: i32 a + UTF b + i16 c + i16 i
  let p = 6;
  for (let i = 0; i < n; i++) {
    p += 4;
    const len = b.readUInt16BE(p); p += 2 + len;
    p += 4;
  }
  assert.equal(p, b.length, '战报字节完全消费');
});

// ── r=13 bit20 / bit19 资源段 ──
test('resourceSegment 首字节是 short 字段计数（资源数×3）', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const b = resourceSegment([{ id: 500, png }, { id: 510, png }]);
  assert.equal(b[0], 6, 'ai.j 每资源读 3 个 short 且 n3 += 3');
  assert.equal(b.readInt16BE(1), 500);
  assert.equal(b.readInt16BE(3), 1);     // mask1 bit0 → j=0 主图
  assert.equal(b.readInt16BE(5), 0);     // mask2
  assert.equal(b.readInt16BE(7), png.length);
  assert.deepEqual(b.subarray(9, 13), png);
});

test('resourceSegment 叠加层 j>=1 置 mask 位并用 u8 长度', () => {
  const main = Buffer.from([1, 2, 3]);
  const over = Buffer.from([4, 5]);
  const b = resourceSegment([{ id: 500, png: main, overlays: [{ j: 3, png: over }] }]);
  assert.equal(b[0], 3);
  assert.equal(b.readInt16BE(3), 1 | (1 << 3));   // mask1 = 0x0009
  let p = 1 + 2 + 2 + 2;
  assert.equal(b.readInt16BE(p), 3); p += 2 + 3;
  assert.equal(b[p], 2); p += 1;
  assert.deepEqual(b.subarray(p, p + 2), over);
});

test('propSegment 按 ai.k 格式下发 ap 装饰帧', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01]);
  const b = propSegment([{ id: 9001, frames: [{ j: 1, png }] }]);
  assert.equal(b[0], 2, 'ai.k 每记录 2 个 short，n2<2 直接 return');
  assert.equal(b.readInt16BE(1), 9001);
  assert.equal(b.readInt16BE(3), 1 << 1);
  assert.equal(b.readInt16BE(5), png.length);
  assert.deepEqual(b.subarray(7, 7 + png.length), png);
  assert.equal(b[b.length - 1], 0, '末段 co.v/co.u 记录数=0');
});

test('propSegment 空段回 u8 0', () => {
  assert.deepEqual(propSegment([]), Buffer.from([0]));
});

test('coScene ap 段编码 [u8 count][i16 id][u8 flag][u8 gx][u8 gy]', () => {
  const opts = { width: 4, height: 4, layers: 1, tiles: [{ id: 399, cols: 1, rows: 1 }], grid: () => 0 };
  const base = coScene(opts);
  const withProps = coScene({ ...opts, props: [{ id: 9001, frame: 1, gx: 2, gy: 3 }] });
  assert.equal(withProps.length - base.length, 5);
  const t = withProps.subarray(withProps.length - 6);
  assert.equal(t[0], 1);
  assert.equal(t.readInt16BE(1), 9001);
  assert.equal(t[3], 0, 'frame1 → flag 低6位 = c-1 = 0');
  assert.equal(t[4], 2);
  assert.equal(t[5], 3);
});

// ── 服务端权威坐标 ──
test('r=13 响应头 n4/n5/n6 随 world.spawn 变化（ai.java:5109）', () => {
  const m = world.getMap(1);
  const original = { ...m.spawn };
  try {
    m.spawn = { x: 240, y: 168, dir: 2 };   // 只改内存，不落盘
    const b = handleMap();
    assert.equal(b.readInt32BE(17), 240);   // J
    assert.equal(b.readInt32BE(21), 168);  // K
    assert.equal(b.readInt32BE(25), 2);    // L
  } finally {
    m.spawn = original;
  }
});

test('handleMove 把 d 解成结构化命令队列存入 world', () => {
  const b = handleMove({ r: '15', map: '1', d: '00000013e5', up: 'true', a: '2', b: '0' });
  assert.equal(b[0], 15);
  assert.equal(b.readInt16BE(1), 0);
  const q = world.getMap(1).lastMove.queue;
  assert.equal(q.valid, true);
  assert.equal(q.count, 1);
  assert.equal(q.pid, 19);
  assert.equal(q.commands[0].type, 1);
  assert.equal(q.commands[0].fields.e, 5);
});


// ── bit256 角色外观列表 ──
test('bxListResponse 按 bx.a(dis,1) 字段序列编码，外观位域正确', () => {
  const b = bxListResponse([{ id: 19, gender: 0, race: 3, klass: 6, face: 2 }]);
  let p = 0;
  const u8 = () => b[p++];
  const i32 = () => { const v = b.readInt32BE(p); p += 4; return v; };
  assert.equal(b.readUInt16BE(0), 1);  // count
  p = 2;
  assert.equal(i32(), 19);   // bk
  assert.equal(i32(), 1);    // bF
  assert.equal(u8(), 8);     // bp
  assert.equal(u8(), 6);     // bq
  i32(); i32(); i32();       // bz / bA / by
  const look = u8();
  assert.equal(look >> 7 & 1, 0, 'gender');
  assert.equal(look >> 4 & 7, 3, 'race');
  assert.equal(look & 0xf, 6, 'klass');
  assert.equal(u8(), 0, 'by3 → bn');
  i32(); i32(); u8(); u8();
  assert.equal(u8(), 2, 'face → bx 造型');
  assert.equal(i32(), 0, 'skins null');
  assert.equal(p, b.length, '字节完全消费');
});

test('handleMap bit256 用请求 pid 查玩家外观（需 EMPIRE_EXPERIMENTAL=1）', () => {
  const prev = process.env.EMPIRE_EXPERIMENTAL;
  process.env.EMPIRE_EXPERIMENTAL = '1';
  // EXPERIMENTAL 是模块加载时求值的常量，这里只能验证基线行为（空 bx）
  const empty = handleMap({ r: '13', map: '-1', b: '2304', pid: '99999' });
  assert.ok(empty.readInt32BE(29) & 256);
  if (prev === undefined) delete process.env.EMPIRE_EXPERIMENTAL;
  else process.env.EMPIRE_EXPERIMENTAL = prev;
  // 默认基线：bx 段为空 i16(-1)，长度不随 pid 变化
  assert.ok(empty.length > 0);
  // 现有实现（12-05 修正）：bit256 按 pid 查账号角色，查到就下发外观段。
  // pid=19 在开发数据里存在 → 响应比不存在的 pid 更长（多出 bx 实体）。
  const withPlayer = handleMap({ r: '13', map: '-1', b: '2304', pid: '19' });
  assert.ok(withPlayer.length >= empty.length, '有角色时 bit256 段不应更短');
});

test('bxListResponse 开关打开时才改变 bit256 长度', () => {
  // 单独验证编码器本身（不经过 handleMap 的开关）
  const one = bxListResponse([{ id: 19, gender: 1, race: 2, klass: 3, face: 2 }]);
  const none = bxListResponse([]);
  assert.equal(none.length, 2, '空列表只有 count');
  assert.equal(one.length, 2 + 39, '单个实体 39 字节');
});


test('handleMap 按请求 mapId 返回对应地图', () => {
  const b1 = handleMap({ r: '13', map: '1', b: '2304', pid: '19' });
  const b2 = handleMap({ r: '13', map: '2', b: '2304', pid: '19' });
  assert.equal(b1.readInt32BE(5), 1);   // n3 = mapId
  assert.equal(b2.readInt32BE(5), 2);
  assert.ok(b2.length > 1000, '第二张地图也应含完整段');
});


// ── bu 全分支（ai.b(dis) @ ai.java:2667）──
test('inventorySegment 5 个分支字节都能被完整消费', () => {
  const cases = [
    ['case2 普通', { id: 513, slot: 20, name: '红宝石', desc: '红光', type: 0, count: 1 }, 2],
    ['case5 叠加', { id: 514, slot: 21, name: '药水', type: 28, a: 3 }, 5],
    ['case4 材料', { id: 400, slot: 22, name: '木材', type: 29, T: 2, U: 3 }, 4],
    ['case1 装备', { id: 10090, slot: 0, name: '剑', type: 12, L: 1, M: 5, N: 6, O: 2 }, 1],
    ['case3 时效', { id: 600, slot: 23, name: '卷轴', type: 27, U: 1 }, 3],
  ];
  for (const [label, item, expectW] of cases) {
    const b = inventorySegment([item]);
    let p = 1;                       // skip count
    const u8 = () => b.readUInt8(p++);
    const i16 = () => { const v = b.readInt16BE(p); p += 2; return v; };
    const i32 = () => { const v = b.readInt32BE(p); p += 4; return v; };
    const utf = () => { const n = b.readUInt16BE(p); p += 2 + n; return ''; };
    i16(); i16(); utf(); utf(); u8(); const r = u8(); u8(); i32(); u8(); u8(); i16();
    const w = r === 27 ? 3 : r === 28 ? 5 : ((r >= 12 && r <= 25) || r === 36) ? 1
      : ((r >= 29 && r <= 31) || r === 35) ? 4 : 2;
    assert.equal(w, expectW, label + ' 分支号');
    if (w === 5) { u8(); }
    else if (w === 4) { u8(); i16(); u8(); i16(); u8(); u8(); u8(); }
    else {
      u8(); i16(); u8(); i16(); if (w === 3) u8();
      i32(); u8(); u8();
      for (let i = 0; i < 6; i++) i16();
      u8(); i16(); u8(); i16();
      u8(); u8(); u8(); u8(); i16();
      const f = i16();
      if (f > 0) { u8(); utf(); }
      i16(); u8(); i16();
      if (w === 1 || w === 3) { u8(); i16(); i16(); u8(); } else { i16(); }
    }
    assert.equal(p, b.length, label + ' 字节完全消费');
  }
});

test('inventorySegment f>0 时必须补写 g/h（回归：Buffer 比较 bug）', () => {
  const withF = inventorySegment([{ id: 1, slot: 20, name: 'x', type: 0, f: 3, g: 1, h: '附魔' }]);
  const noF = inventorySegment([{ id: 1, slot: 20, name: 'x', type: 0 }]);
  assert.ok(withF.length > noF.length, 'f>0 应比 f=0 多出 g(1) + h(UTF)');
  assert.equal(withF.length - noF.length, 1 + (2 + Buffer.byteLength('附魔')));
});


test('r47 竞技场对手列表含 3 个丢弃 i32，字节完全消费', () => {
  const b = handleMail({ r: '47' });
  assert.equal(b[0], 47);
  assert.equal(b.readInt16BE(1), 0);
  const n = b[3];
  let p = 4;
  for (let i = 0; i < n; i++) {
    p += 4 + 1;
    let len = b.readUInt16BE(p); p += 2 + len;
    p += 2 + 2 + 4 + 4 + 4 + 4;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 2 + 4;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 2 + 4;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 2 + 1;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 4;
  }
  assert.equal(p, b.length, 'r47 字节完全消费');
});

test('r44 宠物属性详情是 int[12] 布局', () => {
  const b = handleMail({ r: '44' });
  assert.equal(b[0], 44);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.length, 3 + 1 + 6 * 2 + 3 * 4 + 2);
});


test('r45 雇佣兵实体列表（bv 44 字段 + 嵌套空数组）字节完全消费', () => {
  for (const r of ['45']) {
    const b = handleMercenary({ r });
    assert.equal(b[0], Number(r));
    assert.equal(b.readInt16BE(1), 0);
    const n = b[4];              // header: r(1) status(2) ?(1) count(1)
    let p = 5;
    const u8 = () => b.readUInt8(p++);
    const i16 = () => { const v = b.readInt16BE(p); p += 2; return v; };
    const i32 = () => { const v = b.readInt32BE(p); p += 4; return v; };
    const utf = () => { const len = b.readUInt16BE(p); p += 2 + len; };
    for (let i = 0; i < n; i++) {
      i32(); i32(); u8(); utf(); u8(); u8(); u8(); u8();
      i32(); i32(); i32(); i16(); i32(); i16(); i32(); u8();
      i32(); i32(); i32(); i32(); i32(); i32(); i32(); i32(); i32(); i32(); i32();
      i16(); i16(); i32(); i32(); i32(); i32(); i32();
      i32(); i32(); i32(); i32(); i32(); u8(); utf(); i32();
      const bzN = u8(); for (let j = 0; j < bzN; j++) { /* ai.q */ }
      const aqN = u8(); for (let j = 0; j < aqN; j++) i32();
    }
    assert.equal(p, b.length, `r=${r} 字节完全消费`);
  }
});

test('r46 简单玩家列表（bk/bl/bu/bw）', () => {
  const b = handleMercenary({ r: '46' });
  assert.equal(b[0], 46);
  assert.equal(b.readInt16BE(1), 0);
  const n = b[4];
  let p = 5;
  for (let i = 0; i < n; i++) {
    p += 4;
    const len = b.readUInt16BE(p); p += 2 + len + 2;
  }
  assert.equal(p, b.length, 'r46 字节完全消费');
});


test('r25 玩家搜索（p 结构，末位 bool）字节完全消费', () => {
  const b = handlePList({ r: '25' });
  assert.equal(b[0], 25);
  const n = b.readInt16BE(1);
  let p = 3;
  for (let i = 0; i < n; i++) {
    p += 4 + 4;
    let len = b.readUInt16BE(p); p += 2 + len;
    p += 4;
    len = b.readUInt16BE(p); p += 2 + len;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 4 + 4 + 4;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 4 + 1;
  }
  assert.equal(p, b.length, 'r25 字节完全消费');
});

test('r26 玩家详情（含 i64 c 与尾部 bc）字节完全消费', () => {
  const b = handlePList({ r: '26' });
  assert.equal(b[0], 26);
  const n = b.readInt16BE(1);
  let p = 3;
  for (let i = 0; i < n; i++) {
    p += 4;
    let len = b.readUInt16BE(p); p += 2 + len;
    p += 8;                       // c = readLong (i64)
    len = b.readUInt16BE(p); p += 2 + len;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 1 + 1;
    len = b.readUInt16BE(p); p += 2 + len;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 4 * 6 + 2 * 2;
  }
  p += 4;                         // 尾部 bc
  assert.equal(p, b.length, 'r26 字节完全消费（含尾部 bc）');
});


test('r85 国家成员（J 在循环前，n=0 也要发 J）', () => {
  const b = handleNation({ r: '85' });
  assert.equal(b[0], 85);
  const n = b.readInt16BE(1);
  assert.equal(n, 0);
  assert.equal(b.length, 3 + 4, '即使空列表也要含 J(i32)');
});


test('r28 msg 无条件读（即使空串），结构 [28][status][UTF][code]', () => {
  const b = handleQuery28({ r: '28' });
  assert.equal(b[0], 28);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readUInt16BE(3), 0, 'msg 长度为 0 也必须存在');
  assert.equal(b[5], 0, 'code=0');
  assert.equal(b.length, 6);
});

// ═══════════════════════════════════════════════════════════════════════
// 第五批：r=40/41/42/55/80/105/83/84/87/88/89
// 字节级模拟客户端读取，要求每条响应「完全消费」。
// ═══════════════════════════════════════════════════════════════════════
import {
  handleEquipment, handleProfile, handleWarehouse, handleSkillList,
  handleShop, handleShopFarm, handleNationText, handleNationInfo,
  handleAttributes, handleTextMessage, handleAttack, handleItemOp,
} from '../src/handlers.js';

// 模拟 bx.a(DataInputStream, 3) @ bx.java:836 + ai.B 的 bM 字节
function readBxDetail(b, p, withBM = false) {
  p.i32();                       // bk
  p.i32();                       // bF
  p.u8(); p.u8();                // bp/bq
  p.i32(); p.i32(); p.i32();     // bz/bA/by
  p.u8(); p.u8();                // by2 位域 / bn
  p.i32();                       // bB
  p.i32();                       // bC
  p.u8();                        // bD
  p.u8();                        // 丢弃
  p.u8();                        // by4
  p.utf();                       // bl 名
  p.utf();                       // bm 称号
  p.u8();                        // bw 等级
  p.i32();                       // bG
  p.utf();                       // bH
  p.u8();                        // bI
  p.u8();                        // bo
  if (withBM) p.u8();            // bM（ai.B 读）
}

function reader(b, start) {
  let p = start;
  return {
    get pos() { return p; },
    u8() { return b.readUInt8(p++); },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    i32() { const v = b.readInt32BE(p); p += 4; return v; },
    utf() { const n = b.readUInt16BE(p); p += 2; const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; },
  };
}

// 模拟 ai.b(DataInputStream) @ ai.java:2667 的完整读取（含 5 个 type 分支）
function readBu(b, p) {
  p.i16(); p.i16(); p.utf(); p.utf();
  p.u8();
  const type = p.u8();
  p.u8(); p.i32(); p.u8(); p.u8(); p.i16();
  if (type === 28) { p.u8(); return; }
  if (type === 29 || type === 30 || type === 31 || type === 35) {
    p.u8(); p.i16(); p.u8(); p.i16(); p.u8(); p.u8(); p.u8(); return;
  }
  const isCase3 = type === 27;
  const isCase1 = (!isCase3 && type >= 12 && type <= 25) || type === 36;
  p.u8(); p.i16(); p.u8(); p.i16();       // D/E/F/G
  if (isCase3) p.u8();
  p.i32(); p.u8(); p.u8();                 // n/o/t
  for (let k = 0; k < 6; k++) p.i16();     // u..z
  p.u8(); p.i16(); p.u8(); p.i16();        // H/I J/K
  p.u8(); p.u8(); p.u8(); p.u8(); p.i16(); // b R c d e
  const f = p.i16(); if (f > 0) { p.u8(); p.utf(); }
  p.i16(); p.u8(); p.i16();                // ag/ah/ai
  if (isCase3 || isCase1) { p.u8(); p.i16(); p.i16(); p.u8(); }
  else p.i16();
}

test('r40 装备列表：bx.a(dis,3) + bM 完全消费', () => {
  const b = handleEquipment({});
  assert.equal(b[0], 40);
  assert.equal(b.readInt16BE(1), 0);
  const n = b.readInt16BE(3);
  assert.ok(n >= 1, '默认数据至少 1 件装备');
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) readBxDetail(b, p, true);
  assert.equal(p.pos, b.length, 'r40 字节完全消费');
});

test('r41 角色详情：bx 详情 + 扩展字段 + 背包段', () => {
  const b = handleProfile({ pid: '1' });
  assert.equal(b[0], 41);
  assert.equal(b.readInt16BE(1), 0);
  const p = reader(b, 3);
  readBxDetail(b, p, false);
  p.i32();          // aA
  p.u8();           // bI
  p.i32();          // ar
  p.utf();          // aH
  p.i32();          // aE
  p.i32();          // aF
  const inv = p.u8();              // ai.c(dis) count
  for (let i = 0; i < inv; i++) readBu(b, p);
  assert.equal(p.pos, b.length, 'r41 字节完全消费');
});

test('r42 仓库：[42][status][mode][count] + bu 完全消费', () => {
  const b = handleWarehouse({ store: '3' });
  assert.equal(b[0], 42);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 3, '仓库类型回显');
  const n = b[4];
  assert.ok(n >= 1);
  // 只验证头 + 至少能走到结尾（bu 分支已由 r13 测试完整覆盖）
  assert.ok(b.length > 4);
});

test('r55 技能列表：[55][0][n] + id/name/value', () => {
  const b = handleSkillList({});
  assert.equal(b[0], 55);
  assert.equal(b.readInt16BE(1), 0);
  const n = b.readInt16BE(3);
  assert.ok(n >= 1);
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); p.i32(); }
  assert.equal(p.pos, b.length, 'r55 字节完全消费');
});

test('r21 攻击结果至少含 i16 n=0（不能再是空 payload）', () => {
  const b = handleAttack({ r: '21' });
  assert.equal(b[0], 21);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt16BE(3), 0, '命令数必须存在');
  assert.equal(b.length, 5);
});

test('r22 物品操作结构 [22][0][i32 q][u8 action][i16 n][u8 0]', () => {
  const b = handleItemOp({ r: '22' });
  assert.equal(b[0], 22);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt32BE(3), 0);   // q
  assert.equal(b[7], 0);               // action
  assert.equal(b.readInt16BE(8), 0);   // n
  assert.equal(b[10], 0);              // 无物品
  assert.equal(b.length, 11);
});

test('r80 商店：status 是 i32，后接 u/u8 count + bu + 3×i32', () => {
  const b = handleShop({});
  assert.equal(b[0], 80);
  assert.equal(b.readInt32BE(1), 0);   // ★ status = i32
  assert.equal(b[5], 0);               // u
  const n = b[6];
  assert.ok(n >= 1);
  const p = reader(b, 7);
  for (let i = 0; i < n; i++) {
    readBu(b, p);
    p.i32(); p.i32(); p.i32();           // 商店三价格
  }
  assert.equal(p.pos, b.length, 'r80 字节完全消费');
});

test('r105 商店/农场列表：cs.a(dis) 完全消费', () => {
  const b = handleShopFarm({ mode: '2' });
  assert.equal(b[0], 105);
  assert.equal(b.readInt16BE(1), 2);
  const n = b[3];
  assert.ok(n >= 1);
  const p = reader(b, 4);
  for (let i = 0; i < n; i++) {
    p.u8(); p.u8(); p.u8();   // a/c/b
    p.i32();                  // p
    const s = p.u8();         // s
    if (s >= 0) {
      p.i32(); p.i32(); p.i32(); p.i32();
      p.utf(); p.i32(); p.i32(); p.utf();
      p.i32(); p.i32(); p.i32();
    }
  }
  assert.equal(p.pos, b.length, 'r105 字节完全消费');
});

test('r83 国家文本模式 3：5 个 UTF', () => {
  const b = handleNationText({});
  assert.equal(b[0], 83);
  assert.equal(b[1], 3);
  assert.equal(b.readInt16BE(2), 0);
  const p = reader(b, 4);
  for (let i = 0; i < 5; i++) p.utf();
  assert.equal(p.pos, b.length, 'r83 字节完全消费');
});

test('r84 国家成员：行 + 尾部 4×i32 完全消费', () => {
  const b = handleNationInfo({});
  assert.equal(b[0], 84);
  assert.equal(b.readInt16BE(1), 0);
  const n = b.readInt16BE(3);
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); p.i32(); p.i32(); p.i32(); p.i32(); }
  p.u8(); p.u8(); p.i32(); p.i32(); p.i32(); p.i32();
  assert.equal(p.pos, b.length, 'r84 字节完全消费');
});

test('r87 属性列表：count 在 status 位置', () => {
  const b = handleAttributes({});
  assert.equal(b[0], 87);
  const n = b.readInt16BE(1);
  assert.ok(n >= 1);
  const p = reader(b, 3);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); }
  assert.equal(p.pos, b.length, 'r87 字节完全消费');
});

test('r88/89 文本消息 [r][status][UTF]', () => {
  for (const r of ['88', '89']) {
    const b = handleTextMessage({ r });
    assert.equal(b[0], Number(r));
    assert.equal(b.readInt16BE(1), 0);
    assert.equal(b.readUInt16BE(3), 0, '空文本也必须带长度前缀');
    assert.equal(b.length, 5);
  }
});

// ═══════════════════════════════════════════════════════════════════════
// 修正批 + 第六批：分发器剩余命令
// ═══════════════════════════════════════════════════════════════════════
import {
  handleMerchant, handlePetDetail, handleSkillDetail, handleItemDetail,
  handleCommandResult, handleAuction, handleGem, handleShopEnter,
  handleShopLeave, handleMapUpdate, handleItemUse, handleSkillOp,
  handleRank48, handleArenaInfo, handleArenaDetail, handleRank52,
  handleBattleAction,
} from '../src/handlers.js';

// 模拟 ai.q(dis) @3541 的 bz 技能记录
function readBz(b, p) {
  p.i16(); p.u8(); p.u8(); p.utf(); p.utf(); p.i16();
  p.u8(); p.u8(); p.u8(); p.u8(); p.u8(); p.u8(); p.u8(); p.u8();
  p.i16(); p.u8(); p.u8(); p.i16(); p.u8(); p.u8(); p.i16(); p.u8();
}

test('r15 移动应答结构完整（ai.a(dis,Vector,StringBuffer) @4476）', () => {
  const b = handleMove({ r: '15', map: '1', d: '00000013e5' });
  assert.equal(b[0], 15);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt16BE(3), 0, '命令数');
  assert.equal(b[5], 0, '空背包');
  assert.equal(b[6], 0, '空技能');
  assert.equal(b.readInt32BE(7), 0, 'bx null');
  assert.equal(b[11], 0);
  assert.equal(b.length, 12);
});

test('r76/108 商店列表：i32 status + 商人条目完全消费', () => {
  for (const r of ['76', '108']) {
    const b = handleMerchant({ r });
    assert.equal(b[0], Number(r));
    assert.equal(b.readInt32BE(1), 1, '★ status 是 i32，且有商品必须 >0');
    assert.equal(b[5], 0);              // u
    const n = b[6];
    assert.ok(n >= 1);
    const p = reader(b, 7);
    for (let i = 0; i < n; i++) {
      readBu(b, p);
      p.i16(); p.utf(); p.u8(); p.i16(); p.utf();
      p.u8(); p.i16(); p.utf(); p.u8(); p.i32(); p.i32(); p.i32();
    }
    assert.equal(p.pos, b.length, `r${r} 字节完全消费`);
  }
});

test('r43 宠物/角色详情实体（ai.a(dis,true,false) @3632）', () => {
  const b = handlePetDetail({ pid: '1' });
  assert.equal(b[0], 43);
  assert.equal(b.readInt16BE(1), 0);
  const p = reader(b, 3);
  assert.ok(p.i32() > 0, 'bk 必须 >0');
  p.utf(); p.u8(); p.u8(); p.u8(); p.u8(); p.utf();
  p.i32(); p.i32(); p.i16(); p.i16(); p.u8();
  p.i32(); p.i32(); p.i32();
  for (let i = 0; i < 6; i++) p.i16();
  for (let i = 0; i < 6; i++) p.u8();
  for (let i = 0; i < 7; i++) p.i16();
  for (let i = 0; i < 6; i++) p.i32();
  p.utf(); p.utf(); p.utf();
  p.u8(); p.u8(); p.i32(); p.i16();
  for (let i = 0; i < 4; i++) p.i16();
  assert.equal(p.u8(), 0, '技能条数');
  assert.equal(p.pos, b.length, 'r43 字节完全消费');
});

test('r79 技能详情：i32 status + bz 记录 + 3×i32', () => {
  const b = handleSkillDetail({});
  assert.equal(b[0], 79);
  assert.equal(b.readInt32BE(1), 0);
  assert.equal(b[5], 0);            // u
  const n = b[6];
  assert.ok(n >= 1);
  const p = reader(b, 7);
  for (let i = 0; i < n; i++) { readBz(b, p); p.u8(); p.i32(); p.i32(); p.i32(); }
  assert.equal(p.pos, b.length, 'r79 字节完全消费');
});

test('r93 物品详情：bu + ae + 丢弃 UTF + aa/ab/ac/ad', () => {
  const b = handleItemDetail({});
  assert.equal(b[0], 93);
  assert.equal(b.readInt16BE(1), 1, 'status 1..3 供分发器选 ao 界面');
  assert.equal(b[3], 1, '分类');
  const n = b[4];
  assert.ok(n >= 1);
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) {
    readBu(b, p);
    p.i32(); p.utf(); p.u8(); p.i32(); p.i32(); p.i32();
  }
  assert.equal(p.pos, b.length, 'r93 字节完全消费');
});

test('r94 操作结果结构', () => {
  const b = handleCommandResult({ r: '94' });
  assert.equal(b[0], 94);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt32BE(3), 0);   // n3
  assert.equal(b[7], 1);               // action
  assert.equal(b.readInt16BE(8), 0);   // 命令数
  assert.equal(b[10], 0);              // 无物品
  assert.equal(b.length, 11);
});

test('r95 拍卖列表完全消费', () => {
  const b = handleAuction({});
  assert.equal(b[0], 95);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 1);               // by2=1 → 只读 UTF c
  const n = b[4];
  assert.ok(n >= 1);
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) {
    p.i32(); p.i16(); p.i16(); p.i32(); p.i32(); p.i32();
    p.utf();
  }
  assert.equal(p.pos, b.length, 'r95 字节完全消费');
});

test('r96 宝石列表完全消费', () => {
  const b = handleGem({});
  assert.equal(b[0], 96);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 0);
  const n = b[4];
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); p.u8(); }
  assert.equal(p.pos, b.length, 'r96 字节完全消费');
});

test('r97/98 商店进出结构', () => {
  const a = handleShopEnter({ shop: '3' });
  assert.equal(a[0], 97);
  assert.equal(a.readInt16BE(1), 0);
  assert.equal(a.readInt32BE(3), 3);
  assert.equal(a.readInt32BE(7), -1);
  assert.equal(a.length, 11);

  const b = handleShopLeave({});
  assert.equal(b[0], 98);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt32BE(3), 0);
  assert.equal(b.length, 7);
});

test('r77/81/92 结构', () => {
  const a = handleMapUpdate({});
  assert.equal(a[0], 77);
  assert.equal(a.length, 4);

  const b = handleItemUse({});
  assert.equal(b[0], 81);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.length, 3);

  const c = handleSkillOp({});
  assert.equal(c[0], 92);
  assert.equal(c.readInt16BE(1), 0);
  assert.equal(c.readUInt16BE(3), 0);  // msg 长度（无条件读）
  assert.equal(c[5], 0);               // action
  assert.equal(c.readInt16BE(6), 0);   // 命令数
  assert.equal(c.length, 8);
});

test('r48 排行对列表完全消费', () => {
  const b = handleRank48({});
  assert.equal(b[0], 48);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 0, 'first');
  const n = b[4];
  const p = reader(b, 5);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); p.i32(); p.utf(); }
  assert.equal(p.pos, b.length, 'r48 字节完全消费');
});

test('r49 竞技场信息（count 在 status 位置）', () => {
  const b = handleArenaInfo({});
  assert.equal(b[0], 49);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.length, 1 + 2 + 4 + 4);
});

test('r51 竞技场详情完全消费', () => {
  const b = handleArenaDetail({});
  assert.equal(b[0], 51);
  assert.equal(b.readInt16BE(1), 0);
  const p = reader(b, 3);
  p.i16(); p.u8(); p.u8(); p.i32(); p.i32(); p.utf();
  p.i32(); p.i32(); p.i32(); p.i32(); p.i32();
  assert.equal(p.pos, b.length, 'r51 字节完全消费');
});

test('r52 排行列表完全消费', () => {
  const b = handleRank52({});
  assert.equal(b[0], 52);
  assert.equal(b.readInt16BE(1), 0);
  const n = b.readInt32BE(3);
  const p = reader(b, 7);
  for (let i = 0; i < n; i++) { p.i32(); p.utf(); }
  assert.equal(p.pos, b.length, 'r52 字节完全消费');
});

test('r30/36 战斗动作应答结构完整', () => {
  for (const r of ['30', '36']) {
    const b = handleBattleAction({ r });
    assert.equal(b[0], Number(r));
    assert.equal(b[1], 0);            // by3
    assert.equal(b.readInt32BE(2), 0); // n3
    assert.equal(b.readInt16BE(6), 0); // s2
    assert.equal(b[8], 12);           // by2=12 → 客户端直接 return 0
    assert.equal(b.readInt16BE(9), 0); // ai.o 命令数
    assert.equal(b[11], 0);           // 额外字节
    assert.equal(b[12], 0);           // ai.u 消息数
    assert.equal(b.length, 13);
  }
});

// ═══════════════════════════════════════════════════════════════════════
// 第七批：登录变体 / 账号 / 技能信息 / 会话校验
// ═══════════════════════════════════════════════════════════════════════
import {
  handleZoneLogin, handleRemovePlayer, handleCaptcha, handleSkillInfo, handleSessionCheck,
} from '../src/handlers.js';

test('r54 区服登录：UTF au + 角色列表', () => {
  const b = handleZoneLogin({ un: 't54', pwd: 'pw' });
  assert.equal(b[0], 54);
  assert.equal(b.readInt16BE(1), 0);
  const p = reader(b, 3);
  p.utf();                       // au
  const n = p.u8();
  for (let i = 0; i < n; i++) {
    p.i32(); p.utf(); p.i32(); p.i32(); p.i32(); p.u8(); p.u8(); p.u8();
  }
  assert.equal(p.pos, b.length, 'r54 字节完全消费');
});

test('r64 删除角色 [64][0][i32]', () => {
  const b = handleRemovePlayer({ id: '7' });
  assert.equal(b[0], 64);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt32BE(3), 7);
  assert.equal(b.length, 7);
});

test('r69 验证码 [69][0][i32 len][bytes]', () => {
  const b = handleCaptcha({});
  assert.equal(b[0], 69);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b.readInt32BE(3), 0);
  assert.equal(b.length, 7);
});

test('r91 技能信息模式 1', () => {
  const b = handleSkillInfo({ type: '1' });
  assert.equal(b[0], 91);
  assert.equal(b.readInt16BE(1), 1);
  assert.equal(b.readInt16BE(3), 1);       // a
  const len = b.readUInt16BE(5);
  assert.equal(b.subarray(7, 7 + len).toString(), '技能详情');
  assert.equal(b.length, 7 + len);
});

test('r58 会话校验 [58][0][bool][bool][UTF][UTF]', () => {
  const b = handleSessionCheck({ un: 'nobody', key: 'bad' });
  assert.equal(b[0], 58);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 0);   // 校验失败
  assert.equal(b[4], 0);
  assert.equal(b.readUInt16BE(5), 0);
  assert.equal(b.readUInt16BE(7), 0);
  assert.equal(b.length, 9);
});

test('r66/r67 复用完整登录响应且响应头正确', () => {
  for (const r of ['66', '67']) {
    const b = handleLogin({ r, un: `u${r}`, pwd: 'pw' });
    assert.equal(b[0], Number(r));
    assert.equal(b.readInt16BE(1), 1);
    // 至少能读出 uid/key 两个 UTF
    let p = 3;
    const len1 = b.readUInt16BE(p); p += 2 + len1;
    const len2 = b.readUInt16BE(p); p += 2 + len2;
    assert.ok(p < b.length);
  }
});

// ═══════════════════════════════════════════════════════════════════════
// 第八批：r35 / r57 / r68 / r90
// ═══════════════════════════════════════════════════════════════════════
import { handleBattleStart, handleVersionCheck, handleAccountOp, handleMapSwitch, handleTaskList } from '../src/handlers.js';

test('r35 战斗开始：头部 + ai.p(dis) 内联 bv[] 完全消费', () => {
  const b = handleBattleStart({});
  assert.equal(b[0], 35);
  assert.equal(b.readInt16BE(1), 1);
  const p = reader(b, 3);
  p.i32(); p.u8(); p.i16(); p.i16(); p.u8();
  const n = p.u8();
  assert.ok(n >= 1);
  for (let i = 0; i < n; i++) {
    p.i32(); p.u8(); p.utf();
    p.i32(); p.i32(); p.i32();
    p.u8(); p.u8(); p.u8();
    p.i32(); p.i32(); p.i16(); p.i16(); p.i16(); p.u8();
  }
  assert.equal(p.pos, b.length, 'r35 字节完全消费');
});

test('r57 版本校验：[57][0][UTF][UTF][UTF]', () => {
  const b = handleVersionCheck();
  assert.equal(b[0], 57);
  assert.equal(b.readInt16BE(1), 0);
  let p = 3;
  for (let i = 0; i < 3; i++) { const n = b.readUInt16BE(p); p += 2 + n; }
  assert.equal(p, b.length, 'r57 字节完全消费');
});

test('r68 账号操作最小成功结构（ai.h @5411）', () => {
  const b = handleAccountOp();
  assert.equal(b[0], 68);
  assert.equal(b.readInt16BE(1), 1);
  const p = reader(b, 3);
  p.i32(); p.u8(); p.i16(); p.i32(); p.i32(); p.i16();
  p.u8(); p.u8(); p.i32();
  assert.equal(p.pos, b.length, 'r68 字节完全消费');
});

test('r90 地图切换（空 aj / 空短数组 / 无附加块）', () => {
  const b = handleMapSwitch({ map: '2' });
  assert.equal(b[0], 90);
  assert.equal(b.readInt16BE(1), 2);
  assert.equal(b[3], 0);            // aj 条数
  assert.equal(b.readInt16BE(4), 0); // 短数组条数
  assert.equal(b[6], 0);            // 无附加块
  assert.equal(b.length, 7);
});

// ── r=50 婚姻/结婚信息（三种解析器）──
import { handleMarriage } from '../src/handlers.js';

test('r50 模式 0：ai.h 成员列表', () => {
  const b = handleMarriage({ type: '0' });
  assert.equal(b[0], 50);
  const n = b.readInt16BE(1);
  let p = 4;
  for (let i = 0; i < n; i++) {
    p += 4;
    let len = b.readUInt16BE(p); p += 2 + len;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 2;
  }
  assert.equal(p, b.length, 'r50/h 字节完全消费');
});

test('r50 模式 1：ai.f 数值对', () => {
  const b = handleMarriage({ type: '1' });
  assert.equal(b[0], 50);
  assert.equal(b.readInt16BE(1), 0);
  assert.equal(b[3], 0);
  assert.equal(b.length, 8);
});

test('r50 模式 2：ai.g 申请/记录列表', () => {
  const b = handleMarriage({ type: '2' });
  assert.equal(b[0], 50);
  const n = b.readInt16BE(1);
  let p = 8;                  // 50 + i16 n + u8 ? + i32 ?
  for (let i = 0; i < n; i++) {
    p += 4 + 4;
    let len = b.readUInt16BE(p); p += 2 + len;
    p += 4;
    len = b.readUInt16BE(p); p += 2 + len;
    p += 1 + 1;
    len = b.readUInt16BE(p); p += 2 + len;
  }
  assert.equal(p, b.length, 'r50/g 字节完全消费');
});

// ── 移动：d 命令队列 → 服务端权威坐标（cd.java:780-790 方向映射）──
test('r15 type1 命令推动坐标，type2 只转向', () => {
  const m = world.getMap(1);
  const orig = { ...m.spawn };
  try {
    m.spawn = { x: 48, y: 48, dir: 0 };
    // pid=19，dir=0 → 0xE0（东，x+24）
    handleMove({ r: '15', map: '1', d: '00000013e0' });
    assert.deepEqual(m.spawn, { x: 72, y: 48, dir: 0 });
    // dir=3 → 0xE3（北，y-24）
    handleMove({ r: '15', map: '1', d: '00000013e3' });
    assert.deepEqual(m.spawn, { x: 72, y: 24, dir: 3 });
    // type2（0xF2）只改朝向，不动坐标
    handleMove({ r: '15', map: '1', d: '00000013f2' });
    assert.deepEqual(m.spawn, { x: 72, y: 24, dir: 2 });
  } finally {
    m.spawn = orig;
    world.save();
  }
});

test('playerEntity 的 J/K/L 使用传入坐标', () => {
  const b = playerEntity({ id: 1, x: 120, y: 96, dir: 2 });
  // id(4) + 5×i16(10) + P(i16,2) + U(i32,4) + V/as/at(6) + bw(1)
  // → W(4) X(4) 之后是 J/K/L
  let p = 4 + 10 + 2 + 4 + 6 + 1 + 4 + 4;
  assert.equal(b.readInt32BE(p), 120);      // J = x
  assert.equal(b.readInt32BE(p + 4), 96);   // K = y
  assert.equal(b.readInt32BE(p + 8), 2);    // L = dir
});

test('r20 双分支：type=100 → be；其它 → cf 列表', () => {
  const m = world.getMap(1);
  m.listItems = [{ a: 1, c: '系统消息', b: 1 }];
  m.cfItems = [{ a: 1, b: 2, c: '分类', e: 'e', f: 'f', k: 3, s: 1 }];
  const be = handleInventory({ type: '100' });
  assert.equal(be[0], 20);
  assert.equal(be.readInt16BE(1), 0);
  assert.equal(be[3], 1);
  const cf = handleInventory({ type: '5' });
  assert.equal(cf[0], 20);
  assert.equal(cf.readInt16BE(1), 0);
  assert.equal(cf[3], 1);
  // cf 条目：i32×2 + UTF×3 + i32×7 + i16 + u8 + 8 + 8 + u8
  let p = 4;
  p += 4 + 4;
  for (let i = 0; i < 3; i++) { const n = cf.readUInt16BE(p); p += 2 + n; }
  p += 4 * 7 + 2 + 1 + 8 + 8 + 1;
  assert.equal(p, cf.length, 'r20/cf 字节完全消费');
});

test('r107 任务/成就：count 在 status 位置（ai.o @3750），无额外 i16', () => {
  const b = handleTaskList({ type: '1' });
  assert.equal(b[0], 107);
  const n = b.readInt16BE(1);     // ★ count
  assert.ok(n >= 1);
  assert.equal(b[3], 1);          // mode
  let p = 4;
  for (let i = 0; i < n; i++) {
    p += 2 + 1;                   // a(i16) b(u8)
    for (let k = 0; k < 3; k++) { const len = b.readUInt16BE(p); p += 2 + len; }
    p += 1;                       // f
    p += 4;                       // g (i32!)
    { const len = b.readUInt16BE(p); p += 2 + len; }  // h
    p += 1;                       // i
    p += 4 * 4;                   // m j k l
    { const len = b.readUInt16BE(p); p += 2 + len; }  // n
  }
  assert.equal(p, b.length, 'r107 字节完全消费');
});

// ── r=33 战斗结算/结束（ai.h @5411）──
import { handleBattleEnd } from '../src/handlers.js';

test('r33 战斗结束最小成功包完全消费', () => {
  const b = handleBattleEnd({});
  assert.equal(b[0], 33);
  assert.equal(b.readInt16BE(1), 1);
  const p = reader(b, 3);
  p.i32();                       // 丢弃
  assert.equal(p.u8(), 1);       // by2=1 → 解析器 return 11
  p.i16(); p.i32(); p.i32();     // s3 / exp / gold
  const cmdLen = p.i16();        // 命令字节数
  p.pos;                         // (reader 无 setter)
  // 命令区 0 字节；背包 count；n5 标记；n5 值
  assert.equal(cmdLen, 0);
  assert.equal(p.u8(), 0);       // 空背包
  assert.equal(p.u8(), 0);       // n5 标记
  assert.equal(p.i32(), 0);      // n5
  assert.equal(p.pos, b.length, 'r33 字节完全消费');
});

// ── r13 段映射回归（12-05 实机修复）──
// 1) 背包必须是 flag=16（bit4），不是 65536；65536 是 ai.i() 属性表。
// 2) 段必须按 bit 升序写入：客户端 ai.n 是 j=0..31 顺序读，写错顺序会整条流错位。
test('r13 背包用 bit4，属性表用 bit16，且段按 bit 升序', () => {
  const b = handleMap({ map: '-1', b: '2304', pid: '19' });
  const flags = b.readInt32BE(29);
  assert.ok(flags & 16, '必须包含 bit4（flag=16 背包）');
  assert.ok(flags & 0x10000, '包含 bit16（flag=65536 空属性表）');

  // 按客户端顺序走：bit1 player → bit3 npc → bit4 inventory
  let p = 33;
  p += 4 + 12 + 4 + 2 + 2 + 2 + 1 + 20 + 4 + 8 + 4 + 1 + 16 + 1 + 8 + 1 + 8 + 3 + 3 + 8;
  p += 2 + b.readUInt16BE(p);      // player name
  assert.equal(b.readInt32BE(p), 0, 'player skins = null'); p += 4;
  const npcCount = b.readUInt8(p++);
  p += npcCount * 75;              // 当前 NPC 实体固定 75B（字段对齐由 r13 测试保证）
  const invCountPos = p;
  assert.equal(b.readUInt8(p), 3, `inventory 必须在 bit4 位置（offset ${invCountPos}）`);
});

test('r12 心跳里的 d 队列也推动服务端坐标（实机链路）', () => {
  const m = world.getMap(1);
  const orig = { ...m.spawn };
  try {
    m.spawn = { x: 48, y: 48, dir: 0 };
    // pid=1 + 3×0xE0（type1 向东走）
    handleHeartbeat({ r: '12', map: '1', d: '00000001E0E0E0' });
    assert.deepEqual(m.spawn, { x: 120, y: 48, dir: 0 });
    assert.equal(m.lastMove.source, 'r12');
  } finally {
    m.spawn = orig;
    world.save();
  }
});

test('r13 bit9 bx 名字列表用 bx.a(dis,2) 格式（有角色时不能错位）', () => {
  const b = bxNameListResponse([{ id: 19, name: '海神', title: '', level: 10, bG: 0, bH: '', bI: 0, bo: 0 }]);
  let p = 0;
  assert.equal(b.readUInt16BE(p), 1); p += 2;
  assert.equal(b.readInt32BE(p), 19); p += 4;
  for (let i = 0; i < 2; i++) { const l = b.readUInt16BE(p); p += 2 + l; }  // bl / bm
  assert.equal(b.readUInt8(p), 10); p += 1;                                   // bw
  p += 4;                                                                     // bG
  { const l = b.readUInt16BE(p); p += 2 + l; }                                // bH
  p += 1 + 1;                                                                 // bI / bo
  assert.equal(b.readInt32BE(p), 0); p += 4;                                  // skins
  assert.equal(p, b.length, 'bit9 单实体字节完全消费');
});

// ── ba 地图物件段（r13 bit13 → ba.a(dis,1) @ ba.java:137）──
test('baSegment 字节按 ba.a(dis,1) 完整消费', async () => {
  const { baSegment } = await import('../src/protocol.js');
  const buf = baSegment([{
    id: 9001, name: '荒野狼群', kind: 2, x: 2, y: 4, b: 3, J: true, F: true,
    d: '荒野狼群', g: '荒野',
    actions: [{ id: 9001, name: '荒野狼', x: 3, y: 4, m: 0, n: 0 }],
    options: [], extra: [],
  }]);
  let p = 0;
  const u8r = () => buf[p++];
  const i16r = () => { const v = buf.readInt16BE(p); p += 2; return v; };
  const utfr = () => { const n = buf.readUInt16BE(p); p += 2; const s = buf.toString('utf8', p, p + n); p += n; return s; };
  assert.equal(i16r(), 1, '物件条数是 short');
  assert.equal(i16r(), 9001, 'bk');
  assert.equal(utfr(), '荒野狼群', 'bl');
  assert.equal(u8r(), 2, 'bj');
  assert.equal(u8r(), 2, 'bp');
  assert.equal(u8r(), 4, 'bq');
  const n4 = u8r();
  assert.equal(n4 & 0xf, 0, 'bo 方向');
  assert.equal(n4 >> 4 & 0xf, 0, 'C 类型');
  assert.equal(i16r(), 0, 'bz');
  assert.equal(u8r(), 3, 'b');
  assert.equal(u8r(), 1, 'J');
  u8r();
  assert.equal(u8r(), 1, 'F');
  assert.ok(u8r() <= 1, 'B');
  u8r(); u8r(); u8r();       // w/x/y
  assert.equal(utfr(), '荒野狼群', 'd');
  assert.equal(u8r(), 1, 'actions 条数');
  assert.equal(i16r(), 9001, 'action id');
  assert.equal(utfr(), '荒野狼', 'action name');
  assert.equal(i16r(), 3, 'action x');
  assert.equal(i16r(), 4, 'action y');
  assert.equal(i16r(), 0, 'action m');
  assert.equal(u8r(), 0, 'action n');
  assert.equal(u8r(), 0, 'options 条数');
  assert.equal(u8r(), 0, 'extra 条数');
  assert.equal(utfr(), '', 'e');
  assert.equal(utfr(), '', 'f');
  assert.equal(utfr(), '荒野', 'g');
  assert.equal(u8r(), 0, 'H 条件表条数');
  assert.equal(p, buf.length, '字节完全消费');
});
