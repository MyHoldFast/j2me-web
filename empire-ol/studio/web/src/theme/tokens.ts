// 设计令牌：所有颜色/间距/圆角集中在这里，组件不写魔法值。
export const tokens = {
  color: {
    bg: '#12100e',
    panel: '#1b1512',
    panelElevated: '#251d18',
    line: '#382c22',
    text: '#efe4d4',
    textMuted: '#a29078',
    accent: '#d2602e',
    success: '#4cc38a',
    warning: '#e0b341',
    danger: '#ef6b6b',
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radius: { sm: 4, md: 8, lg: 12 },
  font: {
    family: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
    mono: 'ui-monospace, Menlo, Consolas, monospace',
    size: { sm: 12, md: 13, lg: 16, xl: 20 },
  },
  layout: { siderWidth: 184, headerHeight: 56, canvasCell: 24 },
} as const;

/** 地图瓦片按 kind 上色（与 co 场景的图块组语义对应）。 */
export const TILE_KIND_COLORS: Record<string, string> = {
  grass: '#5f8c45',
  water: '#345f92',
  road: '#8b8271',
  sand: '#bda76d',
  sandstone: '#a98f63',
  brick: '#9b6b57',
  npc: '#9ecbff',
  monster: '#ff9d9d',
  prop: '#ffe08a',
};
