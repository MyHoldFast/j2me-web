// 品牌配置加载器 —— 所有面向用户的产品名 / 品牌 / 版权 / 资源路径都从这里取。
//
// 单一事实来源：branding/branding.json。
// 部署时可用 BRAND_CONFIG 指向另一份 JSON；常用字段还支持环境变量覆盖
// （见 ENV_OVERRIDES），因此不需要改代码即可换成自己的品牌。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');
export const DEFAULT_BRAND_CONFIG = path.join(REPO_ROOT, 'branding', 'branding.json');
export const BRAND_ASSETS_DIR = path.join(REPO_ROOT, 'branding', 'assets');

// 环境变量 → 配置路径。只覆盖展示字段，资源/迁移规则仍以 JSON 为准。
export const ENV_OVERRIDES = {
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

function setPath(obj, dotted, value) {
  const keys = dotted.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] == null || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

export function loadBranding({ env = process.env, configPath } = {}) {
  const file = configPath || env.BRAND_CONFIG || DEFAULT_BRAND_CONFIG;
  if (!fs.existsSync(file)) throw new Error(`品牌配置不存在：${file}`);
  const branding = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [envKey, dotted] of Object.entries(ENV_OVERRIDES)) {
    const value = env[envKey];
    if (value != null && value !== '') setPath(branding, dotted, value);
  }
  branding._configPath = file;
  return branding;
}

export const branding = loadBranding();

/**
 * 把历史遗留的品牌/商标文本替换成当前品牌。
 * 规则来自 branding.json 的 legacy.replacements，按数组顺序执行；
 * 调用方只应对「展示文案 / manifest」使用，不要用于协议字段或代码标识。
 */
export function applyBrandText(text) {
  if (text == null) return text;
  let out = String(text);
  for (const rule of branding.legacy?.replacements || []) {
    if (!rule?.find) continue;
    out = out.split(rule.find).join(rule.replace ?? '');
  }
  return out;
}

/** 客户端可能展示的默认名称。 */
export function brandDefaults() {
  return {
    mapName: branding.product.defaultMapName,
    playerName: branding.product.defaultPlayerName,
    serverName: branding.product.serverName,
  };
}

/** 取品牌资源（路径相对仓库根目录）。 */
export function brandAsset(key) {
  const rel = branding.assets?.[key];
  return rel ? path.resolve(REPO_ROOT, rel) : null;
}
