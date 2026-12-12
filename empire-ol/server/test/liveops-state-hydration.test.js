// PG 启动加载后重新 hydrate + state 对象引用稳定。
//
// 回归背景（12-13，真机重启自检抓到）：
//   · 持久化子模块（battlePermits / pvpPending / sessionBindings / sessionTokens /
//     battles）在 import 时就 `state = liveops.state` 并 restore；
//   · PG 模式要到 main() 里 `liveops.attachRepo()` 才有数据，而旧实现是
//     `this.state = {...}` 直接换对象 → 子模块既没重新 restore，写也写进旧对象，
//     于是「重启后 permit/绑定全丢」，r33 被判 -113。
// 这里锁两件事：attachRepo 保持 state 引用不变；加载后子模块重新 hydrate。
import test from 'node:test';
import assert from 'node:assert/strict';
import { liveops } from '../src/liveopsStore.js';
import { battlePermits } from '../src/battlePermit.js';
import { pvpPending } from '../src/pvpPending.js';
import { sessionBindings } from '../src/sessionBinding.js';
import { sessionTokens } from '../src/sessionTokens.js';
import { battles } from '../src/battle.js';

function fakeRepo(state) {
  return {
    async loadLiveOpsState() { return state; },
    async saveLiveOpsState() { return true; },
  };
}

test('attachRepo 不替换 state 对象引用，并触发子模块重新 hydrate', async () => {
  const ref = liveops.state;
  const token = 'a'.repeat(64);
  const seeded = {
    battlePermits: {
      '901': {
        id: 'bp-seeded', pid: '901', mapId: 1, groupId: 2, seed: 7,
        issuedAt: Date.now(), ttlMs: 60_000, expiresAt: Date.now() + 60_000,
        consumed: false, consumedAt: null,
      },
    },
    sessionBindings: {
      byPid: {
        '901': { pid: '901', uid: '77', key: 'k77', ip: '127.0.0.1', at: Date.now(), expiresAt: Date.now() + 60_000 },
      },
      byIp: {
        '127.0.0.1': [{ uid: '77', key: 'k77', at: Date.now(), expiresAt: Date.now() + 60_000 }],
      },
    },
    sessionTokens: {
      [token]: {
        token, uid: '77', un: 'u', pid: '901', role: 'player',
        createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: Date.now() + 60_000,
      },
    },
    pvpPending: {
      '901': { opponentPid: '902', at: Date.now() },
    },
    battleSessions: {
      '901': { pid: '901', bid: 1, round: 2, createdAt: Date.now(), lastActivityAt: Date.now() },
    },
    battleSettled: { '901:bp-seeded': Date.now() },
  };

  await liveops.attachRepo(fakeRepo(seeded));

  assert.equal(liveops.state, ref, 'state 引用必须保持稳定（子模块持有它）');

  const p = battlePermits.get('901');
  assert.ok(p, 'battlePermits 应重新 hydrate');
  assert.equal(p.id, 'bp-seeded');
  assert.equal(battlePermits.verify('901', { mapId: 1, groupId: 2, seed: 7 }).ok, true);

  assert.equal(pvpPending.get('901').opponentPid, '902', 'pvpPending 应重新 hydrate');
  assert.equal(sessionBindings.check('901', { uid: '77', ip: '127.0.0.1' }).ok, true, '绑定应重新 hydrate');
  assert.equal(sessionTokens.verify(token)?.pid, '901', 'token 应重新 hydrate');
  assert.equal(battles.get('901')?.round, 2, 'battle 会话应重新 hydrate');
  assert.equal(battles.claimSettlement('901', 'bp-seeded'), false, '幂等键应重新 hydrate');

  // 清理：回到无 repo + 空状态，避免影响其它测试
  liveops.repo = null;
  liveops.reset();
  assert.deepEqual(battlePermits.get('901'), null, 'reset 后子模块也清空');
});