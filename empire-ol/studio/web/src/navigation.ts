// 创作台 v2 信息架构：按「资产 → 场景 → 精灵 → 角色 → 内容 → 构建」组织，
// 而不是按数据表拆成十几个 CRUD 页面。
export type PageKey = 'overview' | 'assets' | 'scene' | 'sprite' | 'actor' | 'content' | 'build';

export const PAGE_TITLES: Record<PageKey, string> = {
  overview: '总览',
  assets: '资源库',
  scene: '场景编辑器',
  sprite: '精灵工作台',
  actor: '角色合成',
  content: '内容图谱',
  build: '构建与发布',
};

export const PAGE_MENU: Record<PageKey, string> = {
  overview: '总览',
  assets: '资源库',
  scene: '场景',
  sprite: '精灵',
  actor: '角色',
  content: '内容',
  build: '构建发布',
};

export const PAGE_KEYS: PageKey[] = ['overview', 'assets', 'scene', 'sprite', 'actor', 'content', 'build'];

export const PAGE_DESC: Record<PageKey, string> = {
  overview: '从解包资源到可发布内容，一条流水线看清。',
  assets: '每个解包资源都有稳定 ID、规格、来源与血缘。',
  scene: '地形、装饰、角色与传送门在同一份文档里编辑。',
  sprite: '索引色精灵、动画描述与 partCode 部件换装。',
  actor: 'NPC / 怪物 / 宠物的统一作者源，外观与 /ani 同源。',
  content: '实体只定义一次，场景只放引用；改一处能看到影响面。',
  build: '校验 → 构建 → 冒烟 → 晋级 → 观察，发布可回滚、可审计。',
};
