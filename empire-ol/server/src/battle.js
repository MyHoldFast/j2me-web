// 战斗会话（服务端权威回合制）：PvE 补位 + PvP 权威。
//
// 证据链：
//   - 进场：服务端 head=15 的 ce type50(e=2) → 客户端 ai.C(group) → 状态 27
//     → 用 r13 bit16(怪物组)/bit17(怪物定义) 在本地建 cr（ai.A）；slots 来自
//     组成员 flag（ai.A @ ai.java:6289 `bv2.a = byArray[j]`），敌方槽位 20..39。
//   - 出招：客户端 r=30（带 p=<指令包>）/ r=36（自动）→ 响应 head=30
//     ★ 12-10 更正：p **不是加密队列**。ce.b(Vector) @ ce.java:290 把每条动作
//       只序列化前 4 字节 [type][e][f][g]，N 条 = N×4 字节，再 av.d() 成 hex。
//       解析见 commands.decodeBattleOrders()；type 51/53/54/55/56/58 见 ORDER_TYPE。
//     结构 `ai.m(byte[]) @ ai.java:4835`：
//       [30][u8 回合][i32 bid][i16 秒][u8 aA][ai.o 动作表][u8][ai.u 聊天]
//     `ai.o(dis) @ ai.java:3417`：`[i16 条数] + N×12 字节 ce + N×UTF 文案`。
//   - 动作表是“战斗脚本”：ce type70 = 出手头（e=出手槽位, f=目标槽位,
//     g=动作类型 1 普攻/3 技能, h=命中数），ce type71 = 命中
//     （e=出手, f=目标, g=动作 id(高位=暴击), h=0, i=HP 变化，负=伤害）。
//     处理见 ab.a(ce,Vector,int) 与 ab.a(ac,ce,byte[])：e<10 左右分边，
//     20..39 为敌方；i 直接加到 u[槽位]（初值=bv.D 当前 HP）。
//   - 结算：回合超时/我方阵亡 → 状态 23，客户端发 r=33；响应 head=33 由
//     ai.h(byte[],StringBuffer) @ ai.java:5411 解析，返回 11 表示回地图。
//     结算包结构见 protocol.battleEndResponse。
//
// 两种会话：
//   pve —— 兼容老路径：客户端本地模拟，服务端只在 r=30/36 缺会话时补一场，
//          数值取等级 + 装备（derivedStatsOf），不再自己造 HP 口径。
//   pvp —— r=35 开局后由服务端权威结算：双方属性来自持久化角色（含装备），
//          技能走 skills.resolveSkill，出手脚本文本回给客户端播放。
import { battleRoundResponse, ceActionHeader, ceHit } from './protocol.js';
import { derivedStatsOf } from './stats.js';
import { resolveSkill, learnedOf, skillDef } from './skills.js';
import { resolveAttack, lifeSteal, reflect } from './formulas.js';
import { ID } from './powers.js';
import {
  STATUS, canAct, isChaotic, isSilenced, applyStatus, tickStatuses, statusBitOf,
} from './status.js';
import {
  orderActions, speedOf, resultOf, roundDeadline, isRoundTimeout,
  MAX_ROUNDS, ROUND_TIMEOUT_MS, CTYPE, SLOT,
} from './turn.js';
import { tickBuff, tickBuffs, buffFromPower } from './buff.js';

/**
 * 会话里的战斗单位用的是简写字段（atk/def/hp/...），而 formulas 的输入是
 * GameAttributeType 的 id 键（MELEE_ATK 49 / DODGE 55 / ...）。这里做一次转换，
 * 缺省值与原版一致：命中 85、闪避 5、其余 0。
 */
