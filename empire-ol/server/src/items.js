// 物品 / 装备 / 药品：服务端权威模型。
//
// 为什么要有这一层：
//   原版把背包、装备、技能都当成「地图内容模板」下发（world.js 的
//   playerDefaults），同一个账号在任何地图看到的是同一份模板数组，
//   使用物品、穿装备、升级技能都不会真正改变角色。要让「药品/装备数值/
//   技能结算」闭环，必须引入玩家私有且可持久化的物品模型。
//
// 数据模型（落在 accounts.json 的 player 上）：
//   bag  = [{ uid, defId, count }]      背包（uid 稳定，装备引用它）
//   worn = { weapon: uid, armor: uid }  已穿戴（槽位 → 背包 uid）
//
// 与线上格式的关系：
//   客户端只认 bu（背包/仓库/商店）与 bx（r=40 装备列表）。这两份行数据
//   一律由 bag/worn + 物品定义**派生**，不单独持久化，避免三份数据打架。
//   r=13 bit4 / r=35 / r=41 的字节结构不变，只是数据源从模板换成了角色。

// bu 的 attr1Id/attr2Id 填的是 **power 词条 id**（GamePowerType），不是运行时属性。
// 12-10 之前这里用自造的 1..7，正好和官方 id 撞车（1=力量、2=体质…），
// 现已换成 APK 枚举里的真值。
import { powerId } from './powers.js';

export const ATTR = {
  ATK: powerId('近战攻击力'),   // 54
  DEF: powerId('近战防御力'),   // 58
  MAX_HP: powerId('生命值'),    // 7
  MAX_MP: powerId('法力值'),    // 9
  STR: powerId('力量'),         // 1
  VIT: powerId('体质'),         // 2
  CRIT: powerId('暴击'),        // 46
};

/** 装备槽位（顺序即 r=40 列表顺序）。 */
export const SLOTS = ['weapon', 'armor', 'helmet', 'boots', 'ring', 'necklace'];

/** 物品大类（服务端语义，客户端不用）。 */
export const KIND = {
  EQUIP: 'equip',
  POTION: 'potion',
  MATERIAL: 'material',
};

// ── 物品定义 ───────────────────────────────────────────────────────────
// 内容源优先级：catalog（world 的 catalogs.items / 地图 items）里的显式字段
// > 内置定义（下面这几瓶药）> 按客户端 type 推出的默认值。
// type 取值范围来自 protocol.buItem 的分支：12..25/36 是「装备类」case1，
// 这给了我们一个可靠的判据。

/** 内置药品：内容里没有物品表时，药品循环依然能跑（配方可被内容覆盖）。 */
export const BUILTIN_DEFS = [
  { id: 20001, name: '金创药', desc: '恢复 60 点生命', type: 27, level: 1, heal: 60, price: 20 },
  { id: 20002, name: '凝神丹', desc: '恢复 40 点法力', type: 27, level: 1, healMp: 40, price: 25 },
  { id: 20003, name: '大还丹', desc: '恢复 200 点生命', type: 27, level: 5, heal: 200, price: 120 },
];

/** 新角色初始药品（仅在首次迁移且背包为空时发放）。 */
export const STARTER_POTIONS = [
  { defId: 20001, count: 5 },
  { defId: 20002, count: 3 },
];

/** 客户端 type → 槽位。未覆盖的装备 type 按 accessory 处理。 */
const SLOT_BY_TYPE = {
  12: 'weapon',
  13: 'armor',
  14: 'helmet',
  15: 'boots',
  16: 'ring',
  17: 'necklace',
};

export function kindOf(def = {}) {
  if (def.kind) return def.kind;
  if (Number(def.heal ?? 0) > 0 || Number(def.healMp ?? 0) > 0) return KIND.POTION;
  const type = Number(def.type ?? def.r ?? 0);
  if (SLOT_BY_TYPE[type] || (type >= 18 && type <= 25) || type === 36) return KIND.EQUIP;
  return KIND.MATERIAL;
}

export function slotOf(def = {}) {
  if (def.equipSlot) return def.equipSlot;
  const type = Number(def.type ?? def.r ?? 0);
  return SLOT_BY_TYPE[type] || (kindOf(def) === KIND.EQUIP ? 'ring' : null);
}

/**
 * 装备数值。没写 stats 的装备按 type + 等级给一套确定性数值，
 * 保证「穿上就有变化」可被观测和测试；策划可在内容里用 stats 覆盖。
 */
