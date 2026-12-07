// 战斗会话（服务端权威回合制）。
//
// 证据链：
//   - 进场：服务端 head=15 的 ce type50(e=2) → 客户端 ai.C(group) → 状态 27
//     → 用 r13 bit16(怪物组)/bit17(怪物定义) 在本地建 cr（ai.A）；slots 来自
//     组成员 flag（ai.A @ ai.java:6289 `bv2.a = byArray[j]`），敌方槽位 20..39。
//   - 出招：客户端 r=30（带 p=<加密指令>）/ r=36（自动）→ 响应 head=30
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
import { battleRoundResponse, ceActionHeader, ceHit } from './protocol.js';
import { maxHpOf, maxMpOf } from './stats.js';

const MAX_ROUNDS = 30;

function rand(n) {
  return Math.floor(Math.random() * n);
}

function playerStats(acc = {}) {
  const level = Number(acc.level ?? 1) || 1;
  const str = Number(acc.str ?? 10) || 10;
  const vit = Number(acc.vit ?? 10) || 10;
  // ★ 与 playerEntity/loginFullResponse 的 HP 口径保持一致：
  //   客户端战斗里的 HP 初值就是登录包里的 U，服务端不能再自己造一个不同的
  //   初始值，否则「客户端还有血、服务端判死」→ 回合脚本对不上。
  //   上限只由等级决定（见 stats.js），且本地服暂未实现药品/休息，战斗按满血开始。
  const maxHp = maxHpOf(acc);
  const maxMp = maxMpOf(acc);
  return {
    id: Number(acc.id ?? 1) || 1,
    name: acc.name ?? 'Player',
    level,
    atk: 8 + level * 3 + Math.floor(str / 5),
    def: Math.floor(vit / 3),
    hp: maxHp,
    maxHp,
    mp: maxMp,
    maxMp,
  };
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
    exp: 6 + level * 4,
    gold: 3 + level * 2,
  };
}

export class BattleStore {
  constructor() {
    this.sessions = new Map();   // pid(String) -> session
  }

  start({ pid, map, player, groupId }) {
    const key = String(pid);
    const groups = map?.monsterGroups || [];
    const group = groups.find(g => Number(g.id) === Number(groupId)) || groups[0];
    const defs = map?.monsterDefs || [];
    const members = group?.members || [];
    const monsters = members.map((mem, i) => {
      const def = defs.find(d => Number(d.id) === Number(mem.id)) || {};
      // ★ 敌方槽位 = 0..9（ab.a(int) 对 >=20 返回 null，脚本会被丢弃）。
      //   客户端 ai.A(组id) 直接拿成员 flag 当槽位（ai.java:6289 `bv2.a = byArray[j]`），
      //   所以组配置里 flag 必须是 0..9；未配置时按 i 兜底。
      const flag = Number(mem.flag);
      const slot = flag >= 0 && flag <= 9 ? flag : i % 10;
      return monsterStats(def, slot);
    });
    if (monsters.length === 0) monsters.push(monsterStats({ id: 1, name: 'Monster', level: 1, hp: 60 }, 0));

    const ps = playerStats(player);
    const session = {
      pid: key,
      bid: Number((Date.now() / 1000) | 0) & 0x7fffffff,
      mapId: Number(map?.id ?? 1) || 1,
      groupId: Number(group?.id ?? groupId ?? 1) || 1,
      round: 0,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      player: { ...ps, slot: 15 },   // 无宠物时玩家槽位 = 15（bi.a(bv[]) @ bi.java:9966）
      monsters,
      finished: false,
      victory: false,
      exp: 0,
      gold: 0,
    };
    this.sessions.set(key, session);
    return session;
  }

  get(pid) {
    return this.sessions.get(String(pid)) || null;
  }

  aliveMonsters(s) {
    return s.monsters.filter(m => m.hp > 0);
  }

  // 一轮：玩家打第一只活怪，活怪反击；返回 head=30 响应
  round(pid, { auto = false } = {}) {
    const s = this.get(pid);
    if (!s) return null;
    if (!s.finished) {
      s.lastActivityAt = Date.now();
      s.round += 1;
      const records = [];
      const target = this.aliveMonsters(s)[0];

      // 玩家出手
      if (target && s.player.hp > 0) {
        const crit = Math.random() < 0.1;
        let dmg = Math.max(1, s.player.atk - rand(Math.max(1, target.def + 1)));
        if (crit) dmg = Math.floor(dmg * 1.5);
        target.hp = Math.max(0, target.hp - dmg);
        records.push(ceActionHeader({ actor: s.player.slot, target: target.slot, g: 1, hits: 1 }));
        records.push(ceHit({ actor: s.player.slot, target: target.slot, action: 11, crit, delta: -dmg }));
      }

      // 怪物反击（每只活怪一次）
      for (const m of this.aliveMonsters(s)) {
        if (s.player.hp <= 0) break;
        const dmg = Math.max(1, m.atk - rand(Math.max(1, s.player.def + 1)));
        s.player.hp = Math.max(0, s.player.hp - dmg);
        records.push(ceActionHeader({ actor: m.slot, target: s.player.slot, g: 1, hits: 1 }));
        records.push(ceHit({ actor: m.slot, target: s.player.slot, action: 11, delta: -dmg }));
      }

      // 结束判定
      const enemiesDead = this.aliveMonsters(s).length === 0;
      if (enemiesDead || s.player.hp <= 0 || s.round >= MAX_ROUNDS) {
        s.finished = true;
        s.victory = enemiesDead && s.player.hp > 0;
        if (s.victory) {
          s.exp = s.monsters.reduce((n, m) => n + m.exp, 0);
          s.gold = s.monsters.reduce((n, m) => n + m.gold, 0);
        }
      }

      // aA = 回合结果码（cr.c，ai.m @ ai.java:4862 赋给 bi.z.c）：
      //   1=我方全灭  2=敌方全灭(胜)  3=同归于尽  4=30 回合耗尽  5=继续
      // ★ 必须回真实结果：客户端 state 24 只有 `cr.c != 5` 才会走结算（r=33），
      //   一直回 5 会永远循环 r=30/36。
      let aA = 5;
      if (s.finished) {
        if (s.victory) aA = 2;
        else if (s.player.hp <= 0) aA = 1;
        else aA = 4;
      }

      return battleRoundResponse({
        round: s.round,
        bid: s.bid,
        seconds: s.finished ? 1 : 30,
        aA,
        records,
      });
    }
    // 已结束：把结果码再回一次，让客户端尽快进入 r=33 结算
    const endA = s.victory ? 2 : (s.player.hp <= 0 ? 1 : 4);
    return battleRoundResponse({ round: s.round, bid: s.bid, seconds: 1, aA: endA, records: [] });
  }

  // 客户端 r=33：返回结算信息，并结束会话
  end(pid) {
    const s = this.get(pid);
    if (!s) return null;
    this.sessions.delete(String(pid));
    return {
      victory: !!s.victory,
      exp: s.exp || 0,
      gold: s.gold || 0,
      hp: s.player.hp,
      mp: s.player.mp,
      mapId: s.mapId,
      groupId: s.groupId,
      monsters: s.monsters,
    };
  }
}

export const battles = new BattleStore();
