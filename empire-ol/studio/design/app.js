/* ============================================================
   王者帝国 · 创作台 — 原型交互
   纯静态：index.html + styles.css + app.js，直接双击打开。
   真实素材来自 server/assets，场景画布是活的可编辑地图。
   ============================================================ */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

const state = {
  view: 'overview',
  assetKind: '全部',
  assetSelected: 0,
  assetQuery: '',
  scene: 0,
  selectedObj: 'portal-1',
  tool: 'select',
  cell: 48,
  paletteTab: 'tiles',
  palettePick: null,
  layers: { terrain: true, props: true, actors: true, portals: true, collision: false, grid: true },
  template: 'ani20',
  spriteFrame: 0,
  spriteZoom: 12,
  actorModel: 0,
  partCode: 0,
  contentKind: 'all',
  contentSelected: 401,
  contentQuery: '',
};

/* ── Toast ──────────────────────────────────────────────── */
function toast(message, kind = 'ok') {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'warn' ? ' warn' : '');
  el.innerHTML = `<svg class="icon"><use href="#${kind === 'warn' ? 'i-warn' : 'i-check'}"/></svg><div>${message}</div>`;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; }, 2800);
  setTimeout(() => el.remove(), 3200);
  while (host.children.length > 4) host.firstElementChild.remove();
}

/* ── 视图切换 ───────────────────────────────────────────── */
function switchView(key) {
  if (!key || !$('#view-' + key)) return;
  state.view = key;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + key));
  $$('.rail-btn').forEach(b => b.classList.toggle('active', b.dataset.view === key));
  if (key === 'scene') requestAnimationFrame(drawMap);
  if (key === 'sprite') requestAnimationFrame(drawSprite);
  if (key === 'content') requestAnimationFrame(renderGraph);
}

document.addEventListener('click', (e) => {
  const viewEl = e.target.closest('[data-view]');
  if (viewEl) {
    switchView(viewEl.dataset.view);
    if (viewEl.closest('#palette-overlay')) closePalette();
  }
  const toastEl = e.target.closest('[data-toast]');
  if (toastEl) {
    toast(toastEl.dataset.toast);
    if (toastEl.closest('#palette-overlay')) closePalette();
  }
});

/* ── 命令面板 ───────────────────────────────────────────── */
const palette = { open: false, index: 0 };
const paletteItems = () => $$('#palette-list .palette-item');

function openPalette() {
  palette.open = true;
  $('#palette-overlay').classList.add('open');
  const input = $('#palette-input');
  input.value = '';
  filterPalette('');
  setTimeout(() => input.focus(), 20);
}
function closePalette() {
  palette.open = false;
  $('#palette-overlay').classList.remove('open');
}
function filterPalette(q) {
  const needle = q.trim().toLowerCase();
  let visible = 0;
  paletteItems().forEach((el) => {
    const hit = !needle || el.textContent.toLowerCase().includes(needle);
    el.style.display = hit ? '' : 'none';
    if (hit) visible++;
  });
  $$('#palette-list .palette-group').forEach(g => { g.style.display = needle ? 'none' : ''; });
  palette.index = 0;
  const items = paletteItems().filter(el => el.style.display !== 'none');
  items.forEach((el, i) => el.classList.toggle('active', i === 0));
  if (!visible) {
    let empty = $('#palette-empty');
    if (!empty) {
      empty = document.createElement('div');
      empty.id = 'palette-empty';
      empty.style.cssText = 'padding:22px 12px;color:var(--faint);font-size:11px;text-align:center';
      empty.textContent = '没有匹配的命令或资源';
      $('#palette-list').appendChild(empty);
    }
  } else if ($('#palette-empty')) {
    $('#palette-empty').remove();
  }
}
function movePalette(delta) {
  const items = paletteItems().filter(el => el.style.display !== 'none');
  if (!items.length) return;
  palette.index = (palette.index + delta + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle('active', i === palette.index));
  items[palette.index].scrollIntoView({ block: 'nearest' });
}
function activatePalette() {
  const items = paletteItems().filter(el => el.style.display !== 'none');
  const el = items[palette.index];
  if (!el) return;
  if (el.dataset.view) switchView(el.dataset.view);
  if (el.dataset.toast) toast(el.dataset.toast);
  closePalette();
}

$('#search-trigger').addEventListener('click', openPalette);
$('#palette-overlay').addEventListener('click', (e) => { if (e.target === $('#palette-overlay')) closePalette(); });
$('#palette-input').addEventListener('input', (e) => filterPalette(e.target.value));

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    palette.open ? closePalette() : openPalette();
    return;
  }
  if (palette.open) {
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); movePalette(1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); movePalette(-1); }
    if (e.key === 'Enter') { e.preventDefault(); activatePalette(); }
    return;
  }
  if (typing) return;
  if (state.view === 'scene') {
    const tools = { v: 'select', b: 'brush', r: 'rect', e: 'eraser', c: 'collision', i: 'eyedropper' };
    if (tools[e.key.toLowerCase()]) { e.preventDefault(); setTool(tools[e.key.toLowerCase()]); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    }
  }
  const views = ['overview', 'assets', 'scene', 'sprite', 'actor', 'content', 'build'];
  if (/^[1-7]$/.test(e.key)) switchView(views[Number(e.key) - 1]);
});

/* ── 图片预加载 ─────────────────────────────────────────── */
const IMG = {};
function preload(src) {
  if (!IMG[src]) {
    const im = new Image();
    im.src = src;
    IMG[src] = im;
  }
  return IMG[src];
}
function ready(src) {
  const im = IMG[src];
  return im && im.complete && im.naturalWidth > 0;
}

