// 世界数据模型层 —— 后端自己管理的地图/瓦片/实体数据
//
// 原则（用户 11-29 明确）：
//   测试期允许造模拟数据，但逆向出来的结构必须落在后端，
//   最终目标是「正确的后端自己填充数据」，而非硬编码假响应。
//
// 数据来源（全部逆向实证）：
//   - 瓦片集：JAR 内置 /m/5k(id表) + /m/6k(45张PNG)，见 MANIFEST §15
//   - co 场景结构：co.a(DataInputStream) @ co.java:510，H=(cols<<4)|rows
//   - 玩家坐标：bv.J/K/L（x/y/朝向），playerEntity @ protocol.js
//   - NPC：az.a() @ az.java:188，字段见 protocol.js npcEntity
//
// 持久化：server/.data/world.json（与 accounts.json 同级），可编辑/重载。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.join(HERE, '..', '.data');

// 瓦片目录（从 /m/6k 切分实测，24x24 单元；详见 /tmp/all-tiles.png 分类）
// 每个条目：{ id, cols, rows, kind }
export const TILE_CATALOG = [
  { id: 362, cols: 1, rows: 1, kind: 'grass',     desc: '纯草地' },
  { id: 399, cols: 7, rows: 2, kind: 'grass',     desc: '草地+碎石变化' },
  { id: 401, cols: 2, rows: 2, kind: 'sand',      desc: '沙地' },
  { id: 407, cols: 9, rows: 3, kind: 'sandstone', desc: '沙石砖' },
  { id: 447, cols: 6, rows: 12, kind: 'water',    desc: '水面波纹' },
  { id: 491, cols: 4, rows: 2, kind: 'road',      desc: '石板路' },
  { id: 492, cols: 4, rows: 2, kind: 'road',      desc: '石板路变体' },
  { id: 516, cols: 4, rows: 2, kind: 'road',      desc: '砖路' },
  { id: 517, cols: 4, rows: 2, kind: 'road',      desc: '砖路变体' },
];

// 装饰/建筑（ap 段，co.a(dis) @ co.java:563）
// id = 服务端下发资源 id（ai.k → co.w 的 key，9000+ 系列，见 co.java:234 `ap.b-9000`）
// files = assets 下的多帧 PNG，第 k 个对应 co.w[id][k+1]
//
// ★ 素材来源：从 DGWZGLGW Android APK（lakoo.cn/rpg/empire/ 官方手游）实抽的
//   assets/ani/spr/*.png 与 res/drawable-mdpi/icon_castle.png。
//   J2ME JAR 只有 /m/6k(45 张地面) + /ani/(182 条)，这些 sprite 是手游版才有。
//   两套客户端的 /m/6k 与 /ani/0 完全相同，所以这些资源可直接用于我们的 J2ME 协议。
export const PROP_CATALOG = [
  { id: 9001, w: 88, h: 72,  kind: 'building', desc: '建筑群(风车+矿车) [spr 11163]', files: ['real_building.png'] },
  { id: 9002, w: 48, h: 64,  kind: 'chest',    desc: '资源宝箱 [spr 11164]',         files: ['real_chest.png'] },
  { id: 9003, w: 40, h: 46,  kind: 'castle',   desc: '城堡图标 [icon_castle]',       files: ['real_castle.png'] },
  { id: 9004, w: 104,h: 80,  kind: 'gate',     desc: '金色传送门 [spr 11176]',       files: ['real_gate.png'] },
  { id: 9005, w: 90, h: 95,  kind: 'monster',  desc: '巨龙 [spr 18755]',             files: ['real_monster.png'] },
  // 宝石四色：同一 ap id 的多帧（co.w[9006][1..4]），可用于闪烁动画
  { id: 9006, w: 14, h: 16,  kind: 'gem',      desc: '宝石(4色) [spr 513-516]',
    files: ['real_gem_red.png', 'real_gem_green.png', 'real_gem_blue.png', 'real_gem_purple.png'] },
  { id: 9007, w: 24, h: 24,  kind: 'npc',      desc: 'NPC 头像 [spr 6000]',          files: ['real_npc.png'] },
];

