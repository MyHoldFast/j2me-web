import test from 'node:test';
import assert from 'node:assert/strict';
import { CMD, DOMAIN, nameOf, domainOf, allCommands } from '../src/rcommands.js';
import {
  setDeps, requirePlayer, requireAlive, requireInBattle, requireSession, requirePidOwner,
  setAuthMode, runGuards,
} from '../src/middleware.js';
import { sessionBindings } from '../src/sessionBinding.js';
import { assertEnvelope, assertSegmentOrder, minimalOk, withValidation } from '../src/validate.js';
import { register, handle, setFallback } from '../src/router.js';
import { handleHeartbeat, accounts, playerFor } from '../src/handlers.js';
import * as push from '../src/push.js';

const fakeAccounts = {
  players: new Map([
    ['7', { id: '7', uid: 'u7', name: '甲', hp: 100 }],
    ['8', { id: '8', uid: 'u8', name: '乙', hp: 0 }],
  ]),
  findPlayer(pid) { return this.players.get(String(pid)) || null; },
  verifySession(un, key) { return un === 'u' && key === 'k'; },
};
const fakeBattles = { get(pid) { return String(pid) === '7' ? { kind: 'pvp' } : null; } };
setDeps({ accounts: fakeAccounts, battles: fakeBattles });
setFallback(() => minimalOk(0));

test('命令字命名：数值仍是客户端写死的 r，名字只是服务端侧别名', () => {
  assert.equal(CMD.MAP, 13);
  assert.equal(CMD.BATTLE_END, 33);
  assert.equal(nameOf(13), 'MAP');
  assert.equal(domainOf(13), 'heartbeat');
  assert.equal(domainOf(33), 'battle');
  assert.equal(domainOf(999), 'unknown');
  assert.equal(nameOf(999), 'R999');
  // 分域表里的每个号都必须能在 CMD 里找到名字
  for (const list of Object.values(DOMAIN)) {
    for (const r of list) assert.notEqual(nameOf(r), `R${r}`, `r=${r} 未命名`);
  }
  assert.ok(allCommands().length >= 55, `已命名 ${allCommands().length} 条`);
});

test('守卫：requirePlayer 缺 pid / 角色不存在分别拒', () => {
  assert.equal(requirePlayer({}).code, -2);
  assert.equal(requirePlayer({ pid: '999' }).code, -104);
  assert.equal(requirePlayer({ pid: '7' }), null);
});

test('守卫：requireAlive 拦住死亡角色', () => {
  assert.equal(requireAlive({ pid: '8' }).code, -108);
  assert.equal(requireAlive({ pid: '7' }), null);
});

test('守卫：requireInBattle / requireSession', () => {
  assert.equal(requireInBattle({ pid: '7' }), null);
  assert.equal(requireInBattle({ pid: '8' }).code, -109);
  assert.equal(requireSession({ un: 'u', key: 'k' }), null);
  assert.equal(requireSession({ un: 'u', key: 'x' }).code, -111);
  assert.equal(requireSession({}).code, -110);
});

test('守卫链：返回第一个失败项并带 guard 名', () => {
  const err = runGuards([requirePlayer, requireAlive], { pid: '8' });
  assert.equal(err.code, -108);
  assert.equal(err.guard, 'requireAlive');
});

test('守卫：requirePidOwner 需要 pid 与登录会话绑定', () => {
  setAuthMode('strict');
  sessionBindings.clear('7');
  assert.equal(requirePidOwner({ pid: '7' }, undefined, { ip: '203.0.113.5' }).code, -113, '未绑定拒绝');
  sessionBindings.bind({ pid: '7', uid: 'u7', key: 'k', ip: '203.0.113.5' });
  assert.equal(requirePidOwner({ pid: '7' }, undefined, { ip: '203.0.113.5' }), null, '同 IP 放行');
  assert.equal(requirePidOwner({ pid: '7' }, undefined, { ip: '203.0.113.6' }).code, -113, '异 IP 拒绝');
  assert.equal(requirePidOwner({ pid: '7', key: 'k' }, undefined, { ip: '203.0.113.6' }), null, '正确 key 放行');
  assert.equal(requirePidOwner({ pid: '7', key: 'bad' }, undefined, { ip: '203.0.113.5' }).code, -113, '错误 key 拒绝');
  sessionBindings.clear('7');
});

test('路由层：requirePidOwner 拒绝时回 -113，ctx.ip 能传到守卫', () => {
  let called = 0;
  sessionBindings.clear('7');
  register('r997', () => { called += 1; return minimalOk(997); }, { guards: [requirePlayer, requirePidOwner] });
  const res = handle({ r: '997', pid: '7' }, '/m/h?r=997', { unknownPolicy: 'empty' }, { ip: '198.51.100.7' });
  assert.equal(res.rejected, true);
  assert.equal(res.body.readInt16BE(1), -113);
  assert.equal(called, 0);
  sessionBindings.bind({ pid: '7', uid: 'u7', key: 'k', ip: '198.51.100.7' });
  const ok = handle({ r: '997', pid: '7' }, '/m/h?r=997', { unknownPolicy: 'empty' }, { ip: '198.51.100.7' });
  assert.equal(ok.handled, true);
  assert.equal(called, 1);
  sessionBindings.clear('7');
});

