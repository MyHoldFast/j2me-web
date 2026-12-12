// 会话 token 持久化：进程重启后 WS/HTTP 客户端用同一 token 重连仍有效。
//
// 背景：sessionTokens 是进程内 Map；重启后所有 Bearer token 失效，
// 已建立/待重连的 Web 客户端必须重新登录。快照只存 token → record，
// byUid 索引在恢复时重建。
import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionTokenStore } from '../src/sessionTokens.js';

function makeStore(state, now, { ttlMs = 10_000, save = () => {}, saveIntervalMs = 0 } = {}) {
  return new SessionTokenStore({ persist: true, state, save, now: () => now(), ttlMs, saveIntervalMs });
}

test('重启恢复：token 仍可 verify、pid 绑定保留', () => {
  let now = 1000;
  const state = { sessionTokens: {} };
  const a = makeStore(state, () => now);
  const rec = a.issue({ uid: '7', un: 'alice', role: 'player' });
  a.bindPid(rec.token, '42');

  const b = makeStore(state, () => now);
  const v = b.verify(rec.token);
  assert.equal(v.uid, '7');
  assert.equal(v.pid, '42', '选角绑定不丢');
  assert.deepEqual(b.stats(), { tokens: 1, accounts: 1 }, 'byUid 索引重建');
  assert.equal(b.owns(rec.token, { uid: '7', pid: '42' }), true);
});

test('过期 token 在恢复时被丢弃并清出快照', () => {
  let now = 1000;
  const state = { sessionTokens: {} };
  const a = makeStore(state, () => now);
  a.issue({ uid: '8' });
  now += 20_000;
  const b = makeStore(state, () => now);
  assert.equal(b.stats().tokens, 0);
  assert.deepEqual(state.sessionTokens, {});
});

test('revoke / revokeUid 会同步快照', () => {
  const state = { sessionTokens: {} };
  const s = makeStore(state, () => 1000);
  const a = s.issue({ uid: '9' });
  const b = s.issue({ uid: '9' });
  s.revoke(a.token);
  assert.equal(state.sessionTokens[a.token], undefined);
  assert.ok(state.sessionTokens[b.token]);
  assert.equal(s.revokeUid('9'), 1);
  assert.deepEqual(state.sessionTokens, {});
});

test('verify 的滑动续期按 saveIntervalMs 节流', () => {
  let now = 1000;
  const state = { sessionTokens: {} };
  let saves = 0;
  const s = new SessionTokenStore({
    persist: true, state, now: () => now, ttlMs: 60_000, saveIntervalMs: 30_000,
    save: () => { saves += 1; },
  });
  const rec = s.issue({ uid: '10' });
  assert.equal(saves, 1, 'issue 强制落盘');
  now += 1000;
  assert.ok(s.verify(rec.token));
  assert.equal(saves, 1, '间隔内不写盘');
  now += 31_000;
  assert.ok(s.verify(rec.token));
  assert.equal(saves, 2, '超过间隔写一次');
});

test('persist=false 不触碰 state（测试隔离）', () => {
  const state = { sessionTokens: { keep: { uid: 'x', expiresAt: 9e15 } } };
  const s = new SessionTokenStore({ state });
  s.issue({ uid: '11' });
  assert.deepEqual(Object.keys(state.sessionTokens), ['keep']);
});