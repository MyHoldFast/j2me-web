// 宠物：最小数据模型（领养/查看/喂养/出战）。
//
// player.pets: [{ id, defId, name, level, exp, hp, maxHp, mp, maxMp, atk, def, speed }]
// player.activePetId
import { spendGold, goldOf } from './economy.js';

const PET_DEFS = [
  { defId: 9001, name: '荒野幼狼', baseHp: 60, baseMp: 10, atk: 8, def: 3, speed: 100 },
  { defId: 9002, name: '小山贼', baseHp: 80, baseMp: 5, atk: 10, def: 4, speed: 95 },
  { defId: 9003, name: '野猪崽', baseHp: 100, baseMp: 0, atk: 12, def: 6, speed: 90 },
];

// 宠物默认技能（模板自带一个主动技能）：学习/升级模型后续再扩。
const PET_SKILLS = {
  // 9001 用疾风步（MP 8）而不是基础剑术（MP 0）：战斗中能直接看到
  // 宠物 MP 10→2，作为「技能真的放出来了」的量化证据。
  9001: [{ id: 3, level: 1 }],   // 疾风步
  9002: [{ id: 2, level: 1 }],   // 烈火斩
  9003: [{ id: 9, level: 1 }],   // 疾风连斩
};

export function skillsOf(pet) {
  if (!pet) return [];
  if (Array.isArray(pet.skills) && pet.skills.length) return pet.skills.map(x => ({ ...x }));
  return (PET_SKILLS[Number(pet.defId)] || []).map(x => ({ ...x }));
}

let seq = 0;
function nextId() {
  seq = (seq + 1) % 1_000_000;
  return `pet_${Date.now().toString(36)}_${seq.toString(36)}`;
}

export function petDefs() {
  return PET_DEFS.map(x => ({ ...x }));
}

function box(player) {
  if (!Array.isArray(player.pets)) player.pets = [];
  return player.pets;
}

export function list(player) {
  return box(player).map(p => ({ ...p }));
}

export function activeOf(player) {
  return box(player).find(p => String(p.id) === String(player.activePetId)) || null;
}

export function adopt(player, defId = PET_DEFS[0].defId, name = '') {
  const def = PET_DEFS.find(x => Number(x.defId) === Number(defId));
  if (!def) return { ok: false, reason: 'unknown_pet' };
  const list0 = box(player);
  if (list0.length >= 5) return { ok: false, reason: 'pet_limit' };
  const pet = {
    id: nextId(), defId: def.defId, name: String(name || def.name).slice(0, 16),
    level: 1, exp: 0,
    hp: def.baseHp, maxHp: def.baseHp,
    mp: def.baseMp, maxMp: def.baseMp,
    atk: def.atk, def: def.def, speed: def.speed,
    createdAt: Date.now(),
  };
  list0.push(pet);
  if (!player.activePetId) player.activePetId = pet.id;
  return { ok: true, pet };
}

export function setActive(player, petId) {
  const pet = box(player).find(p => String(p.id) === String(petId));
  if (!pet) return { ok: false, reason: 'not_found' };
  player.activePetId = pet.id;
  return { ok: true, pet };
}

/** 喂养：花金币换经验，升级加属性。 */
export function feed(player, petId, { gold = 20 } = {}) {
  const pet = box(player).find(p => String(p.id) === String(petId));
  if (!pet) return { ok: false, reason: 'not_found' };
  const cost = Math.max(1, Math.trunc(Number(gold) || 20));
  const pay = spendGold(player, cost, { reason: 'pet_feed', ref: `pet_feed:${pet.id}:${Date.now()}` });
  if (!pay.ok) return { ok: false, reason: pay.reason, balance: goldOf(player) };
  pet.exp = (Number(pet.exp) || 0) + cost;
  while (pet.exp >= pet.level * 100) {
    pet.exp -= pet.level * 100;
    pet.level += 1;
    pet.maxHp += 10; pet.hp = pet.maxHp;
    pet.maxMp += 2; pet.mp = pet.maxMp;
    pet.atk += 2; pet.def += 1;
  }
  return { ok: true, pet: { ...pet }, gold: goldOf(player) };
}

