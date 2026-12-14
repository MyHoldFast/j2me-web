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
  /** 可接/可交任务 id（r91/r107 与 ce 动作分发用） */
  questIds?: number[];
  /** 关联活动 id */
  activityIds?: number[];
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

/**
 * 技能定义。字段与客户端 GameSkill.java 对齐：
 *   id/name/desc/kind/attackType/useMP/round/maxLevel/hits
 *   power1+powerValue1 / power2+powerValue2（词条）
 *   reqLevel/reqJob/reqRace/reqSex/icon/slotIndex
 * `value` 仅用于 playerDefaults.skills 的已学等级。
 */
export interface SkillDef {
  id: number;
  name: string;
  value?: number;
  desc?: string;
  kind?: 'attack' | 'heal' | 'buff';
  /** 1=近战 2=远程 3=魔法（与 skills.js 的 ATTACK_TYPE 对齐） */
  attackType?: number;
  useMP?: number;
  round?: number;
  maxLevel?: number;
  hits?: number;
  /** 词条 1：60=技能攻击力 / 61=技能命中 */
  power1?: number;
  powerValue1?: number;
  power2?: number;
  powerValue2?: number;
  crit?: number;
  reqLevel?: number;
  reqJob?: number;
  reqRace?: number;
  reqSex?: number;
  icon?: number;
  slotIndex?: number;
  [key: string]: unknown;
}

/** 掉落：chance 为万分比（10000 = 必掉）。 */
export interface DropEntry {
  defId: number;
  chance: number;
  min?: number;
  max?: number;
  [key: string]: unknown;
}

export interface ShopItemRef {
  itemId: number;
  price: number;
  count?: number;
  /** 限购/库存；null/缺省 = 不限 */
  stock?: number;
  /** 补货间隔（秒），配合 stock 使用 */
  restockSec?: number;
  [key: string]: unknown;
}

export interface ShopDef {
  id: number;
  name: string;
  /** 商店所属地图（可选；商人/NPC 也可引用） */
  mapId?: number;
  /** 关联 NPC（可选） */
  npcId?: number;
  /** 货币；默认金币 */
  currency?: 'gold' | 'gem' | 'item';
  currencyItemId?: number;
  /** 出售回收比例（0..1），默认 0.5 */
  sellRate?: number;
  items: ShopItemRef[];
  [key: string]: unknown;
}

export type QuestType = 'kill' | 'collect' | 'talk' | 'visit';

export type ActorKind = 'npc' | 'monster' | 'pet';

/**
 * 统一角色目录（P1）。
 *
 * 设计：actors 是人物/NPC/怪物的**唯一作者源**；保存时由 compileActors 投影回
 * 运行时仍需要的 catalogs.npcs / catalogs.monsters（地图引用、r13/r107 不变）。
 * 外观用 art 描述 id（/ani 的 200/212/401…）而不是再抄一套 model 字段。
 */
export interface ActorDef {
  id: number;
  kind: ActorKind;
  name: string;
  desc?: string;
  /** 创作台侧的状态编排（idle/walk/attack/hurt/die 的帧区间；协议不读取）。 */
  states?: import('./actorState').ActorState[];
  /** 外观：descId = ar.a() 的动画描述 id；face/partCode 与预览一致。 */
  appearance?: {
    descId?: number;
    face?: number;
    partCode?: number;
    look?: number;
    bz?: number;
    bA?: number;
    by?: number;
  };
  /** NPC 专属字段（投影到 catalogs.npcs）。 */
  npc?: Partial<NpcDef>;
  /** 怪物专属字段（投影到 catalogs.monsters）。 */
  monster?: Partial<MonsterDef>;
  /** 宠物专属字段（运行时投影待宠物系统接入）。 */
  pet?: Record<string, unknown>;
  skills?: number[];
  drops?: Array<{ defId: number; chance: number; min?: number; max?: number }>;
  ai?: { wander?: number; aggro?: number; groupId?: number };
  growth?: { expCurve?: string; evolveAt?: number[] };
  /** 从旧目录迁移时记录来源，便于追踪。 */
  legacyId?: number;
  [key: string]: unknown;
}

export interface LevelCurveEntry {
  level: number;
  /** 从该级升到下一级所需经验。 */
  exp: number;
}

export interface QuestReward {
  exp?: number;
  gold?: number;
  items?: Array<{ defId: number; count: number }>;
  /** 奖励技能 id（自动学会） */
  skills?: number[];
  [key: string]: unknown;
}

/**
 * 任务定义。运行时字段与 server/src/quests.js 完全对齐：
 *   type/targetDefIds/count/reward/prerequisites/minLevel/...
 */
export interface QuestDef {
  id: number;
  name: string;
  desc?: string;
  type?: QuestType;
  /** kill: 怪物定义 id；collect: 物品 id；talk/visit: 可留空 */
  targetDefIds?: number[];
  count?: number;
  mapId?: number;
  npcId?: number;
  giverNpcId?: number;
  turnInNpcId?: number;
  reward?: QuestReward;
  prerequisites?: number[];
  minLevel?: number;
  maxLevel?: number;
  repeatable?: boolean;
  autoAccept?: boolean;
  chainNextId?: number;
  [key: string]: unknown;
}

/**
 * 活动定义（客户端 r91 = Activity 窗口）。
 * action 会写入 r91 条目的 f/g/e，客户端点击后通过 ce 命令回传：
 *   command -> ce type，arg -> 主参数，arg2 -> 次参数。
 */
export interface ActivityDef {
  id: number;
  name: string;
  desc?: string;
  /** 客户端列表第一列（Date） */
  date?: string;
  /** 客户端列表第二列（Title）；缺省用 name */
  title?: string;
  /** 详情正文（r91 模式 3） */
  details?: string;
  mapId?: number;
  minLevel?: number;
  maxLevel?: number;
  startsAt?: number;
  endsAt?: number;
  repeatable?: boolean;
  action?: {
    command?: number;
    arg?: number;
    arg2?: number;
  };
  reward?: QuestReward;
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
  /** 每格是否可走；缺省由图块组的 walk 语义推导。P4 碰撞笔刷写这里。 */
  walk?: boolean[][];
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
  quests: QuestDef[];
  activities: ActivityDef[];
  /** 可选：等级经验覆盖表；缺省用服务端内置 exp-table.json。 */
  levelCurve?: LevelCurveEntry[];
  /** P1：统一角色目录；存在时编译覆盖 npcs/monsters。 */
  actors?: ActorDef[];
}

export interface PlayerDefaults {
  profile?: Record<string, unknown>;
  inventory?: Array<ItemTemplate & { slot: number; n?: number }>;
  equipment?: EquipmentTemplate[];
  warehouse?: Array<ItemTemplate & { slot: number; n?: number }>;
  skills?: SkillDef[];
  /** 新角色自动接取的任务 id */
  quests?: number[];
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
