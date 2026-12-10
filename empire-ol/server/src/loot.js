// 掉落：r=33 结算时按怪物组 roll，直接塞进 r=33 回包的 inventory 段。
//
// 为什么掉落只能放在结算里：
//   PvE 战斗由客户端本地模拟（PROTOCOL §9.3），服务端拿不到逐回合数据，
//   唯一可信的输入是 r=33 的 bs（结果码）+ mgid（怪物组）。所以"打死什么"
//   由 mgid 决定，服务端按组 roll 就行，不依赖客户端做任何事。
//
// 数据结构（挂在内容上，创作台可编辑）：
//   monsterDefs[i].drops = [{ defId, chance, min, max }]   ← 每只怪一份
//   monsterGroups[i].drops = [{ defId, chance, min, max }] ← 组级（BOSS 必掉）
//   chance 是**万分比整数**（10000 = 必掉，3000 = 30%），不用浮点：
//     0.3 * 3 在浮点里是 0.8999999，万分比是整数比较，不会有边界误差。
//
// 幂等由调用方保证（见 battles.end 的 settled 表）：掉落只发一次。

/** 单场最多掉几件（防爆包/防刷） */
export const MAX_LOOT_PER_BATTLE = 12;

const n = (v, d = 0) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};

/** 容错解析一条掉落配置：兼容 defId/id、chance/rate、min/count/max */
export function normalizeDrop(row = {}) {
  const defId = n(row.defId ?? row.id ?? row.itemId, 0);
  if (!defId) return null;
  const chance = Math.max(0, Math.min(10000, Math.round(n(row.chance ?? row.rate ?? row.p, 0))));
  const min = Math.max(1, Math.round(n(row.min ?? row.count ?? row.n, 1)));
  const max = Math.max(min, Math.round(n(row.max ?? row.min ?? row.count ?? row.n, min)));
  return { defId, chance, min, max };
}

/** 解析一组掉落配置（丢掉非法项） */
export function normalizeDrops(list = []) {
  return (Array.isArray(list) ? list : []).map(normalizeDrop).filter(Boolean);
}

/**
 * roll 一份掉落。
 * @param {object[]} defs monsterDefs（用于逐只怪 roll）
 * @param {object[]} members 怪物组成员 [{id, flag}]（决定这一场打了几只怪）
 * @param {object} group 怪物组（可取 group.drops 作为组级奖励）
 * @param {(n:number)=>number} rng 返回 [0,n) 的随机源（测试可注入）
 * @returns {{items:{defId:number,count:number}[], rolls:number, capped:boolean}}
 */
export function rollLoot({ defs = [], members = [], group = null, rng = null } = {}) {
  const random = rng || (max => Math.floor(Math.random() * max));
  const list = Array.isArray(members) && members.length ? members : [];
  const rolls = [];

  // ① 逐只怪 roll（胜利时整组都死）
  for (const mem of list) {
    const def = (defs || []).find(d => Number(d.id) === Number(mem.id)) || null;
    if (!def) continue;
    for (const drop of normalizeDrops(def.drops)) {
      if (random(10000) >= drop.chance) continue;
      const count = drop.min === drop.max ? drop.min : drop.min + random(drop.max - drop.min + 1);
      if (count > 0) rolls.push({ defId: drop.defId, count });
    }
  }

  // ② 组级 roll（每场一次）
  for (const drop of normalizeDrops(group?.drops)) {
    if (random(10000) >= drop.chance) continue;
    const count = drop.min === drop.max ? drop.min : drop.min + random(drop.max - drop.min + 1);
    if (count > 0) rolls.push({ defId: drop.defId, count });
  }

  // ③ 合并同 defId + 封顶
  const merged = new Map();
  for (const r of rolls) {
    merged.set(r.defId, (merged.get(r.defId) || 0) + r.count);
  }
  let items = [...merged.entries()].map(([defId, count]) => ({ defId, count }));
  let capped = false;
  if (items.length > MAX_LOOT_PER_BATTLE) {
    items = items.slice(0, MAX_LOOT_PER_BATTLE);
    capped = true;
  }
  return { items, rolls: rolls.length, capped };
}
