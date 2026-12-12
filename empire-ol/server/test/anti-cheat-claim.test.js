// 结算声明反作弊（12-13）：只拒「可证明不可能」，并证明不误伤正常战斗。
// 证据：
//   动作类战斗命令 = cr.java:500-535 的 kind 映射（51/53/54/55/56/58）；
//   bs：1=我方全灭、2=敌方全灭（胜利）（handlers.js:2064-2067）；
//   ehp = 客户端自报结束血量（ai.java:2089）；
//   p   = TEA 打包的整场动作序列（ai.java:2050-2095）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accounts, handleHeartbeat, handleBattleEnd, seedOfPlayer, playerFor,
} from '../src/handlers.js';
import { world } from '../src/world.js';
import { battlePermits } from '../src/battlePermit.js';
import { sealBytes } from '../src/tea.js';
import { verifyBattleClaim, hasAction, ACTION_TYPES, resistOf } from '../src/clientReplay.js';
import { ID } from '../src/powers.js';

const MAP = '1';
const BZ = 'bZ-test';

function type50Hex(l, i, e = 0, m = 0) {
  const b = Buffer.alloc(12);
  b[0] = 50; b.writeInt32BE(l, 1); b.writeInt32BE(m, 5); b[9] = e; b.writeInt16BE(i, 10);
  const out = Buffer.alloc(12);
  b.copy(out, 0, 1, 5);
  out[4] = 50;
  b.copy(out, 5, 5, 12);
  return out.toString('hex');
}

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const p = accounts.createPlayer(`uid-${t}`, `结算${t.slice(-8)}`, {});
  playerFor(p.player.id, world.getMap(1));
  return String(p.player.id);
}

/** 签发 permit 并返回 seed */
function arm(pid) {
  const seed = seedOfPlayer(accounts.findPlayer(pid), pid);
  handleHeartbeat({ r: '12', pid, map: MAP, d: type50Hex(Number(pid), 1) });
  assert.ok(battlePermits.get(pid), '应已签发 permit');
  return seed;
}

/** 构造合法 p（TEA 打包的 4 字节动作序列） */
function packLog(seed, orders) {
  const buf = Buffer.alloc(orders.length * 4);
  orders.forEach(([type, actor, target, slot], i) => {
    buf[i * 4] = type; buf[i * 4 + 1] = actor; buf[i * 4 + 2] = target; buf[i * 4 + 3] = slot;
  });
  return sealBytes(buf, `0${seed}${BZ}`).toString('hex');
}

const attackOrder = [51, 15, 0, 0];      // 普通攻击（cr.java case 51）
const idleOrder = [30, 15, 0, 0];        // 非动作类（状态/同步）

// ── 纯函数 ────────────────────────────────────────────────────────

test('verifyBattleClaim：动作类命令表覆盖 cr.java 的 kind 映射', () => {
  assert.deepEqual([...ACTION_TYPES], [51, 53, 54, 55, 56, 58]);
  assert.equal(hasAction([{ type: 51 }, { type: 30 }]), true);
  assert.equal(hasAction([{ type: 30 }]), false);
});

test('verifyBattleClaim：血量越界 / 胜利无动作 / 严格模式无日志', () => {
  assert.equal(verifyBattleClaim({ reportedHp: -1 }).ok, false);
  assert.equal(verifyBattleClaim({ reportedHp: 40000 }).reason, 'hp_out_of_range');
  assert.equal(verifyBattleClaim({ reportedHp: 100 }).ok, true);
  assert.equal(
    verifyBattleClaim({ victory: true, hasLog: true, orders: [{ type: 30 }] }).reason,
    'victory_without_action',
  );
  assert.equal(verifyBattleClaim({ victory: true, hasLog: false }).ok, true, '默认不判空日志');
  assert.equal(
    verifyBattleClaim({ victory: true, hasLog: false, strict: true }).reason,
    'victory_without_log',
  );
});

// ── 端到端（真 handler 链路）──────────────────────────────────────

test('正常战斗：带动作日志的胜利照常结算并发奖（不误伤）', () => {
  const pid = newPlayer('ac-ok');
  const seed = arm(pid);
  const before = accounts.findPlayer(pid);
  const gold0 = Number(before.gold) || 0;

  const r = handleBattleEnd({
    r: '33', pid, bs: '2', mgid: '1', seed: String(seed),
    hp: '50', mp: '10', ehp: '42', s: BZ,
    p: packLog(seed, [attackOrder, attackOrder]),
  });
  assert.equal(r.readInt16BE(1), 1, '合法胜利应回 status=1');
  assert.ok((Number(accounts.findPlayer(pid).gold) || 0) > gold0, '应发金币');
});

