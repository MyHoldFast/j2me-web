// 角色派生属性（单一来源）。
//
// ★ 历史 bug：以前 maxHp 写成 `acc.maxHp || acc.hp || 100`，一旦某次结算把
//   客户端上报的残血（例如 12）写进 acc.hp，下一次登录/战斗就会把 12 当成
//   “血量上限”，角色一进战斗就被秒。等级才是上限的唯一依据，战斗中掉的血
//   不能反推上限。
//
// 本地服暂未实现药品/休息，所以登录与战斗都按“满血”呈现；战斗结算后也回满，
// 避免死亡循环。等做了背包药品再改成持久化残血。

export function levelOf(p = {}) {
  return Math.max(1, Number(p.level ?? 1) || 1);
}

export function maxHpOf(p = {}) {
  const explicit = Number(p.maxHp);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return 100 + (levelOf(p) - 1) * 20;
}

export function maxMpOf(p = {}) {
  const explicit = Number(p.maxMp);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return 50 + (levelOf(p) - 1) * 10;
}

// 战斗/登录时使用的当前 HP：夹在 [1, maxHp]；没有记录则满血。
export function currentHpOf(p = {}) {
  const max = maxHpOf(p);
  const hp = Number(p.hp);
  if (!Number.isFinite(hp) || hp <= 0) return max;
  return Math.min(hp, max);
}

export function currentMpOf(p = {}) {
  const max = maxMpOf(p);
  const mp = Number(p.mp);
  if (!Number.isFinite(mp) || mp < 0) return max;
  return Math.min(mp, max);
}