// 默认地图：16x12 格，中央水塘 + 石板环 + 草地 + 花点
function defaultMap() {
  const tiles = [
    { id: 399, cols: 7, rows: 2 },   // L0-13  草地（JAR /m/6k 内置）
    { id: 447, cols: 6, rows: 12 },  // L14-85 水波（JAR /m/6k 内置）
    { id: 491, cols: 4, rows: 2 },   // L86-93 石板路（JAR /m/6k 内置）
    // 以下主题地面贴图从 APK 的 world 大地图实抽，服务端经 bit20 下发
    { id: 500, cols: 4, rows: 2 },   // L94-101 城堡区沙地
    { id: 510, cols: 4, rows: 2 },   // L102-109 荒村区荒地
  ];
  const grid = [];
  for (let y = 0; y < 12; y++) {
    const row = [];
    for (let x = 0; x < 16; x++) {
      const dx = x - 8, dy = y - 6, d2 = dx * dx + dy * dy;
      if (d2 < 9) row.push(14 + (x * 3 + y * 5) % 12);        // 水（取不同波纹格）
      else if (d2 < 20) row.push(86 + (x + y) % 8);           // 石板环
      else if (x >= 12 && y <= 2) row.push(94 + (x - 12) % 4 + (y % 2) * 4);  // 城堡区（右上）
      else if (x <= 3 && y >= 9) row.push(102 + (x % 4) + ((y - 9) % 2) * 4); // 荒村区（左下）
      else row.push((x * 7 + y * 3) % 14);                     // 草地变化
    }
    grid.push(row);
  }
  return {
    id: 1,
    name: ' Empire',
    tiles,
    width: 16,
    height: 12,
    layers: 1,
    grid,
    // 角色初始位置（bv.J/K/L，单位=像素，1格=24px）
    spawn: { x: 48, y: 48, dir: 0 },     // 格子(2,2)：纯草地(d2=52)，避开水塘/边界
    npcs: [
      { id: 8001, name: '商人', modelId: 1, x: 120, y: 100 },
    ],
    // 地图物件（r13 bit13 → ba.a(dis,1)；bp.a(ba) @ bp.java:806）
    // b=3：玩家走到相邻格自动触发（ba.f() @ ba.java:280）；
    // actions 里的条目由 bp case 9 生成 ce 战斗实体（ce.b(x,y,owner,monsterId)）。
    bas: [
      // 荒村长者：出生格(2,2)东侧一格
      { id: 8002, name: '荒村长者', kind: 2, x: 3, y: 2, b: 3, J: true, F: true,
        d: '荒村长者', g: '荒村',
        options: [{ id: 0, name: '离开', q: 0, r: 0 }] },
      // 荒野狼刷新点：出生格南侧两格，靠近后生成 2 只狼
      { id: 9001, name: '荒野狼群', kind: 2, x: 2, y: 4, b: 3, J: true, F: true,
        d: '荒野狼群', g: '荒野',
        actions: [
          { id: 9001, name: '荒野狼', x: 3, y: 4, m: 0, n: 0 },
          { id: 9001, name: '荒野狼', x: 1, y: 4, m: 0, n: 0 },
        ] },
    ],
    // ap 段装饰对象（co.a(dis) @ co.java:563）：id 对应 PROP_CATALOG / co.w，
    // frame 对应 co.w[id] 的帧号(1..10)，gx/gy 是格坐标（须 < width/height）
    props: [
      { id: 9001, frame: 1, gx: 2,  gy: 2 },   // 建筑群(风车+矿车)
      { id: 9002, frame: 1, gx: 5,  gy: 3 },   // 资源宝箱
      { id: 9003, frame: 1, gx: 13, gy: 1 },   // 城堡图标（城堡区）
      { id: 9004, frame: 1, gx: 14, gy: 2 },   // 金色传送门
      { id: 9005, frame: 1, gx: 2,  gy: 10 },  // 巨龙（荒村区）
      { id: 9006, frame: 1, gx: 7,  gy: 9 },   // 红宝石（frame2-4 是其它颜色）
      { id: 9006, frame: 2, gx: 8,  gy: 9 },   // 绿宝石
      { id: 9007, frame: 1, gx: 9,  gy: 8 },   // NPC 头像
    ],
    // 服务端下发地面贴图（bit20 → co.y）：tile id → assets 文件名
    // 从 APK 的 world 大地图实抽的纯地形区，非测试期假贴图
    resources: [
      { id: 500, file: 'real_ground_sand.png' },   // 城堡区沙地
      { id: 501, file: 'real_ground_pale.png' },   // 浅沙地
      { id: 510, file: 'real_ground_brown.png' },  // 荒村区荒地
      { id: 511, file: 'real_ground_grass.png' },  // 草地变化
    ],
    // ── 角色详情 r=41 / 装备 r=40（bx.a(dis,3) 扩展字段）──
    profile: {
      title: '初入江湖', gx: 8, gy: 6,
      bF: 1, bz: 0, bA: 0, by: 0, bn: 0,
      bB: 0, bC: 0, bD: 0, bG: 0, bH: '', bI: 0, bo: 0,
      aA: 0, ar: 0, aH: '', aE: 0, aF: 0,
    },
    equipment: [
      { id: 10090, name: '短剑', title: '新手武器', level: 1, gx: 8, gy: 6, face: 0, bM: 0 },
      { id: 20010, name: '布衣', title: '新手护甲', level: 1, gx: 8, gy: 6, face: 0, bM: 0 },
    ],
    // ── 技能列表 r=55（ai.C：bk/bl/bz）──
    skills: [
      { id: 1, name: '基础剑术', value: 1 },
      { id: 2, name: '烈火斩', value: 1 },
      { id: 3, name: '疾风步', value: 1 },
    ],
    // ── 仓库 r=42（bu，槽位 i>=50；客户端按槽位分区）──
    warehouse: [
      { id: 516, slot: 50, name: '蓝宝石', desc: '仓库中的宝石', type: 0, s: 1, p: 1, B: 1, E: 7, G: 1, n: 1 },
      { id: 517, slot: 51, name: '紫宝石', desc: '仓库中的宝石', type: 0, s: 1, p: 1, B: 1, E: 8, G: 1, n: 1 },
    ],
    // ── 商店列表 r=80（bu + 3×i32）──
    shopItems: [
      { id: 513, slot: 20, name: '红宝石', desc: '商店出售的宝石', type: 0, s: 1, p: 1, B: 1, E: 5, G: 1, n: 1, v1: 100, v2: 1, v3: 0 },
      { id: 10090, slot: 0, name: '短剑', desc: '锋利的短剑', type: 12, s: 1, p: 1, B: 1, E: 5, G: 1, n: 1, u: 5, v: 0, w: 0, x: 0, y: 0, z: 0, v1: 200, v2: 1, v3: 0 },
    ],
    // ── 商店/农场/建筑 r=105（cs 记录，mode=2 列表）──
    shopFarm: [
      { a: 1, c: 0, b: 1, p: 100, s: 0, t: 60, u: 1, v: 0, w: '铁矿石', x: 1, y: '农场建筑', B: 0, z: 0, A: 0, seconds: 60, label: '小麦田', g: 1, h: 1, i: 1, k: '农田', l: '种植小麦', o: 1, f: 0, d: 0 },
      { a: 2, c: 0, b: 2, p: 250, s: 0, t: 120, u: 2, v: 0, w: '木材', x: 2, y: '农场建筑', B: 0, z: 0, A: 0, seconds: 120, label: '伐木场', g: 2, h: 1, i: 2, k: '伐木场', l: '生产木材', o: 2, f: 0, d: 0 },
    ],
    // ── 国家/频道 r=83 模式 3（5 条文本）──
    nationLines: ['欢迎加入本地测试国家', '国家等级：1', '成员：1', '税率：0%', '公告：暂无'],
    // ── 国家成员/申请 r=84 ──
    nationInfo: [
      { a: 1, b: 'Player', i: 1, e: 0, f: 0, g: 0 },
    ],
    nationInfoTail: { n2: 1, by2: 0, B: 0, C: 0, z: 0, A: 0 },
    // ── 属性列表 r=87（value + name，客户端按键值展示）──
    attributes: [
      { value: 10, name: '力量' },
      { value: 10, name: '体质' },
      { value: 5, name: '敏捷' },
      { value: 5, name: '智力' },
    ],
    text88: '',
    text89: '',
    // ── r=107 任务/成就（ai.o @3750；count 在 status 位置）──
    tasks: [
      { a: 1, b: 1, c: '初次狩猎', d: '击败 3 只野狼', e: '村外草原',
        f: 0, g: 100, h: '经验 +100', i: 0, m: 0, j: 0, k: 0, l: 0, n: '进行中' },
    ],
    // ── r=20/23/24/27 旧数据入口（升级的 world.json 会保留原值）──
    listItems: [{ a: 1, c: '系统消息', b: 1 }],
    battleReports: [{ a: 1, b: '野狼', c: 12, i: 1 }],
    list23: [{ b: 1, d: '青铜宝箱', k: 0 }],
    list23Type: 0,
    list23Head: [0, 0, 0],
    list24Type: 0,
    list24: [{ b: 1, d: '图鉴条目', k: 0, c: 0, e: '说明', f: '详情一', g: '详情二', l: 0 }],
    // ── r=20 非 100 分支的 cf 列表 ──
    cfItems: [
      { a: 1, b: 1, c: '物品列表', e: '分类一', f: '分类二', l: 0, m: 0, n: 0, o: 0,
        p: 0, q: 0, h: 0, k: 0, s: 0 },
    ],
    // ── r=76/108 商店/商人列表（ai.d(byte[]) @4027 的 cb 条目）──
    merchants: [
      { id: 513, slot: 20, name: '红宝石', desc: '商人出售的宝石', type: 0, s: 1, p: 1, B: 1, E: 5, G: 1, n: 1,
        aj: 5, ak: '杂货', al: 0, am: 10, an: '限购 10 个', ao: 0, ap: 0, aq: '货币：金币', ar: 0, as: 100, at: 1, au: 0 },
    ],
    // ── r=43 宠物/角色详情实体（ai.a(dis,true,false) @3632）──
    petDetail: {
      name: '小狼', level: 1, aI: 1, aJ: '宠物',
      W: 100, X: 50, as: 10, aK: 5, j: 0,
      b: 0, k: 0, l: 0, N: 0, O: 0, S: 0, R: 0, Q: 0, P: 0,
      aL: 0, aM: 0, aN: 0, aO: 0, aP: 0, aQ: 0,
      aT: 0, aU: 0, aV: 0, aZ: 0, aY: 0, aX: 0, aW: 0,
      c: 0, e: 0, g: 0, d: 0, f: 0, h: 0,
      al: '', am: '', an: '', aR: 0, aS: 0, U: 0, V: 0,
      aq0: 0, aq1: 0, aq2: 0, aq3: 0,
    },
    // ── r=79 技能详情（bz 记录 + 3×i32）──
    skillDetails: [
      { a: 1, b: 1, c: 0, d: '基础剑术', e: '基础攻击技能', o: 1, f: 0, g: 0, h: 0, i: 0, j: 0, k: 0, l: 0, n: 0, p: 0, m: 0, q: 0, r: 0, s: 0, t: 0, u: 0, v: 0, w: 0, x: 0, y: 0, z: 0 },
    ],
    // ── r=93 物品详情（bu + ae + aa/ab/ac/ad）──
    itemDetails: [
      { id: 513, slot: 20, name: '红宝石', desc: '闪着红光的宝石', type: 0, s: 1, p: 1, B: 1, E: 5, G: 1, n: 1, ae: 0, aa: 0, ab: 0, ac: 0, ad: 0 },
    ],
    // ── r=95 拍卖/寄售（a/h/d/e/f/g + b/c）──
    auctions: [
      { a: 1, h: 1, d: 1, e: 100, f: 1, g: 0, b: '红宝石', c: '拍卖品' },
    ],
    // ── r=96 宝石/合成（a/b/d）──
    gems: [
      { a: 513, b: '红宝石', d: 0 },
      { a: 514, b: '绿宝石', d: 0 },
    ],
    // ── r=48/49/51/52 排行/竞技场 ──
    rank48: [{ a: 1, b: '勇士甲', c: 100, d: '第一名' }],
    arenaItems: [],
    arenaN3: 0,
    arenaAT: 0,
    arenaDetail: { k: 1, a: 0, b: 0, c: 0, d: 0, j: '竞技场', e: 0, f: 0, g: 0, h: 0, i: 0 },
    rank52: [{ a: 1, b: '勇士甲' }],
    // ── r=77/81 ──
    mapUpdates: [],
    itemUseResults: [],
    noticeText: '',
    // ── r=91 技能信息 ──
    skillInfoList: [
      { a: 1, c: '剑术', b: '主动', e: 0, f: 0, g: 0, h: 0 },
    ],
    skillInfoPairs: [
      { i: 1, j: '基础剑术' },
    ],
    skillInfoExtra: { a: 1, d: '技能详情', k: '' },
    // ── r=35 NPC 交互/战斗开始 ──
    battleNpcs: [
      { id: 8001, name: '商人', bj: 2, race: 0, klass: 0, gender: 0, level: 1,
        hp: 100, maxHp: 100, mp: 50, maxMp: 50, ap: 0, j: 0 },
    ],
    battleStart: { battleId: 1, mode: 1, l: 0, seconds: 60 },
    // ── r=50 婚姻/结婚信息 ──
    marriageBrief: { s2: 0, s3: 0 },
    marriageInfo: [
      { a: 1, b: 'Player', c: '本地', d: 1 },
    ],
    marriageList: [
      { a: 'Player', b: 1, c: 0, d: 0, e: '已婚', f: '本地' },
    ],
    // 默认背包物品（bit16 → am）：测试期造的模拟数据，结构按 ai.b(dis) type2
    // 最终由后端自己填充，改这里即可，不用动协议代码
    inventory: [
      { id: 513, i: 1, name: '红宝石', desc: '闪着红光的宝石', r: 0, s: 1, p: 1, B: 1, E: 5, G: 1, n: 1 },
      { id: 514, i: 1, name: '绿宝石', desc: '闪着绿光的宝石', r: 0, s: 1, p: 1, B: 1, E: 6, G: 1, n: 1 },
      { id: 374, i: 1, name: '大树种子', desc: '可以种在庭院里', r: 0, s: 1, p: 1, B: 1, E: 3, G: 1, n: 1 },
    ],
  };
}