// ── 宠物融合（r=44 预览 + xcombinepet 提交 + xdeletecombinepet 拆解）──
//
// 客户端证据：
//   · r=44 请求 `ai.b(int,int,int)` @ ai.java:2510：`pid,pet1,pet2,type`；
//     响应 ai.k @2515：`[44][i16 status]` + 1 字节 + 6×i16 + 3×i32 + 2 字节，
//     客户端 `bd.a(int[])` 用它刷新宠物融合结果（bi.java:7838-7840）。
//   · 确认融合：`xcombinepet <主宠槽> <主宠v()> <副宠槽> <副宠v()>`
//     （bi.java:11435-11441，v() 是 bu.v() 的融合值）。
//   · 拆解：`xdeletecombinepet <petId> <1|2|3>`（bi.java:16901-16927）。
//   · UI 文案：主宠增强、副宠永久消失；最多 3 个融合位（slot 1..3）。
const FUSION_RATE = { hp: 0.25, mp: 0.2, atk: 0.2, def: 0.2, speed: 0.1 };
const FUSION_MAX = 3;

function fusionOf(pet) {
  // 只读：预览/序列化不能顺手给宠物加字段（否则 r44 预览会改数据）。
  if (!pet.fusion || !Array.isArray(pet.fusion.slots)) return { slots: [] };
  return pet.fusion;
}

function ensureFusion(pet) {
  pet.fusion ||= { slots: [] };
  if (!Array.isArray(pet.fusion.slots)) pet.fusion.slots = [];
  return pet.fusion;
}

function findPet(player, value) {
  const list = box(player);
  const s = String(value ?? '');
  if (!s || s === '-1') return null;
  return list.find(p => String(p.id) === s)
    || list.find(p => String(p.defId) === s)
    || null;
}

function findPetBySlotOrId(player, slot, value) {
  const list = box(player);
  return findPet(player, slot) || findPet(player, value) || null;
}

function bonusBetween(main, vice) {
  return {
    hp: Math.max(0, Math.round((Number(vice.maxHp) || 0) * FUSION_RATE.hp)),
    mp: Math.max(0, Math.round((Number(vice.maxMp) || 0) * FUSION_RATE.mp)),
    atk: Math.max(1, Math.round((Number(vice.atk) || 0) * FUSION_RATE.atk)),
    def: Math.max(0, Math.round((Number(vice.def) || 0) * FUSION_RATE.def)),
    speed: Math.max(0, Math.round((Number(vice.speed) || 0) * FUSION_RATE.speed)),
  };
}

function applyBonus(main, b, sign = 1) {
  main.maxHp = Math.max(1, (Number(main.maxHp) || 0) + sign * b.hp);
  main.hp = Math.min(main.maxHp, Math.max(0, (Number(main.hp) || 0) + sign * b.hp));
  main.maxMp = Math.max(0, (Number(main.maxMp) || 0) + sign * b.mp);
  main.mp = Math.min(main.maxMp, Math.max(0, (Number(main.mp) || 0) + sign * b.mp));
  main.atk = Math.max(1, (Number(main.atk) || 0) + sign * b.atk);
  main.def = Math.max(0, (Number(main.def) || 0) + sign * b.def);
  main.speed = Math.max(1, (Number(main.speed) || 0) + sign * b.speed);
}

/** 融合后的 int[12]（ai.k）：[type, hp, maxHp, mp, maxMp, atk, def, exp, level, 融合数, type, 0] */
export function combineResult(pet, type = 1) {
  const f = fusionOf(pet);
  return [
    Number(type) || 1,
    Number(pet.hp) || 0,
    Number(pet.maxHp) || 0,
    Number(pet.mp) || 0,
    Number(pet.maxMp) || 0,
    Number(pet.atk) || 0,
    Number(pet.def) || 0,
    Number(pet.exp) || 0,
    Number(pet.level) || 1,
    f.slots.length,
    Number(type) || 1,
    0,
  ];
}

/** r=44：只计算预览，不改数据（客户端还会弹确认框）。 */
export function previewCombine(player, pet1, pet2, type = 1) {
  // ★ 客户端选完主宠就会立刻用 pet1=<主宠>、pet2=-1 拉一次预览
  //   （bi.java:11446 case 171 / n2==24）。此时不能拿 pet1 去顶 pet2，
  //   否则服务端判成 same_pet，客户端弹「不能选择同一只宠物」的模态框，
  //   后面的方向键全被弹窗吃掉。只有一个宠物的 id 时回主宠自身数据即可。
  const main = findPet(player, pet1);
  if (!main) return { ok: false, reason: 'pet1_missing' };
  const second = String(pet2 ?? '');
  if (!second || second === '0' || second === '-1') {
    return { ok: true, main: { ...main }, vice: null, result: combineResult(main, type) };
  }
  const vice = findPet(player, pet2);
  if (!vice) return { ok: false, reason: 'pet2_missing' };
  if (String(main.id) === String(vice.id)) return { ok: false, reason: 'same_pet' };
  if (fusionOf(main).slots.length >= FUSION_MAX) return { ok: false, reason: 'fusion_full' };
  const b = bonusBetween(main, vice);
  const clone = {
    ...main,
    maxHp: main.maxHp + b.hp, hp: main.hp + b.hp,
    maxMp: main.maxMp + b.mp, mp: main.mp + b.mp,
    atk: main.atk + b.atk, def: main.def + b.def, speed: main.speed + b.speed,
    fusion: { slots: [...fusionOf(main).slots, b] },
  };
  return { ok: true, main: { ...main }, vice: { ...vice }, result: combineResult(clone, type) };
}

