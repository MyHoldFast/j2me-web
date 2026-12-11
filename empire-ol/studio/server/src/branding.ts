// 创作台的品牌配置加载器。
//
// 与游戏服务端共用 branding/branding.json；这里额外把资源路径转成
// /studio/branding/* 的 URL，前端只拿公开字段。
import fs from 'node:fs';
import path from 'node:path';
import type { BrandingView } from '@empire/studio-shared';
import { config, REPO_ROOT } from './config.js';

const ENV_OVERRIDES: Record<string, string> = {
  BRAND_ID: 'id',
  BRAND_PRODUCT_NAME: 'product.name',
  BRAND_PRODUCT_NAME_EN: 'product.nameEn',
  BRAND_FULL_NAME: 'product.fullName',
  BRAND_FULL_NAME_EN: 'product.fullNameEn',
  BRAND_TAGLINE: 'product.tagline',
  BRAND_TAGLINE_EN: 'product.taglineEn',
  BRAND_SERVER_NAME: 'product.serverName',
  BRAND_DEFAULT_PLAYER_NAME: 'product.defaultPlayerName',
  BRAND_DEFAULT_MAP_NAME: 'product.defaultMapName',
  BRAND_WEBSITE: 'product.website',
  BRAND_SUPPORT_EMAIL: 'product.supportEmail',
  BRAND_STUDIO_NAME: 'studio.name',
  BRAND_STUDIO_NAME_EN: 'studio.nameEn',
  BRAND_COPYRIGHT: 'legal.copyright',
  BRAND_COMPANY: 'legal.company',
  BRAND_COMPANY_EN: 'legal.companyEn',
  BRAND_MIDLET_NAME: 'client.midletName',
  BRAND_MIDLET_VENDOR: 'client.vendor',
  BRAND_MIDLET_DESCRIPTION: 'client.description',
};

type BrandingConfig = Omit<BrandingView, 'assets'> & {
  assets: Record<string, string>;
  legacy?: { replacements?: Array<{ find: string; replace: string }> };
};

function setPath(obj: Record<string, unknown>, dotted: string, value: string) {
  const keys = dotted.split('.');
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = cur[keys[i]];
    if (next == null || typeof next !== 'object') cur[keys[i]] = {};
    cur = cur[keys[i]] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
}

function load(): BrandingConfig {
  const raw = JSON.parse(fs.readFileSync(config.brandingFile, 'utf8')) as BrandingConfig;
  for (const [envKey, dotted] of Object.entries(ENV_OVERRIDES)) {
    const value = process.env[envKey];
    if (value != null && value !== '') setPath(raw as unknown as Record<string, unknown>, dotted, value);
  }
  return raw;
}

const raw = load();

function assetUrl(rel: string | undefined): string | null {
  if (!rel) return null;
  const abs = path.resolve(REPO_ROOT, rel);
  const suffix = path.relative(config.brandingAssetsDir, abs);
  if (!suffix || suffix.startsWith('..') || path.isAbsolute(suffix)) return null;
  return '/studio/branding/' + suffix.split(path.sep).map(encodeURIComponent).join('/');
}

const assets: Record<string, string> = {};
for (const [key, rel] of Object.entries(raw.assets ?? {})) {
  const url = assetUrl(rel);
  if (url) assets[key] = url;
}

export const publicBranding: BrandingView = {
  id: raw.id,
  product: raw.product,
  studio: raw.studio,
  legal: raw.legal,
  theme: raw.theme,
  client: raw.client,
  assets,
};

export const brandingFile = config.brandingFile;
