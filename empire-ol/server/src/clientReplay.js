// 客户端战斗重放（cr.java 的掷骰顺序）。
//
// 这不是"再写一套伤害公式"——公式本体已经和 helper 的 GameBattle 对齐（formulas.js）。
// 这里只解决**服务端能不能按同一个 seed、按同样的顺序掷骰**：
//
// cr.java:1703 的 a(bv,bv,bz) 是伤害主流程，RNG 消耗顺序严格如下：
//
//   ① b(100)                             命中判定（cr.b(n) = abs(nextInt()) % n）
//   ② 若攻击类型 3/4 且魔法穿透命中：b(100)   穿透判定（bv.c(74)/10）
//   ③ 基础伤害：
//        63/64 近战/远程 → a(66/67 抵抗)【无随机】 + a(68/69 AP) 里的 a(min,max)【1 次】
//                        + a(95,105) 抖动【1 次】
//        65    魔法      → NPC 时 a(min,max)【1 次】 + a(95,105)【1 次】
//   ④ a(57) 取暴击率【无随机】
//   ⑤ b(100) 暴击判定【1 次】
//   ⑥ 暴击且暴击率 > 100 时，再 b(100) 决定 1.7 倍还是 1.5 倍【1 次】
//
// 未命中时只消耗 ①；这是重放最容易错的地方（少掷一次，后面全错）。
//
// cr.java 里暴击的第二次判定写成 `super.b(100)`（类没有 extends，是 CFR 的产物），
// 按同一 Random 处理；这点需要真实客户端样本最终确认。
import { JavaRandom } from './rng.js';
import { ATTACK_TYPE } from './powers.js';
import { STATUS } from './status.js';

const MAX_DMG = 32767;
const idiv = (a, b) => Math.trunc(a / b);
const A = (f, id) => Number(f?.[id]) || 0;

/** 近战/远程抵抗：((护甲 + 对应防御) - 破甲) * 150/100 / (等级+12)，夹 0..75 */
export function resistOf(def, attacker, ranged = false) {
  const defPart = A(def, ranged ? 53 : 52);
  // ★ 破甲用客户端口径 c(62)（cr.java:1297/1312），不是 helper 的 124；
  //   124 仅作为旧数据的兜底（我们的 fighterOf 目前不填 62，等于 0 破甲，
  //   预测伤害偏保守——所以重放结果只记录、不做硬判）。
  const pen = A(attacker, 62) || A(attacker, 124);
  const raw = idiv(((A(def, 41) + defPart) - pen) * 150, 100);
  const denom = A(def, 10) + 12 || 1;
  const v = idiv(raw, denom);
  return Math.min(75, Math.max(0, v));
}

/** 元素命中：元素命中 + 技能 - 元素抗性，下限 10（cr.a(72,...)） */
export function elemHitChance(attacker, defender, skillHit = 0) {
  return Math.max(10, A(attacker, 72) + Number(skillHit || 0) - A(defender, 58));
}

/**
 * 按客户端顺序结算一次攻击（只掷该掷的骰）。
 * @returns {{hit:boolean, damage:number, crit:boolean, rngCalls:number, parsedPierce:boolean}}
 */
