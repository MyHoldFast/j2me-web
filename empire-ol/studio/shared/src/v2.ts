// V2 内容模型：网游的实体引用模型。
//
// 设计原则：
//   - 定义（catalog）全局唯一，地图只放"摆放"（placement）并引用 id；
//   - 玩家数据不属于地图：新角色初始配置放 playerDefaults，运行时背包属于账号；
//   - 地图只保留空间/场景信息，协议运行时需要的旧字段放 legacy，由游戏端适配器展开。
import type {
  EquipmentItem, MapResource, MonsterDef, MonsterGroup, PropCatalogEntry, TileGroup,
} from './types';

export interface Dialogue {
  /** 窗口标记/标题 */
  d?: string;
  /** 菜单标题 */
  e?: string;
  /** 菜单正文 */
  f?: string;
  /** 开场白 */
  g?: string;
  [key: string]: unknown;
}

export interface NpcDef {
  id: number;
  name: string;
  /** 客户端 /ani 模型 id */
  sprite: number;
  /** 0 = 白名 NPC */
  kind?: number;
  type?: number;
  /** bit3 场景实体模型 id */
  modelId?: number;
  dialogue?: Dialogue;
  /** 关联商店（可选） */
  shopId?: number;
  [key: string]: unknown;
}

/** 可复用的 ba 物件定义（非 NPC 的交互物/建筑） */
export interface ObjectDef {
  id: number;
  name: string;
  kind: number;
  b: number;
  sprite: number;
  type?: number;
  dialogue?: Dialogue;
  options?: Array<{ id: number; name?: string; q?: number; r?: number }>;
  actions?: Array<{ id?: number; name?: string; x?: number; y?: number; m?: number; n?: number }>;
  [key: string]: unknown;
}

export interface ItemTemplate {
  id: number;
  name: string;
  desc?: string;
  type?: number;
  [key: string]: unknown;
}

export interface EquipmentTemplate extends EquipmentItem {}

export interface SkillDef {
  id: number;
  name: string;
  value: number;
  desc?: string;
  [key: string]: unknown;
}

export interface ShopItemRef {
  itemId: number;
  price: number;
  count?: number;
  [key: string]: unknown;
}

export interface ShopDef {
  id: number;
  name: string;
  /** 商店所属地图（可选；商人/NPC 也可引用） */
  mapId?: number;
  items: ShopItemRef[];
  [key: string]: unknown;
}

/** 传送门定义：视觉默认使用 real_gate（PROP_CATALOG 9004）。 */
export interface PortalDef {
  id: number;
  name: string;
  gatePropId: number;
  animation: 'pulse' | 'none';
  [key: string]: unknown;
}

export interface NpcPlacement {
  npcId: number;
  /** bit3 场景实体坐标（像素） */
  x: number;
  y: number;
}

export interface ObjectPlacement {
  /** npc → catalog.npcs；object → catalog.objects */
  kind: 'npc' | 'object';
  refId: number;
  /** 格子坐标 */
  x: number;
  y: number;
  instanceId?: number;
}

export interface MobPlacement {
  instanceId: number;
  groupId: number;
  x: number;
  y: number;
  range: number;
  /** 地图上的模型 id；缺省用战斗组第一个定义的 bz */
  model?: number;
  w?: number;
  level?: number;
}

export interface PropPlacementV2 {
  instanceId?: number;
  propId: number;
  gx: number;
  gy: number;
  frame?: number;
  anim?: boolean;
}

export interface PortalPlacement {
  portalId: number;
  /** 格子坐标 */
  x: number;
  y: number;
  targetMapId: number;
  /** 目标地图落点（像素） */
  targetX: number;
  targetY: number;
}

export interface MapPlacements {
  npcs: NpcPlacement[];
  objects: ObjectPlacement[];
  mobs: MobPlacement[];
  props: PropPlacementV2[];
  portals: PortalPlacement[];
}

export interface MapWorldPos {
  x: number;
  y: number;
  levelMin: number;
  levelMax: number;
}

export interface GameMapV2 {
  id: number;
  name: string;
  width: number;
  height: number;
  layers?: number;
  tiles: TileGroup[];
  grid: number[][];
  entry: { x: number; y: number; dir: number };
  spawn?: { x: number; y: number; dir: number };
  world: MapWorldPos;
  placements: MapPlacements;
  resources?: MapResource[];
  /** 尚未建模的协议运行时字段，游戏端适配器原样展开 */
  legacy?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ContentCatalog {
  tiles: TileGroup[];
  props: PropCatalogEntry[];
  npcs: NpcDef[];
  objects: ObjectDef[];
  monsters: MonsterDef[];
  monsterGroups: MonsterGroup[];
  items: ItemTemplate[];
  equipment: EquipmentTemplate[];
  skills: SkillDef[];
  shops: ShopDef[];
  portals: PortalDef[];
}

export interface PlayerDefaults {
  profile?: Record<string, unknown>;
  inventory?: Array<ItemTemplate & { slot: number; n?: number }>;
  equipment?: EquipmentTemplate[];
  warehouse?: Array<ItemTemplate & { slot: number; n?: number }>;
  skills?: SkillDef[];
  [key: string]: unknown;
}

export interface WorldV2 {
  version: 2;
  catalogs: ContentCatalog;
  maps: GameMapV2[];
  playerDefaults: PlayerDefaults;
  [key: string]: unknown;
}

export function isWorldV2(value: unknown): value is WorldV2 {
  return !!value && typeof value === 'object'
    && (value as { version?: unknown }).version === 2
    && !!(value as { catalogs?: unknown }).catalogs
    && Array.isArray((value as { maps?: unknown }).maps);
}
