// 会话绑定（pid ↔ 登录 IP/key）持久化：进程重启后已登录客户端不用重新 r=60。
//
// 背景：strict 模式下 middleware.requirePidOwner 会查 sessionBindings；
// 原本是进程内 Map，重启后所有 pid 绑定与 IP 登录记录消失，正在玩的客户端
// 下一次 r=12/r=33 就会因 'unbound' 被拒（只能等客户端重登）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionBindingStore } from '../src/sessionBinding.js';

function makeStore(state, now, { ttlMs = 10_000, save = () => {} } = {}) {
  // saveIntervalMs=0：测试里希望每次滑动续期都立刻可见。
  return new SessionBindingStore({ persist: true, state, save, now: () => now(), ttlMs, saveIntervalMs: 0 });
}

test('重启恢复：pid 绑定与 IP 登录记录都保留，check 仍通过', () => {
  let now = 1000;
  const state = { sessionBindings: {} };
  const a = makeStore(state, () => now);
  a.noteLogin({ uid: '7', key: 'k7', ip: '10.0.0.1' });
  a.bind({ pid: '101', uid: '7', key: 'k7', ip: '10.0.0.1' });

  const b = makeStore(state, () => now);
  assert.deepEqual(b.stats(), { players: 1, logins: 1 });
  assert.equal(b.check('101', { uid: '7', ip: '10.0.0.1' }).ok, true);
  assert.equal(b.check('102', { uid: '7', ip: '10.0.0.1' }).ok, true, 'IP 补绑仍可用');
  assert.equal(b.check('101', { uid: '7', ip: '10.0.0.2' }).ok, false, '换 IP 仍拒绝');
});

test('滑动的 expiresAt 会落盘（重启后不会提前过期）', () => {
  let now = 1000;
  const state = { sessionBindings: {} };
  const a = makeStore(state, () => now);
  a.bind({ pid: '201', uid: '8', key: 'k8', ip: '10.0.0.3' });
  now += 6000;
  assert.equal(a.check('201', { key: 'k8' }).ok, true, 'key 命中并续期');
  const expires = state.sessionBindings.byPid['201'].expiresAt;
  assert.equal(expires, now + 10_000);

  now += 6000; // 距首次绑定 12s > ttl，但刚续过期
  const b = makeStore(state, () => now);
  assert.equal(b.check('201', { key: 'k8' }).ok, true, '续期已持久化');
});

test('过期记录在恢复时被丢弃并清出快照', () => {
  let now = 1000;
  const state = { sessionBindings: {} };
  const a = makeStore(state, () => now);
  a.noteLogin({ uid: '9', key: 'k9', ip: '10.0.0.9' });
  a.bind({ pid: '301', uid: '9', key: 'k9', ip: '10.0.0.9' });
  now += 20_000;
  const b = makeStore(state, () => now);
  assert.deepEqual(b.stats(), { players: 0, logins: 0 });
  assert.deepEqual(state.sessionBindings, { byPid: {}, byIp: {} });
});

test('persist=false 不触碰 state（测试隔离）', () => {
  const state = { sessionBindings: { keep: true } };
  const s = new SessionBindingStore({ state });
  s.noteLogin({ uid: '1', key: 'k', ip: '127.0.0.1' });
  s.bind({ pid: '1', uid: '1', key: 'k', ip: '127.0.0.1' });
  assert.deepEqual(state.sessionBindings, { keep: true });
});

test('滑动续期按 saveIntervalMs 节流；noteLogin/bind 强制落盘', () => {
  let now = 1000;
  const state = { sessionBindings: {} };
  let saves = 0;
  const s = new SessionBindingStore({
    persist: true, state, now: () => now, ttlMs: 60_000, saveIntervalMs: 30_000,
    save: () => { saves += 1; },
  });
  s.bind({ pid: '401', uid: '4', key: 'k4', ip: '10.0.0.4' });
  assert.equal(saves, 1, 'bind 立即落盘');
  now += 1000;
  assert.equal(s.check('401', { key: 'k4' }).ok, true);
  assert.equal(saves, 1, '间隔内滑动不写盘');
  now += 31_000;
  assert.equal(s.check('401', { key: 'k4' }).ok, true);
  assert.equal(saves, 2, '超过间隔后写一次');
  s.noteLogin({ uid: '5', key: 'k5', ip: '10.0.0.5' });
  assert.equal(saves, 3, 'noteLogin 强制落盘');
});
