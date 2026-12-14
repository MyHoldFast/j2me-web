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
import { branding } from './branding.js';
import { validateContent } from './contentPack.js';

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
  { id: 9004, w: 104,h: 80,  kind: 'gate',     desc: '金色传送门 [spr 11176，4 帧脉冲]', files: ['real_gate_1.png','real_gate_2.png','real_gate_3.png','real_gate_4.png'] },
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
    { id: 447, cols: 6, rows: 12, walk: false },  // L14-85 水波（不可走）
    { id: 491, cols: 4, rows: 2 },   // L86-93 石板路（JAR /m/6k 内置）
    // 以下主题地面贴图从 APK 的 world 大地图实抽，服务端经 bit20 下发
    { id: 500, cols: 4, rows: 2 },   // L94-101 城堡区沙地
    { id: 510, cols: 4, rows: 2 },   // L102-109 荒村区荒地
  ];
  const grid = [];
  for (let y = 0; y < 12; y++) {
    const row = [];
    for (let x = 0; x < 16; x++) {
      // ★ 战斗背景＝客户端用当前 co 的贴图铺底（ab.paint），而战斗镜头可能落在
      //   地图边缘/角落（客户端把战斗站位坐标当成地图像素传给了 co.a(bx)）。
      //   所以整张地图都铺成草地/石板路，水面只留右上角 2x2 小块，避免战斗底板
      //   出现突兀的碎石/水面纹理。
      if (x >= 14 && y <= 1) row.push(14 + (x * 3 + y * 5) % 12);   // 右上角小水塘
      else if (x === 8 || y === 6) row.push(86 + (x + y) % 8);       // 十字石板路
      else if (x >= 13 && y <= 2) row.push(94 + (x - 13) % 4 + (y % 2) * 4); // 右上城堡区
      else row.push((x * 7 + y * 3) % 14);                           // 其余草地
    }
    grid.push(row);
  }
  return {
    id: 1,
    name: branding.product.defaultMapName,
    tiles,
    width: 16,
    height: 12,
    layers: 1,
    grid,
    // 角色初始位置（bv.J/K/L，单位=像素，1格=24px）
    spawn: { x: 48, y: 48, dir: 0 },     // 格子(2,2)：纯草地(d2=52)，避开水塘/边界
    entry: { x: 48, y: 48, dir: 0 },     // 每个玩家登录时的固定出生点（与 map.spawn 解耦）
    npcs: [
      { id: 8001, name: '商人', modelId: 1, x: 120, y: 100 },
    ],
    // 地图物件（r13 bit13 → ba.a(dis,1)；bp.a(ba) @ bp.java:806）
    // b=3：玩家走到相邻格自动触发（ba.f() @ ba.java:280）；
    // actions 里的条目由 bp case 9 生成 ce 战斗实体（ce.b(x,y,owner,monsterId)）。
    bas: [
      // 荒村长者：与 bit3 NPC 实体同一格 (7,6)，走到旁边即可对话。
      // ★ sprite(bz)=212（人形）。不要用 1：id 1 的 /ani 切片引用的帧是 9001-9003
      //   （npc_90xx 贴图，只有 bx 实体那条路能加载），ba 物件拿不到 → bg=null → 地图上不可见。
      //   212/216/300/312/401 这些 id 的帧引用在 /ani 里能解析，实测可见。
      // 交互字段（bp.a(ba) @ bp.java:806）：
      //   g  = 窗口开场白；e/f = 子菜单标题/正文（ba.b 要求两者都非空）
      //   type=1 → C=1，客户端在头顶画感叹号（v.java:500 任务提示）
      //   kind=0 → 白色 NPC 名字；kind=3 → 红色怪物名字
      // ★ b=0（不是 3）：ba.f():291 用 `b == 3` 决定交互后是否 e() 隐藏 1000 帧。
      //   怪物必须是 3（原版战斗后消失、约 50s 重生）；NPC 用 0 才能对话后常驻。
      { id: 8002, name: '荒村长者', kind: 0, type: 1, x: 7,      y: 6, b: 0, J: true, F: true,
        sprite: 212, d: '荒村长者', e: '与荒村长者对话', f: '最近荒野狼成群出没，出村时要小心。',
        g: '年轻的旅人，欢迎来到荒村。',
        // 任务定义经 r13 bit14 下发（missionSegment），NPC 侧只挂 id
        questIds: [1003, 1004] },
      // ★ 商人同样必须是 ba 实体（r13 bit13）才会出现在地图上。
      //   过去它只挂在 bit3，而 bit3 在客户端是**已接任务列表 az.aj**（ai.java:5158），
      //   那些字节会被当任务定义解析成垃圾条目 —— 12-13 已把 bit3 改为下发任务列表，
      //   NPC 一律走 bit13。坐标取 npcs 里的像素位 (120,100) ÷ 24 = 格 (5,4)。
      { id: 8001, name: '商人', kind: 0, type: 0, x: 5, y: 4, b: 0, J: true, F: true,
        sprite: 212, d: '商人', e: '买东西', f: '走过路过不要错过，便宜卖了。',
        g: '商人', shopId: 1001, questIds: [1001, 1002], options: [], actions: [], extra: [] },
      // ★ 这里只放 NPC；怪物走下面 mobs（mobToBaObject 生成 bj=1、
      //   p[0]=怪物组 id 的 ba，客户端自己判碰撞并发起战斗）。
    ],
    // 地图怪物：原版 bit13 ba 物件（bj=1），碰撞/开战全部由客户端完成。
    //   - 玩家走到怪物格：bi.java:4742 `bp.a = ai.a(ba, 方向)` → 节点 31 → ai.C
    //   - 怪物游走到玩家身边：ba.f() @ ba.java:291（曼哈顿 ≤1）
    // 服务端只负责摆位置、模型、r13 bit16/bit17 战斗数据，不做碰撞检测。
    // sprite：客户端本地模型 id（/ani 表内）；401 是骑乘/飞行大模型。
    // range：客户端本地游走范围（±格），由 ba.f() 每 2~5 秒随机走一步。
    // groupId：写到 ba 的 p[0]，客户端 bp 节点 31 直接拿它调 ai.C(组 id)。
    // 世界地图（r=90）上的位置/等级区间
    mapX: 70, mapY: 120, levelMin: 1, levelMax: 10,
    mobs: [
      { id: 1001, name: '荒野狼', sprite: 401, range: 1, x: 5, y: 4, level: 3, groupId: 1 },
      // ★ 同图多组示例：山贼用 groupId 2，ba 的 p[0]=2 → ai.C(2) 拉第二组
      { id: 1002, name: '山贼', sprite: 212, range: 0, x: 12, y: 3, level: 4, groupId: 2, w: 0 },
    ],
    // r13 bit16：怪物组（ai.i）——成员引用 bit17 的定义 id
    monsterGroups: [
      { id: 1, bC: 0, members: [{ id: 5001, flag: 0 }, { id: 5002, flag: 1 }] },
      { id: 2, bC: 0, members: [{ id: 5101, flag: 0 }] },
    ],
    // r13 bit17：怪物定义（ai.h）
    // ★ 战斗模型由 ab.java:113 的 ai.v(单位id) 决定：
    //   9000-9499 → bx.b(true)（玩家样式：bt/bv/造型，和地图模型完全不同）
    //   9500-9999 → bx.c(true)（按 bz 低/高字节取职业模型）
    //   其它      → ar.a(bz, ...)（用完整 bz 加载和地图同一个模型）
    //   所以怪物定义 id 必须避开 9000-9999，并让 bz = mobs[].sprite，
    //   战斗里才会长得和地图上一样。
    monsterDefs: [
      // drops：万分比概率（10000 = 必掉）。字段说明见 CONTENT.md §4.2
      { id: 5001, name: '荒野狼', bz: 401, bA: 0, level: 2, hp: 30, mp: 0,
        bt: 0, bv: 3, ax: 0, shorts: [2, 5, 0, 10, 0, 2, 2, 2, 0, 5, 0, 0, 0, 0, 0],
        drops: [
          { defId: 20001, chance: 3000, min: 1, max: 2 },   // 金创药 30%
          { defId: 20010, chance: 500, min: 1, max: 1 },    // 布衣 5%
        ] },
      { id: 5002, name: '荒野狼', bz: 401, bA: 0, level: 2, hp: 24, mp: 0,
        bt: 0, bv: 3, ax: 0, shorts: [2, 4, 0, 10, 0, 2, 2, 2, 0, 4, 0, 0, 0, 0, 0],
        drops: [
          { defId: 20001, chance: 2500, min: 1, max: 1 },
        ] },
      { id: 5101, name: '山贼', bz: 212, bA: 0, level: 4, hp: 60, mp: 0,
        bt: 0, bv: 3, ax: 0, shorts: [3, 7, 0, 12, 0, 3, 3, 3, 0, 7, 0, 0, 0, 0, 0],
        drops: [
          { defId: 10090, chance: 800, min: 1, max: 1 },    // 短剑 8%
          { defId: 20002, chance: 2000, min: 1, max: 1 },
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
    // 内置默认与 content/world.v2.json 保持一致：带 power1/power2 词条，
    // 否则 skills.resolveSkill 会退回默认伤害（内容团队没加载内容包时也能正常打架）。
    skills: [
      { id: 1, name: '基础剑术', kind: 'attack', attackType: 1, useMP: 0, round: 1, maxLevel: 9, power1: 60, powerValue1: 12, power2: 0, powerValue2: 0, hits: 1, crit: 0 },
      { id: 2, name: '烈火斩', kind: 'attack', attackType: 1, useMP: 12, round: 1, maxLevel: 9, power1: 60, powerValue1: 26, power2: 61, powerValue2: 8, hits: 1, crit: 0 },
      { id: 3, name: '疾风步', kind: 'attack', attackType: 2, useMP: 8, round: 1, maxLevel: 9, power1: 60, powerValue1: 18, power2: 61, powerValue2: 12, hits: 1, crit: 0 },
    ],
    // ── 任务/活动（V2 内容优先；V1 留空，交互时退回内置任务）──
    quests: [],
    activities: [],
    startingQuests: [],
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
  // 世界地图（r=90）上的位置/等级区间
  m.mapX = 160; m.mapY = 140; m.levelMin = 3; m.levelMax = 15;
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
  m.entry = { x: 48, y: 48, dir: 0 };   // 登录出生点（固定，不随 map.spawn 漂移）
  m.npcs = [{ id: 8102, name: '守林人', modelId: 2, x: 120, y: 120 }];
  m.props = [
    { id: 9007, frame: 1, gx: 3, gy: 3 },
    { id: 9001, frame: 1, gx: 12, gy: 9 },
  ];
  // 地图物件（r13 bit13 → ba.a(dis,1)）
  // ★ 每张图有自己的 NPC 和怪物组；id 不要跨图复用（客户端 h 表按 bk 全局注册）
  m.bas = [
    { id: 8102, name: '守林人', kind: 0, type: 1, x: 5, y: 5, b: 0, J: true, F: true,
      sprite: 212, d: '守林人', e: '与守林人对话', f: '林子深处的野猪最近很凶，当心点。',
      g: '外域不太平，往东走就是野猪林。',
      // ★ 12-13：options 的 id 必须是本图**怪物组 id**（客户端选中后执行 ai.C(p)，
      //   bp.java:285-296），q 必须为 0（否则走 az.h 任务状态位闸门被吞掉）。
      options: [{ id: 3, name: '野猪林·挑战', q: 0, r: 0 }], actions: [], extra: [] },
  ];
  m.mobs = [
    { id: 2001, name: '野猪', sprite: 701, range: 1, x: 9, y: 7, level: 4, groupId: 3, w: 1 },
  ];
  m.monsterGroups = [
    { id: 3, bC: 0, members: [{ id: 5201, flag: 0 }, { id: 5202, flag: 1 }] },
  ];
  m.monsterDefs = [
    { id: 5201, name: '野猪', bz: 701, bA: 0, level: 4, hp: 60, mp: 0,
      bt: 0, bv: 3, ax: 0, shorts: [3, 6, 0, 12, 0, 3, 3, 3, 0, 6, 0, 0, 0, 0, 0] },
    { id: 5202, name: '野猪', bz: 701, bA: 0, level: 4, hp: 50, mp: 0,
      bt: 0, bv: 3, ax: 0, shorts: [3, 5, 0, 12, 0, 3, 3, 3, 0, 5, 0, 0, 0, 0, 0] },
  ];
  return m;
}

function defaultState() {
  return { maps: [defaultMap(), secondMap()] };
}


// ── V2 内容 → 运行时地图（游戏端只消费，不反向写入创作台数据）──
// V2: 全局 catalogs + 地图 placements 引用；运行时仍是 v1 结构，handler 无需改动。
function isWorldV2(s) {
  return !!s && typeof s === 'object' && s.version === 2 && s.catalogs && Array.isArray(s.maps);
}

/**
 * NPC 菜单条目 → 线上 ba 的 options / extra 两组。
 *
 * ★ 12-13 复核修正（bp.java:877-905 / bp.java:285-296 / bp.java:1394 / az.java:426）：
 *   - **options**（线上 ba.o/p/q/r）是客户端 **type-31 菜单节点**：
 *       选中后执行 `ai.C(p)`（bp.java:285-296）→ p 被当作**怪物组 id**，
 *       经 ce type50 进场握手开战；所以 p 里绝不能放商店/任务/活动 id。
 *       条目可用条件 `ba.b(ba,n)`：p>0 且 o 文本非空（ba.java:403-418）。
 *       可见性闸门 `bp.a(q,r)`：`q == 0` 恒可见，否则 `az.h(q) == r`（bp.java:1394），
 *       而 `az.h` 读的是客户端任务状态位图（az.java:426，越界返回 -1）——
 *       旧实现把 q 当「语义标记」填 1/2/3，就是把条目挂在不存在/错位的任务位上，
 *       菜单要么空白，要么点下去拿商店 id 去开战。这就是「NPC 菜单是死的」的真因，
 *       而不是字段顺序错（baSegment 与 ba.a(dis,1) 是逐字节吻合的，
 *       见 test/npc-menu.test.js 的对拍）。
 *   - **extra**（线上 ba.s/t/u/v）是 **type-40 节点** → `bi.a(t)` 的
 *     内置窗口分发表（bi.java:5605+，代号表见 PROTOCOL.md §12.3）。
 *
 * 内容包字段：`attackGroupIds`（可打的怪物组）、`windows`（[{name, code, u?, v?}]）。
 */
export function npcMenuRows(d = {}, cat = {}) {
  const find = (list, id) => (list || []).find(x => Number(x.id) === Number(id));
  const options = [];
  for (const gid of d.attackGroupIds || []) {
    const g = find(cat.monsterGroups, gid);
    if (!g) continue;
    options.push({ id: Number(g.id), name: g.name || d.attackLabel || '挑战', q: 0, r: 0 });
  }
  const extra = [];
  for (const w of d.windows || []) {
    const code = Number(w.code ?? w.t) || 0;
    if (code <= 0 || !w.name) continue;             // ba.c(ba,n) 要求 t>0 且文本非空
    extra.push({ name: String(w.name), id: code, u: Number(w.u) || 0, v: Number(w.v) || 0 });
  }
  // 商店 NPC：客户端选中 ba.extra 后走 bp(40) → bi.a(short id) → r=80&shop=<id>
  // （bp.java:320-324）。id 用商店 id（如 1001），服务端 handleShop 按它出商品。
  // 没有这一项时，商人只会“对话”，客户端里根本没有商店入口。
  if (Number(d.shopId) > 0) {
    const shop = find(cat.shops, d.shopId);
    extra.push({ name: shop?.name || '商店', id: Number(d.shopId), u: 0, v: 0 });
  }
  // 显式覆盖（老内容包直接写 options/extra 时保持原样）
  if (d.options?.length) options.splice(0, options.length, ...d.options);
  if (d.extra?.length) extra.splice(0, extra.length, ...d.extra);
  return { options, extra };
}

function shopItemsFor(mapId, catalogs) {
  const shop = (catalogs.shops || []).find(s => Number(s.mapId) === Number(mapId));
  if (!shop) return [];
  return (shop.items || []).flatMap((ref, i) => {
    const t = (catalogs.items || []).find(x => Number(x.id) === Number(ref.itemId));
    if (!t) return [];
    return [{
      ...t, slot: Number(t.slot ?? 20 + i), n: Number(ref.count ?? 1),
      v1: Number(ref.price ?? 0), v2: 1, v3: 0,
      stock: ref.stock, restockSec: ref.restockSec, shopId: shop.id,
      sellRate: shop.sellRate, currency: shop.currency, currencyItemId: shop.currencyItemId,
    }];
  });
}

function denormalizeV2(content) {
  const cat = content.catalogs || {};
  const pd = content.playerDefaults || {};
  const byId = (list, id) => (list || []).find(x => Number(x.id) === Number(id));
  return {
    maps: (content.maps || []).map(m => {
      const pl = m.placements || {};
      const legacy = m.legacy && typeof m.legacy === 'object' ? m.legacy : {};
      const map = {
        ...legacy,
        id: m.id, name: m.name,
        width: m.width, height: m.height, layers: m.layers ?? 1,
        tiles: m.tiles, grid: m.grid,
        spawn: m.spawn || m.entry, entry: m.entry,
        mapX: m.world?.x ?? 0, mapY: m.world?.y ?? 0,
        levelMin: m.world?.levelMin ?? 1, levelMax: m.world?.levelMax ?? 10,
        resources: m.resources || [],
        bas: [], mobs: [], props: [], npcs: [],
        monsterGroups: cat.monsterGroups || [],
        monsterDefs: cat.monsters || [],
        inventory: pd.inventory || [],
        equipment: pd.equipment || [],
        warehouse: pd.warehouse || [],
        // 完整技能定义优先；老内容只有 playerDefaults.skills（id/name/value）。
        skills: (cat.skills && cat.skills.length) ? cat.skills : (pd.skills || []),
        quests: cat.quests || [],
        activities: cat.activities || [],
        startingQuests: pd.quests || [],
        profile: pd.profile || {},
        shopItems: shopItemsFor(m.id, cat),
        portals: pl.portals || [],
      };
      // bit3 场景实体
      map.npcs = (pl.npcs || []).map(p => {
        const d = byId(cat.npcs, p.npcId) || {};
        return { id: d.id ?? p.npcId, name: d.name ?? '', modelId: d.modelId ?? d.sprite ?? 0, x: p.x, y: p.y };
      });
      // NPC 摆放也要进 ba 表，否则客户端只有贴图：对话/商店/任务/活动菜单全丢。
      // 之前只有 placements.objects(kind=npc) 才生成 ba，V2 内容包默认走 placements.npcs。
      // ★ ba 的 bp/bq 是**格坐标**（baSegment 发 u8，客户端 bx.b(byte,byte) 里 bp=e、
      //   br=bp*24）；内容包 placements 用的是像素坐标，必须 /24，否则 NPC 被画到
      //   格 (144,24) 这种地图外位置，靠近交互永远「没有人」。
      const tileOf = v => Math.max(0, Math.floor((Number(v) || 0) / 24));
      const npcInObjects = new Set((pl.objects || [])
        .filter(o => o.kind === 'npc')
        .map(o => Number(o.refId)));
      for (const p of pl.npcs || []) {
        if (npcInObjects.has(Number(p.npcId))) continue;
        const d = byId(cat.npcs, p.npcId);
        if (!d) continue;
        const { options, extra } = npcMenuRows(d, cat);
        map.bas.push({
          id: Number(d.id) || Number(p.npcId), name: d.name ?? '', kind: 0,
          type: d.type ?? 0, x: tileOf(p.x), y: tileOf(p.y), b: 0, J: true, F: true,
          sprite: d.sprite ?? d.modelId ?? 0,
          d: d.dialogue?.d ?? '', e: d.dialogue?.e ?? '', f: d.dialogue?.f ?? '', g: d.dialogue?.g ?? '',
          shopId: d.shopId, questIds: d.questIds || [], activityIds: d.activityIds || [],
          options, actions: d.actions || [], extra,
        });
      }
      // ba 物件（NPC + 可复用交互物）
      for (const o of pl.objects || []) {
        if (o.kind === 'npc') {
          const d = byId(cat.npcs, o.refId);
          if (!d) continue;
          // ★ 同一个 NPC 可能同时出现在 placements.npcs 与 placements.objects(kind=npc)，
          //   上面会跳过前者、只走这里，所以菜单条目必须在这里同样生成，
          //   否则 attackGroupIds/windows 在真实内容包里根本不生效。
          const menu = npcMenuRows(d, cat);
          map.bas.push({
            id: d.id, name: d.name, kind: 0, type: d.type ?? 0, x: tileOf(o.x), y: tileOf(o.y),
            b: 0, J: true, F: true, sprite: d.sprite,
            d: d.dialogue?.d ?? '', e: d.dialogue?.e ?? '', f: d.dialogue?.f ?? '', g: d.dialogue?.g ?? '',
            shopId: d.shopId, questIds: d.questIds || [], activityIds: d.activityIds || [],
            options: menu.options, actions: d.actions || [], extra: menu.extra,
          });
        } else {
          const d = byId(cat.objects, o.refId);
          if (!d) continue;
          map.bas.push({
            id: o.instanceId ?? d.id, name: d.name, kind: d.kind, type: d.type ?? 0,
            x: tileOf(o.x), y: tileOf(o.y), b: d.b, J: true, F: true, sprite: d.sprite,
            d: d.dialogue?.d ?? '', e: d.dialogue?.e ?? '', f: d.dialogue?.f ?? '', g: d.dialogue?.g ?? '',
            options: d.options || [], actions: d.actions || [], extra: [],
          });
        }
      }
      // 怪物摆放：地图模型/等级可覆盖组内定义
      map.mobs = (pl.mobs || []).map(p => {
        const g = byId(cat.monsterGroups, p.groupId);
        const first = g ? byId(cat.monsters, g.members?.[0]?.id) : null;
        return {
          id: p.instanceId, name: first?.name ?? '怪物',
          sprite: p.model ?? first?.bz ?? 401,
          range: p.range ?? 0, x: p.x, y: p.y,
          level: p.level ?? first?.level ?? 1,
          groupId: p.groupId, w: p.w ?? 1,
        };
      });
      // 装饰 + 传送门自动补 gate 视觉
      map.props = (pl.props || []).map(p => ({
        id: p.propId, gx: p.gx, gy: p.gy, frame: p.frame ?? 1, anim: !!p.anim,
      }));
      for (const portal of pl.portals || []) {
        const def = byId(cat.portals, portal.portalId);
        const gateId = def?.gatePropId ?? 9004;
        const animated = (def?.animation ?? 'pulse') === 'pulse';
        const existing = map.props.find(p => Number(p.id) === Number(gateId)
          && Number(p.gx) === Number(portal.x) && Number(p.gy) === Number(portal.y));
        if (existing) existing.anim = animated;
        else map.props.push({ id: gateId, gx: portal.x, gy: portal.y, frame: 1, anim: animated });
      }
      return map;
    }),
  };
}

export class WorldStore {
  constructor(dataDir = process.env.EMPIRE_DATA_DIR || DEFAULT_DIR) {
    this.dir = dataDir;
    // EMPIRE_CONTENT_FILE 可直接指向一份 V2 内容包（content/world.v2.json），
    // 不覆盖 .data/world.json；V2 的 save() 是 no-op，不会把内容写回去。
    this.file = process.env.EMPIRE_CONTENT_FILE
      ? path.resolve(process.env.EMPIRE_CONTENT_FILE)
      : path.join(dataDir, 'world.json');
    // 创作台通过 APK 资源导入的装饰条目（PROP_CATALOG 的扩展，缺省为空）。
    this.customPropsFile = path.join(dataDir, 'props.json');
    this.customProps = this.#loadCustomProps();
    const fresh = !fs.existsSync(this.file);
    this.isV2 = false;
    this.content = null;
    this.state = this.#load();
    // 首次启动即落盘：world.json 是「后端自己填充数据」的可编辑入口
    if (fresh) this.save();
  }

  /**
   * 内容漂移检测（12-13 回归调研）。
   *
   * ★ 加载优先级是 `EMPIRE_CONTENT_FILE` > `<EMPIRE_DATA_DIR>/world.json` > 内置默认。
   *   `server/.data/world.json` 一旦存在就是**运行时的权威内容**，会静默压住
   *   `content/world.v2.json` 的编辑与 `world.js` 内置默认的改动——本轮就踩过两次：
   *   改了 NPC 菜单条目，r13 里却始终看不到，最后发现加载的是 Dec 7 的旧 dump。
   *   所以作者内容包更新得更晚时必须提示，别让人对着旧数据调新逻辑。
   *
   * @returns {string|null} 提示文案；无漂移时返回 null
   */
  driftWarning() {
    const pack = path.join(HERE, '..', 'content', 'world.v2.json');
    if (path.resolve(this.file) === path.resolve(pack)) return null;
    let a; let b;
    try {
      a = fs.statSync(pack).mtimeMs;
      b = fs.statSync(this.file).mtimeMs;
    } catch { return null; }
    if (a <= b) return null;
    const age = Math.round((a - b) / 3600_000);
    return `内容包 ${path.relative(path.join(HERE, '..'), pack)} 比运行内容 ${path.relative(path.join(HERE, '..'), this.file)} 新 ${age}h：`
      + '运行时以后者为准，改动不会生效。删除旧 dump 或设 EMPIRE_CONTENT_FILE 指向内容包。';
  }

  #loadCustomProps() {    try {
      const list = JSON.parse(fs.readFileSync(this.customPropsFile, 'utf8'));
      return Array.isArray(list) ? list.filter(p => p && Number.isInteger(Number(p.id))) : [];
    } catch {
      return [];
    }
  }

  #load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      // ★ V2 是创作台产出的权威内容；运行时地图由它展开，绝不反向覆盖。
      if (isWorldV2(s)) {
        this.isV2 = true;
        this.content = s;
        // 启动即校验内容引用；错误只告警不阻塞（内容人员可以边填边跑）。
        const check = validateContent(s);
        if (check.errors.length) {
          console.warn(`[content] ${check.errors.length} 个引用错误（npm run content:check 查看详情）`);
          for (const e of check.errors.slice(0, 10)) console.warn('  -', e);
        }
        if (check.warnings.length) {
          console.warn(`[content] ${check.warnings.length} 个提示`);
          for (const w of check.warnings.slice(0, 5)) console.warn('  -', w);
        }
        return denormalizeV2(s);
      }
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
    // V2 数据由创作台写入；游戏端运行期的 spawn/游走/会话状态不落盘到内容文件。
    // （玩家权威坐标在 positions.json，地图内容改动请在创作台保存。）
    if (this.isV2) return;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }

  /** 传送门查询：像素坐标 → 所在格子的 portal。 */
  portalAt(mapId, x, y) {
    const map = this.getMap(mapId);
    if (!map || !Array.isArray(map.portals) || !map.portals.length) return null;
    const gx = Math.floor((x ?? 0) / 24);
    const gy = Math.floor((y ?? 0) / 24);
    return map.portals.find(p => Number(p.x) === gx && Number(p.y) === gy) || null;
  }

  getMap(id = 1) {
    return this.state.maps.find(m => m.id === Number(id)) || this.state.maps[0];
  }

  // 全部地图（r=90 世界地图列表用）
  allMaps() {
    return this.state.maps;
  }

  /** V2 内容目录（技能/任务/活动/商店等）；V1 返回 null。 */
  catalogs() {
    return this.isV2 ? (this.content?.catalogs || null) : null;
  }

  questDefs() {
    return this.catalogs()?.quests || null;
  }

  activityDefs() {
    return this.catalogs()?.activities || null;
  }

  skillDefs() {
    return this.catalogs()?.skills || null;
  }

  startingQuestIds() {
    return this.content?.playerDefaults?.quests || [];
  }

  /** 内容摘要（日志/健康检查/创作台用） */
  contentStats() {
    const cat = this.catalogs();
    return {
      version: this.isV2 ? 2 : 1,
      maps: this.state.maps.length,
      monsters: cat?.monsters?.length ?? null,
      monsterGroups: cat?.monsterGroups?.length ?? null,
      items: cat?.items?.length ?? null,
      equipment: cat?.equipment?.length ?? null,
      skills: cat?.skills?.length ?? null,
      quests: cat?.quests?.length ?? null,
      activities: cat?.activities?.length ?? null,
      shops: cat?.shops?.length ?? null,
      npcs: cat?.npcs?.length ?? null,
      objects: cat?.objects?.length ?? null,
      portals: cat?.portals?.length ?? null,
    };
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

  // ── 碰撞（mock 可行走层）──
  // 我们的地图体系：map.tiles 是图块组（cols×rows 展开成 grid 里的索引），
  // map.grid[y][x] 是“展开后的图块索引”。这里按图块组声明 walk:false 的（目前是水面）
  // 判定不可走；后续接真实 d.dat/.tij 碰撞数据时，把这里替换成位图查询即可。
  isWalkable(map, x, y) {
    if (!map) return false;
    const w = map.width ?? 16, h = map.height ?? 12;
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const idx = map.grid?.[y]?.[x];
    if (idx == null) return false;
    let base = 0;
    for (const t of (map.tiles || [])) {
      const count = (t.cols ?? 1) * (t.rows ?? 1);
      if (idx >= base && idx < base + count) return t.walk !== false;
      base += count;
    }
    return true;   // 未声明图块组的索引默认可走
  }

  // 怪物游走：每次心跳有概率让地图上的怪移动一格（客户端在下一次 r13 看到新坐标）。
  // 只做小范围游走，避免离开出生区域/走进不可走格；真实寻路等后续逆向地图碰撞再做。
  wanderMobs(mapId = 1, chance = 0.5) {
    const map = this.getMap(mapId);
    if (!map || !Array.isArray(map.mobs) || map.mobs.length === 0) return;
    let moved = false;
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const mob of map.mobs) {
      if (Math.random() > chance) continue;
      const home = mob.home || (mob.home = { x: mob.x, y: mob.y });
      let nx = mob.x, ny = mob.y, nd = mob.dir ?? 0;
      const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
      for (const k of order) {
        const [dx, dy] = DIRS[k];
        const tx = mob.x + dx, ty = mob.y + dy;
        if (Math.abs(tx - home.x) > 3 || Math.abs(ty - home.y) > 3) continue;
        if (!this.isWalkable(map, tx, ty)) continue;   // 碰撞：不能走进水/地图外
        nx = tx; ny = ty; nd = dx > 0 ? 0 : dx < 0 ? 1 : dy > 0 ? 2 : 3;
        break;
      }
      if (nx === mob.x && ny === mob.y) continue;
      mob.x = nx; mob.y = ny; mob.dir = nd;
      moved = true;
    }
    if (moved) this.save();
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

  // 内置 + 创作台导入的装饰目录（后者来自 .data/props.json）
  propCatalog() {
    return [...PROP_CATALOG, ...this.customProps];
  }

  // 读取 ap 装饰的多帧 PNG（bit19 / ai.k 段下发用 → co.w[id][j]）
  propResources(map) {
    const assetsDir = path.join(HERE, '..', 'assets');
    const ids = [...new Set((map.props || []).map(p => Number(p.id)))];
    const catalog = this.propCatalog();
    return ids.flatMap(id => {
      const entry = catalog.find(p => p.id === id);
      if (!entry) return [];
      const frames = (entry.files || []).flatMap((file, k) => {
        try { return [{ j: k + 1, png: fs.readFileSync(path.join(assetsDir, file)) }]; }
        catch { return []; }
      });
      return frames.length ? [{ id, frames }] : [];
    });
  }

  /** 用 PG 里的地图数据替换内存地图（启动时调用；行可直接是对象或 JSON 字符串） */
  applyDbMaps(rows = [], opts = {}) {
    const list = (Array.isArray(rows) ? rows : [])
      .map(r => (typeof r === 'string' ? JSON.parse(r) : r))
      .filter(m => m && Number(m.id) > 0);
    if (!list.length) return 0;
    // ★ PG 是权威地图，但内容包里可能有「库里没有」的图（如 121 家园，
    //   客户端 Home 菜单硬编码 ce type4 m=121）。生产启动时传
    //   `{ mergeContentOnly: true }`，只补库里没有的 id，不覆盖已有图。
    //   默认关闭：单测/导出等场景要求 applyDbMaps 严格等于入参。
    if (opts.mergeContentOnly) {
      try {
        const packFile = process.env.EMPIRE_CONTENT_FILE
          || path.join(HERE, '..', 'content', 'world.v2.json');
        const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
        if (isWorldV2(pack)) {
          const have = new Set(list.map(m => Number(m.id)));
          for (const m of denormalizeV2(pack).maps) {
            if (!have.has(Number(m.id))) list.push(m);
          }
        }
      } catch { /* 内容包不存在时只跑 PG 地图 */ }
    }
    this.state.maps = list;
    return this.state.maps.length;
  }

  /** 导出当前地图（给 PG 播种用） */
  snapshotMaps() {
    return this.state.maps.map(m => JSON.parse(JSON.stringify(m)));
  }

  stats() {
    return {
      maps: this.state.maps.length,
      tiles: TILE_CATALOG.length,
      props: this.propCatalog().length,
      file: this.file,
    };
  }
}

export const world = new WorldStore();
