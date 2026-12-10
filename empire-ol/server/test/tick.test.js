import test from 'node:test';
import assert from 'node:assert/strict';
import { tickOnce, startTick } from '../src/tick.js';
import { RESULT } from '../src/turn.js';

function makeBattles() {
  const sessions = new Map();
  return {
    sessions,
    get(pid) { return sessions.get(String(pid)) || null; },
  };
}

test('tick：战斗回合超时 → 判 TIMEOUT 并结束会话', () => {
  const battles = makeBattles();
  battles.sessions.set('1', { kind: 'pvp', round: 3, finished: false, deadline: 1000 });
  const out = tickOnce({ battles, now: 2000 });
  assert.deepEqual(out.battlesExpired, ['1']);
  const s = battles.get('1');
  assert.equal(s.finished, true);
  assert.equal(s.victory, false);
  assert.equal(s.result, RESULT.TIMEOUT);
});

test('tick：未到 deadline 不动', () => {
  const battles = makeBattles();
  battles.sessions.set('2', { finished: false, deadline: 5000 });
  const out = tickOnce({ battles, now: 3000 });
  assert.equal(out.battlesExpired.length, 0);
  assert.equal(battles.get('2').finished, false);
});

test('tick：缺 deadline 的老会话补一个，不会永远不过期', () => {
  const battles = makeBattles();
  battles.sessions.set('3', { finished: false });
  tickOnce({ battles, now: 1000 });
  assert.equal(battles.get('3').deadline, 41000);
});

test('tick：已结束的会话不重复处理', () => {
  const battles = makeBattles();
  battles.sessions.set('4', { finished: true, deadline: 0 });
  const out = tickOnce({ battles, now: 99999 });
  assert.equal(out.battlesExpired.length, 0);
});

test('tick：会话 TTL 清扫会摘掉过期项', () => {
  const sessions = {
    byPid: new Map([['1', { pid: '1', lastSeen: 0 }], ['2', { pid: '2', lastSeen: Date.now() }]]),
    onlineCount() {
      const now = Date.now();
      for (const [k, s] of this.byPid) if (now - (s.lastSeen || 0) > 90000) this.byPid.delete(k);
      return this.byPid.size;
    },
  };
  const out = tickOnce({ sessions, now: Date.now() });
  assert.equal(out.sessionsDropped, 1);
  assert.equal(sessions.byPid.size, 1);
});

test('tick：没有依赖时不崩（纯降级）', () => {
  const out = tickOnce({});
  assert.deepEqual(out.battlesExpired, []);
  assert.equal(out.sessionsDropped, 0);
});

test('startTick：runNow 可手动触发，stats 计数，stop 后不再跑', async () => {
  const battles = makeBattles();
  battles.sessions.set('5', { finished: false, deadline: 1 });
  const ticker = startTick({ intervalMs: 50, deps: { battles } });
  const r = await ticker.runNow();
  assert.ok(r);
  assert.equal(ticker.stats().ticks >= 1, true);
  assert.equal(ticker.stats().expired, 1);
  ticker.stop();
});

test('startTick：依赖抛错不中断循环（errors 计数）', async () => {
  let errors = 0;
  const deps = {
    accounts: {
      flushNow() { throw new Error('db down'); },
    },
  };
  const ticker = startTick({ intervalMs: 50, deps, onError: () => { errors += 1; } });
  const r = await ticker.runNow();
  assert.equal(r, null, '异常时返回 null');
  assert.equal(errors, 1);
  assert.equal(ticker.stats().errors, 1);
  ticker.stop();
});
