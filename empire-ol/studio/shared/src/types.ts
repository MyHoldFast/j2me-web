// 创作台与游戏服务端共享的数据结构。
// 约定：GameMap 保留索引签名，避免逆向过程中新增的协议字段被 TS 丢弃。

/** 品牌配置（branding/branding.json）的公开视图，供创作台前端渲染。 */
export interface BrandingProduct {
  name: string;
  nameEn: string;
  fullName: string;
  fullNameEn: string;
  tagline: string;
  taglineEn: string;
  serverName: string;
  defaultPlayerName: string;
  defaultMapName: string;
  website: string;
  supportEmail: string;
}

export interface BrandingStudio {
  name: string;
  nameEn: string;
  description: string;
}

export interface BrandingLegal {
  copyright: string;
  company: string;
  companyEn: string;
  license: string;
  disclaimer: string;
}

export interface BrandingClient {
  midletName: string;
  vendor: string;
  description: string;
}

export interface BrandingView {
  id: string;
  product: BrandingProduct;
  studio: BrandingStudio;
  legal: BrandingLegal;
  theme: Record<string, string>;
  client: BrandingClient;
  /** key → 可直接访问的 URL（由创作台后端托管）。 */
  assets: Record<string, string>;
}

export interface Vec {
  x: number;
  y: number;
  dir: number;
}

export interface TileGroup {
  id: number;
  cols: number;
  rows: number;
  kind?: string;
  desc?: string;
  /** false = 不可走（水/墙等） */
  walk?: boolean;
  /** 创作台预览：从 server/assets 或 /m/6k 取真实 24×24 瓦片图集。 */
  preview?: { file?: string; tile?: number; cols?: number; rows?: number };
  [key: string]: unknown;
}

/** r13 bit13 的 ba 物件：NPC 与静态装饰/交互物。 */
export interface BaObject {
  id: number;
  name: string;
  /** 0 = NPC（白名），1 = 怪物（红名，走 mobs 生成） */
  kind: number;
  type?: number;
  x: number;
  y: number;
  /** 3 = 交互/攻击后 e() 隐藏约 50s；NPC 必须 0 */
  b: number;
  sprite: number;
  J?: boolean;
  F?: boolean;
  d?: string;
  e?: string;
  f?: string;
  g?: string;
  [key: string]: unknown;
}

export interface Mob {
  id: number;
  name: string;
  sprite: number;
  x: number;
  y: number;
  /** 本地游走半径（格） */
  range: number;
  level: number;
  groupId: number;
  /** 1 = 客户端本地游走 */
  w?: number;
  [key: string]: unknown;
}

/** bit20 下发的地面/装饰 PNG：id 与 co 的 tile 资源 id 对应。 */
export interface MapResource {
  id: number;
  file: string;
}

export interface PropPlacement {
  /** 资源 id，见 PROP_CATALOG */
  id: number;
  gx: number;
  gy: number;
  frame?: number;
  anim?: boolean;
  [key: string]: unknown;
}

export interface MonsterGroupMember {
  id: number;
  flag?: number;
  [key: string]: unknown;
}

export interface MonsterGroup {
  id: number;
  bC?: number;
  members: MonsterGroupMember[];
  [key: string]: unknown;
}

export interface MonsterDef {
  id: number;
  name: string;
  /** 战斗模型 id，必须与地图 mob.sprite 一致 */
  bz: number;
  bA?: number;
  look?: number;
  bt?: number;
  bv?: number;
  level: number;
  ax?: number;
  hp: number;
  mp?: number;
  i?: number;
  j?: number;
  /** 15 个战斗属性；[0]=伤害下限 k，[1]=伤害上限 l，要求 k <= l */
  shorts: number[];
  /** 掉落（万分比 chance） */
  drops?: Array<{ defId: number; chance: number; min?: number; max?: number; [key: string]: unknown }>;
  acts?: unknown[];
  ay?: number;
  az?: number;
  C?: number;
  [key: string]: unknown;
}

export interface Item {
  id: number;
  slot: number;
  name: string;
  desc?: string;
  type?: number;
  n?: number;
  [key: string]: unknown;
}