function asFighter(u = {}) {
  const f = {
    [ID.HP]: Number(u.hp ?? 0) || 0,
    [ID.MAX_HP]: Number(u.maxHp ?? 0) || 0,
    [ID.MP]: Number(u.mp ?? 0) || 0,
    [ID.MAX_MP]: Number(u.maxMp ?? 0) || 0,
    [ID.LEVEL]: Number(u.level ?? 1) || 1,
    [ID.MELEE_ATK]: Number(u.atk ?? 1) || 1,
    [ID.RANGED_ATK]: Number(u.atk ?? 1) || 1,
    [ID.MAGIC_ATK]: Number(u.magicAtk ?? u.atk ?? 1) || 1,
    [ID.MELEE_DEF]: Number(u.def ?? 0) || 0,
    [ID.RANGED_DEF]: Number(u.def ?? 0) || 0,
    [ID.MAGIC_DEF]: Number(u.magicDef ?? Math.floor((Number(u.def) || 0) / 2)) || 0,
    [ID.ARMOR]: Number(u.armor ?? u.def ?? 0) || 0,
    [ID.HIT]: Number(u.hit ?? 85) || 0,
    [ID.DODGE]: Number(u.dodge ?? 5) || 0,
    [ID.CRIT]: Number(u.crit ?? 0) || 0,
    [ID.ELEM_HIT]: Number(u.elemHit ?? 80) || 0,
    [ID.ELEM_RESIST]: Number(u.elemResist ?? 0) || 0,
    [ID.WPN_MIN]: Number(u.wpnMin ?? 0) || 0,
    [ID.WPN_MAX]: Number(u.wpnMax ?? 0) || 0,
    [ID.RESILIENCE]: Number(u.resilience ?? 0) || 0,
    [ID.ARMOR_PEN]: Number(u.armorPen ?? 0) || 0,
    [ID.MAGIC_PEN]: Number(u.magicPen ?? 0) || 0,
    [ID.LIFE_STEAL]: Number(u.lifeSteal ?? 0) || 0,
    [ID.REFLECT]: Number(u.reflect ?? 0) || 0,
    [ID.SPEED]: Number(u.speed ?? 100) || 100,
    npc: !!u.npc,
    // ★ 状态位必须带过去：formulas.damageModifiers 靠 statusFlags 判断
    //   无敌/物免/魔免/防御（防御是伤害 >>1）。之前漏了这行，导致
    //   「防御指令」在实战里完全没效果（测试 12-10 抓到）。
    statusFlags: Number(u.statusFlags ?? 0) || 0,
    dying: (Number(u.statusFlags ?? 0) & 4) !== 0,
  };
  return f;
}

function rand(n) {
  return Math.floor(Math.random() * n);
}

function monsterStats(def = {}, slot = 20) {
  const level = Number(def.level ?? 1) || 1;
  const hp = Number(def.hp ?? 100) || 100;
  return {
    slot,
    defId: Number(def.id ?? 0) || 0,
    name: def.name ?? 'Monster',
    level,
    hp,
    maxHp: hp,
    atk: 4 + level * 2,
    def: Math.floor(level / 2),
    crit: 0,
    buffs: [],
    hit: 80 + level,
    dodge: 3 + Math.floor(level / 3),
    speed: 90 + level * 2,
    npc: true,
    exp: 6 + level * 4,
    gold: 3 + level * 2,
  };
}

/** 回合结果码（cr.c）：1=我方全灭 2=敌方全灭 3=同归于尽 4=30回合 5=继续 */
const RESULT = { LOSE: 1, WIN: 2, BOTH: 3, TIMEOUT: 4, CONTINUE: 5 };

export class BattleStore {
  constructor() {
    this.sessions = new Map();   // pid(String) -> session
    // 结算幂等表：key = `${pid}:${bid}`，用来挡住「同一条 r=33 重发」。
    // ★ 不是防作弊（PvE 结果本来由客户端上报），只是防止网络重传/客户端重试
    //   导致同一次战斗发两次奖励 —— 掉落上线后这就是刷物品漏洞。
    this.settled = new Map();
    this.settleTtlMs = 5 * 60 * 1000;
  }

  /**
   * 认领一次结算。返回 false 表示这条结算已经发过奖了。
   * 没有 bid 时退化成 `pid:nosession`，仍然能挡住无脑重发。
   */
  claimSettlement(pid, bid = null) {
    const key = `${String(pid)}:${bid == null ? 'nosession' : bid}`;
    const now = Date.now();
    // 顺手清理过期项，避免这个 Map 无限涨
    for (const [k, at] of this.settled) {
      if (now - at > this.settleTtlMs) this.settled.delete(k);
    }
    if (this.settled.has(key)) return false;
    this.settled.set(key, now);
    return true;
  }

