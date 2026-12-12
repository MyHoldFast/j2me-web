// 真实 r=33 样本回归（12-13）：用真机抓包验证「结算声明校验零误判」。
// 样本来源：/tmp/empire-capture/requests.jsonl（12-10 的真机抓包，53 条 r=33，
// 其中 49 条带 p）。这里内嵌 6 条代表样本，避免依赖临时目录。
//
// 用法意义：反作弊规则只要误伤一条真实日志，就会把正常玩家判成作弊。
// 所以这组断言是「上线前必须全绿」的硬门槛。
import test from 'node:test';
import assert from 'node:assert/strict';
import { unsealBytes } from '../src/tea.js';
import { decodeBattleOrders } from '../src/commands.js';
import { verifyBattleClaim, hasAction } from '../src/clientReplay.js';

// 真机抓包样本（p 是 TEA 打包的整场动作序列；bZ 在该会话里是 "0"）
const SAMPLES = [
  { p: '000000042EF6E7E9C08E4AA7', seed: '0', bs: 1, hp: 200, ehp: 200 },
  { p: '00000014553DEDDDD788D85EF4E351345C6F0610FB44E7382019A92D', seed: '0', bs: 2, hp: 100, ehp: 87 },
  { p: '0000000C6B127A3E91B772642EF6E7E9C08E4AA7', seed: '0', bs: 1, hp: 100, ehp: 89 },
  { p: '00000008565500276D830F62', seed: '0', bs: 1, hp: 280, ehp: 275 },
  { p: '000000042EF6E7E9C08E4AA7', seed: '0', bs: 1, hp: 280, ehp: 280 },
];

test('真实样本：p 都能解开，且新校验零误判', () => {
  for (const s of SAMPLES) {
    const open = unsealBytes(s.p, s.seed, '0');
    assert.equal(open.valid, true, `样本应可解：${s.p.slice(0, 12)}… (${open.reason || ''})`);
    const d = decodeBattleOrders(open.bytes.toString('hex'));
    assert.equal(d.valid, true);
    assert.ok(d.orders.length > 0, '真实战斗日志不应为空');

    const v = verifyBattleClaim({
      victory: s.bs === 2, reportedHp: s.ehp,
      orders: d.orders, hasLog: true, strict: false,
    });
    assert.equal(v.ok, true, `真实样本不得被判无效：${JSON.stringify({ ...s, reason: v.reason })}`);
  }
});

test('真实样本：报胜的那条确实带动作类命令（规则本身有依据）', () => {
  const wins = SAMPLES.filter(s => s.bs === 2);
  assert.ok(wins.length > 0, '样本里应有胜利局');
  for (const s of wins) {
    const d = decodeBattleOrders(unsealBytes(s.p, s.seed, '0').bytes.toString('hex'));
    assert.equal(hasAction(d.orders), true, '真实胜利局必含动作类命令');
  }
});

test('真实样本：结束血量从不超过起始血量（本批 53 条无一例外）', () => {
  // 这是抓包观察到的经验事实，不当作硬规则（治疗技能理论上可突破）
  for (const s of SAMPLES) assert.ok(s.ehp <= s.hp, JSON.stringify(s));
});
// ── 客户端属性口径（bv.c(byte) 复刻，仅供重放）──────────────────────

test('clientFighter：近战/远程防御 = (2×体质+敏捷)×5 + power，再按百分比放大', async () => {
  const { clientFighter } = await import('../src/clientReplay.js');
  // c(52) = (2*10 + 12)*5 = 160，+k(58)=40 → 200，×(1 + 10/100) = 220
  const f = clientFighter({ 5: 10, 7: 8, 9: 12, level: 20 }, {
    power: { 58: 40, 28: 10 }, equipped: { 41: 60 }, inBattle: true,
  });
  assert.equal(f[52], 220, '近战防御');
  assert.equal(f[53], 160, '远程防御 (2*12+8)*5');
  assert.equal(f[41], 60, '护甲来自装备 attr41 汇总');
  assert.equal(f[10], 20, '等级直取');
});

test('clientFighter：非出战状态直接用缓存字段（客户端 !D() 分支）', async () => {
  const { clientFighter } = await import('../src/clientReplay.js');
  const g = clientFighter({ cachedMeleeDef: 99, cachedRangedDef: 88, level: 3 }, { inBattle: false });
  assert.equal(g[52], 99);
  assert.equal(g[53], 88);
});