test('路由层：脏包被拦，回「真实 r + 负 status + UTF 消息」，handler 不执行', () => {
  let called = 0;
  // 用真实命令号 r13 + 显式守卫注册（index.js 里同样会按 middleware.GUARDS 自动挂）
  register('r13', () => { called += 1; return minimalOk(13); }, { guards: [requirePlayer] });

  const res = handle({ r: '13', pid: '999' }, '/m/h?r=13', { unknownPolicy: 'empty' });
  assert.equal(res.rejected, true);
  assert.equal(res.body[0], 13, 'head 必须是请求的 r');
  assert.equal(res.body.readInt16BE(1), -104, 'status 为负 → 客户端当错误读');
  assert.match(res.body.subarray(3).toString('utf8'), /角色不存在/);
  assert.equal(called, 0, '守卫拦下后不该进 handler');
});

test('路由层：守卫通过时正常进 handler', () => {
  let called = 0;
  register('r998', () => { called += 1; return minimalOk(998); }, { guards: [] });
  const res = handle({ r: '998', pid: '7' }, '/m/h?r=998', { unknownPolicy: 'empty' });
  assert.equal(res.handled, true);
  assert.equal(called, 1);
});

test('出包自校验：信封头/长度不对就判非法', () => {
  assert.equal(assertEnvelope(Buffer.from([13, 0, 0]), 13).ok, true);
  assert.equal(assertEnvelope(Buffer.from([14, 0, 0]), 13).ok, false, '头不对');
  assert.equal(assertEnvelope(Buffer.from([13]), 13).ok, false, '太短');
  assert.equal(assertEnvelope(null, 13).ok, false);
  // 心跳允许回 15/35（调试注入战斗开局）
  assert.equal(assertEnvelope(Buffer.from([15, 0, 0]), 12).ok, true);
  // 登录允许回 28
  assert.equal(assertEnvelope(Buffer.from([28, 0, 0]), 60).ok, true);
});

test('出包自校验：handler 抛异常 → 回最小成功包而不是把异常抛给客户端', () => {
  const bad = withValidation(() => { throw new Error('boom'); }, 55, () => {});
  const out = bad({}, {});
  assert.equal(out[0], 55);
  assert.equal(out.readInt16BE(1), 0);
  assert.equal(out.length, 3);
});

test('段顺序断言：r13 段位必须严格升序', () => {
  assert.equal(assertSegmentOrder([1, 3, 4, 8, 13]).ok, true);
  assert.equal(assertSegmentOrder([1, 4, 3]).ok, false);
  assert.equal(assertSegmentOrder([2, 2]).ok, false, '相等也不行，客户端会读错位');
  assert.equal(assertSegmentOrder([]).ok, true);
});

test('r=12 心跳必须保留命令队列回执（不能拆成纯 ping/pong）', () => {
  const p = accounts.createPlayer(`hb-${Date.now()}`, '心跳甲');
  playerFor(p.player.id, { inventory: [], equipment: [] });
  // 建角可能排了背包/任务推送，先清干净，才能只比「命令队列回执」的差异
  push.clear(String(p.player.id));
  push.clearBagAdds(String(p.player.id));
  push.clearBag(String(p.player.id));
  push.clearMoney(String(p.player.id));
  push.clearMissions(String(p.player.id));
  push.clearProgress(String(p.player.id));

  // 登录后第一条心跳会补一次 ce type4 绝对坐标（客户端 bp/bq），先预热掉
  handleHeartbeat({ r: '12', pid: p.player.id, map: '1', d: '' });
  const empty = handleHeartbeat({ r: '12', pid: p.player.id, map: '1', d: '' });
  const withQueue = handleHeartbeat({ r: '12', pid: p.player.id, map: '1', d: '0000004532FFFFFFFF00FFFB' });

  assert.equal(empty[0], 12);
  assert.equal(withQueue[0], 12, '心跳响应头仍是 12');
  assert.ok(withQueue.length > empty.length, '带 ce 队列时响应更长（含队列回执）');
});

test('守卫灰度：warn 模式只记录不拒包', async () => {
  const mw = await import('../src/middleware.js');
  const router = await import('../src/router.js');
  let called = 0;
  router.register('r996', () => { called += 1; return minimalOk(996); }, { guards: [mw.requirePlayer] });

  mw.setGuardMode('warn');
  const res = router.handle({ r: '996', pid: '999' }, '/m/h?r=996', { unknownPolicy: 'empty' });
  assert.equal(res.handled, true, 'warn 模式放行');
  assert.equal(called, 1);
  mw.setGuardMode('strict');
});

test('出包校验模式：默认 log 不改包，strict 才替换', async () => {
  const v = await import('../src/validate.js');
  const handler = () => Buffer.from([99, 0, 0]);   // head 与 r=55 不符
  assert.equal(v.validationMode(), 'log');
  assert.equal(v.withValidation(handler, 55, () => {})({}, {})[0], 99, 'log 模式保留原包');

  v.setValidationMode('strict');
  const out = v.withValidation(handler, 55, () => {})({}, {});
  assert.equal(out[0], 55, 'strict 模式换成最小成功包');
  assert.equal(out.readInt16BE(1), 0);
  v.setValidationMode('log');
});

// 12-13：命令语义改名时，GUARDS 表必须继续覆盖这些编号。
// 曾经把 CMD.SKILL_LIST/SKILL_INFO/SKILL_OP 改名后忘了改这里，
// 结果三个键都变成 `undefined` 合并成一条 —— 等于静默丢掉鉴权。
test('Top/寄售/活动相关命令都有鉴权守卫（不允许 undefined 键）', async () => {
  const { GUARDS } = await import('../src/middleware.js');
  const keys = Object.keys(GUARDS);
  assert.equal(keys.includes('undefined'), false, '不允许计算属性名变成 undefined');
  for (const code of ['55', '91', '92', '93', '94']) {
    assert.ok(keys.includes(code), `r=${code} 必须在 GUARDS 里`);
    assert.ok(GUARDS[code].length > 0);
  }
});
