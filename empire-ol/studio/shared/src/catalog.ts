import type { PropCatalogEntry, TileGroup } from './types';

// 与游戏服务端 server/src/world.js 的 TILE_CATALOG / PROP_CATALOG 保持一致。
// 游戏端只消费 world.json；这里是创作台侧的素材目录（用于下拉/预览/色彩）。
export const TILE_CATALOG: TileGroup[] = [
  { id: 362, cols: 1, rows: 1, kind: 'grass', desc: '纯草地' },
  { id: 399, cols: 7, rows: 2, kind: 'grass', desc: '草地+碎石变化' },
  { id: 401, cols: 2, rows: 2, kind: 'sand', desc: '沙地' },
  { id: 407, cols: 9, rows: 3, kind: 'sandstone', desc: '沙石砖' },
  { id: 447, cols: 6, rows: 12, kind: 'water', desc: '水面波纹', walk: false },
  { id: 491, cols: 4, rows: 2, kind: 'road', desc: '石板路' },
  { id: 492, cols: 4, rows: 2, kind: 'road', desc: '石板路变体' },
  { id: 516, cols: 4, rows: 2, kind: 'brick', desc: '砖路' },
  { id: 517, cols: 4, rows: 2, kind: 'brick', desc: '砖路变体' },
];

export const PROP_CATALOG: PropCatalogEntry[] = [
  { id: 9001, w: 88, h: 72, kind: 'building', desc: '建筑群(风车+矿车) [spr 11163]', files: ['real_building.png'] },
  { id: 9002, w: 48, h: 64, kind: 'chest', desc: '资源宝箱 [spr 11164]', files: ['real_chest.png'] },
  { id: 9003, w: 40, h: 46, kind: 'castle', desc: '城堡图标 [icon_castle]', files: ['real_castle.png'] },
  { id: 9004, w: 104, h: 80, kind: 'gate', desc: '金色传送门 [spr 11176，4 帧脉冲动画]', files: ['real_gate_1.png', 'real_gate_2.png', 'real_gate_3.png', 'real_gate_4.png'] },
  { id: 9005, w: 90, h: 95, kind: 'monster', desc: '巨龙 [spr 18755]', files: ['real_monster.png'] },
  {
    id: 9006, w: 14, h: 16, kind: 'gem', desc: '宝石(4色) [spr 513-516]',
    files: ['real_gem_red.png', 'real_gem_green.png', 'real_gem_blue.png', 'real_gem_purple.png'],
  },
  { id: 9007, w: 24, h: 24, kind: 'npc', desc: 'NPC 头像 [spr 6000]', files: ['real_npc.png'] },
];

/** JAR /ani 内实测可加载的地图与战斗模型 id */
export const MODEL_IDS = [212, 216, 300, 312, 401, 701, 9001, 9002, 9003];

export const TILE_PX = 24;