export function statsOf(def = {}) {
  if (def.stats && typeof def.stats === 'object') {
    return {
      atk: Number(def.stats.atk ?? 0) || 0,
      def: Number(def.stats.def ?? 0) || 0,
      maxHp: Number(def.stats.maxHp ?? 0) || 0,
      maxMp: Number(def.stats.maxMp ?? 0) || 0,
      str: Number(def.stats.str ?? 0) || 0,
      vit: Number(def.stats.vit ?? 0) || 0,
      crit: Number(def.stats.crit ?? 0) || 0,
    };
  }
  const lv = Math.max(1, Number(def.level ?? 1) || 1);
  const slot = slotOf(def);
  const table = {
    weapon: { atk: 4 + lv * 2, crit: 2 },
    armor: { def: 3 + lv * 2, maxHp: 10 + lv * 5 },
    helmet: { def: 2 + lv, maxHp: 8 + lv * 3 },
    boots: { def: 1 + lv, maxMp: 5 + lv * 2 },
    ring: { atk: 1 + lv, maxMp: 6 + lv * 2 },
    necklace: { atk: 2 + lv, maxHp: 6 + lv * 2 },
  }[slot] || {};
  return { atk: 0, def: 0, maxHp: 0, maxMp: 0, str: 0, vit: 0, crit: 0, ...table };
}

/** 药品回复量。 */
export function potionOf(def = {}) {
  return {
    heal: Number(def.heal ?? 0) || 0,
    healMp: Number(def.healMp ?? 0) || 0,
  };
}

/** 把 def 里的展示字段整理成统一形状（内容里可能用原名 id/name/level…）。 */
export function normalizeDef(def = {}, fallbackId = 0) {
  return {
    id: Number(def.id ?? def.l ?? fallbackId) || fallbackId,
    name: String(def.name ?? def.m ?? ''),
    desc: String(def.desc ?? def.q ?? ''),
    type: Number(def.type ?? def.r ?? 0) || 0,
    level: Number(def.level ?? def.t ?? 1) || 1,
    price: Number(def.price ?? def.v1 ?? 0) || 0,
    ...def,
  };
}

// ── 背包 / 装备 读写 ───────────────────────────────────────────────────

let seq = 0;
function nextUid() {
  seq += 1;
  return `it_${Date.now().toString(36)}_${seq}`;
}

function sameDef(a, b) {
  // b 可以是背包行，也可以是裸 defId
  const bid = (b && typeof b === 'object') ? b.defId : b;
  return Number(a.defId) === Number(bid);
}

/** 背包里加物品（可堆叠的合并 count）。 */
export function addItem(player, defId, count = 1) {
  const id = Number(defId) || 0;
  const n = Math.max(1, Number(count) || 1);
  if (!player.bag) player.bag = [];
  const row = player.bag.find(x => sameDef(x, id));
  if (row) {
    row.count = (Number(row.count) || 0) + n;
  } else {
    player.bag.push({ uid: nextUid(), defId: id, count: n });
  }
  return player.bag.find(x => sameDef(x, id));
}

/** 从背包扣 count，扣空则删除；返回是否成功。 */
export function removeItem(player, uid, count = 1) {
  const bag = player.bag || [];
  const i = bag.findIndex(x => x.uid === uid);
  if (i < 0) return false;
  const n = Math.max(1, Number(count) || 1);
  const row = bag[i];
  if ((Number(row.count) || 0) < n) return false;
  row.count -= n;
  if (row.count <= 0) {
    // 装备中则同时卸下
    if (player.worn) {
      for (const [slot, wuid] of Object.entries(player.worn)) {
        if (wuid === uid) delete player.worn[slot];
      }
    }
    bag.splice(i, 1);
  }
  return true;
}

export function findInBag(player, uid) {
  return (player.bag || []).find(x => x.uid === uid) || null;
}

/** defId → uid 的便捷查找（客户端 r=22 / r=81 只带物品 id，不带 uid）。 */
export function findInBagByDefId(player, defId) {
  return (player.bag || []).find(x => Number(x.defId) === Number(defId)) || null;
}

/** 穿戴：装备必须在背包里且槽位合法。同槽位旧装备自动回背包（仍在背包里，只是取消 worn）。 */
export function equip(player, uid) {
  const row = findInBag(player, uid);
  if (!row) return { ok: false, reason: 'not_in_bag' };
  const def = catalogDef(row.defId);
  const slot = slotOf(def);
  if (!slot) return { ok: false, reason: 'not_equipment' };
  if (!player.worn) player.worn = {};
  player.worn[slot] = row.uid;
  return { ok: true, slot, defId: row.defId };
}