export function replayHit({
  attacker = {}, defender = {}, rng = null,
  type = ATTACK_TYPE.MELEE, skillDamage = 0, skillHit = 0,
} = {}) {
  const r = (rng && typeof rng.absMod === 'function') ? rng : new JavaRandom(rng ?? 0);
  let calls = 0;
  const roll = (n) => { calls += 1; return r.absMod(n); };

  // ① 命中
  const hitPct = type === ATTACK_TYPE.MAGIC ? elemHitChance(attacker, defender, skillHit)
    : Math.max(30, A(attacker, 56) + Number(skillHit || 0) - A(defender, 55));
  if (roll(100) > hitPct) {
    return { hit: false, damage: 0, crit: false, rngCalls: calls, pierced: false };
  }

  // ② 魔法穿透（只在有穿透属性时掷骰；cr.java 无条件 b(100)，这里保留）
  let pierced = false;
  const pen = idiv(A(attacker, 125), 10);
  if (type === ATTACK_TYPE.MAGIC) {
    pierced = roll(100) <= pen;
  }

  // ③ 基础伤害
  let dmg;
  if (type === ATTACK_TYPE.MAGIC) {
    const wpn = attacker.npc ? A(attacker, 75) + roll(Math.max(1, A(attacker, 76) - A(attacker, 75) + 1)) : 0;
    const mult = elemHitChance(attacker, defender, skillHit);
    dmg = idiv((A(attacker, 51) + Number(skillDamage || 0) + wpn) * mult * (95 + roll(11)), 10000);
    if (pierced) {
      const raw = A(attacker, 51) - A(defender, 54);
      dmg = idiv((raw <= 0 ? 1 : raw) * (pen + 50), 100);
    }
  } else {
    const ranged = type === ATTACK_TYPE.RANGED;
    const resist = resistOf(defender, attacker, ranged);
    const base = A(attacker, ranged ? 50 : 49);
    const wpnMin = A(attacker, 75);
    const wpn = wpnMin + roll(Math.max(1, A(attacker, 76) - wpnMin + 1));
    const ap = base + Number(skillDamage || 0) + wpn;
    dmg = idiv((100 - resist) * ap * (95 + roll(11)), 10000);
  }
  if (dmg <= 0) dmg = 1;

  // ④⑤ 暴击
  const critPct = A(attacker, 57) + Number(skillCritOf(skillDamage));
  const crit = roll(100) < critPct;
  if (crit) {
    const over = Math.max(0, critPct - 100);
    const mult = roll(100) < over ? 17 : 15;
    dmg = idiv(dmg * mult, 10);
  }

  // ⑥ 韧性（无随机）
  dmg = idiv(dmg * (1000 - A(defender, 123)), 1000);
  if (dmg <= 0) dmg = 1;
  if (dmg > MAX_DMG) dmg = MAX_DMG;
  return { hit: true, damage: dmg, crit, rngCalls: calls, pierced };
}

/** 兼容旧调用：暴击加成单独传时用这个包装 */
function skillCritOf() { return 0; }

/**
 * 回放一条动作日志。
 * @param {{seed:number, orders:Array, sides:Map<number,object>, skills:Map<number,object>}} opt
 * @returns {{hp:Map<number,number>, rngCalls:number, hits:Array}}
 */
export function replayBattle({ seed = 0, orders = [], sides = new Map(), skills = new Map() } = {}) {
  const rng = new JavaRandom(seed);
  const hp = new Map();
  for (const [slot, unit] of sides) hp.set(slot, Number(unit.hp ?? A(unit, 0)) || 0);
  const hits = [];

  for (const order of orders || []) {
    const type = Number(order.type);
    if (type === 53 || type === 54 || type === 58) continue;  // 防御/逃跑/跳过不掷骰
    if (type !== 51 && type !== 55 && type !== 56) continue;
    const actorSlot = Number(order.actor);
    const targetSlot = Number(order.target);
    const attacker = sides.get(actorSlot);
    const defender = sides.get(targetSlot);
    if (!attacker || !defender) continue;

    const def = type === 55 ? skills.get(Number(order.slot)) : null;
    const r = replayHit({
      attacker, defender, rng,
      type: def?.attackType ?? A(attacker, 77) ?? ATTACK_TYPE.MELEE,
      skillDamage: def?.damage || 0,
      skillHit: def?.hitrate || 0,
    });
    hp.set(targetSlot, Math.max(0, (hp.get(targetSlot) || 0) - (r.hit ? r.damage : 0)));
    hits.push({ ...r, actor: actorSlot, target: targetSlot, type });
  }

  return { hp, rngCalls: hits.reduce((n, h) => n + h.rngCalls, 0), hits };
}

/**
 * 与 r=33 上报的 ehp/emp 对照。
 * @returns {{consistent:boolean, delta:number, reason?:string}}
 */
export function verifySettlement({ predictedHp = null, reportedHp = null, tolerance = 0 } = {}) {
  if (predictedHp == null || reportedHp == null) {
    return { consistent: false, delta: NaN, reason: 'missing_hp' };
  }
  const p = Number(predictedHp);
  const r = Number(reportedHp);
  if (!Number.isFinite(p) || !Number.isFinite(r)) return { consistent: false, delta: NaN, reason: 'missing_hp' };
  const delta = p - r;
  return { consistent: Math.abs(delta) <= Math.max(0, Number(tolerance) || 0), delta };
}

// ── 结算声明校验（12-13 反作弊）────────────────────────────────────
// 只做「可证明不可能」的判定，不依赖属性表复刻，因此不会误伤正常玩家。
//
// 证据：
//   - 动作类战斗命令 = cr.java:500-535 的 kind 映射：
//       51 → kind1（普通攻击）、53 → kind2、54 → kind5/6、55 → kind3（技能）、
//       56 → kind4、58 → kind7。
//     这些是战斗过程中必然产生的指令，其余类型（状态/血量同步等）不算「出手」。
//   - `bs`：1=我方全灭、2=敌方全灭（胜利）、其它=中断/逃跑（handlers.js:2064-2067）。
//   - `ehp` = 客户端自报的结束血量（ai.java:2089 `&ehp=` + `ai.g.U`）。
export const ACTION_TYPES = Object.freeze([51, 53, 54, 55, 56, 58]);

