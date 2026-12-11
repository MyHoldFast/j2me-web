import { describe, expect, it } from 'vitest';
import { publicBranding } from '../src/branding.js';

describe('studio branding', () => {
  it('暴露产品/创作台/法务字段', () => {
    expect(publicBranding.id).toBeTruthy();
    expect(publicBranding.product.name).toBeTruthy();
    expect(publicBranding.product.nameEn).toBeTruthy();
    expect(publicBranding.studio.name).toBeTruthy();
    expect(publicBranding.legal.copyright).toContain('©');
  });

  it('把品牌资源映射到可访问 URL', () => {
    for (const key of ['logoMark', 'logoWordmark', 'favicon', 'titleScreen']) {
      expect(publicBranding.assets[key], key).toMatch(/^\/studio\/branding\//);
    }
  });

  it('主题色来自配置且可被前端使用', () => {
    expect(publicBranding.theme.primary).toMatch(/^#[0-9a-f]{3,8}$/i);
    expect(publicBranding.theme.accent).toMatch(/^#[0-9a-f]{3,8}$/i);
  });
});