  /** 新战斗开始时清掉旧结算标记（同一 bid 复用的情况） */
  resetSettlement(pid, bid = null) {
    this.settled.delete(`${String(pid)}:${bid == null ? 'nosession' : bid}`);
  }

  // ── PvE ─────────────────────────────────────────────────────────────
  start({ pid, map, player, groupId }) {
    const key = String(pid);
    const groups = map?.monsterGroups || [];
    const group = groups.find(g => Number(g.id) === Number(groupId)) || groups[0];
    const defs = map?.monsterDefs || [];
    const members = group?.members || [];
    const monsters = members.map((mem, i) => {
      const def = defs.find(d => Number(d.id) === Number(mem.id)) || {};
      // ★ 敌方槽位 = 0..9（ab.a(int) 对 >=20 返回 null，脚本会被丢弃）。
      const flag = Number(mem.flag);
      const slot = flag >= 0 && flag <= 9 ? flag : i % 10;
      return monsterStats(def, slot);
    });
    if (monsters.length === 0) monsters.push(monsterStats({ id: 1, name: 'Monster', level: 1, hp: 60 }, 0));

    const ps = {
      ...derivedStatsOf(player),
      slot: 15,
      buffs: [],
      // 出手速度（d.f142）：持久化字段优先，否则按等级给一个中性值
      speed: Number(player?.speed ?? (100 + Number(player?.level ?? 1) * 2)),
    };
    const session = {
      kind: 'pve',
      pid: key,
      bid: Number((Date.now() / 1000) | 0) & 0x7fffffff,
      mapId: Number(map?.id ?? 1) || 1,
      groupId: Number(group?.id ?? groupId ?? 1) || 1,
      round: 0,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      player: ps,
      monsters,
      finished: false,
      victory: false,
      exp: 0,
      gold: 0,
    };
    this.sessions.set(key, session);
    this.resetSettlement(key, session.bid);
    return session;
  }

  // ── PvP ─────────────────────────────────────────────────────────────
  /**
   * 开局。双方都是持久化角色，服务端持有权威血量。
   * 槽位：我方 15，对手 20（ab.a 以 >=20 判敌方）。
   */
  startPvp({ pid, player, opponentPid, opponent }) {
    const key = String(pid);
    const me = {
      ...derivedStatsOf(player), slot: 15, skills: learnedOf(player), buffs: [],
      speed: Number(player?.speed ?? (100 + Number(player?.level ?? 1) * 2)),
    };
    const foe = {
      ...derivedStatsOf(opponent), slot: 20, skills: learnedOf(opponent), buffs: [],
      speed: Number(opponent?.speed ?? (100 + Number(opponent?.level ?? 1) * 2)),
    };
    const session = {
      kind: 'pvp',
      pid: key,
      opponentPid: String(opponentPid),
      bid: Number((Date.now() / 1000) | 0) & 0x7fffffff,
      mapId: 1,
      round: 0,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      me,
      foe,
      finished: false,
      victory: false,
      exp: 0,
      gold: 0,
      potionsUsed: 0,
      skillsUsed: 0,
    };
    this.sessions.set(key, session);
    this.resetSettlement(key, session.bid);
    return session;
  }

  get(pid) {
    return this.sessions.get(String(pid)) || null;
  }

  aliveMonsters(s) {
    return s.monsters.filter(m => m.hp > 0);
  }

  // ── 回合 ────────────────────────────────────────────────────────────
  /**
   * @param {string} pid
   * @param {{auto?:boolean, skillId?:number, heal?:{hp:number,mp:number}, rng?:Function}} opt
   *        heal 由调用方（handler）先做物品消耗，再把回复量传进来，
   *        这样战斗模块不依赖账号存储。
   */
  round(pid, opt = {}) {
    const s = this.get(pid);
    if (!s) return null;
    if (s.kind === 'pvp') return this.#roundPvp(s, opt);
    return this.#roundPve(s, opt);
  }