test('作弊：报胜但日志里没有任何出手动作 → -113，且不发奖', () => {
  const pid = newPlayer('ac-idle');
  const seed = arm(pid);
  const gold0 = Number(accounts.findPlayer(pid).gold) || 0;

  const r = handleBattleEnd({
    r: '33', pid, bs: '2', mgid: '1', seed: String(seed),
    hp: '50', mp: '10', ehp: '50', s: BZ,
    p: packLog(seed, [idleOrder, idleOrder]),
  });
  assert.equal(r.readInt16BE(1), -113, '应被判为无效声明');
  assert.equal(Number(accounts.findPlayer(pid).gold) || 0, gold0, '拒绝时不得发奖');
});

test('作弊：ehp 越界（> 32767）→ -113', () => {
  const pid = newPlayer('ac-hp');
  const seed = arm(pid);
  const r = handleBattleEnd({
    r: '33', pid, bs: '2', mgid: '1', seed: String(seed),
    hp: '50', mp: '10', ehp: '99999', s: BZ,
    p: packLog(seed, [attackOrder]),
  });
  assert.equal(r.readInt16BE(1), -113);
});

test('失败（bs=1）不带日志也放行——不能把正常败退当作弊', () => {
  const pid = newPlayer('ac-lose');
  const seed = arm(pid);
  const r = handleBattleEnd({
    r: '33', pid, bs: '1', mgid: '1', seed: String(seed),
    hp: '0', mp: '0', ehp: '0', s: BZ,
  });
  assert.equal(r.readInt16BE(1), 1, '败退结算应正常');
});

test('严格模式：报胜却不带战斗日志 → -113（默认模式放行）', () => {
  const saved = process.env.EMPIRE_VERIFY_BATTLE;
  try {
    const pid1 = newPlayer('ac-nolog-default');
    const seed1 = arm(pid1);
    const ok = handleBattleEnd({ r: '33', pid: pid1, bs: '2', mgid: '1', seed: String(seed1), hp: '5', mp: '0', ehp: '5', s: BZ });
    assert.equal(ok.readInt16BE(1), 1, '默认模式不判空日志');

    process.env.EMPIRE_VERIFY_BATTLE = '1';
    const pid2 = newPlayer('ac-nolog-strict');
    const seed2 = arm(pid2);
    const bad = handleBattleEnd({ r: '33', pid: pid2, bs: '2', mgid: '1', seed: String(seed2), hp: '5', mp: '0', ehp: '5', s: BZ });
    assert.equal(bad.readInt16BE(1), -113, '严格模式应拒绝');
    assert.equal(bad.readInt16BE(1) === -113, true);
  } finally {
    if (saved === undefined) delete process.env.EMPIRE_VERIFY_BATTLE;
    else process.env.EMPIRE_VERIFY_BATTLE = saved;
  }
});
// ── 属性输入对齐：破甲 = 客户端 c(62) ─────────────────────────────

test('resistOf 用客户端的破甲属性 c(62)（cr.java:1297/1312），并兼容旧 124', () => {
  assert.equal(ID.ARMOR_PEN_CLIENT, 62, '客户端破甲 id 是 62');
  const def = { [ID.ARMOR]: 100, [ID.MELEE_DEF]: 50, [ID.LEVEL]: 20 };
  const base = resistOf(def, {});
  const withPen = resistOf(def, { [ID.ARMOR_PEN_CLIENT]: 30 });
  const legacy = resistOf(def, { [ID.ARMOR_PEN]: 30 });
  assert.ok(withPen < base, `破甲应降低抵抗：${withPen} < ${base}`);
  assert.equal(withPen, legacy, '62 与旧 124 同样生效（兜底）');
  // 抵抗夹在 0..75
  assert.ok(resistOf({ [ID.ARMOR]: 99999, [ID.MELEE_DEF]: 50, [ID.LEVEL]: 1 }, {}) <= 75);
  assert.ok(resistOf({ [ID.ARMOR]: -9999, [ID.LEVEL]: 1 }, { [ID.ARMOR_PEN_CLIENT]: 9999 }) >= 0);
});
