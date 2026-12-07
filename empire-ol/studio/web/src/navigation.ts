export type PageKey = 'map' | 'entity' | 'battle' | 'item' | 'skill' | 'asset' | 'publish';

export const PAGE_TITLES: Record<PageKey, string> = {
  map: '地图',
  entity: 'NPC / 怪物 / 装饰',
  battle: '战斗内容',
  item: '物品 / 商店',
  skill: '技能',
  asset: '静态资源',
  publish: '校验 / 发布',
};

export const PAGE_KEYS: PageKey[] = ['map', 'entity', 'battle', 'item', 'skill', 'asset', 'publish'];