export function unequip(player, { uid, slot } = {}) {
  if (!player.worn) return { ok: false, reason: 'not_equipped' };
  let target = slot && player.worn[slot] ? slot : null;
  if (!target && uid) {
    target = Object.keys(player.worn).find(s => player.worn[s] === uid) || null;
  }
  if (!target) return { ok: false, reason: 'not_equipped' };
  const defId = findInBag(player, player.worn[target])?.defId;
  delete player.worn[target];
  return { ok: true, slot: target, defId };
}

/**
 * 使用物品：只处理药品（回血/回蓝），其它返回 not_usable。
 * 返回 { ok, kind, hp, mp, defId, remaining }，由调用方写库并回包。
 */
export function useItem(player, uid, { maxHp, maxMp } = {}) {
  const row = findInBag(player, uid);
  if (!row) return { ok: false, reason: 'not_in_bag' };
  const def = catalogDef(row.defId);
  if (kindOf(def) !== KIND.POTION) return { ok: false, reason: 'not_usable' };
  const { heal, healMp } = potionOf(def);
  const hpCap = Number(maxHp ?? player.maxHp ?? 100) || 100;
  const mpCap = Number(maxMp ?? player.maxMp ?? 50) || 50;
  const beforeHp = clampHp(player.hp, hpCap);
  const beforeMp = clampMp(player.mp, mpCap);
  const afterHp = Math.min(hpCap, beforeHp + heal);
  const afterMp = Math.min(mpCap, beforeMp + healMp);
  player.hp = afterHp;
  player.mp = afterMp;
  removeItem(player, uid, 1);
  return {
    ok: true,
    kind: KIND.POTION,
    defId: row.defId,
    hp: afterHp,
    mp: afterMp,
    healed: afterHp - beforeHp,
    healedMp: afterMp - beforeMp,
    remaining: findInBag(player, uid)?.count ?? 0,
  };
}

function clampHp(v, cap) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return cap;
  return Math.min(cap, n);
}

function clampMp(v, cap) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return cap;
  return Math.min(cap, n);
}

// ── 物品目录（注入）─────────────────────────────────────────────────────
// 服务端启动时把 world 内容里的物品表注进来，避免本模块反向依赖 world.js。

let CATALOG = new Map(BUILTIN_DEFS.map(d => [d.id, { ...d }]));

export function setCatalog(defs = []) {
  CATALOG = new Map(BUILTIN_DEFS.map(d => [d.id, { ...d }]));
  for (const raw of defs) {
    if (!raw) continue;
    const def = normalizeDef(raw);
    if (!def.id) continue;
    const prev = CATALOG.get(def.id);
    if (!prev) {
      CATALOG.set(def.id, def);
      continue;
    }
    // ★ 同 id 的多份来源要合并，不能整条覆盖：模板 inventory/equipment 行
    //   常常没有 type（客户端只按 slot 展示），而内容目录/商店行有 type。
    //   合并后既有 type 判槽位，又有 heal/stats 算数值。
    const merged = { ...prev };
    for (const [k, v] of Object.entries(def)) {
      if (v === undefined || v === null || v === '') continue;
      if (merged[k] === undefined || merged[k] === null || merged[k] === '' || merged[k] === 0) {
        merged[k] = v;
      }
    }
    CATALOG.set(def.id, merged);
  }
  return CATALOG.size;
}

/** 给缺 type 的老内容补一个槽位提示（由调用方按 bx 顺序提供）。 */
export function tagEquipment(defId, slot) {
  const id = Number(defId) || 0;
  if (!id || !slot) return null;
  const prev = CATALOG.get(id) || { id };
  const next = { ...prev, equipSlot: slot };
  CATALOG.set(id, next);
  return next;
}

export function catalogDef(defId) {
  return CATALOG.get(Number(defId)) || { id: Number(defId) || 0, type: 0 };
}

export function catalogAll() {
  return [...CATALOG.values()];
}

// ── 派生线上行（bu / bx）─────────────────────────────────────────────────

