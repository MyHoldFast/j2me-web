import type { PropCatalogEntry, TileGroup } from './types';

// 与游戏服务端 server/src/world.js 的 TILE_CATALOG / PROP_CATALOG 保持一致。
// 游戏端只消费 world.json；这里是创作台侧的素材目录（用于下拉/预览/色彩）。
export const TILE_CATALOG: TileGroup[] = [
  { id: 362, cols: 1, rows: 1, kind: 'grass', desc: '纯草地' },
  { id: 398, cols: 2, rows: 2, kind: 'grass',     desc: '无缝草地（48×48 原生）' },
  { id: 399, cols: 7, rows: 2, kind: 'grass', desc: '草地+碎石变化' },
  { id: 400, cols: 4, rows: 3, kind: 'transition', desc: '草地/沙地过渡' },
  { id: 401, cols: 2, rows: 2, kind: 'sand', desc: '沙地' },
  { id: 407, cols: 9, rows: 3, kind: 'sandstone', desc: '沙石砖' },
  { id: 447, cols: 6, rows: 12, kind: 'water', desc: '水面波纹', walk: false },
  { id: 491, cols: 4, rows: 2, kind: 'road', desc: '石板路' },
  { id: 492, cols: 4, rows: 2, kind: 'road', desc: '石板路变体' },
  { id: 516, cols: 4, rows: 2, kind: 'brick', desc: '砖路' },
  { id: 517, cols: 4, rows: 2, kind: 'brick', desc: '砖路变体' },
  { id: 500, cols: 4, rows: 2, kind: 'sand', desc: 'APK 沙地资源（map.resources 覆盖）' },
  { id: 510, cols: 4, rows: 2, kind: 'sandstone', desc: 'APK 沙石资源（map.resources 覆盖）' },
  // 服务端 PNG（r13 bit20）下发的单格无缝瓦片，由 tools/make-seamless-tile.py 生成。
  { id: 601, cols: 1, rows: 1, kind: 'road', desc: '无缝石板路（服务端 PNG）' },
];

/**
 * /m/5k = [u16 count][u16 tileId]×count；数组下标就是 /m/6k 的 PNG 序号。
 * 客户端 co.q 用 tileId 反查这个下标，所以这里就是“tile id → 真实瓦片”的唯一映射。
 * 未登记的 id（例如 APK 自定义 500/510）没有预览图，编辑器回落色块。
 */
export const M6K_TILE_INDEX: Record<number, number> = {
  3: 0, 12: 1, 357: 2, 358: 3, 359: 4, 361: 5, 362: 6, 364: 7, 365: 8,
  366: 9, 367: 10, 374: 11, 377: 12, 378: 13, 379: 14, 380: 15, 394: 16,
  395: 17, 398: 18, 399: 19, 400: 20, 401: 21, 406: 22, 407: 23, 445: 24,
  447: 25, 448: 26, 449: 27, 450: 28, 454: 29, 455: 30, 459: 31, 460: 32,
  461: 33, 462: 34, 463: 35, 467: 36, 487: 37, 488: 38, 489: 39, 490: 40,
  491: 41, 492: 42, 516: 43, 517: 44,
};

export const PROP_CATALOG: PropCatalogEntry[] = [
  { id: 9001, w: 0, h: 0, kind: 'sheet', desc: '建筑部件图集（未合成，暂不直接放置）', files: [], unsupported: '88×72 是屋顶/墙/轮子的部件图集，需要先合成建筑 prefab' },
  { id: 9002, w: 24, h: 32, kind: 'chest', desc: '资源宝箱（绿色单帧）', files: ['sprites/chest_green.png'] },
  { id: 9003, w: 40, h: 46, kind: 'castle', desc: '城堡图标 [icon_castle]', files: ['sprites/castle.png'] },
  { id: 9004, w: 52, h: 80, kind: 'gate', desc: '金色传送门（左门单帧，4 帧脉冲）', files: ['sprites/gate_left_1.png', 'sprites/gate_left_2.png', 'sprites/gate_left_3.png', 'sprites/gate_left_4.png'] },
  { id: 9005, w: 0, h: 0, kind: 'sheet', desc: '巨龙分件图集（未合成，暂不直接放置）', files: [], unsupported: '90×95 是翅膀/尾巴/头等分件，需要按骨骼或帧合成' },
  {
    id: 9006, w: 14, h: 16, kind: 'gem', desc: '宝石(4色) [spr 513-516]',
    files: ['sprites/gem_red.png', 'sprites/gem_green.png', 'sprites/gem_blue.png', 'sprites/gem_purple.png'],
  },
  { id: 9007, w: 24, h: 24, kind: 'npc', desc: 'NPC 头像 [spr 6000]', files: ['sprites/npc_face.png'] },
];

/** JAR /ani 内实测可加载的地图与战斗模型 id */
export const MODEL_IDS = [212, 216, 300, 312, 401, 701, 9001, 9002, 9003];

export const TILE_PX = 24;