/** r=40 装备列表条目（不是 bu 物品，字段为 title/level/gx/gy/face/bM）。 */
export interface EquipmentItem {
  id: number;
  name: string;
  title?: string;
  level?: number;
  gx?: number;
  gy?: number;
  face?: number;
  bM?: number;
  /** P3：时装/换装部件编码 8 bit；写进 bz 高字节。0 = 不换装。 */
  partCode?: number;
  [key: string]: unknown;
}

export interface Skill {
  id: number;
  name: string;
  value: number;
  [key: string]: unknown;
}

export interface GameMap {
  id: number;
  name: string;
  width: number;
  height: number;
  layers?: number;
  tiles: TileGroup[];
  grid: number[][];
  entry: Vec;
  spawn?: Vec;
  npcs?: unknown[];
  bas: BaObject[];
  mobs: Mob[];
  props: PropPlacement[];
  resources?: MapResource[];
  monsterGroups: MonsterGroup[];
  monsterDefs: MonsterDef[];
  inventory: Item[];
  equipment: EquipmentItem[];
  warehouse: Item[];
  shopItems: Item[];
  skills: Skill[];
  mapX: number;
  mapY: number;
  levelMin: number;
  levelMax: number;
  [key: string]: unknown;
}

export interface WorldState {
  maps: GameMap[];
  [key: string]: unknown;
}

export type IssueSeverity = 'error' | 'warning';

export interface ValidationIssue {
  path: string;
  msg: string;
  severity: IssueSeverity;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export type PlaceKind = 'npc' | 'object' | 'mob' | 'prop' | 'portal';

export interface StudioMeta {
  tiles: TileGroup[];
  props: PropCatalogEntry[];
  models: number[];
  consts: {
    tilePx: number;
    baB: { npc: number; monster: number };
    defIdAvoid: [number, number];
    slotZones: Record<string, [number, number]>;
  };
  frames: FramesManifest;
  skills: { note: string };
}

export interface PropCatalogEntry {
  id: number;
  w: number;
  h: number;
  kind: string;
  desc: string;
  files: string[];
  /** 还没有切成单帧/合成好的图集：编辑器不放置，也不直接拿整张 sheet 当精灵。 */
  unsupported?: string;
}

export interface FramesManifest {
  apk: string | null;
  containers: Array<{
    id: string;
    count: number;
    frames: Array<{ name: string; url: string }>;
  }>;
  /** APK 里抽出的音频（ogg/mp3/wav），由 /studio/assets/frames/audio/ 提供。 */
  audio: Array<{ name: string; url: string }>;
}

export interface AssetListing {
  server: Array<{ name: string; bytes: number; url: string }>;
  frames: FramesManifest;
}

export interface BackupEntry {
  name: string;
  bytes: number;
  createdAt: string;
}

export interface PreviewR13 {
  cmd: 'r13';
  pid: string;
  map: string;
  b: string;
  bytes: number;
  hex: string;
  head: { mapId: number; x: number; y: number; dir: number; flags: number };
}

export interface PreviewR90 {
  cmd: 'r90';
  bytes: number;
  hex: string;
  maps: Array<{ id: number; name: string; x: number; y: number; lv: [number, number] }>;
}

export type ResourceCategory =
  | 'tile' | 'sprite' | 'monster' | 'character' | 'item' | 'map' | 'ui' | 'audio'
  | 'text' | 'code' | 'lib' | 'archive' | 'binary' | 'misc';

export interface ResourceEntry {
  /** 包内扁平文件名（也是 URL 的一段） */
  file: string;
  /** APK 内原始路径 */
  path: string;
  category: ResourceCategory;
  bytes: number;
  width?: number;
  height?: number;
}

export interface ResourcePack {
  id: string;
  name: string;
  source: string;
  createdAt: string;
  count: number;
  categories: Partial<Record<ResourceCategory, number>>;
  entries: ResourceEntry[];
}

export interface ReusedProp {
  id: number;
  file: string;
  entry: PropCatalogEntry;
}

export interface ReusedTileResource {
  id: number;
  file: string;
}

export interface TestRunResult {
  code: number | null;
  output: string;
  durationMs: number;
}
