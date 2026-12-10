import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTACK_TYPE, randRange, resist, rangedResist, hitChance, elementHitChance,
  attackPower, resolveAttack, lifeSteal, reflect, skillDamageOf, skillHitOf,
} from '../src/formulas.js';
import { ID, POWER, ATTR, powerId, attrId, SKILL_POWER } from '../src/powers.js';

const rngMin = () => 0;          // 落在随机区间下界
const rngMax = n => n - 1;       // 落在上界

test('属性表来自 APK 枚举：power/attr 两套 id 可反查', () => {
  assert.equal(POWER[1], '力量');
  assert.equal(POWER[60], '技能攻击力');
  assert.equal(ATTR[55], '闪避');
  assert.equal(ATTR[123], '韧性');
  assert.equal(powerId('技能攻击力'), 60);
  assert.equal(attrId('韧性'), 123);
  assert.equal(Object.keys(POWER).length > 90, true, '词条表规模');
  assert.equal(Object.keys(ATTR).length >= 60, true, '属性表规模');
});

test('命中率：物命中 + 技能 - 闪避，下限 30', () => {
  const atk = { [ID.HIT]: 85 };
  const def = { [ID.DODGE]: 20 };
  assert.equal(hitChance(atk, def, 0), 65);
  assert.equal(hitChance(atk, { [ID.DODGE]: 500 }, 0), 30, '闪避过高只压到 30');
  assert.equal(hitChance(atk, def, 10), 75, '技能命中加成');
});

test('元素命中：下限 10，且扣除抗性', () => {
  const atk = { [ID.ELEM_HIT]: 90 };
  assert.equal(elementHitChance(atk, { [ID.ELEM_RESIST]: 30 }), 60);
  assert.equal(elementHitChance(atk, { [ID.ELEM_RESIST]: 999 }), 10);
});

test('近战抵抗：((护甲+近战防御)-破甲)*150/100/(等级+12)，夹 0..75', () => {
  const def = { [ID.ARMOR]: 20, [ID.MELEE_DEF]: 40, [ID.RANGED_DEF]: 40, [ID.LEVEL]: 8 };
  const atk = { [ID.ARMOR_PEN]: 10 };
  // ((20+40-10)*150/100=75) / (8+12=20) = 3
  assert.equal(resist(def, atk), 3);
  // 高防御夹到 75
  const tank = { [ID.ARMOR]: 5000, [ID.MELEE_DEF]: 5000, [ID.LEVEL]: 1 };
  assert.equal(resist(tank, { [ID.ARMOR_PEN]: 0 }), 75);
  // 破甲大于防御 → 0
  assert.equal(resist({ [ID.ARMOR]: 1, [ID.MELEE_DEF]: 1, [ID.LEVEL]: 1 }, { [ID.ARMOR_PEN]: 999 }), 0);
  assert.equal(rangedResist(def, atk), 3);
});

test('近战伤害 = (100-抵抗) * AP * rand(95..105) / 10000', () => {
  const atk = { [ID.MELEE_ATK]: 100, [ID.WPN_MIN]: 10, [ID.WPN_MAX]: 10, [ID.HIT]: 200 };
  const def = { [ID.ARMOR]: 0, [ID.MELEE_DEF]: 0, [ID.LEVEL]: 0, [ID.DODGE]: 0 };
  // AP = 100 + 10 + 0 = 110；抵抗 0；随机取下界 95
  // 伤害 = 100 * 110 * 95 / 10000 = 104.5 → 104
  const r = resolveAttack(atk, def, {}, rngMin);
  assert.equal(r.hit, true);
  assert.equal(r.damage, 104);
  // 随机取上界 105 → 115
  const r2 = resolveAttack(atk, def, {}, rngMax);
  assert.equal(r2.damage, 115);
});

test('暴击：倍率 1.5，暴击率超过 100 时可掷出 1.7', () => {
  const base = { [ID.MELEE_ATK]: 100, [ID.WPN_MIN]: 0, [ID.WPN_MAX]: 0, [ID.HIT]: 200 };
  const def = { [ID.LEVEL]: 0 };
  const normal = resolveAttack({ ...base, [ID.CRIT]: 0 }, def, {}, rngMin);
  const crit15 = resolveAttack({ ...base, [ID.CRIT]: 100 }, def, {}, rngMin);
  assert.equal(normal.crit, false);
  assert.equal(crit15.crit, true);
  // 100 * 100 * 95 / 10000 = 95 → 暴击 1.5 → 142
  assert.equal(Math.round(normal.damage), 95);
  assert.equal(Math.round(crit15.damage), 142);
});

test('韧性减伤：1000-韧性 的千分比', () => {
  const atk = { [ID.MELEE_ATK]: 100, [ID.WPN_MIN]: 0, [ID.WPN_MAX]: 0, [ID.HIT]: 200 };
  const def = { [ID.LEVEL]: 0, [ID.RESILIENCE]: 500 };
  const r = resolveAttack(atk, def, {}, rngMin);
  // 95 → *500/1000 → 47
  assert.equal(r.damage, 47);
});

test('魔法穿透：rand(100)<=穿透/10 时改用 (魔攻-魔防)*(穿透/10+50)/100', () => {
  const atk = { [ID.MAGIC_ATK]: 200, [ID.MAGIC_PEN]: 500, [ID.ELEM_HIT]: 999, [ID.HIT]: 200 };
  const def = { [ID.MAGIC_DEF]: 50, [ID.LEVEL]: 0 };
  // 穿透 500/10 = 50；rng=0 → pierced
  const r = resolveAttack(atk, def, { type: ATTACK_TYPE.MAGIC }, rngMin);
  // (200-50) * (50+50) / 100 = 150
  assert.equal(r.pierced, true);
  assert.equal(r.damage, 150);
});

test('伤害夹在 1..32767', () => {
  const weak = { [ID.MELEE_ATK]: 1, [ID.HIT]: 999 };
  const strongDef = { [ID.ARMOR]: 99999, [ID.MELEE_DEF]: 99999, [ID.LEVEL]: 1 };
  const r = resolveAttack(weak, strongDef, {}, rngMin);
  assert.equal(r.damage >= 1, true);
  const huge = { [ID.MELEE_ATK]: 999999, [ID.HIT]: 999, [ID.WPN_MIN]: 0, [ID.WPN_MAX]: 0 };
  const r2 = resolveAttack(huge, { [ID.LEVEL]: 0 }, {}, rngMin);
  assert.equal(r2.damage, 32767);
});

test('技能词条映射：60=技能攻击力，61=技能命中', () => {
  assert.equal(SKILL_POWER.SKILL_ATK, 60);
  assert.equal(skillDamageOf(60, 30, 61, 5), 30);
  assert.equal(skillDamageOf(61, 5, 60, 25), 25);
  assert.equal(skillDamageOf(1, 99, 0, 0), 0, '非 60 的词条不算伤害');
  assert.equal(skillHitOf(61, 8, 60, 30), 8);
});

test('生命吸收 / 反射 按百分比取整', () => {
  assert.equal(lifeSteal({ [ID.LIFE_STEAL]: 25 }, 100), 25);
  assert.equal(lifeSteal({ [ID.LIFE_STEAL]: 0 }, 100), 0);
  assert.equal(reflect({ [ID.REFLECT]: 30 }, 100), 30);
});

test('随机区间与 Java 语义一致', () => {
  assert.equal(randRange(rngMin, 95, 105), 95);
  assert.equal(randRange(rngMax, 95, 105), 105);
  assert.equal(randRange(rngMin, 7, 7), 7, '上下界相同不加随机');
});