/** xcombinepet：提交融合，主宠保留、副宠永久移除。 */
export function combine(player, pet1, pet2, type = 1, { at = Date.now(), alt1 = null, alt2 = null } = {}) {
  const main = findPetBySlotOrId(player, pet1, pet2)
    || findPet(player, alt1) || findPet(player, alt2);
  const vice = (findPetBySlotOrId(player, pet2, pet1)
    || findPet(player, alt2) || findPet(player, alt1));
  if (main && vice && String(main.id) === String(vice.id)) {
    // 两个候选落在同一只宠物上：用另一个候选再试一次。
    const other = [pet1, pet2, alt1, alt2].map(v => findPet(player, v))
      .find(p => p && String(p.id) !== String(main.id));
    if (other) return combine(player, main.id, other.id, type, { at });
  }
  if (!main) return { ok: false, reason: 'pet1_missing' };
  if (!vice) return { ok: false, reason: 'pet2_missing' };
  if (String(main.id) === String(vice.id)) return { ok: false, reason: 'same_pet' };
  const f = ensureFusion(main);
  if (f.slots.length >= FUSION_MAX) return { ok: false, reason: 'fusion_full' };
  const b = bonusBetween(main, vice);
  applyBonus(main, b, 1);
  f.slots.push({ ...b, type: Number(type) || 1, fromPetId: vice.id, fromName: vice.name, at });
  main.level = Math.max(Number(main.level) || 1, Number(vice.level) || 1);
  const list = box(player);
  const i = list.findIndex(p => String(p.id) === String(vice.id));
  if (i >= 0) list.splice(i, 1);
  if (String(player.activePetId) === String(vice.id)) player.activePetId = main.id;
  return {
    ok: true,
    pet: { ...main },
    consumedPetId: vice.id,
    fusionCount: f.slots.length,
    result: combineResult(main, type),
  };
}

/** xdeletecombinepet：拆掉一个融合位，扣回该位加成。 */
export function removeFusion(player, petId, slotNo) {
  const pet = findPet(player, petId);
  if (!pet) return { ok: false, reason: 'pet_missing' };
  const f = ensureFusion(pet);
  const i = Math.max(0, Math.trunc(Number(slotNo) || 1) - 1);
  if (i >= f.slots.length) return { ok: false, reason: 'slot_empty' };
  const [b] = f.slots.splice(i, 1);
  applyBonus(pet, b, -1);
  return { ok: true, pet: { ...pet }, fusionCount: f.slots.length, removed: b };
}

/** 出战宠物给服务端战斗的加成（PvP / 服务端 PvE；客户端本地 PvE 不受影响）。 */
export function combatBonus(player) {
  const pet = activeOf(player);
  if (!pet) return { hp: 0, mp: 0, atk: 0, def: 0, speed: 0 };
  return {
    hp: Math.max(0, Math.round((Number(pet.maxHp) || 0) * 0.2)),
    mp: Math.max(0, Math.round((Number(pet.maxMp) || 0) * 0.15)),
    atk: Math.max(0, Math.round((Number(pet.atk) || 0) * 0.5)),
    def: Math.max(0, Math.round((Number(pet.def) || 0) * 0.5)),
    speed: Math.max(0, Math.round((Number(pet.speed) || 0) * 0.1)),
  };
}

/** r=43/44 的 bvDetailEntity 字段映射。 */
export function toDetail(player, pet) {
  const p = pet || activeOf(player) || box(player)[0] || null;
  if (!p) return null;
  return {
    id: 0, name: p.name, level: p.level,
    hp: p.hp, maxHp: p.maxHp, mp: p.mp, maxMp: p.maxMp,
    atk: p.atk, def: p.def, speed: p.speed,
    exp: p.exp || 0,
    bj: 2,
    owner: player.id,
  };
}