/* ── 资源库数据 ─────────────────────────────────────────── */
const ASSETS = [
  { name: 'grass_wide_tile19', file: 'assets/tiles/grass_wide_tile19.png', kind: '瓦片', sub: 'tile 399 · 7×2', dims: '168×48', bit: '8-bit', pal: 'PLTE 32', trns: 'tRNS 8', src: 'server/assets/tiles/grass_wide_tile19.png', origin: 'JAR /m/6k → 服务端 PNG', status: '已登记', frames: '12 格', use: ['荒村 #1 · 地形', '荒村外域 #2 · 地形'], lineage: ['jar/m/6k', 'server/assets/tiles/grass_wide_tile19.png', 'TILE_CATALOG 399', '场景 #1 / #2'] },
  { name: 'sand_tile2', file: 'assets/tiles/sand_tile2.png', kind: '瓦片', sub: 'tile 401 · 2×2', dims: '48×48', bit: '8-bit', pal: 'PLTE 24', trns: 'tRNS 4', src: 'server/assets/tiles/sand_tile2.png', origin: 'JAR /m/6k', status: '已登记', frames: '4 格', use: ['荒村 #1 · 沙地', '荒村外域 #2 · 沙地'], lineage: ['jar/m/6k', 'server/assets/tiles/sand_tile2.png', 'TILE_CATALOG 401', '场景 #1 / #2'] },
  { name: 'real_ground_water', file: 'assets/tiles/real_ground_water.png', kind: '瓦片', sub: 'tile 447 · 4×2', dims: '96×48', bit: '8-bit', pal: 'PLTE 18', trns: 'tRNS 2', src: 'server/assets/real_ground_water.png', origin: 'APK → 服务端 PNG', status: '已登记', frames: '8 格', use: ['荒村 #1 · 水面'], lineage: ['base.apk', 'server/assets/real_ground_water.png', 'map.resources 447', '场景 #1 · 水面层'] },
  { name: 'cobblestone_tile41', file: 'assets/tiles/cobblestone_tile41.png', kind: '瓦片', sub: 'tile 491 · 4×2', dims: '96×48', bit: '8-bit', pal: 'PLTE 20', trns: 'tRNS 0', src: 'server/assets/tiles/cobblestone_tile41.png', origin: 'JAR /m/6k', status: '已登记', frames: '8 格', use: ['荒村 #1 · 石板路'], lineage: ['jar/m/6k', 'server/assets/tiles/cobblestone_tile41.png', 'TILE_CATALOG 491', '场景 #1 · 道路层'] },
  { name: 'brick_floor_tile44', file: 'assets/tiles/brick_floor_tile44.png', kind: '瓦片', sub: 'tile 516 · 4×2', dims: '96×48', bit: '8-bit', pal: 'PLTE 16', trns: 'tRNS 0', src: 'server/assets/tiles/brick_floor_tile44.png', origin: 'JAR /m/6k', status: '已登记', frames: '8 格', use: ['荒村 #1 · 砖广场'], lineage: ['jar/m/6k', 'server/assets/tiles/brick_floor_tile44.png', 'TILE_CATALOG 516', '场景 #1 · 地形层'] },
  { name: 'grass_sand_mix_tile20', file: 'assets/tiles/grass_sand_mix_tile20.png', kind: '瓦片', sub: 'tile 400 · 4×3', dims: '96×72', bit: '8-bit', pal: 'PLTE 28', trns: 'tRNS 6', src: 'server/assets/tiles/grass_sand_mix_tile20.png', origin: 'JAR /m/6k · autotile', status: '已登记', frames: '12 格', use: ['荒村 #1 · 过渡', '荒村外域 #2 · 过渡'], lineage: ['jar/m/6k', 'server/assets/tiles/grass_sand_mix_tile20.png', 'autotile 400', '场景 #1 / #2 · 过渡层'] },

  { name: 'gate_left_1', file: 'assets/sprites/gate_left_1.png', kind: '精灵', sub: 'portal · frame 1/4', dims: '52×80', bit: '8-bit', pal: 'PLTE 42', trns: 'tRNS 12', src: 'server/assets/sprites/gate_left_1.png', origin: 'real_gate_1.png 左半', status: '已登记', frames: '4 帧', use: ['荒村 #1 · 传送门 1'], lineage: ['base.apk', 'server/assets/real_gate_1.png', '切片 52×80', 'PROP_CATALOG 9004'] },
  { name: 'chest_green', file: 'assets/sprites/chest_green.png', kind: '精灵', sub: 'prop · 单帧', dims: '24×32', bit: '8-bit', pal: 'PLTE 26', trns: 'tRNS 1', src: 'server/assets/sprites/chest_green.png', origin: 'real_chest.png 2×2 左上', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 宝箱'], lineage: ['base.apk', 'server/assets/real_chest.png', '切片 24×32', 'PROP_CATALOG 9002'] },
  { name: 'castle', file: 'assets/sprites/castle.png', kind: '精灵', sub: 'icon · 40×46', dims: '40×46', bit: '8-bit', pal: 'PLTE 22', trns: 'tRNS 1', src: 'server/assets/sprites/castle.png', origin: 'real_castle.png', status: '已登记', frames: '1 帧', use: ['世界地图 · 城堡图标'], lineage: ['base.apk', 'server/assets/real_castle.png', '键控背景', 'PROP_CATALOG 9003'] },
  { name: 'farm_field', file: 'assets/sprites/farm_field.png', kind: '精灵', sub: 'farm · 32×32', dims: '32×32', bit: '8-bit', pal: 'PLTE 19', trns: 'tRNS 2', src: 'server/assets/sprites/farm_field.png', origin: 'APK / spr', status: '已登记', frames: '1 帧', use: ['家园 121 · 农田'], lineage: ['base.apk', 'server/assets/sprites/farm_field.png', 'farm catalog', '家园场景'] },
  { name: 'farm_pond', file: 'assets/sprites/farm_pond.png', kind: '精灵', sub: 'farm · 32×32', dims: '32×32', bit: '8-bit', pal: 'PLTE 17', trns: 'tRNS 2', src: 'server/assets/sprites/farm_pond.png', origin: 'APK / spr', status: '已登记', frames: '1 帧', use: ['家园 121 · 鱼塘'], lineage: ['base.apk', 'server/assets/sprites/farm_pond.png', 'farm catalog', '家园场景'] },
  { name: 'gem_red', file: 'assets/sprites/gem_red.png', kind: '精灵', sub: 'spr 513 · 14×16', dims: '14×16', bit: '8-bit', pal: 'PLTE 12', trns: 'tRNS 1', src: 'server/assets/sprites/gem_red.png', origin: 'APK / spr', status: '已登记', frames: '1 帧', use: ['掉落 · 红宝石'], lineage: ['base.apk', 'server/assets/sprites/gem_red.png', 'PROP_CATALOG 9006', '掉落表'] },
  { name: 'npc_face', file: 'assets/sprites/npc_face.png', kind: '精灵', sub: 'spr 6000 · 24×24', dims: '24×24', bit: '8-bit', pal: 'PLTE 31', trns: 'tRNS 2', src: 'server/assets/sprites/npc_face.png', origin: 'APK / spr', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 村长', '荒村外域 #2 · 行商'], lineage: ['base.apk', 'server/assets/sprites/npc_face.png', 'PROP_CATALOG 9007', 'NPC 立绘'] },

  { name: 'prop_pine', file: 'assets/props/prop_pine.png', kind: '装饰', sub: 'prop · 120×143', dims: '120×143', bit: '8-bit', pal: 'PLTE 34', trns: 'tRNS 1', src: 'server/assets/prop_pine.png', origin: 'APK / drawable', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 松树 ×2'], lineage: ['base.apk', 'server/assets/prop_pine.png', 'PROP_CATALOG 9201', '场景 #1 · 装饰层'] },
  { name: 'prop_ruin', file: 'assets/props/prop_ruin.png', kind: '装饰', sub: 'prop · 120×143', dims: '120×143', bit: '8-bit', pal: 'PLTE 29', trns: 'tRNS 1', src: 'server/assets/prop_ruin.png', origin: 'APK / drawable', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 遗迹'], lineage: ['base.apk', 'server/assets/prop_ruin.png', 'PROP_CATALOG 9202', '场景 #1 · 装饰层'] },
  { name: 'prop_rock', file: 'assets/props/prop_rock.png', kind: '装饰', sub: 'prop · 24×24', dims: '24×24', bit: '8-bit', pal: 'PLTE 14', trns: 'tRNS 1', src: 'server/assets/prop_rock.png', origin: 'APK / drawable', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 岩石'], lineage: ['base.apk', 'server/assets/prop_rock.png', 'PROP_CATALOG 9203', '场景 #1 · 装饰层'] },
  { name: 'prop_flower', file: 'assets/props/prop_flower.png', kind: '装饰', sub: 'prop · 24×24', dims: '24×24', bit: '8-bit', pal: 'PLTE 11', trns: 'tRNS 1', src: 'server/assets/prop_flower.png', origin: 'APK / drawable', status: '已登记', frames: '1 帧', use: ['荒村 #1 · 花'], lineage: ['base.apk', 'server/assets/prop_flower.png', 'PROP_CATALOG 9204', '场景 #1 · 装饰层'] },
  { name: 'castle_wall', file: 'assets/props/castle_wall.png', kind: '装饰', sub: 'tile · 4×2', dims: '96×48', bit: '8-bit', pal: 'PLTE 18', trns: 'tRNS 0', src: 'server/assets/castle_wall.png', origin: 'APK / drawable', status: '已登记', frames: '8 格', use: ['城堡场景 · 墙体'], lineage: ['base.apk', 'server/assets/castle_wall.png', 'tile group', '城堡场景'] },

  { name: 'male_blue_ani20', file: 'assets/characters/male_blue_ani20.png', kind: '角色', sub: 'ani/20 · desc 20', dims: '50×27', bit: '8-bit', pal: 'PLTE 135', trns: 'tRNS 45', src: 'server/assets/characters/male_blue_ani20.png', origin: 'jar/ani/20', status: '已登记', frames: '6 帧 · 部件', use: ['玩家 · 男 · 基础体'], lineage: ['jar/ani/20', 'server/assets/characters/male_blue_ani20.png', 'actor 300 · appearance.descId', '角色合成 / 预览'] },
  { name: 'female_white_ani21', file: 'assets/characters/female_white_ani21.png', kind: '角色', sub: 'ani/21 · desc 21', dims: '41×44', bit: '8-bit', pal: 'PLTE 174', trns: 'tRNS 58', src: 'server/assets/characters/female_white_ani21.png', origin: 'jar/ani/21', status: '已登记', frames: '6 帧 · 部件', use: ['玩家 · 女 · 基础体'], lineage: ['jar/ani/21', 'server/assets/characters/female_white_ani21.png', 'actor 301 · appearance.descId', '角色合成 / 预览'] },
  { name: 'warrior_brown_ani34', file: 'assets/characters/warrior_brown_ani34.png', kind: '角色', sub: 'ani/34 · desc 34', dims: '49×59', bit: '8-bit', pal: 'PLTE 141', trns: 'tRNS 47', src: 'server/assets/characters/warrior_brown_ani34.png', origin: 'jar/ani/34', status: '已登记', frames: '9 帧 · 部件', use: ['荒野狼 · model 401'], lineage: ['jar/ani/34', 'server/assets/characters/warrior_brown_ani34.png', 'actor 401 · appearance.descId', '场景 #1 · 怪物层'] },
  { name: 'armor_set_ani23', file: 'assets/characters/armor_set_ani23.png', kind: '角色', sub: 'ani/23 · desc 23', dims: '59×47', bit: '8-bit', pal: 'PLTE 79', trns: 'tRNS 27', src: 'server/assets/characters/armor_set_ani23.png', origin: 'jar/ani/23', status: '已登记', frames: '6 帧 · 套装', use: ['骑士 · 套装外观'], lineage: ['jar/ani/23', 'server/assets/characters/armor_set_ani23.png', 'equipment.partCode', '角色合成'] },
  { name: 'effect_blue_ani33', file: 'assets/characters/effect_blue_ani33.png', kind: '角色', sub: 'ani/33 · effect', dims: '53×35', bit: '8-bit', pal: 'PLTE 96', trns: 'tRNS 33', src: 'server/assets/characters/effect_blue_ani33.png', origin: 'jar/ani/33', status: '已登记', frames: '8 帧 · 特效', use: ['战斗 · 蓝色特效'], lineage: ['jar/ani/33', 'server/assets/characters/effect_blue_ani33.png', 'skill 3001 · effect', '战斗内容'] },
];

const ASSET_FILTERS = [
  { key: '全部', label: '全部资源', count: '3,347', swatch: '#cbb9a3' },
  { key: '瓦片', label: '瓦片 / 地形', count: '45', swatch: '#5f8c45' },
  { key: '精灵', label: '精灵 / 图标', count: '17', swatch: '#6fa8dc' },
  { key: '装饰', label: '装饰 / 立绘', count: '59', swatch: '#e7b75e' },
  { key: '角色', label: '角色 ani', count: '18', swatch: '#e06a35' },
  { key: 'UI', label: 'UI / 系统', count: '2,950', swatch: '#9d8972' },
  { key: '音频', label: '音频', count: '2', swatch: '#5fc08b' },
];

ASSETS.forEach(a => preload(a.file));

/* ── 资源库渲染 ─────────────────────────────────────────── */
function renderAssetFilters() {
  $('#asset-filters').innerHTML = `
    <div class="filter-block">
      <div class="section-head">来源 <span class="hint">只读</span></div>
      ${[
        ['APK 资源包', 'base-…45401', '3,347'],
        ['JAR ani', 'jar/ani', '43'],
        ['服务端素材', 'server/assets', '59'],
        ['已切片', 'sprites/', '15'],
      ].map(([a, b, c]) => `<button class="filter-row" data-toast="来源筛选：${a}"><span class="swatch" style="background:#6a5745"></span><span>${a}</span><span class="count">${c}</span></button>`).join('')}
    </div>
    <div class="filter-block">
      <div class="section-head">类型 <span class="hint">schema</span></div>
      ${ASSET_FILTERS.map(f => `<button class="filter-row ${state.assetKind === f.key ? 'active' : ''}" data-kind="${f.key}"><span class="swatch" style="background:${f.swatch}"></span><span>${f.label}</span><span class="count">${f.count}</span></button>`).join('')}
    </div>
    <div class="filter-block">
      <div class="section-head">状态</div>
      <button class="filter-row" data-toast="已筛选：已登记 128 项"><span class="swatch" style="background:var(--green)"></span><span>已登记</span><span class="count">128</span></button>
      <button class="filter-row" data-toast="已筛选：待切片 6 项（建筑/巨龙分件）"><span class="swatch" style="background:var(--gold)"></span><span>待切片</span><span class="count">6</span></button>
      <button class="filter-row" data-toast="已筛选：未被引用 2,214 项"><span class="swatch" style="background:var(--faint)"></span><span>未被引用</span><span class="count">2,214</span></button>
    </div>`;
}

function filteredAssets() {
  const q = state.assetQuery.trim().toLowerCase();
  return ASSETS.map((a, i) => ({ a, i })).filter(({ a }) => {
    if (state.assetKind !== '全部' && a.kind !== state.assetKind) return false;
    if (q && !(a.name + ' ' + a.sub + ' ' + a.src).toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderAssetGrid() {
  const list = filteredAssets();
  $('#asset-count').textContent = `${list.length} / 3,347`;
  if (!list.length) {
    $('#asset-grid').innerHTML = '<div style="grid-column:1/-1;padding:36px;text-align:center;color:var(--faint);font-size:11px">没有匹配的资源</div>';
    return;
  }
  $('#asset-grid').innerHTML = list.map(({ a, i }) => `
    <button class="asset-card ${state.assetSelected === i ? 'selected' : ''}" data-asset="${i}">
      <div class="asset-thumb"><img src="${a.file}" alt="${esc(a.name)}"></div>
      <div class="check"><svg class="icon" style="width:10px;height:10px"><use href="#i-check"/></svg></div>
      <span class="corner tag mono">${esc(a.kind)}</span>
      <div class="meta"><div class="name">${esc(a.name)}</div><div class="sub"><span>${esc(a.dims)}</span><span>·</span><span>${esc(a.sub.split(' · ')[0])}</span></div></div>
    </button>`).join('');
  $$('#asset-grid .asset-card').forEach(el => {
    el.addEventListener('click', () => {
      state.assetSelected = Number(el.dataset.asset);
      renderAssetGrid();
      renderAssetInspector();
    });
  });
}

function renderAssetInspector() {
  const a = ASSETS[state.assetSelected];
  $('#asset-inspector').innerHTML = `
    <div class="insp-hero">
      <span class="badge tag ${a.kind === '角色' ? 'ember' : a.kind === '瓦片' ? 'green' : a.kind === '装饰' ? 'gold' : 'blue'}">${esc(a.kind)}</span>
      <img src="${a.file}" alt="${esc(a.name)}">
    </div>
    <div class="insp-title">
      <h2>${esc(a.name)}</h2>
      <div class="sub">asset:${esc(a.name)} · ${esc(a.origin)}</div>
    </div>
    <div class="insp-body">
      <div class="spec-grid">
        <div class="spec"><label>尺寸</label><span>${esc(a.dims)}</span></div>
        <div class="spec"><label>位深</label><span>${esc(a.bit)}</span></div>
        <div class="spec"><label>调色板</label><span>${esc(a.pal)}</span></div>
        <div class="spec"><label>透明</label><span>${esc(a.trns)}</span></div>
        <div class="spec"><label>帧 / 格</label><span>${esc(a.frames)}</span></div>
        <div class="spec"><label>状态</label><span style="color:var(--green)">${esc(a.status)}</span></div>
      </div>
      <div class="group-label">来源与血缘</div>
      <div class="lineage">
        ${a.lineage.map(x => `<div class="lineage-item">${esc(x)}</div>`).join('')}
      </div>
      <div class="group-label">被引用 · ${a.use.length} 处</div>
      ${a.use.map(u => `<div class="kv"><span class="k">${u.includes('场景') ? '场景' : u.includes('角色') ? '角色' : '内容'}</span><span class="v">${esc(u)}</span></div>`).join('')}
      <div class="group-label">文件</div>
      <div class="kv"><span class="k">路径</span><span class="v mono" style="font-size:9px">${esc(a.src)}</span></div>
      <div class="kv"><span class="k">sha256</span><span class="v mono" style="font-size:9px">${esc(shaLike(a.name))}</span></div>
      <div class="action-row">
        <button class="btn sm" data-view="sprite" data-asset-open="${state.assetSelected}"><svg class="icon"><use href="#i-pixel"/></svg>打开编辑器</button>
        <button class="btn sm ghost" data-toast="已复制资源 ID：${esc(a.name)}"><svg class="icon"><use href="#i-copy"/></svg>复制 ID</button>
      </div>
    </div>`;
}

function shaLike(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return (hex + hex.split('').reverse().join('') + hex).slice(0, 16) + '…';
}

/* ══════════════════════════════════════════════════════════
   场景编辑器
   ══════════════════════════════════════════════════════════ */
const MAP_W = 16;
const MAP_H = 12;

const SCENES = [
  { id: 1, name: '荒村', w: 16, h: 12, file: 'drafts/荒村.json', status: '编辑中', img: 'assets/tiles/grass_wide_tile19.png' },
  { id: 2, name: '荒村外域', w: 16, h: 12, file: 'drafts/荒村外域.json', status: '已发布', img: 'assets/tiles/sand_tile2.png' },
];

const TERRAIN = {
  grass: { file: 'assets/tiles/grass_dense_tile8.png', cols: 4, rows: 2, label: 'grass · 362:8' },
  sand: { file: 'assets/tiles/sand_tile2.png', cols: 2, rows: 2, label: 'sand · 401:1' },
  water: { file: 'assets/tiles/real_ground_water.png', cols: 4, rows: 2, label: 'water · 447:3' },
  road: { file: 'assets/tiles/cobblestone_tile41.png', cols: 4, rows: 2, label: 'road · 491:0' },
  brick: { file: 'assets/tiles/brick_floor_tile44.png', cols: 4, rows: 2, label: 'brick · 516:2' },
  mix: { file: 'assets/tiles/grass_sand_mix_tile20.png', cols: 4, rows: 3, label: 'transition · 400:5' },
};
Object.values(TERRAIN).forEach(t => preload(t.file));

let terrain = Array.from({ length: MAP_H }, (_, y) => Array.from({ length: MAP_W }, (_, x) => {
  if (x >= 11 && x <= 13 && y >= 1 && y <= 3) return 'water';
  if (x >= 10 && x <= 14 && y >= 0 && y <= 4) return 'sand';
  if (y === 7 && x <= 9) return 'road';
  if (x >= 5 && x <= 7 && y >= 5 && y <= 7) return 'brick';
  if (x <= 3 && y >= 9) return 'sand';
  if (x >= 4 && x <= 8 && y >= 10) return 'sand';
  if (x === 4 && y >= 8) return 'mix';
  return 'grass';
}));

const blocked = new Set();
for (let y = 0; y < MAP_H; y++) {
  for (let x = 0; x < MAP_W; x++) if (terrain[y][x] === 'water') blocked.add(x + ',' + y);
}

let OBJECTS = [
  { id: 'portal-1', kind: 'portal', name: '荒村外域传送门', x: 13.7, y: 8.3, sprite: 'assets/sprites/gate_left_1.png', w: 1.1, h: 1.7, refId: 1, targetMapId: 2, targetX: 72, targetY: 96, gatePropId: 9004, trigger: '踩踏触发' },
  { id: 'npc-1', kind: 'npc', name: '村长 · 乌木', x: 6.2, y: 6.5, sprite: 'assets/sprites/npc_face.png', w: 0.9, h: 0.9, actorId: 8001, descId: 212, px: 148, py: 156, interact: '对话 + 商店' },
  { id: 'npc-2', kind: 'npc', name: '行商 · 赫拉', x: 8.6, y: 6.8, sprite: 'assets/sprites/npc_face.png', w: 0.9, h: 0.9, actorId: 8002, descId: 216, px: 206, py: 163, interact: '商店' },
  { id: 'mob-1', kind: 'mob', name: '荒野狼', x: 3.3, y: 4.2, sprite: 'assets/sprites/wolf_head.png', w: 0.9, h: 0.9, groupId: 1, model: 401, wander: 1, aggro: 3 },
  { id: 'mob-2', kind: 'mob', name: '荒野狼', x: 4.8, y: 3.2, sprite: 'assets/sprites/wolf_head.png', w: 0.9, h: 0.9, groupId: 1, model: 401, wander: 1, aggro: 3 },
  { id: 'prop-1', kind: 'prop', name: '大树', x: 1.4, y: 2.7, sprite: 'assets/props/prop_tree.png', w: 1.3, h: 1.6, propId: 9201, gx: 1, gy: 2, anim: false },
  { id: 'prop-2', kind: 'prop', name: '大树', x: 2.6, y: 1.8, sprite: 'assets/props/prop_tree.png', w: 1.25, h: 1.55, propId: 9201, gx: 2, gy: 1, anim: false },
  { id: 'prop-3', kind: 'prop', name: '遗迹', x: 12.0, y: 9.8, sprite: 'assets/props/prop_ruin.png', w: 1.3, h: 1.55, propId: 9202, gx: 12, gy: 9, anim: false },
  { id: 'prop-4', kind: 'prop', name: '岩石', x: 9.3, y: 9.2, sprite: 'assets/props/prop_rock.png', w: 0.55, h: 0.55, propId: 9203, gx: 9, gy: 9, anim: false },
  { id: 'prop-5', kind: 'prop', name: '野花', x: 6.6, y: 9.5, sprite: 'assets/props/prop_flower.png', w: 0.5, h: 0.5, propId: 9204, gx: 6, gy: 9, anim: false },
  { id: 'prop-6', kind: 'prop', name: '宝箱', x: 10.3, y: 8.3, sprite: 'assets/sprites/chest_green.png', w: 0.55, h: 0.75, propId: 9002, gx: 10, gy: 8, anim: false },
  { id: 'prop-7', kind: 'prop', name: '农田', x: 2.3, y: 8.9, sprite: 'assets/sprites/farm_field.png', w: 0.75, h: 0.75, propId: 9301, gx: 2, gy: 8, anim: false },
  { id: 'prop-8', kind: 'prop', name: '鱼塘', x: 3.6, y: 8.9, sprite: 'assets/sprites/farm_pond.png', w: 0.75, h: 0.75, propId: 9302, gx: 3, gy: 8, anim: false },
];
OBJECTS.forEach(o => preload(o.sprite));

const PALETTES = {
  tiles: [
    { name: '草地', file: 'assets/tiles/grass_dense_tile8.png', terrain: 'grass', sub: '362' },
    { name: '沙地', file: 'assets/tiles/sand_tile2.png', terrain: 'sand', sub: '401' },
    { name: '水面', file: 'assets/tiles/real_ground_water.png', terrain: 'water', sub: '447' },
    { name: '石板路', file: 'assets/tiles/cobblestone_tile41.png', terrain: 'road', sub: '491' },
    { name: '砖广场', file: 'assets/tiles/brick_floor_tile44.png', terrain: 'brick', sub: '516' },
    { name: '过渡', file: 'assets/tiles/grass_sand_mix_tile20.png', terrain: 'mix', sub: '400' },
  ],
  props: [
    { name: '大树', file: 'assets/props/prop_tree.png', kind: 'prop', w: 1.3, h: 1.6, propId: 9201 },
    { name: '松树', file: 'assets/props/prop_pine.png', kind: 'prop', w: 1.3, h: 1.55, propId: 9205 },
    { name: '遗迹', file: 'assets/props/prop_ruin.png', kind: 'prop', w: 1.3, h: 1.55, propId: 9202 },
    { name: '岩石', file: 'assets/props/prop_rock.png', kind: 'prop', w: 0.55, h: 0.55, propId: 9203 },
    { name: '野花', file: 'assets/props/prop_flower.png', kind: 'prop', w: 0.5, h: 0.5, propId: 9204 },
    { name: '宝箱', file: 'assets/sprites/chest_green.png', kind: 'prop', w: 0.55, h: 0.75, propId: 9002 },
    { name: '农田', file: 'assets/sprites/farm_field.png', kind: 'prop', w: 0.75, h: 0.75, propId: 9301 },
    { name: '鱼塘', file: 'assets/sprites/farm_pond.png', kind: 'prop', w: 0.75, h: 0.75, propId: 9302 },
    { name: '传送门', file: 'assets/sprites/gate_left_1.png', kind: 'portal', w: 1.1, h: 1.7, propId: 9004 },
  ],
  actors: [
    { name: 'NPC 头像', file: 'assets/sprites/npc_face.png', kind: 'npc', w: 0.9, h: 0.9, actorId: 8003 },
    { name: '玩家 · 男', file: 'assets/characters/male_blue_ani20.png', kind: 'npc', w: 0.9, h: 1.0, actorId: 300 },
    { name: '荒野狼', file: 'assets/sprites/wolf_head.png', kind: 'mob', w: 0.9, h: 0.9, groupId: 1, model: 401 },
    { name: '女性角色', file: 'assets/characters/female_white_ani21.png', kind: 'npc', w: 0.9, h: 1.0, actorId: 301 },
  ],
};
Object.values(PALETTES).forEach(arr => arr.forEach(p => preload(p.file)));

let history = [];
let future = [];
let hitboxes = [];
let gateFrame = 0;
let painting = false;
let rectStart = null;

const canvas = $('#map-canvas');
const ctx = canvas.getContext('2d');

function snapshot() {
  return {
    terrain: terrain.map(r => r.slice()),
    blocked: Array.from(blocked),
    objects: OBJECTS.map(o => ({ ...o })),
  };
}
function restore(s) {
  terrain = s.terrain.map(r => r.slice());
  blocked.clear();
  s.blocked.forEach(k => blocked.add(k));
  OBJECTS = s.objects.map(o => ({ ...o }));
}
function pushHistory() {
  history.push(snapshot());
  if (history.length > 40) history.shift();
  future = [];
}
function undo() {
  if (!history.length) { toast('没有可撤销的操作', 'warn'); return; }
  future.push(snapshot());
  restore(history.pop());
  drawMap();
  renderObjectTree();
  renderSceneInspector();
  toast('已撤销');
}
function redo() {
  if (!future.length) { toast('没有可重做的操作', 'warn'); return; }
  history.push(snapshot());
  restore(future.pop());
  drawMap();
  renderObjectTree();
  renderSceneInspector();
  toast('已重做');
}

function terrainIndex(t, x, y) {
  const n = TERRAIN[t].cols * TERRAIN[t].rows;
  return Math.abs((x * 7 + y * 13 + x * y * 3) % n);
}

function drawMap() {
  const cell = state.cell;
  canvas.width = MAP_W * cell;
  canvas.height = MAP_H * cell;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  hitboxes = [];

  if (state.layers.terrain) {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = TERRAIN[terrain[y][x]] || TERRAIN.grass;
        const im = IMG[t.file];
        const idx = terrainIndex(terrain[y][x], x, y);
        const sx = (idx % t.cols) * 24;
        const sy = Math.floor(idx / t.cols) * 24;
        if (ready(t.file)) ctx.drawImage(im, sx, sy, 24, 24, x * cell, y * cell, cell, cell);
        else { ctx.fillStyle = '#3e3326'; ctx.fillRect(x * cell, y * cell, cell, cell); }
      }
    }
  }

  if (state.layers.grid) {
    ctx.strokeStyle = 'rgba(255,255,255,.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= MAP_W; x++) { ctx.beginPath(); ctx.moveTo(x * cell + .5, 0); ctx.lineTo(x * cell + .5, canvas.height); ctx.stroke(); }
    for (let y = 0; y <= MAP_H; y++) { ctx.beginPath(); ctx.moveTo(0, y * cell + .5); ctx.lineTo(canvas.width, y * cell + .5); ctx.stroke(); }
  }

  if (state.layers.collision) {
    for (const key of blocked) {
      const [x, y] = key.split(',').map(Number);
      ctx.fillStyle = 'rgba(224,107,98,.16)';
      ctx.fillRect(x * cell, y * cell, cell, cell);
      ctx.strokeStyle = 'rgba(224,107,98,.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x * cell + 3, y * cell + 3); ctx.lineTo((x + 1) * cell - 3, (y + 1) * cell - 3);
      ctx.moveTo((x + 1) * cell - 3, y * cell + 3); ctx.lineTo(x * cell + 3, (y + 1) * cell - 3);
      ctx.stroke();
    }
  }

  const draws = OBJECTS.filter(o => {
    if (o.kind === 'portal') return state.layers.portals;
    if (o.kind === 'prop') return state.layers.props;
    return state.layers.actors;
  }).sort((a, b) => a.y - b.y);

  for (const o of draws) {
    const px = o.x * cell;
    const py = o.y * cell;
    const w = o.w * cell;
    const h = o.h * cell;
    const src = o.kind === 'portal' ? `assets/sprites/gate_left_${(gateFrame % 4) + 1}.png` : o.sprite;
    preload(src);
    const im = IMG[src];

    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath();
    ctx.ellipse(px, py - 2, Math.max(7, w * .32), Math.max(3, h * .07), 0, 0, Math.PI * 2);
    ctx.fill();

    if (o.kind === 'portal') {
      const t = Date.now() / 520;
      ctx.strokeStyle = `rgba(231,183,94,${.28 + Math.sin(t) * .16})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py - 2, w * .42 + Math.sin(t) * 3, h * .08 + Math.sin(t) * 1.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (ready(src)) ctx.drawImage(im, px - w / 2, py - h, w, h);
    else { ctx.fillStyle = '#6fa8dc'; ctx.fillRect(px - 6, py - h, 12, h); }

    if (o.kind === 'npc' || o.kind === 'mob') {
      ctx.fillStyle = o.kind === 'mob' ? 'rgba(224,107,98,.8)' : 'rgba(95,192,139,.85)';
      ctx.beginPath();
      ctx.arc(px, py - 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    hitboxes.push({ id: o.id, x: px - w / 2, y: py - h, w, h });
  }

  const sel = OBJECTS.find(o => o.id === state.selectedObj);
  if (sel) {
    const px = sel.x * cell;
    const py = sel.y * cell;
    const w = sel.w * cell;
    const h = sel.h * cell;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#f08a4b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px - w / 2 - 2, py - h - 2, w + 4, h + 4);
    ctx.setLineDash([]);

    const label = sel.name;
    ctx.font = '11px -apple-system, sans-serif';
    const tw = ctx.measureText(label).width;
    const bx = clamp(px - tw / 2 - 6, 4, canvas.width - tw - 16);
    const by = Math.max(4, py - h - 24);
    ctx.fillStyle = 'rgba(18,14,11,.92)';
    ctx.strokeStyle = 'rgba(240,138,75,.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw + 12, 17, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f4d3b8';
    ctx.fillText(label, bx + 6, by + 12);
  }
}

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (canvas.width / r.width),
    y: (e.clientY - r.top) * (canvas.height / r.height),
  };
}
function cellAt(p) {
  return { x: Math.floor(p.x / state.cell), y: Math.floor(p.y / state.cell) };
}
function objAt(p) {
  for (let i = hitboxes.length - 1; i >= 0; i--) {
    const b = hitboxes[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.id;
  }
  return null;
}

function paintCell(cx, cy) {
  if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return;
  if (state.tool === 'collision') {
    const k = cx + ',' + cy;
    blocked.has(k) ? blocked.delete(k) : blocked.add(k);
    return;
  }
  const pick = state.palettePick;
  if (state.tool === 'eraser') terrain[cy][cx] = 'grass';
  else if (pick && pick.terrain) terrain[cy][cx] = pick.terrain;
  else terrain[cy][cx] = 'grass';
}

function placeObject(cx, cy) {
  const pick = state.palettePick;
  if (!pick || pick.terrain) return;
  const id = `${pick.kind}-${Date.now().toString(36)}`;
  const o = {
    id,
    kind: pick.kind,
    name: pick.name,
    x: cx + .5,
    y: cy + .9,
    sprite: pick.file,
    w: pick.w || .9,
    h: pick.h || 1,
    propId: pick.propId,
    actorId: pick.actorId,
    groupId: pick.groupId,
    model: pick.model,
    gx: cx,
    gy: cy,
    anim: false,
  };
  OBJECTS.push(o);
  state.selectedObj = id;
  renderObjectTree();
  renderSceneInspector();
  toast(`已放置 ${pick.name} 到 (${cx}, ${cy})`);
}

canvas.addEventListener('pointerdown', (e) => {
  const p = canvasPoint(e);
  const c = cellAt(p);
  if (state.tool === 'select') {
    const id = objAt(p);
    if (id) {
      state.selectedObj = id;
      renderObjectTree();
      renderSceneInspector();
      drawMap();
    }
    return;
  }
  if (state.tool === 'eyedropper') {
    if (c.x >= 0 && c.y >= 0 && c.x < MAP_W && c.y < MAP_H) {
      const t = terrain[c.y][c.x];
      state.palettePick = PALETTES.tiles.find(x => x.terrain === t) || null;
      renderPalette();
      toast(`已吸取地形：${TERRAIN[t].label}`);
    }
    return;
  }
  if (state.tool === 'rect') { rectStart = c; return; }
  pushHistory();
  painting = true;
  if (state.tool === 'brush' && state.palettePick && !state.palettePick.terrain) {
    placeObject(c.x, c.y);
  } else {
    paintCell(c.x, c.y);
  }
  drawMap();
  updateStatus(c, p);
});

canvas.addEventListener('pointermove', (e) => {
  const p = canvasPoint(e);
  const c = cellAt(p);
  updateStatus(c, p);
  if (painting) {
    paintCell(c.x, c.y);
    drawMap();
  }
});

window.addEventListener('pointerup', () => {
  if (rectStart) {
    const end = rectStart;
    pushHistory();
    for (let y = Math.min(rectStart.y, end.y); y <= Math.max(rectStart.y, end.y); y++) {
      for (let x = Math.min(rectStart.x, end.x); x <= Math.max(rectStart.x, end.x); x++) paintCell(x, y);
    }
    rectStart = null;
    drawMap();
  }
  if (painting) { painting = false; renderSceneInspector(); }
});

function updateStatus(c, p) {
  const inside = c.x >= 0 && c.y >= 0 && c.x < MAP_W && c.y < MAP_H;
  $('#st-coord').textContent = inside ? `${c.x}, ${c.y}` : '—';
  $('#st-tile').textContent = inside ? TERRAIN[terrain[c.y][c.x]].label : '—';
  $('#st-zoom').textContent = Math.round((state.cell / 24) * 100) + '%';
  $('#zoom-val').textContent = Math.round((state.cell / 24) * 100) + '%';
}

function setTool(tool) {
  state.tool = tool;
  $$('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  const names = { select: '选择', brush: '画笔', rect: '矩形', eraser: '橡皮', collision: '碰撞', eyedropper: '吸管' };
  $('#st-tool').textContent = names[tool] || tool;
  canvas.style.cursor = tool === 'select' ? 'default' : tool === 'eraser' ? 'cell' : 'crosshair';
}

function renderSceneList() {
  $('#scene-list').innerHTML = SCENES.map((s, i) => `
    <div class="scene-item ${state.scene === i ? 'active' : ''}" data-scene="${i}">
      <span class="thumb"><img src="${s.img}" alt=""></span>
      <span class="meta"><span class="nm">${esc(s.name)}</span><span class="sz">#${s.id} · ${s.w}×${s.h} · ${esc(s.status)}</span></span>
    </div>`).join('');
  $$('#scene-list .scene-item').forEach(el => el.addEventListener('click', () => {
    state.scene = Number(el.dataset.scene);
    renderSceneList();
    toast(`已切换到场景「${SCENES[state.scene].name}」`);
  }));
}

const OBJ_META = {
  npc: { icon: 'i-user', label: 'NPC', tag: 'blue' },
  mob: { icon: 'i-graph', label: '怪物', tag: 'red' },
  prop: { icon: 'i-box', label: '装饰', tag: 'gold' },
  portal: { icon: 'i-arrow', label: '传送门', tag: 'ember' },
};

function renderObjectTree() {
  const order = ['npc', 'mob', 'prop', 'portal'];
  const list = [...OBJECTS].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.y - b.y);
  $('#obj-tree').innerHTML = list.map(o => {
    const m = OBJ_META[o.kind];
    return `<div class="obj-row ${state.selectedObj === o.id ? 'active' : ''}" data-obj="${esc(o.id)}">
      <svg class="icon"><use href="#${m.icon}"/></svg>
      <span>${esc(o.name)}</span><span class="oid">${esc(o.id)}</span>
    </div>`;
  }).join('');
  $('#obj-count').textContent = OBJECTS.length;
  $$('#obj-tree .obj-row').forEach(el => el.addEventListener('click', () => {
    state.selectedObj = el.dataset.obj;
    renderObjectTree();
    renderSceneInspector();
    drawMap();
  }));
}

function renderPalette() {
  const items = PALETTES[state.paletteTab] || [];
  $('#palette-grid').innerHTML = items.map((p, i) => `
    <button class="pal-item ${state.palettePick === p ? 'active' : ''}" data-pick="${i}" title="${esc(p.name)}">
      <img src="${p.file}" alt="${esc(p.name)}"><span class="pal-name">${esc(p.name)}</span>
    </button>`).join('');
  $$('#palette-grid .pal-item').forEach(el => el.addEventListener('click', () => {
    state.palettePick = items[Number(el.dataset.pick)];
    setTool('brush');
    renderPalette();
    toast(`画笔：${state.palettePick.name}${state.palettePick.terrain ? ' · 地形' : ' · 摆放'}`);
  }));
}

function objField(label, value, field, type = 'text', extra = '') {
  return `<div class="field-row"><label>${label}</label><input class="input mono" type="${type}" value="${esc(value ?? '')}" data-field="${field}" ${extra}></div>`;
}

function renderSceneInspector() {
  const o = OBJECTS.find(x => x.id === state.selectedObj);
  if (!o) {
    $('#insp-kind').textContent = '场景 · document';
    $('#insp-title').textContent = '荒村 #1';
    $('#scene-inspector').innerHTML = `
      <div class="group-label">场景概览</div>
      <div class="spec-grid">
        <div class="spec"><label>尺寸</label><span>16 × 12</span></div>
        <div class="spec"><label>瓦片</label><span>24 px</span></div>
        <div class="spec"><label>对象</label><span>${OBJECTS.length}</span></div>
        <div class="spec"><label>入口</label><span>48, 48</span></div>
      </div>
      <div class="e-note"><b>提示</b>：点击场景里的对象进行编辑；左侧调色板选择瓦片或装饰后，用画笔直接画/摆放。</div>`;
    return;
  }
  const m = OBJ_META[o.kind];
  $('#insp-kind').textContent = `${m.label} · placement`;
  $('#insp-title').textContent = o.name;

  let specific = '';
  if (o.kind === 'portal') {
    specific = `
      <div class="group-label">传送目标</div>
      <div class="field-row"><label>目标场景</label><select class="input" data-field="targetMapId">${SCENES.map(s => `<option value="${s.id}" ${o.targetMapId === s.id ? 'selected' : ''}>#${s.id} ${esc(s.name)}</option>`).join('')}</select></div>
      ${objField('目标 X', o.targetX, 'targetX', 'number')}
      ${objField('目标 Y', o.targetY, 'targetY', 'number')}
      ${objField('门资源', o.gatePropId, 'gatePropId', 'number')}
      <div class="field-row"><label>触发</label><select class="input" data-field="trigger"><option ${o.trigger === '踩踏触发' ? 'selected' : ''}>踩踏触发</option><option ${o.trigger === '点击触发' ? 'selected' : ''}>点击触发</option></select></div>`;
  } else if (o.kind === 'npc') {
    specific = `
      <div class="group-label">角色引用</div>
      ${objField('actorId', o.actorId, 'actorId', 'number')}
      ${objField('descId', o.descId, 'descId', 'number')}
      ${objField('像素 X', o.px, 'px', 'number')}
      ${objField('像素 Y', o.py, 'py', 'number')}
      <div class="field-row"><label>交互</label><select class="input" data-field="interact"><option ${o.interact === '对话 + 商店' ? 'selected' : ''}>对话 + 商店</option><option ${o.interact === '商店' ? 'selected' : ''}>商店</option><option ${o.interact === '对话' ? 'selected' : ''}>对话</option></select></div>`;
  } else if (o.kind === 'mob') {
    specific = `
      <div class="group-label">怪物组</div>
      ${objField('groupId', o.groupId, 'groupId', 'number')}
      ${objField('model / bz', o.model, 'model', 'number')}
      ${objField('游走半径', o.wander, 'wander', 'number')}
      ${objField('仇恨半径', o.aggro, 'aggro', 'number')}`;
  } else {
    specific = `
      <div class="group-label">装饰</div>
      ${objField('propId', o.propId, 'propId', 'number')}
      ${objField('gx', o.gx, 'gx', 'number')}
      ${objField('gy', o.gy, 'gy', 'number')}
      <div class="field-row"><label>动画</label><select class="input" data-field="anim"><option value="false" ${!o.anim ? 'selected' : ''}>静态</option><option value="true" ${o.anim ? 'selected' : ''}>循环</option></select></div>`;
  }

  const note = {
    portal: '传送门走 r13 bit20 的 <code>propSegment</code>；门本身是 <code>real_gate</code> 4 帧动画，触发后服务端只回目标场景与落点。',
    npc: 'NPC 走 r13 <b>bit3</b>，坐标是 <b>像素</b>（gx×24）；外观由 <code>descId</code> 指向 <code>/ani</code> 帧图。',
    mob: '怪物是 r13 <b>bit13 ba 物件</b>，客户端本地游走；<b>bit8</b> 只用来同步其他玩家。改 model 会影响 <code>bz</code> 与客户端渲染。',
    prop: '装饰走 r13 <b>bit19 resourceSegment</b>，按脚底 y 排序绘制。未切片图集不会出现在客户端，必须先切片登记。',
  }[o.kind];

  $('#scene-inspector').innerHTML = `
    <div class="group-label">摆放</div>
    <div class="field-row"><label>实例 ID</label><input class="input mono" value="${esc(o.id)}" readonly></div>
    ${objField('X（格）', o.x, 'x', 'number', 'step="0.1"')}
    ${objField('Y（格）', o.y, 'y', 'number', 'step="0.1"')}
    ${objField('宽（格）', o.w, 'w', 'number', 'step="0.05"')}
    ${objField('高（格）', o.h, 'h', 'number', 'step="0.05"')}
    ${specific}
    <div class="e-note"><b>引擎语义</b>${note}</div>
    <div class="inspector-actions">
      <button class="btn sm" data-toast="已定位并在视口选中 ${esc(o.name)}"><svg class="icon"><use href="#i-cursor"/></svg>定位</button>
      <button class="btn sm" data-action="duplicate"><svg class="icon"><use href="#i-copy"/></svg>复制</button>
      <button class="btn sm danger" data-action="delete"><svg class="icon"><use href="#i-trash"/></svg>删除</button>
    </div>`;
}

$('#scene-inspector').addEventListener('change', (e) => {
  const el = e.target.closest('[data-field]');
  if (!el) return;
  const o = OBJECTS.find(x => x.id === state.selectedObj);
  if (!o) return;
  let v = el.value;
  if (el.type === 'number') v = Number(v);
  if (el.dataset.field === 'anim') v = v === 'true';
  o[el.dataset.field] = v;
  drawMap();
  toast('属性已更新 · 待保存');
});

$('#scene-inspector').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const idx = OBJECTS.findIndex(x => x.id === state.selectedObj);
  if (idx < 0) return;
  if (btn.dataset.action === 'delete') {
    pushHistory();
    const [removed] = OBJECTS.splice(idx, 1);
    state.selectedObj = OBJECTS[0] ? OBJECTS[0].id : null;
    renderObjectTree();
    renderSceneInspector();
    drawMap();
    toast(`已删除 ${removed.name}`);
  }
  if (btn.dataset.action === 'duplicate') {
    pushHistory();
    const src = OBJECTS[idx];
    const copy = { ...src, id: src.id + '-copy', x: clamp(src.x + .8, 0, MAP_W), y: clamp(src.y + .5, 0, MAP_H), name: src.name + ' 副本' };
    OBJECTS.push(copy);
    state.selectedObj = copy.id;
    renderObjectTree();
    renderSceneInspector();
    drawMap();
    toast('已复制实例');
  }
});

$$('#layer-list input[data-layer]').forEach(cb => cb.addEventListener('change', () => {
  state.layers[cb.dataset.layer] = cb.checked;
  drawMap();
}));

$('#palette-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-palette]');
  if (!btn) return;
  state.paletteTab = btn.dataset.palette;
  state.palettePick = null;
  $$('#palette-tabs button').forEach(b => b.classList.toggle('active', b === btn));
  renderPalette();
});

$$('.tool').forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));
$('#undo-btn').addEventListener('click', undo);
$('#redo-btn').addEventListener('click', redo);
$('#zoom-in').addEventListener('click', () => { state.cell = clamp(state.cell + 12, 24, 72); drawMap(); updateStatus({ x: -1, y: -1 }); });
$('#zoom-out').addEventListener('click', () => { state.cell = clamp(state.cell - 12, 24, 72); drawMap(); updateStatus({ x: -1, y: -1 }); });
$('#fit-btn').addEventListener('click', () => {
  state.cell = 48; drawMap(); updateStatus({ x: -1, y: -1 });
  toast('视口已适应窗口');
});

setInterval(() => { if (state.view === 'scene') { gateFrame++; drawMap(); } }, 320);

/* ══════════════════════════════════════════════════════════
   精灵工作台
   ══════════════════════════════════════════════════════════ */
const TEMPLATES = [
  {
    key: 'ani20', name: 'ani 20 · 男性蓝装', crumb: 'ani 20 · 男性蓝装',
    file: 'assets/characters/male_blue_ani20.png', w: 50, h: 27, dims: '50×27',
    bit: '8-bit', pal: 135, trns: 45, frames: 6, cols: 3, rows: 2, source: 'jar/ani/20',
    note: '玩家基础体 / 部件合成', palette: ['#3f022f', '#76174a', '#3e2e4d', '#ca4360', '#63398a', '#a82a45', '#241f44', '#553f68', '#8c7c31', '#f16298', '#7e5c88', '#fff43e', '#ff9d67', '#623055', '#90253e', '#673106', '#4c89ef', '#e14d6f', '#886b87', '#4b51c8', '#d6c0b5', '#a7974e', '#f2dd7d', '#cf2700'],
    segments: [
      { name: '7000 · 头发 / 头盔', range: '7000–7021', color: '#6fa8dc', x: .02, y: .02, w: .44, h: .34 },
      { name: '8000 · 身体 / 披风', range: '8000–8044', color: '#e7b75e', x: .34, y: .28, w: .42, h: .54 },
      { name: '3000 · 武器段', range: '3000–3011', color: '#e06a35', x: .68, y: .10, w: .30, h: .62 },
    ],
  },
  {
    key: 'ani21', name: 'ani 21 · 女性白装', crumb: 'ani 21 · 女性白装',
    file: 'assets/characters/female_white_ani21.png', w: 41, h: 44, dims: '41×44',
    bit: '8-bit', pal: 174, trns: 58, frames: 6, cols: 3, rows: 2, source: 'jar/ani/21',
    note: '玩家基础体 / 部件合成', palette: ['#581536', '#313045', '#332b6a', '#ebfefa', '#3f022f', '#ececec', '#6a514c', '#57403c', '#5f6da4', '#310f51', '#413e5d', '#c46a5f', '#876c66', '#769dc1', '#eeb288', '#afa276', '#a67f76', '#dfc19b', '#5e3521', '#ffa289', '#b9eaf6', '#dba88c', '#16123a', '#77749d'],
    segments: [
      { name: '7000 · 头发 / 头饰', range: '7000–7021', color: '#6fa8dc', x: .02, y: .02, w: .40, h: .38 },
      { name: '8000 · 身体 / 裙摆', range: '8000–8044', color: '#e7b75e', x: .36, y: .30, w: .40, h: .56 },
      { name: '3000 · 武器段', range: '3000–3011', color: '#e06a35', x: .72, y: .08, w: .26, h: .64 },
    ],
  },
  {
    key: 'ani34', name: 'ani 34 · 棕甲战士', crumb: 'ani 34 · 棕甲战士',
    file: 'assets/characters/warrior_brown_ani34.png', w: 49, h: 59, dims: '49×59',
    bit: '8-bit', pal: 141, trns: 47, frames: 9, cols: 3, rows: 3, source: 'jar/ani/34',
    note: '荒野狼 model 401 / 多部件', palette: ['#430e1d', '#734732', '#9e6848', '#502829', '#c38560', '#ebba7f', '#6e6442', '#fff4d0', '#afa276', '#bdad9a', '#740f0f', '#887155', '#3f022f', '#dfc19b', '#93502e', '#5f5a45', '#75765b', '#bfb2a0', '#f7ecb8', '#d92b2b', '#c37016', '#f0ae20', '#e9dec4', '#563a15'],
    segments: [
      { name: '7000 · 头部 / 马具', range: '7000–7021', color: '#6fa8dc', x: .02, y: .02, w: .46, h: .34 },
      { name: '8000 · 躯干 / 鞍具', range: '8000–8044', color: '#e7b75e', x: .30, y: .30, w: .44, h: .52 },
      { name: '3000 · 武器段', range: '3000–3011', color: '#e06a35', x: .72, y: .08, w: .26, h: .70 },
    ],
  },
  {
    key: 'ani23', name: 'ani 23 · 骑士套装', crumb: 'ani 23 · 骑士套装',
    file: 'assets/characters/armor_set_ani23.png', w: 59, h: 47, dims: '59×47',
    bit: '8-bit', pal: 79, trns: 27, frames: 6, cols: 3, rows: 2, source: 'jar/ani/23',
    note: '装备套装 / partCode 联动', palette: ['#581536', '#721944', '#aa5947', '#8776bf', '#463e61', '#675b90', '#fcdcad', '#f08366', '#f5b287', '#e9a760', '#fff2c6', '#cf7258'],
    segments: [
      { name: '7000 · 头盔 / 发饰', range: '7000–7021', color: '#6fa8dc', x: .02, y: .02, w: .42, h: .34 },
      { name: '8000 · 铠甲 / 披风', range: '8000–8044', color: '#e7b75e', x: .34, y: .28, w: .44, h: .56 },
      { name: '3000 · 武器段', range: '3000–3011', color: '#e06a35', x: .72, y: .06, w: .26, h: .64 },
    ],
  },
  {
    key: 'ani33', name: 'ani 33 · 蓝色特效', crumb: 'ani 33 · 蓝色特效',
    file: 'assets/characters/effect_blue_ani33.png', w: 53, h: 35, dims: '53×35',
    bit: '8-bit', pal: 96, trns: 33, frames: 8, cols: 4, rows: 2, source: 'jar/ani/33',
    note: '技能特效 / 不参与换装', palette: ['#111a33', '#1d3b6e', '#2d6bb0', '#63b3e0', '#b9eaf6', '#ffffff', '#3f022f', '#76174a', '#4c89ef', '#6fa8dc', '#cfe7ff', '#0b1122'],
    segments: [
      { name: '特效层 · 不参与 partCode', range: '—', color: '#6fa8dc', x: .02, y: .04, w: .94, h: .90 },
    ],
  },
  {
    key: 'tile400', name: 'tile 400 · 草沙过渡', crumb: 'tile 400 · 草沙过渡',
    file: 'assets/tiles/grass_sand_mix_tile20.png', w: 96, h: 72, dims: '96×72',
    bit: '8-bit', pal: 28, trns: 6, frames: 12, cols: 4, rows: 3, source: 'jar/m/6k',
    note: 'autotile 过渡图集 / 24×24 格', palette: ['#5f8c45', '#4f7a39', '#6f9a51', '#87ad63', '#bda76d', '#cdb77c', '#a98f63', '#8d7650', '#345f92', '#3e6ca1', '#5a87b8', '#2a4c76', '#6b7d5a', '#79694f', '#d6c7a2', '#3e3326'],
    segments: [],
  },
];

const spriteCanvas = $('#sprite-canvas');
const spriteCtx = spriteCanvas.getContext('2d');

function currentTemplate() {
  return TEMPLATES.find(t => t.key === state.template) || TEMPLATES[0];
}

function renderTemplateList() {
  $('#tpl-list').innerHTML = TEMPLATES.map(t => `
    <div class="tpl-item ${state.template === t.key ? 'active' : ''}" data-tpl="${t.key}">
      <span class="tpl-thumb"><img src="${t.file}" alt=""></span>
      <span class="tpl-meta"><span class="tpl-name">${esc(t.name)}</span><span class="tpl-sub">${esc(t.dims)} · ${t.frames} 帧 · ${esc(t.source)}</span></span>
    </div>`).join('');
  $$('#tpl-list .tpl-item').forEach(el => el.addEventListener('click', () => selectTemplate(el.dataset.tpl)));
}

function selectTemplate(key) {
  state.template = key;
  state.spriteFrame = 0;
  state.swatch = 0;
  const t = currentTemplate();
  preload(t.file);
  $('#spr-crumb').textContent = t.crumb;
  $('#spr-title').textContent = t.crumb;
  const dimsTag = $('#view-sprite .crumbs .tag.mono');
  if (dimsTag) dimsTag.textContent = t.dims;
  renderTemplateList();
  drawSprite();
  renderFrameStrip();
  renderSpriteInspector();
}

function drawSprite() {
  const t = currentTemplate();
  const im = IMG[t.file];
  if (!ready(t.file)) { setTimeout(drawSprite, 120); return; }
  const z = state.spriteZoom;
  const pad = 20;
  spriteCanvas.width = t.w * z + pad * 2;
  spriteCanvas.height = t.h * z + pad * 2;
  spriteCtx.imageSmoothingEnabled = false;
  spriteCtx.clearRect(0, 0, spriteCanvas.width, spriteCanvas.height);
  spriteCtx.drawImage(im, pad, pad, t.w * z, t.h * z);

  if ($('#spr-grid').checked) {
    spriteCtx.strokeStyle = 'rgba(255,255,255,.065)';
    spriteCtx.lineWidth = 1;
    for (let x = 0; x <= t.w; x++) {
      spriteCtx.beginPath(); spriteCtx.moveTo(pad + x * z + .5, pad); spriteCtx.lineTo(pad + x * z + .5, pad + t.h * z); spriteCtx.stroke();
    }
    for (let y = 0; y <= t.h; y++) {
      spriteCtx.beginPath(); spriteCtx.moveTo(pad, pad + y * z + .5); spriteCtx.lineTo(pad + t.w * z, pad + y * z + .5); spriteCtx.stroke();
    }
  }

  if (t.frames > 1) {
    spriteCtx.strokeStyle = 'rgba(255,255,255,.16)';
    spriteCtx.setLineDash([3, 3]);
    for (let c = 1; c < t.cols; c++) {
      const x = pad + (t.w / t.cols) * c * z;
      spriteCtx.beginPath(); spriteCtx.moveTo(x + .5, pad); spriteCtx.lineTo(x + .5, pad + t.h * z); spriteCtx.stroke();
    }
    for (let r = 1; r < t.rows; r++) {
      const y = pad + (t.h / t.rows) * r * z;
      spriteCtx.beginPath(); spriteCtx.moveTo(pad, y + .5); spriteCtx.lineTo(pad + t.w * z, y + .5); spriteCtx.stroke();
    }
    spriteCtx.setLineDash([]);
    const fw = (t.w / t.cols) * z;
    const fh = (t.h / t.rows) * z;
    const fx = pad + (state.spriteFrame % t.cols) * fw;
    const fy = pad + Math.floor(state.spriteFrame / t.cols) * fh;
    spriteCtx.fillStyle = 'rgba(240,138,75,.10)';
    spriteCtx.fillRect(fx, fy, fw, fh);
    spriteCtx.strokeStyle = 'rgba(240,138,75,.8)';
    spriteCtx.lineWidth = 1.5;
    spriteCtx.strokeRect(fx + .5, fy + .5, fw - 1, fh - 1);
  }

  if ($('#spr-segments').checked && t.segments.length) {
    spriteCtx.font = '10px ui-monospace, monospace';
    for (const s of t.segments) {
      const x = pad + s.x * t.w * z;
      const y = pad + s.y * t.h * z;
      const w = s.w * t.w * z;
      const h = s.h * t.h * z;
      spriteCtx.fillStyle = hexA(s.color, .10);
      spriteCtx.fillRect(x, y, w, h);
      spriteCtx.strokeStyle = hexA(s.color, .85);
      spriteCtx.lineWidth = 1;
      spriteCtx.strokeRect(x + .5, y + .5, w - 1, h - 1);
      spriteCtx.fillStyle = s.color;
      spriteCtx.fillText(s.range, x + 4, y + 12);
    }
  }
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function renderFrameStrip() {
  const t = currentTemplate();
  const strip = $('#frame-strip');
  const cols = t.cols, rows = t.rows;
  const thumbs = Array.from({ length: t.frames }, (_, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const px = cols > 1 ? (col / (cols - 1)) * 100 : 0;
    const py = rows > 1 ? (row / (rows - 1)) * 100 : 0;
    return `<div class="frame-thumb ${state.spriteFrame === i ? 'active' : ''}" data-frame="${i}" title="帧 ${i + 1}" style="background-image:url('${t.file}');background-size:${cols * 100}% ${rows * 100}%;background-position:${px}% ${py}%"><span>F${i + 1}</span></div>`;
  }).join('');
  strip.innerHTML = `<button class="btn sm ghost frame-play" data-toast="播放 ${t.frames} 帧 · 8 fps · 循环"><svg class="icon"><use href="#i-play"/></svg>8 fps</button>${thumbs}<span class="muted" style="margin-left:auto;font-size:10px">帧切分由动画描述决定，不由编辑器猜</span>`;
}

$('#frame-strip').addEventListener('click', (e) => {
  const f = e.target.closest('[data-frame]');
  if (!f) return;
  state.spriteFrame = Number(f.dataset.frame);
  renderFrameStrip();
  drawSprite();
});

function renderSpriteInspector() {
  const t = currentTemplate();
  const swatches = t.palette.map((c, i) => `<button class="swatch ${state.swatch === i ? 'active' : ''}" style="background:${c}" data-swatch="${i}" title="${c}"></button>`).join('');
  const segs = t.segments.length
    ? t.segments.map(s => `<div class="seg-row"><span class="seg-dot" style="background:${s.color}"></span><span class="seg-name">${esc(s.name)}</span><span class="seg-range">${esc(s.range)}</span></div>`).join('')
    : '<div class="muted" style="font-size:10px;padding:6px 0">该模板是地形图集，不使用 partCode 索引段。</div>';
  $('#sprite-inspector').innerHTML = `
    <div class="group-label">模板规格</div>
    <div class="spec-grid">
      <div class="spec"><label>尺寸</label><span>${t.dims}</span></div>
      <div class="spec"><label>位深</label><span>${t.bit}</span></div>
      <div class="spec"><label>PLTE</label><span>${t.pal} 色</span></div>
      <div class="spec"><label>tRNS</label><span>${t.trns}</span></div>
      <div class="spec"><label>帧</label><span>${t.frames} 帧</span></div>
      <div class="spec"><label>来源</label><span style="font-size:9px">${esc(t.source)}</span></div>
    </div>
    <div class="kv"><span class="k">用途</span><span class="v">${esc(t.note)}</span></div>
    <div class="group-label">索引段 · 引擎换装</div>
    <div class="seg-list">${segs}</div>
    <div class="e-note"><b>硬约束</b>：必须是索引色 PNG；尺寸 / 位深 / PLTE / tRNS 与模板一致；只能使用模板内已有色号。保存即跑 linter。</div>
    <div class="group-label">调色板 <span class="muted" style="font-weight:400">· 仅可选模板色</span></div>
    <div class="palette-panel" id="spr-palette">${swatches}</div>
    <div class="group-label">Linter</div>
    <div class="lint-row ok"><svg class="icon"><use href="#i-check"/></svg><span>尺寸 ${t.dims} 与模板一致</span></div>
    <div class="lint-row ok"><svg class="icon"><use href="#i-check"/></svg><span>PLTE ${t.pal} / tRNS ${t.trns} 校验和匹配</span></div>
    <div class="lint-row ok"><svg class="icon"><use href="#i-check"/></svg><span>未发现调色板外颜色索引</span></div>
    <div class="lint-row warn"><svg class="icon"><use href="#i-warn"/></svg><span>3 个像素落在 8000 段外，换装时不会被替换 <span class="ln">L12</span></span></div>
    <div class="action-row">
      <button class="btn sm" data-toast="已复制 ${esc(t.crumb)} 为草稿 sprite-7021"><svg class="icon"><use href="#i-copy"/></svg>派生模板</button>
      <button class="btn sm ghost" data-toast="导出 manifest.json + 索引色 PNG"><svg class="icon"><use href="#i-download"/></svg>导出</button>
    </div>`;
  $$('#spr-palette .swatch').forEach(el => el.addEventListener('click', () => {
    state.swatch = Number(el.dataset.swatch);
    renderSpriteInspector();
  }));
}

['#spr-grid', '#spr-segments'].forEach(sel => $(sel).addEventListener('change', drawSprite));
$('#spr-zoom-in').addEventListener('click', () => { state.spriteZoom = clamp(state.spriteZoom + 2, 4, 16); $('#spr-zoom-val').textContent = state.spriteZoom + '×'; drawSprite(); });
$('#spr-zoom-out').addEventListener('click', () => { state.spriteZoom = clamp(state.spriteZoom - 2, 4, 16); $('#spr-zoom-val').textContent = state.spriteZoom + '×'; drawSprite(); });

/* ══════════════════════════════════════════════════════════
   角色合成
   ══════════════════════════════════════════════════════════ */
const MODELS = [
  { name: '玩家 · 男 · 蓝装', file: 'assets/characters/male_blue_ani20.png', preview: 'assets/characters/preview_ani20.png', model: 3, desc: 20, look: 0x12, gender: 0, race: 1, klass: 2 },
  { name: '玩家 · 女 · 白装', file: 'assets/characters/female_white_ani21.png', preview: 'assets/characters/preview_ani21.png', model: 4, desc: 21, look: 0x13, gender: 1, race: 1, klass: 3 },
  { name: '佣兵 · 棕甲', file: 'assets/characters/warrior_brown_ani34.png', preview: 'assets/characters/preview_ani34.png', model: 7, desc: 34, look: 0x22, gender: 0, race: 2, klass: 2 },
  { name: '骑士 · 套装', file: 'assets/characters/armor_set_ani23.png', preview: 'assets/characters/preview_ani23.png', model: 9, desc: 23, look: 0x32, gender: 0, race: 3, klass: 2 },
  { name: '蓝色特效', file: 'assets/characters/effect_blue_ani33.png', preview: 'assets/characters/preview_ani33.png', model: 12, desc: 33, look: 0x40, gender: 0, race: 4, klass: 0 },
];
MODELS.forEach(m => { preload(m.file); preload(m.preview); });

function actorFilter(partCode) {
  const variant = partCode & 3;
  const group = (partCode >> 2) & 3;
  if (!partCode) return 'none';
  const parts = [];
  parts.push(`hue-rotate(${variant * 46 + group * 10}deg)`);
  parts.push(`saturate(${1 + group * .14})`);
  if (variant === 3) parts.push('brightness(1.1)');
  if (group === 3) parts.push('contrast(1.08)');
  return parts.join(' ');
}

function renderModelList() {
  $('#model-list').innerHTML = MODELS.map((m, i) => `
    <div class="tpl-item ${state.actorModel === i ? 'active' : ''}" data-model="${i}">
      <span class="tpl-thumb"><img src="${m.preview}" alt=""></span>
      <span class="tpl-meta"><span class="tpl-name">${esc(m.name)}</span><span class="tpl-sub">model ${m.model} · desc ${m.desc} · look 0x${m.look.toString(16)}</span></span>
    </div>`).join('');
  $$('#model-list .tpl-item').forEach(el => el.addEventListener('click', () => {
    state.actorModel = Number(el.dataset.model);
    state.partCode = 0;
    renderModelList();
    renderActorMatrix();
    updateActor();
    renderActorInspector();
  }));
}

function renderActorMatrix() {
  const m = MODELS[state.actorModel];
  $('#actor-matrix').innerHTML = Array.from({ length: 16 }, (_, i) => `
    <button class="matrix-cell ${state.partCode === i ? 'active' : ''}" data-part="${i}" title="partCode ${i} · group ${i >> 2} / variant ${i & 3}">
      <img src="${m.preview}" alt="" style="filter:${actorFilter(i)}"><span>${i}</span>
    </button>`).join('');
  $$('#actor-matrix .matrix-cell').forEach(el => el.addEventListener('click', () => {
    state.partCode = Number(el.dataset.part);
    renderActorMatrix();
    updateActor();
    renderActorInspector();
  }));
}

function updateActor() {
  const m = MODELS[state.actorModel];
  const im = $('#actor-preview-img');
  im.src = m.preview;
  im.style.filter = actorFilter(state.partCode);
  const bz = (state.partCode << 8) | m.model;
  $('#actor-label').textContent = `model ${m.desc} · partCode 0x${state.partCode.toString(16).padStart(2, '0')} · bz 0x${bz.toString(16).padStart(4, '0')} · 循环`;
  const tag = $('#view-actor .crumbs .tag.mono');
  if (tag) tag.textContent = `bz 0x${bz.toString(16).padStart(4, '0')}`;
  $('#actor-title') && ($('#actor-title').textContent = m.name);
}

function renderActorInspector() {
  const m = MODELS[state.actorModel];
  const bz = (state.partCode << 8) | m.model;
  const variant = state.partCode & 3;
  const group = (state.partCode >> 2) & 3;
  $('#actor-inspector').innerHTML = `
    <div class="group-label">外观位域</div>
    <div class="bits">
      <div class="bit"><div class="b">${m.gender}</div><div class="l">gender 1b</div></div>
      <div class="bit"><div class="b">${m.race}</div><div class="l">race 3b</div></div>
      <div class="bit"><div class="b">${m.klass}</div><div class="l">klass 4b</div></div>
      <div class="bit"><div class="b">0</div><div class="l">face 2b</div></div>
    </div>
    <div class="group-label">部件编码</div>
    <div class="field-row"><label>partCode</label><input class="input mono" id="actor-part-input" type="number" min="0" max="15" value="${state.partCode}"></div>
    <div class="spec-grid">
      <div class="spec"><label>variant · n&3</label><span>${variant}</span></div>
      <div class="spec"><label>group · (n&gt;&gt;2)&3</label><span>${group}</span></div>
    </div>
    <div class="e-note"><b>预算</b>：客户端 <code>ar.a()</code> 只读 <code>bz</code> 高 8 位，拆成两组 2 bit，最多 <b>4×4 = 16</b> 种部件组合。超出只能扩充 ani 索引段，不能靠多层叠加。</div>
    <div class="group-label">引擎读出</div>
    <div class="readout">
      <div><span class="k">baseModel</span> = <span class="v">${m.model}</span>  <span class="k">descId</span> = <span class="v">${m.desc}</span></div>
      <div><span class="k">look</span> = <span class="v">0x${m.look.toString(16).padStart(2, '0')}</span>  <span class="k">face</span> = <span class="v">0</span></div>
      <div><span class="k">bz</span> = (partCode &lt;&lt; 8) | baseModel</div>
      <div><span class="k">bz</span> = <span class="v">0x${bz.toString(16).padStart(4, '0')}</span></div>
    </div>
    <div class="group-label">动画</div>
    <div class="field-row"><label>idle</label><input class="input mono" value="0–1 · 8fps"></div>
    <div class="field-row"><label>walk</label><input class="input mono" value="2–3 · 8fps"></div>
    <div class="field-row"><label>attack</label><input class="input mono" value="4–5 · 10fps"></div>
    <div class="group-label">引用</div>
    <div class="kv"><span class="k">装备</span><span class="v">2 件带 partCode 的装备模板</span></div>
    <div class="kv"><span class="k">场景</span><span class="v">玩家出生点 / 角色预览</span></div>
    <div class="action-row">
      <button class="btn sm" data-toast="已应用 partCode 0x${state.partCode.toString(16).padStart(2, '0')}"><svg class="icon"><use href="#i-check"/></svg>应用</button>
      <button class="btn sm ghost" data-toast="已打开 16 格组合预览"><svg class="icon"><use href="#i-grid"/></svg>矩阵</button>
    </div>`;
  $('#actor-part-input').addEventListener('change', (e) => {
    state.partCode = clamp(Number(e.target.value) || 0, 0, 15);
    renderActorMatrix();
    updateActor();
    renderActorInspector();
  });
}

/* ══════════════════════════════════════════════════════════
   内容图谱
   ══════════════════════════════════════════════════════════ */
const CATALOGS = [
  { key: 'all', name: '全部实体', count: 25, icon: 'i-graph' },
  { key: 'actor', name: '角色 / NPC', count: 8, icon: 'i-user' },
  { key: 'monster', name: '怪物', count: 5, icon: 'i-graph' },
  { key: 'item', name: '物品', count: 5, icon: 'i-box' },
  { key: 'skill', name: '技能', count: 3, icon: 'i-pixel' },
  { key: 'shop', name: '商店', count: 2, icon: 'i-file' },
  { key: 'quest', name: '任务', count: 1, icon: 'i-map' },
  { key: 'level', name: '等级曲线', count: 1, icon: 'i-arrow' },
];

const ENTITIES = [
  { id: 300, name: '玩家 · 男', kind: 'actor', refs: 12, status: 'ok' },
  { id: 301, name: '玩家 · 女', kind: 'actor', refs: 8, status: 'ok' },
  { id: 8001, name: '村长 · 乌木', kind: 'actor', refs: 3, status: 'ok' },
  { id: 8002, name: '行商 · 赫拉', kind: 'actor', refs: 2, status: 'ok' },
  { id: 401, name: '荒野狼', kind: 'monster', refs: 4, status: 'warn' },
  { id: 402, name: '荒野狼 · 精英', kind: 'monster', refs: 1, status: 'ok' },
  { id: 5001, name: '铁剑', kind: 'item', refs: 5, status: 'ok' },
  { id: 5002, name: '狼牙', kind: 'item', refs: 3, status: 'ok' },
  { id: 5003, name: '治疗药水', kind: 'item', refs: 6, status: 'ok' },
  { id: 3001, name: '火球术', kind: 'skill', refs: 2, status: 'ok' },
  { id: 3002, name: '治疗术', kind: 'skill', refs: 2, status: 'ok' },
  { id: 7001, name: '铁匠铺', kind: 'shop', refs: 1, status: 'ok' },
  { id: 'Q101', name: '荒野的威胁', kind: 'quest', refs: 2, status: 'ok' },
  { id: 'tile_399', name: '草地 · 399', kind: 'level', refs: 2, status: 'ok' },
];

const GRAPH_SPEC = {
  monster: { left: [['定义', 'actor#401'], ['掉落', '狼牙 5002'], ['技能', '撕咬 3003']], right: [['场景', '荒村 #1 ×2'], ['怪物组', '野狼群'], ['任务', 'Q101']] },
  actor: { left: [['定义', 'actors[300]'], ['外观', 'descId 20'], ['装备', 'partCode 0x05']], right: [['场景', '出生点'], ['对话', 'Q101'], ['商店', '铁匠铺']] },
  item: { left: [['定义', 'items[5002]'], ['图标', 'spr 513'], ['价格', '12 金']], right: [['掉落', '荒野狼 40%'], ['商店', '铁匠铺'], ['初始背包', '玩家模板']] },
  skill: { left: [['定义', 'skills[3001]'], ['特效', 'ani/33'], ['蓝耗', '8']], right: [['角色', '玩家 300'], ['怪物', '荒野狼'], ['战斗', 'r60 回包']] },
  shop: { left: [['定义', 'shops[7001]'], ['NPC', '村长 8001'], ['货币', '金币']], right: [['物品', '铁剑 5001'], ['物品', '药水 5003'], ['场景', '荒村 #1']] },
  quest: { left: [['定义', 'quests[Q101]'], ['NPC', '村长 8001'], ['前置', 'Q100']], right: [['目标', '荒野狼 ×3'], ['奖励', '狼牙 5002'], ['等级', 'Lv.1–10']] },
  level: { left: [['定义', 'levelCurve'], ['来源', 'exp-table'], ['上限', 'Lv.60']], right: [['玩家', '300'], ['怪物', '401'], ['任务', 'Q101']] },
};

const catalogLabel = { actor: '角色', monster: '怪物', item: '物品', skill: '技能', shop: '商店', quest: '任务', level: '等级' };

function renderCatalogList() {
  $('#catalog-list').innerHTML = CATALOGS.map(c => `
    <div class="catalog-item ${state.contentKind === c.key ? 'active' : ''}" data-catalog="${c.key}">
      <svg class="icon"><use href="#${c.icon}"/></svg><span>${esc(c.name)}</span><span class="count">${c.count}</span>
    </div>`).join('');
  $$('#catalog-list .catalog-item').forEach(el => el.addEventListener('click', () => {
    state.contentKind = el.dataset.catalog;
    renderCatalogList();
    renderContentTable();
  }));
}

function filteredEntities() {
  const q = state.contentQuery.trim().toLowerCase();
  return ENTITIES.filter(e => {
    if (state.contentKind !== 'all' && e.kind !== state.contentKind) return false;
    if (q && !(e.name + ' ' + e.id).toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderContentTable() {
  const list = filteredEntities();
  $('#content-count').textContent = `${list.length} 项`;
  $('#content-table-body').innerHTML = list.map(e => `
    <tr class="${String(state.contentSelected) === String(e.id) ? 'active' : ''}" data-entity="${esc(e.id)}">
      <td class="id">${esc(e.id)}</td>
      <td class="nm">${esc(e.name)}</td>
      <td><span class="tag ${e.kind === 'monster' ? 'red' : e.kind === 'actor' ? 'blue' : e.kind === 'item' ? 'gold' : ''}">${esc(catalogLabel[e.kind] || e.kind)}</span></td>
      <td class="num">${e.refs}</td>
      <td>${e.status === 'warn' ? '<span class="tag gold">1 警告</span>' : '<span class="tag green">通过</span>'}</td>
    </tr>`).join('');
  $$('#content-table-body tr').forEach(tr => tr.addEventListener('click', () => {
    state.contentSelected = tr.dataset.entity;
    renderContentTable();
    renderGraph();
    renderImpact();
  }));
}

function currentEntity() {
  return ENTITIES.find(e => String(e.id) === String(state.contentSelected)) || ENTITIES[0];
}

function renderGraph() {
  const e = currentEntity();
  const spec = GRAPH_SPEC[e.kind] || GRAPH_SPEC.actor;
  const svg = $('#graph-svg');
  if (!svg) return;
  $('#content-title').textContent = e.name;
  const node = (x, y, label, root) => {
    const short = label.length > 11 ? label.slice(0, 10) + '…' : label;
    return `<g class="graph-node ${root ? 'root' : ''}">
      <rect x="${x}" y="${y}" width="96" height="28" rx="5"/>
      <text x="${x + 8}" y="${y + 18}">${esc(short)}</text>
    </g>`;
  };
  const edge = (x1, y1, x2, y2) => `<path class="graph-edge hot" d="M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}"/>`;
  const ys = [26, 106, 186];
  let html = '';
  spec.left.forEach((n, i) => { html += edge(100, ys[i] + 14, 116, 110); html += node(4, ys[i], n[1], false); });
  spec.right.forEach((n, i) => { html += edge(212, 110, 228, ys[i] + 14); html += node(228, ys[i], n[1], false); });
  html += node(116, 96, e.name, true);
  svg.innerHTML = html;
}

function renderImpact() {
  const e = currentEntity();
  const spec = GRAPH_SPEC[e.kind] || GRAPH_SPEC.actor;
  const rows = spec.right.map((n, i) => `<div class="impact-row"><span class="kind">${esc(n[0])}</span><span>${esc(n[1])}</span><span class="r">${i + 1} 处</span></div>`).join('');
  const host = $('#impact-list');
  if (host) host.innerHTML = rows + `<div class="impact-row"><span class="kind">合计</span><span>${e.refs} 处引用</span><span class="r">${e.status === 'warn' ? '需确认' : '完整'}</span></div>`;
}

/* ══════════════════════════════════════════════════════════
   构建发布
   ══════════════════════════════════════════════════════════ */
const ARTIFACTS = [
  { name: 'world.json', sub: '内容文档 · v2 · 49 KB', hash: '9f3c1a72b04e5d18', size: '49.2 KB', icon: 'i-file' },
  { name: 'assets-pack.zip', sub: '瓦片 / 精灵 / 装饰 · 59 项', hash: 'c71e8d034ab9f652', size: '2.41 MB', icon: 'i-box' },
  { name: 'client.jar', sub: 'ani 注入 + 服务器地址 patch', hash: '4a90bb2ce713f08d', size: '1.87 MB', icon: 'i-lock' },
  { name: 'manifest.json', sub: '构建元数据 · 可复现', hash: 'e50d7aa13c9f2b64', size: '3.1 KB', icon: 'i-terminal' },
];

const REVISIONS = [
  { rev: 'r128', title: '家园 121 接入 + 传送门落点', who: '超', when: '12 分钟前', env: '预发', active: true },
  { rev: 'r127', title: '农场建筑可点击 · bit13 ba', who: '超', when: '今天 09:41', env: '开发', active: false },
  { rev: 'r126', title: '回滚基点 · 稳定版', who: '超', when: '昨天 18:06', env: '生产', active: false },
  { rev: 'r125', title: '失败 · 引用缺失（怪物组 2）', who: '7K', when: '昨天 17:52', env: '开发', active: false },
  { rev: 'r124', title: 'sprite 7012 派生', who: '7K', when: '昨天 16:20', env: '开发', active: false },
  { rev: 'r123', title: '初始内容曲线', who: '林', when: '12-12 11:08', env: '开发', active: false },
];

const AUDIT = [
  { who: '超', act: '发布 <b>#128</b> 到预发', when: '10:42' },
  { who: '超', act: '修改 <b>传送门 1</b> 落点 48,48 → 72,96', when: '10:39' },
  { who: '7K', act: '派生 <b>sprite 7012</b> 并提交评审', when: '10:18' },
  { who: '林', act: '评审通过 <b>荒野狼</b> 掉落表', when: '09:31' },
  { who: '超', act: '合并 <b>PR #92</b> 家园地图', when: '09:55' },
];

function renderArtifacts() {
  $('#artifact-list').innerHTML = ARTIFACTS.map(a => `
    <div class="artifact">
      <div class="file-icon"><svg class="icon"><use href="#${a.icon}"/></svg></div>
      <div class="a-main"><div class="a-name">${esc(a.name)}</div><div class="a-sub">${esc(a.sub)}</div><div class="a-hash">sha256 ${esc(a.hash)}…</div></div>
      <div class="a-size">${esc(a.size)}</div>
      <button class="mini-btn" data-toast="已复制 ${esc(a.name)} 的下载地址"><svg class="icon sm"><use href="#i-download"/></svg></button>
    </div>`).join('');
}

function renderRevisions() {
  $('#revision-list').innerHTML = REVISIONS.map(r => `
    <div class="rev ${r.active ? 'active' : ''}" data-rev="${esc(r.rev)}">
      <span class="rev-dot"></span>
      <span class="rev-main"><span class="rev-title">${esc(r.rev)} · ${esc(r.title)}</span><span class="rev-sub">${esc(r.who)} · ${esc(r.env)}</span></span>
      <span class="rev-time">${esc(r.when)}</span>
    </div>`).join('');
  $$('#revision-list .rev').forEach(el => el.addEventListener('click', () => {
    $$('#revision-list .rev').forEach(x => x.classList.toggle('active', x === el));
    toast(`已查看 ${el.dataset.rev} 的构建详情`);
  }));
}

function renderAudit() {
  $('#audit-list').innerHTML = AUDIT.map(a => `
    <div class="audit-row"><span class="who">${esc(a.who)}</span><span class="act">${a.act}</span><span class="when">${esc(a.when)}</span></div>`).join('');
}

function runBuild() {
  const btn = $('#build-btn');
  if (btn.disabled) return;
  btn.disabled = true;
  btn.innerHTML = '<svg class="icon"><use href="#i-clock"/></svg>构建中…';
  const stages = $$('#stage-line .stage');
  stages.forEach(s => {
    s.classList.remove('done', 'running');
    const bar = s.querySelector('.stage-bar i');
    if (bar) bar.style.width = '0%';
  });
  let i = 0;
  const step = () => {
    if (i >= 4) {
      stages[4].classList.add('done');
      stages[4].querySelector('.stage-time').textContent = '进行中';
      stages[4].querySelector('.stage-bar i').style.width = '64%';
      btn.disabled = false;
      btn.innerHTML = '<svg class="icon"><use href="#i-rocket"/></svg>构建内容';
      const pill = $('.build-pill');
      if (pill) pill.innerHTML = '<span class="dot dot-ok"></span><span>构建 #129 已发布</span><span class="muted">刚刚</span>';
      toast('构建 #129 完成：4 个产物 · 0 错误 · 已发布到预发');
      return;
    }
    const s = stages[i];
    s.classList.add('running');
    const bar = s.querySelector('.stage-bar i');
    if (bar) bar.style.width = '100%';
    setTimeout(() => {
      s.classList.remove('running');
      s.classList.add('done');
      i++;
      step();
    }, 620);
  };
  step();
}

$('#build-btn').addEventListener('click', runBuild);

/* ══════════════════════════════════════════════════════════
   初始化
   ══════════════════════════════════════════════════════════ */
state.swatch = 0;

renderAssetFilters();
renderAssetGrid();
renderAssetInspector();

renderSceneList();
renderObjectTree();
renderPalette();
renderSceneInspector();
setTool('select');

renderTemplateList();
renderFrameStrip();
renderSpriteInspector();

renderModelList();
renderActorMatrix();
updateActor();
renderActorInspector();

renderCatalogList();
renderContentTable();
renderGraph();
renderImpact();

renderArtifacts();
renderRevisions();
renderAudit();

$('#asset-search').addEventListener('input', (e) => {
  state.assetQuery = e.target.value;
  renderAssetGrid();
});
$('#asset-filters').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-kind]');
  if (!btn) return;
  state.assetKind = btn.dataset.kind;
  renderAssetFilters();
  renderAssetGrid();
});
$('#asset-view-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  $$('#asset-view-seg button').forEach(x => x.classList.toggle('active', x === b));
  toast(b.textContent === '网格' ? '已切换到网格视图' : '列表视图将在正式版实现');
});

$('#content-search').addEventListener('input', (e) => {
  state.contentQuery = e.target.value;
  renderContentTable();
});

document.addEventListener('click', (e) => {
  const openAsset = e.target.closest('[data-asset-open]');
  if (openAsset) {
    state.assetSelected = Number(openAsset.dataset.assetOpen);
    switchView('sprite');
  }
});

window.addEventListener('resize', () => {
  if (state.view === 'scene') drawMap();
  if (state.view === 'sprite') drawSprite();
});

/* 深链接：#scene / #sprite / #actor …（方便评审时直接打开某一屏） */
const initialView = (location.hash || '').replace(/^#\/?/, '');
if (['overview', 'assets', 'scene', 'sprite', 'actor', 'content', 'build'].includes(initialView)) {
  switchView(initialView);
  if (initialView === 'scene') setTimeout(drawMap, 180);
  if (initialView === 'sprite') setTimeout(drawSprite, 180);
}