// 第二张地图：荒村主题（mapId=2）——测试期造的数据，结构与第一张一致。
// 最终由后端自己填充：改 world.json 的 maps[] 即可，不用动协议代码。
function secondMap() {
  const m = defaultMap();
  m.id = 2;
  m.name = '荒村外域';
  // 网格：用荒村荒地 + 少量草地，中央一片空地（可站）
  const grid = [];
  for (let y = 0; y < 12; y++) {
    const row = [];
    for (let x = 0; x < 16; x++) {
      const d2 = (x - 8) * (x - 8) + (y - 6) * (y - 6);
      if (d2 < 9) row.push(102 + (x + y) % 8);            // 中央荒地
      else if (d2 < 20) row.push(94 + (x - 12) % 4 + (y % 2) * 4);  // 城堡砖环
      else row.push((x * 5 + y * 3) % 8);                  // 草地变化
    }
    grid.push(row);
  }
  m.grid = grid;
  m.spawn = { x: 48, y: 48, dir: 0 };   // 格子(2,2) 草地，避开中心
  m.npcs = [{ id: 8002, name: '荒村长者', modelId: 2, x: 168, y: 144 }];
  m.props = [
    { id: 9007, frame: 1, gx: 3, gy: 3 },
    { id: 9001, frame: 1, gx: 12, gy: 9 },
  ];
  // 地图物件（r13 bit13 → ba.a(dis,1)；bp.a(ba) @ bp.java:806）
  // b=3 且玩家走到相邻格 → ba.f() 自动触发；actions 里的怪会被 ce.b 生成为
  // 本地战斗实体（bp case 9），随后可用 FIRE 键进入战斗。
  m.bas = [
    // 荒村长者（对话 NPC）：出生点 (2,2) 东侧一格，靠近即触发
    { id: 8002, name: '荒村长者', kind: 2, x: 3, y: 2, b: 3, J: true, F: true,
      d: '荒村长者', g: '荒村',
      options: [{ id: 0, name: '离开', q: 0, r: 0 }] },
    // 荒野狼刷新点：出生点南侧，靠近后生成 2 只狼
    { id: 9001, name: '荒野狼群', kind: 2, x: 2, y: 4, b: 3, J: true, F: true,
      d: '荒野狼群', g: '荒野',
      actions: [
        { id: 9001, name: '荒野狼', x: 3, y: 4, m: 0, n: 0 },
        { id: 9001, name: '荒野狼', x: 1, y: 4, m: 0, n: 0 },
      ] },
  ];
  return m;
}