/** 背包 → bu 行（r=13 bit4 / r=41 / r=81）。 */
export function bagRowsOf(player) {
  const bag = player?.bag || [];
  return bag.map((row, i) => {
    const def = catalogDef(row.defId);
    const st = statsOf(def);
    const count = Number(row.count) || 1;
    return {
      id: def.id,
      slot: Number.isFinite(Number(def.slot)) ? Number(def.slot) : i,
      name: def.name,
      desc: def.desc,
      type: def.type,
      s: 1, p: 1, B: 1, j: 0, A: 0,
      count,
      reqLevel: def.level,
      attr1Id: st.atk ? ATTR.ATK : 0, attr1Val: st.atk,
      attr2Id: st.def ? ATTR.DEF : 0, attr2Val: st.def,
      u: st.maxHp, v: st.maxMp, w: st.str, x: st.vit, y: st.crit, z: 0,
      uid: row.uid,
      worn: isWorn(player, row.uid),
    };
  });
}

export function isWorn(player, uid) {
  const worn = player?.worn || {};
  return Object.values(worn).includes(uid);
}

/** 已穿戴 → bx 详情行（r=40）。字段对齐 protocol.bxDetailEntity。 */
export function equipRowsOf(player) {
  const worn = player?.worn || {};
  const rows = [];
  for (const slot of SLOTS) {
    const uid = worn[slot];
    if (!uid) continue;
    const row = findInBag(player, uid);
    if (!row) continue;
    const def = catalogDef(row.defId);
    const st = statsOf(def);
    rows.push({
      id: def.id,
      name: def.name,
      title: def.title ?? slotLabel(slot),
      level: def.level,
      slot: SLOTS.indexOf(slot),
      gx: 8, gy: 6, face: 0, bM: 0,
      stats: st,
    });
  }
  return rows;
}

export function slotLabel(slot) {
  return {
    weapon: '武器', armor: '护甲', helmet: '头盔',
    boots: '靴子', ring: '戒指', necklace: '项链',
  }[slot] || slot;
}

/** 全部已穿戴装备的属性合计。 */
export function bonusOf(player) {
  const out = { atk: 0, def: 0, maxHp: 0, maxMp: 0, str: 0, vit: 0, crit: 0 };
  for (const row of equipRowsOf(player)) {
    const st = row.stats || {};
    out.atk += st.atk || 0;
    out.def += st.def || 0;
    out.maxHp += st.maxHp || 0;
    out.maxMp += st.maxMp || 0;
    out.str += st.str || 0;
    out.vit += st.vit || 0;
    out.crit += st.crit || 0;
  }
  return out;
}

/**
 * 老数据迁移：把「模板数组」形态的 inventory/equipment 转成 bag/worn。
 * 只有 bag/worn 都缺失时才做，避免覆盖玩家真实进度。
 */
export function ensurePlayerItems(player, { inventory = [], equipment = [] } = {}) {
  if (!player) return player;
  if (Array.isArray(player.bag) && player.bag.length) {
    if (!player.worn) player.worn = {};
    return player;
  }
  player.bag = [];
  player.worn = {};
  for (const row of inventory || []) {
    const defId = Number(row.id ?? row.l ?? 0);
    if (!defId) continue;
    // 模板行本身没有 count 时按 1 件
    addItem(player, defId, Number(row.count ?? row.n ?? 1) || 1);
  }
  for (const row of equipment || []) {
    const defId = Number(row.id ?? 0);
    if (!defId) continue;
    // ★ 老内容的 equipment 行没有 type：按 bx 列表顺序（= SLOTS）补槽位提示，
    //   否则后面 r=22 穿装备时判不出槽位。
    const idx = (equipment || []).indexOf(row);
    const hint = Number.isFinite(Number(row.slot)) && SLOTS[Number(row.slot)]
      ? SLOTS[Number(row.slot)]
      : (SLOTS[idx] || null);
    if (hint && !slotOf(catalogDef(defId))) tagEquipment(defId, hint);

    const hit = findInBagByDefId(player, defId) || addItem(player, defId, 1);
    const slot = slotOf(catalogDef(defId));
    if (slot) player.worn[slot] = hit.uid;
  }
  // 首次迁移：给新角色发一套初始药品，让「吃药回血」这条链一开始就能跑
  if (!player.bag.some(r => kindOf(catalogDef(r.defId)) === KIND.POTION)) {
    for (const p of STARTER_POTIONS) addItem(player, p.defId, p.count);
  }
  return player;
}

/** 把 bag/worn 同步成线上派生行，调用方负责落库。 */
export function syncPlayerRows(player) {
  if (!player) return player;
  player.inventory = bagRowsOf(player);
  player.equipment = equipRowsOf(player);
  return player;
}
