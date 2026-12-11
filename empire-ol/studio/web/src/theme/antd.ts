import { theme, type ThemeConfig } from 'antd';
import { tokens } from './tokens';

export const studioAntdTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: tokens.color.accent,
    colorBgBase: tokens.color.bg,
    colorBgLayout: tokens.color.bg,
    colorBgContainer: tokens.color.panel,
    colorBgElevated: tokens.color.panelElevated,
    colorBorder: tokens.color.line,
    colorBorderSecondary: tokens.color.line,
    colorText: tokens.color.text,
    colorTextSecondary: tokens.color.textMuted,
    colorSuccess: tokens.color.success,
    colorWarning: tokens.color.warning,
    colorError: tokens.color.danger,
    borderRadius: tokens.radius.md,
    fontFamily: tokens.font.family,
    fontSize: tokens.font.size.md,
  },
  components: {
    Layout: {
      siderBg: tokens.color.panel,
      headerBg: tokens.color.panel,
      bodyBg: tokens.color.bg,
    },
    Menu: {
      itemBg: 'transparent',
      itemSelectedBg: '#332218',
      itemSelectedColor: tokens.color.text,
    },
    Card: { headerBg: tokens.color.panel },
    Table: { headerBg: tokens.color.panelElevated },
  },
};
