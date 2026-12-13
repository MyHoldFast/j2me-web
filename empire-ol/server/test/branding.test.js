import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  branding, loadBranding, applyBrandText, brandAsset, DEFAULT_BRAND_CONFIG,
} from '../src/branding.js';
import { WorldStore } from '../src/world.js';

test('品牌配置包含产品、法务、资源与迁移规则', () => {
  assert.equal(branding.schemaVersion, 1);
  assert.ok(branding.id);
  assert.ok(branding.product.name);
  assert.ok(branding.product.nameEn);
  assert.ok(branding.product.defaultMapName);
  assert.ok(branding.legal.copyright);
  assert.ok(branding.assets.titleScreen);
  assert.ok(branding.assets.background);
  assert.doesNotMatch(branding.client.midletName, /HandlerUI|Empire|lakoo|拉阔|帝国/);
  assert.ok(Array.isArray(branding.legacy.replacements));
  assert.ok(branding.legacy.replacements.length > 0);
});

test('环境变量可覆盖品牌字段而不改代码', () => {
  const b = loadBranding({
    env: {
      BRAND_PRODUCT_NAME: '测试产品',
      BRAND_PRODUCT_NAME_EN: 'Test Product',
      BRAND_STUDIO_NAME: '测试创作台',
      BRAND_COPYRIGHT: '©2099 测试工坊',
    },
  });
  assert.equal(b.product.name, '测试产品');
  assert.equal(b.product.nameEn, 'Test Product');
  assert.equal(b.studio.name, '测试创作台');
  assert.equal(b.legal.copyright, '©2099 测试工坊');
  // 未覆盖的字段保持 JSON 默认值
  assert.equal(b.product.defaultMapName, branding.product.defaultMapName);
});

test('BRAND_CONFIG 可指向另一份配置文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'branding-'));
  const custom = path.join(dir, 'custom.json');
  const raw = JSON.parse(fs.readFileSync(DEFAULT_BRAND_CONFIG, 'utf8'));
  raw.product.name = '自定义品牌';
  fs.writeFileSync(custom, JSON.stringify(raw));
  const b = loadBranding({ env: {}, configPath: custom });
  assert.equal(b.product.name, '自定义品牌');
  assert.equal(b._configPath, custom);
});

test('历史品牌文案统一替换，不再残留原厂名称', () => {
  const samples = [
    ['©2009 拉阔游戏', '©2026 烬野工坊'],
    ['帝国小提示', '烬野小提示'],
    ['Empire tour immediately!', 'Emberwild tour immediately!'],
    ["Please enter a widening ID. lakoo.cn Empire's official website.", 'Please enter a widening ID. emberwild.example Emberwild\'s official website.'],
    // 旧支付/渠道域名和 HandlerUI 水印也必须从客户端常量里消失。
    ['http://211.147.250.193:8081/gs/', 'http://emberwild.example:8081/gs/'],
    ['http://gmp.i139.cn/bizcontrol/ControlVerify', 'http://emberwild.example/bizcontrol/ControlVerify'],
    ['http://10.0.0.172:80/app', 'http://127.0.0.1:80/app'],
    ['lkt/bbs/myalbum.do', 'emberwild/bbs/myalbum.do'],
    ["Handler's Mod by dzebb", 'Emberwild by Emberwild Studio'],
    ['©2011 Pinoyden.com.ph', '©2026 烬野工坊'],
    ['HUI 2.02', 'Emberwild 2.02'],
    ['More Handler App', 'More Emberwild'],
  ];
  for (const [input, expected] of samples) {
    assert.equal(applyBrandText(input), expected, input);
  }
});

test('原版 UI 文案表出口层已替换品牌词', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../src/game-strings.json', import.meta.url), 'utf8'));
  const branded = raw.map(([, text]) => applyBrandText(text));
  for (const text of branded) {
    assert.ok(!/lakoo|拉阔|©2009|Empire OL|帝国OL/.test(text), `仍残留: ${text}`);
  }
});

test('默认地图名来自品牌配置', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-world-'));
  const w = new WorldStore(dir);
  assert.equal(w.getMap(1).name, branding.product.defaultMapName);
});

test('客户端替换资源存在且尺寸匹配 JAR 槽位', () => {
  const expected = {
    titleScreen: [240, 320],
    clientIcon: [48, 48],
    clientLogo: [79, 112],
    clientWordmark: [120, 63],
    background: [130, 130],
  };
  for (const [key, [w, h]] of Object.entries(expected)) {
    const file = brandAsset(key);
    assert.ok(file && fs.existsSync(file), `缺资源 ${key}`);
    const buf = fs.readFileSync(file);
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${key} 不是 PNG`);
    assert.equal(buf.readUInt32BE(16), w, `${key} 宽度`);
    assert.equal(buf.readUInt32BE(20), h, `${key} 高度`);
  }
});