/** 日志里是否有任何「出手」动作 */
export function hasAction(orders = []) {
  return (orders || []).some(o => ACTION_TYPES.includes(Number(o?.type)));
}

/**
 * 校验一条 r=33 的结算声明。
 * @param {{victory?:boolean, reportedHp?:any, orders?:Array, hasLog?:boolean, strict?:boolean}} p
 * @returns {{ok:boolean, reason?:string}}
 */
export function verifyBattleClaim({
  victory = false, reportedHp = null, orders = [], hasLog = false, strict = false,
} = {}) {
  // ① 血量上界：客户端血量是 16 位属性，超过 32767 一定是伪造
  if (reportedHp != null && reportedHp !== '' && Number.isFinite(Number(reportedHp))) {
    const hp = Number(reportedHp);
    if (hp < 0) return { ok: false, reason: 'hp_negative' };
    if (hp > 32767) return { ok: false, reason: 'hp_out_of_range' };
  }
  if (!victory) return { ok: true };

  // ② 胜利必须有出手记录：日志非空却没有任何动作类命令 → 不可能
  if (hasLog && !hasAction(orders)) return { ok: false, reason: 'victory_without_action' };

  // ③ 严格模式：胜利却不带战斗日志（自动战斗路径未验证，默认不判）
  if (strict && !hasLog) return { ok: false, reason: 'victory_without_log' };

  return { ok: true };
}

// ── 客户端口径的角色属性（bv.c(byte) 复刻，仅用于重放/校验）────────────
//
// 证据（bv.java）：
//   c(52) 近战防御 = (2*c(5) + c(9)) * 5 + k(58)，再 × (k(28)+100)/100，最后 + 字段 p
//   c(53) 远程防御 = (2*c(9) + c(7)) * 5 + k(59)，再 × (k(29)+100)/100，最后 + 字段 q
//   c(41) 护甲     = bN.b(41) + c(40)（bN 是装备聚合器：am.b(41)=槽 0..19 的 attr41 之和）
// 其中 c(5)=体质、c(7)=意志、c(9)=敏捷；k(powerId)=装备 power 合计；
// 非出战状态（!D()）客户端直接取缓存字段 p/q，不做重算。
//
// ★ 这套属性**只给重放用**：服务端 PvP 的平衡仍走 stats.fighterOf，
//   避免一次「对齐」把 PvP 伤害曲线也改掉（那需要真机样本回归，目前没有）。
export function clientFighter(p = {}, { power = {}, equipped = {}, inBattle = true } = {}) {
  const A_ = (id) => Number(p[String(id)] ?? p[id] ?? 0) || 0;   // 基础属性按 attr id 取
  const K_ = (id) => Number(power[String(id)] ?? power[id] ?? 0) || 0;
  const E_ = (id) => Number(equipped[String(id)] ?? equipped[id] ?? 0) || 0;
  const vit = A_(5);
  const wis = A_(7);
  const agi = A_(9);

  const pct = (v) => Math.trunc((Number(v) || 0)) / 100;

  let meleeDef;
  let rangedDef;
  if (!inBattle) {
    meleeDef = Number(p.cachedMeleeDef ?? p[52] ?? 0) || 0;
    rangedDef = Number(p.cachedRangedDef ?? p[53] ?? 0) || 0;
  } else {
    meleeDef = (2 * vit + agi) * 5 + K_(58) + E_(58);
    meleeDef = idiv(meleeDef * (100 + K_(28) + E_(28)), 100) + (Number(p.flatMeleeDef ?? 0) || 0);
    rangedDef = (2 * agi + wis) * 5 + K_(59) + E_(59);
    rangedDef = idiv(rangedDef * (100 + K_(29) + E_(29)), 100) + (Number(p.flatRangedDef ?? 0) || 0);
  }
  const armor = E_(41) + (Number(p.flatArmor ?? 0) || 0);

  return {
    ...p,
    [41]: Math.max(0, armor),                    // 护甲
    [52]: Math.max(0, meleeDef),                 // 近战防御
    [53]: Math.max(0, rangedDef),                // 远程防御
    [10]: Number(p.level ?? p[10] ?? 1) || 1,    // 等级（c(10) 直接返回 bw）
  };
}