function defaultState() {
  return { maps: [defaultMap(), secondMap()] };
}

export class WorldStore {
  constructor(dataDir = process.env.EMPIRE_DATA_DIR || DEFAULT_DIR) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'world.json');
    const fresh = !fs.existsSync(this.file);
    this.state = this.#load();
    // 首次启动即落盘：world.json 是「后端自己填充数据」的可编辑入口
    if (fresh) this.save();
  }

  #load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!s.maps || !s.maps.length) return defaultState();
      // 迁移：老 world.json 缺少新协议的数据键时，用默认值补齐（已有键优先）。
      // 这样新增 r=40/41/42/55/80/105/83/84/87 的数据不用手工改运行时文件。
      const defs = defaultState().maps;
      s.maps = s.maps.map(m => {
        const d = defs.find(x => x.id === Number(m.id)) || defs[0];
        return { ...d, ...m };
      });
      return s;
    } catch {
      return defaultState();
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }

  getMap(id = 1) {
    return this.state.maps.find(m => m.id === Number(id)) || this.state.maps[0];
  }

  // 战斗推送触发器：.data/battle-trigger.json 存在即消费一次。
  // 用途：原服在客户端请求 r=35 后才回战斗开始；为了在真机上把战斗链路跑通，
  // 允许运维/调试往这个文件里写一份战斗参数，下一次 r=12 心跳直接携带
  // head=35 的战斗开始响应（客户端 bi.b case 32/35 → 进入战斗状态 28/21）。
  consumeBattleStart() {
    const file = path.join(this.dir, 'battle-trigger.json');
    if (!fs.existsSync(file)) return null;
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.unlinkSync(file);
      return data;
    } catch {
      try { fs.unlinkSync(file); } catch { /* ignore */ }
      return null;
    }
  }

  // 从 tile id 查目录条目（含 cols/rows），供 protocol.coScene 编码用
  tileDescriptor(id) {
    return TILE_CATALOG.find(t => t.id === Number(id)) || null;
  }

  // 把地图的 tile id 列表展开成编码所需的 {id,cols,rows}
  tileSet(map) {
    return (map.tiles || []).map(t => {
      // 已是 {id,cols,rows} 对象 → 直接用；数字 id → 查目录
      if (t && typeof t === 'object') return { id: t.id, cols: t.cols ?? 1, rows: t.rows ?? 1 };
      const d = this.tileDescriptor(t);
      return d ? { id: d.id, cols: d.cols, rows: d.rows } : { id: t, cols: 1, rows: 1 };
    });
  }

  // 角色移动：更新位置（服务端权威）
  move(mapId, x, y, dir) {
    const map = this.getMap(mapId);
    if (!map) return null;
    map.spawn = { x, y, dir };
    this.save();
    return map.spawn;
  }

  // 读取地图的 PNG 资源（bit20 段下发用）
  mapResources(map) {
    const assetsDir = path.join(HERE, '..', 'assets');
    return (map.resources || []).flatMap(r => {
      try {
        const png = fs.readFileSync(path.join(assetsDir, r.file));
        return [{ id: r.id, png }];
      } catch { return []; }
    });
  }

  // 读取 ap 装饰的多帧 PNG（bit19 / ai.k 段下发用 → co.w[id][j]）
  propResources(map) {
    const assetsDir = path.join(HERE, '..', 'assets');
    const ids = [...new Set((map.props || []).map(p => Number(p.id)))];
    return ids.flatMap(id => {
      const entry = PROP_CATALOG.find(p => p.id === id);
      if (!entry) return [];
      const frames = (entry.files || []).flatMap((file, k) => {
        try { return [{ j: k + 1, png: fs.readFileSync(path.join(assetsDir, file)) }]; }
        catch { return []; }
      });
      return frames.length ? [{ id, frames }] : [];
    });
  }

  stats() {
    return {
      maps: this.state.maps.length,
      tiles: TILE_CATALOG.length,
      props: PROP_CATALOG.length,
      file: this.file,
    };
  }
}

export const world = new WorldStore();