  /**
   * 把客户端 r=30 的 order 落到本回合：
   *   defend → 给自己挂「防御」状态（伤害 >>1，回合末过期）
   *   escape → 结束战斗（无奖励，等 r=33 结算）
   *   skip   → 本回合不出手
   * 其余（attack/skill/item/unknown）交给调用方决定。
   */
  #applyOrderState(s, actor, order) {
    if (!order) return 'auto';
    const kind = String(order.kind || '');
    if (kind === 'defend') {
      applyStatus(actor, STATUS.DEFENSE, { rounds: 1, power: 0 });
      return 'defend';
    }
    if (kind === 'escape') {
      s.finished = true;
      s.victory = false;
      s.escaped = true;
      s.result = RESULT.LOSE;
      return 'escape';
    }
    if (kind === 'skip') return 'skip';
    return kind;
  }

  #roundPve(s, { skillId = 0, heal = null, order = null, rng = rand } = {}) {
    if (s.finished) {
      const endA = s.victory ? RESULT.WIN : (s.player.hp <= 0 ? RESULT.LOSE : RESULT.TIMEOUT);
      return battleRoundResponse({ round: s.round, bid: s.bid, seconds: 1, aA: endA, records: [] });
    }

    s.lastActivityAt = Date.now();
    s.round += 1;
    const records = [];
    const target = this.aliveMonsters(s)[0];
    const orderKind = this.#applyOrderState(s, s.player, order);
    if (orderKind === 'escape') {
      return battleRoundResponse({ round: s.round, bid: s.bid, seconds: 1, aA: RESULT.LOSE, records });
    }

    // 玩家用药（先用，再出手）
    if (heal && (heal.hp > 0 || heal.mp > 0)) {
      if (heal.hp > 0) s.player.hp = Math.min(s.player.maxHp, s.player.hp + heal.hp);
      if (heal.mp > 0) s.player.mp = Math.min(s.player.maxMp, s.player.mp + heal.mp);
      records.push(ceActionHeader({ actor: s.player.slot, target: s.player.slot, g: 1, hits: 1, i: 0 }));
      records.push(ceHit({ actor: s.player.slot, target: s.player.slot, action: 21, delta: heal.hp }));
      s.potionsUsed = (s.potionsUsed || 0) + 1;
    }

    // 出手顺序：GameBattle.a(Vector) —— 出手速度降序，防御动作永远最前
    const turnOrder = orderActions([
      { unit: s.player, speed: speedOf(s.player) },
      ...this.aliveMonsters(s).map(m => ({ unit: m, speed: speedOf(m) })),
    ]);

    for (const entry of turnOrder) {
      if (s.player.hp <= 0) break;
      const actor = entry.unit;
      if (actor === s.player) {
        const target = this.aliveMonsters(s)[0];
        if (!target) break;
        this.#playerTurn(s, target, skillId, rng, records);
        continue;
      }
      if (!canAct(actor)) {
        records.push(ceActionHeader({ actor: actor.slot, target: actor.slot, g: 1, hits: 0 }));
        continue;
      }
      records.push(...this.#attackRecords(actor, s.player, { rng }));
    }

    // 结果码严格按 GameBattle.e()：敌方全灭 2 / 我方全灭 1 / 都灭 3 / 30 回合 4 / 继续 5
    const enemiesDead = this.aliveMonsters(s).length === 0;
    const aA = resultOf({ enemyWiped: enemiesDead, allyWiped: s.player.hp <= 0, round: s.round });
    if (aA !== RESULT.CONTINUE) {
      s.finished = true;
      s.victory = aA === RESULT.WIN;
      if (s.victory) {
        s.exp = s.monsters.reduce((n, m) => n + m.exp, 0);
        s.gold = s.monsters.reduce((n, m) => n + m.gold, 0);
      }
    }
    s.deadline = s.finished ? 0 : roundDeadline(Date.now(), ROUND_TIMEOUT_MS);
    return battleRoundResponse({ round: s.round, bid: s.bid, seconds: s.finished ? 1 : 30, aA, records });
  }

  /** 玩家一次出手（技能/普攻/治疗），结果写进 records。 */
  #playerTurn(s, target, skillId, rng, records) {
    const useSkill = Number(skillId) > 0 && !isSilenced(s.player);
    const outcome = useSkill
      ? resolveSkill(asFighter(s.player), asFighter(target), { id: skillId, level: 1 }, rng)
      : null;
    if (!outcome || outcome.mpCost > s.player.mp) {
      // 没技能 / 蓝不够 / 被封魔 → 普攻
      records.push(...this.#attackRecords(s.player, target, { rng }));
      return;
    }
    if (outcome.kind === 'heal') {
      s.player.mp -= outcome.mpCost;
      s.player.hp = Math.min(s.player.maxHp, s.player.hp + outcome.value);
      records.push(ceActionHeader({ actor: s.player.slot, target: s.player.slot, g: 3, hits: 1 }));
      records.push(ceHit({ actor: s.player.slot, target: s.player.slot, action: 22, delta: outcome.value }));
      return;
    }
    s.player.mp -= outcome.mpCost;
    // 命中失败也要走动画，只是伤害 0（原版 ab.a 的 miss 分支）
    const dmg = outcome.missed ? 0 : outcome.value;
    target.hp = Math.max(0, target.hp - dmg);
    this.#applySkillStatuses(s.player, target, skillId);
    records.push(ceActionHeader({ actor: s.player.slot, target: target.slot, g: 3, hits: outcome.hits, i: dmg }));
    records.push(ceHit({
      actor: s.player.slot, target: target.slot,
      action: outcome.crit ? 13 : 11, crit: outcome.crit, delta: -dmg,
    }));
    s.skillsUsed = (s.skillsUsed || 0) + 1;
  }

  #roundPvp(s, { skillId = 0, heal = null, order = null, rng = rand } = {}) {
    if (s.finished) {
      const endA = s.victory ? RESULT.WIN : (s.me.hp <= 0 ? RESULT.LOSE : RESULT.TIMEOUT);
      return battleRoundResponse({ round: s.round, bid: s.bid, seconds: 1, aA: endA, records: [] });
    }
    s.lastActivityAt = Date.now();
    s.round += 1;
    const records = [];
    const meOrder = this.#applyOrderState(s, s.me, order);
    if (meOrder === 'escape') {
      return battleRoundResponse({ round: s.round, bid: s.bid, seconds: 1, aA: RESULT.LOSE, records });
    }

    // 我方用药（服务端权威：回复量由 handler 算好传入）
    if (heal && (heal.hp > 0 || heal.mp > 0)) {
      if (heal.hp > 0) s.me.hp = Math.min(s.me.maxHp, s.me.hp + heal.hp);
      if (heal.mp > 0) s.me.mp = Math.min(s.me.maxMp, s.me.mp + heal.mp);
      records.push(ceActionHeader({ actor: s.me.slot, target: s.me.slot, g: 1, hits: 1 }));
      records.push(ceHit({ actor: s.me.slot, target: s.me.slot, action: 21, delta: heal.hp }));
      s.potionsUsed += 1;
    }

    // 出手顺序同样走 speed：我方与对手按速度降序，防御优先
    const turnOrder = orderActions([
      { unit: s.me, speed: speedOf(s.me) },
      { unit: s.foe, speed: speedOf(s.foe) },
    ]);
    for (const entry of turnOrder) {
      const actor = entry.unit;
      if (actor.hp <= 0) continue;
      if (!canAct(actor)) {
        records.push(ceActionHeader({ actor: actor.slot, target: actor.slot, g: 1, hits: 0 }));
        continue;
      }
      const isMe = actor === s.me;
      const foe = isMe ? s.foe : s.me;
      if (foe.hp <= 0) continue;
      if (isMe && (meOrder === 'skip' || meOrder === 'defend')) {
        // 跳过/防御：这一回合不出手（防御的减伤已由 status 生效）
        records.push(ceActionHeader({ actor: actor.slot, target: actor.slot, g: 1, hits: 0 }));
        continue;
      }
      // 混乱：打自己（原版随机目标且避开自己，1v1 时等价于自伤）
      const target = isChaotic(actor) ? actor : foe;
      const act = isMe ? skillId : this.#bestSkillOf(actor);
      records.push(...this.#actorAction(actor, target, act, rng));
    }

    // 回合末：buff 结算 + 状态结算
    for (const unit of [s.me, s.foe]) tickBuffs(unit, unit.buffs || []);
    for (const unit of [s.me, s.foe]) {
      for (const ev of tickStatuses(unit)) {
        if (ev.kind === 'dot') records.push(ceHit({ actor: unit.slot, target: unit.slot, action: 11, delta: ev.delta }));
        else if (ev.kind === 'regen') records.push(ceHit({ actor: unit.slot, target: unit.slot, action: 21, delta: ev.delta }));
      }
    }

    const meDead = s.me.hp <= 0;
    const foeDead = s.foe.hp <= 0;
    const aA = resultOf({ enemyWiped: foeDead, allyWiped: meDead, round: s.round });
    if (aA !== RESULT.CONTINUE) {
      s.finished = true;
      s.victory = aA === RESULT.WIN;
      if (aA === RESULT.WIN) {
        s.exp = Math.round(20 + Number(s.foe.level || 1) * 8);
        s.gold = Math.round(10 + Number(s.foe.level || 1) * 4);
      } else if (aA === RESULT.BOTH) {
        s.exp = Math.round(10 + Number(s.foe.level || 1) * 4);
        s.gold = 0;
      }
    }
    s.deadline = s.finished ? 0 : roundDeadline(Date.now(), ROUND_TIMEOUT_MS);
    return battleRoundResponse({ round: s.round, bid: s.bid, seconds: s.finished ? 1 : 30, aA, records });
  }

  #bestSkillOf(actor) {
    const learned = learnedOf(actor);
    const usable = learned
      .map(l => ({ ...l, def: resolveSkill(actor, { def: 0 }, l, () => 0) }))
      .filter(x => x.def.mpCost <= actor.mp);
    if (!usable.length) return 0;
    usable.sort((a, b) => (b.def.value * b.def.hits) - (a.def.value * a.def.hits));
    return usable[0].id;
  }

  /**
   * 普攻：走同一套公式（公式里已含命中/暴击/抵抗/韧性），
   * 不再用「atk - rand(def)」那种简化算法。
   */
  #attackRecords(actor, target, { rng = rand } = {}) {
    const r = resolveAttack(asFighter(actor), asFighter(target), {}, rng);
    const dmg = r.hit ? r.damage : 0;
    target.hp = Math.max(0, target.hp - dmg);
    // 物理生命吸收 / 反射伤害：原版在 affect 阶段结算（q.java:475/480）
    const records = [
      ceActionHeader({ actor: actor.slot, target: target.slot, g: 1, hits: 1 }),
      ceHit({ actor: actor.slot, target: target.slot, action: r.crit ? 13 : 11, crit: r.crit, delta: -dmg }),
    ];
    const healed = lifeSteal(asFighter(actor), dmg);
    if (healed > 0 && actor.hp > 0) {
      actor.hp = Math.min(actor.maxHp, actor.hp + healed);
      records.push(ceHit({ actor: actor.slot, target: actor.slot, action: 21, delta: healed }));
    }
    const back = reflect(asFighter(target), dmg);
    if (back > 0 && actor.hp > 0) {
      actor.hp = Math.max(0, actor.hp - back);
      records.push(ceHit({ actor: target.slot, target: actor.slot, action: 11, delta: -back }));
    }
    return records;
  }

  /** 一次完整出手（技能或普攻），返回脚本记录。 */
  #actorAction(actor, target, skillId, rng) {
    // 封魔：技能不可用，退回普攻（GameBattle a.java:1263）
    const useSkill = Number(skillId) > 0 && !isSilenced(actor);
    if (!useSkill) return this.#attackRecords(actor, target, { rng });

    const outcome = resolveSkill(asFighter(actor), asFighter(target), { id: skillId, level: 1 }, rng);
    if (outcome.mpCost > actor.mp) return this.#attackRecords(actor, target, { rng });

    if (outcome.kind === 'heal') {
      actor.mp -= outcome.mpCost;
      actor.hp = Math.min(actor.maxHp, actor.hp + outcome.value);
      return [
        ceActionHeader({ actor: actor.slot, target: actor.slot, g: 3, hits: 1 }),
        ceHit({ actor: actor.slot, target: actor.slot, action: 22, delta: outcome.value }),
      ];
    }

    actor.mp -= outcome.mpCost;
    const dmg = outcome.missed ? 0 : outcome.value;
    target.hp = Math.max(0, target.hp - dmg);
    this.#applySkillStatuses(actor, target, skillId);
    return [
      ceActionHeader({ actor: actor.slot, target: target.slot, g: 3, hits: outcome.hits, i: dmg }),
      ceHit({
        actor: actor.slot, target: target.slot,
        action: outcome.crit ? 13 : 11, crit: outcome.crit, delta: -dmg,
      }),
    ];
  }

  /**
   * 技能落地：状态位 + 属性 buff。
   * 证据：r.java:2580/2703 —— processBattlePower(Self) 把 (power, value, statusBit, round)
   * 一起打包成 AFFECT；round = 0 表示一次性，>0 进 buff 队列按回合撤销。
   */
  #applySkillStatuses(actor, target, skillId) {
    const def = skillDef(skillId);
    if (!def) return;
    const rounds = Number(def.round ?? 0) || 0;
    const SELF_BITS = [STATUS.UP, STATUS.INVINCIBLE, STATUS.REGEN_HP, STATUS.REGEN_MP, STATUS.DEFENSE];

    for (const key of ['statusBit1', 'statusBit2']) {
      const raw = def[key];
      if (raw === undefined || raw === null) continue;
      const bit = statusBitOf(raw);
      if (!bit) continue;
      const selfCast = SELF_BITS.includes(bit);
      applyStatus(selfCast ? actor : target, bit, { rounds, power: Number(def.powerValue1) || 0 });
    }

    // 属性类词条（暴击/攻击/速度…）走 buff 队列：首回合生效，到期取负撤销
    for (const [pk, vk] of [['power1', 'powerValue1'], ['power2', 'powerValue2']]) {
      const buff = buffFromPower({
        power: def[pk],
        value: def[vk],
        rounds,
        targetSlot: target.slot,
      });
      if (!buff) continue;
      // 原版按数值正负选 Self / 目标两套构造（r.java:2602 `s >= 0 ? 14 : 10`）
      const unit = Number(def[vk]) >= 0 ? actor : target;
      if (!Array.isArray(unit.buffs)) unit.buffs = [];
      tickBuff(unit, buff, unit.buffs);
      if (!buff.done) unit.buffs.push(buff);
    }
  }

  // ── 结算 ────────────────────────────────────────────────────────────
  /** 客户端 r=33：返回结算信息并结束会话。PvP 会带回对手血线供双方落库。 */
  end(pid) {
    const s = this.get(pid);
    if (!s) return null;
    this.sessions.delete(String(pid));
    if (s.kind === 'pvp') {
      return {
        kind: 'pvp',
        victory: !!s.victory,
        exp: s.exp || 0,
        gold: s.gold || 0,
        me: { pid: s.pid, hp: s.me.hp, mp: s.me.mp, maxHp: s.me.maxHp, maxMp: s.me.maxMp },
        foe: {
          pid: s.opponentPid,
          hp: s.foe.hp, mp: s.foe.mp,
          maxHp: s.foe.maxHp, maxMp: s.foe.maxMp,
        },
        mapId: s.mapId,
      };
    }
    return {
      kind: 'pve',
      victory: !!s.victory,
      exp: s.exp || 0,
      gold: s.gold || 0,
      hp: s.player.hp,
      mp: s.player.mp,
      maxHp: s.player.maxHp,
      maxMp: s.player.maxMp,
      mapId: s.mapId,
      groupId: s.groupId,
      monsters: s.monsters,
    };
  }
}

export const battles = new BattleStore();
