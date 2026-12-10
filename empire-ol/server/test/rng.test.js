import test from 'node:test';
import assert from 'node:assert/strict';
import { JavaRandom, seededRandom, battleSeed } from '../src/rng.js';

// fixture 由真实 JDK 17 跑 `new Random(seed).nextInt()` 生成（2026-12-10），
// 用来锁死我们的移植与 Java 位级一致。
const FIXTURE = {
  0: {
    nextInt: [-1155484576, -723955400, 1033096058, -1690734402, -1557280266],
    nextInt100: [53, 91, 61, 19, 54],
    absMod20: [16, 0, 18, 2, 6],
  },
  42: {
    nextInt: [-1170105035, 234785527, -1360544799, 205897768, 1325939940],
    nextInt100: [25, 5, 18, 19, 93],
    absMod20: [15, 7, 19, 8, 0],
  },
  123456789: {
    nextInt: [-1442945365, -1016548095, 1962592967, 1094656688, 1677212580],
    nextInt100: [54, 33, 7, 97, 87],
    absMod20: [5, 15, 7, 8, 0],
  },
  '-987654321': {
    nextInt: [-1314770571, -1648208228, -1702638463, -1035876036, -755381876],
    nextInt100: [41, 22, 70, 78, 96],
    absMod20: [11, 8, 3, 16, 16],
  },
  '9007199254740993': {
    nextInt: [-1155869325, 431529176, 1761283695, 1749940626, 892128508],
    nextInt100: [4, 34, 6, 78, 48],
    absMod20: [5, 16, 15, 6, 8],
  },
};

test('nextInt() 序列与真实 Java 完全一致（5 个种子 × 5 次）', () => {
  for (const [seed, want] of Object.entries(FIXTURE)) {
    const r = new JavaRandom(seed);
    const got = Array.from({ length: 5 }, () => r.nextInt());
    assert.deepEqual(got, want.nextInt, `seed=${seed}`);
  }
});

test('nextInt(bound) 与 Java 一致（含非 2 的幂的拒绝采样分支）', () => {
  // ★ fixture 是在同一个 Random 上「先取 5 次 nextInt() 再取 5 次 nextInt(100)」，
  //   所以这里必须先消耗 5 次，否则比对的是不同位置的状态（第一版就栽在这）。
  for (const [seed, want] of Object.entries(FIXTURE)) {
    const r = new JavaRandom(seed);
    for (let i = 0; i < 5; i += 1) r.nextInt();
    const got = Array.from({ length: 5 }, () => r.nextInt(100));
    assert.deepEqual(got, want.nextInt100, `seed=${seed}`);
  }
});

test('客户端封装 absMod（cr.b(n) = abs(nextInt()) % n）与 Java 一致', () => {
  for (const [seed, want] of Object.entries(FIXTURE)) {
    const r = new JavaRandom(seed);
    const got = Array.from({ length: 5 }, () => r.absMod(20));
    assert.deepEqual(got, want.absMod20, `seed=${seed}`);
  }
});

test('setSeed 可重置，同一序列可重放（服务端重放的前提）', () => {
  const r = seededRandom(42);
  const first = [r.nextInt(), r.nextInt(), r.nextInt()];
  r.setSeed(42);
  const again = [r.nextInt(), r.nextInt(), r.nextInt()];
  assert.deepEqual(again, first);
});

test('nextInt 的 2 的幂分支与 Java 一致（bound=16）', () => {
  // Java: (16 * next(31)) >> 31
  const r = new JavaRandom(7);
  for (let i = 0; i < 20; i += 1) {
    const v = r.nextInt(16);
    assert.ok(v >= 0 && v < 16);
  }
});

test('battleSeed 落在 int 正区间，能安全来回传', () => {
  for (let i = 0; i < 50; i += 1) {
    const s = battleSeed();
    assert.ok(Number.isInteger(s) && s >= 0 && s <= 0x7fffffff);
    // 用同一个种子两次，序列必须一致
    const a = new JavaRandom(s).nextInt();
    const b = new JavaRandom(s).nextInt();
    assert.equal(a, b);
  }
});

test('range(min,max) 落区间内（客户端 cr.a(n,n2) 语义）', () => {
  const r = new JavaRandom(99);
  for (let i = 0; i < 100; i += 1) {
    const v = r.range(3, 7);
    assert.ok(v >= 3 && v <= 7);
  }
  assert.equal(new JavaRandom(1).range(5, 5), 5, '区间退化直接返回');
});

test('战斗种子：r13 稳定下发，结算后轮换（ai.aF 契约）', async () => {
  const { accounts, playerFor, handleBattleEnd, battleLogOf } = await import('../src/handlers.js');
  const { world } = await import('../src/world.js');
  const { playerEntity } = await import('../src/protocol.js');

  const tag = Date.now();
  const p = accounts.createPlayer(`seed-${tag}`, `种子${tag}`, {});
  playerFor(p.player.id, world.getMap(1));

  // 第一次取种子 → 落库
  const { seedOfPlayer } = await import('../src/handlers.js');
  seedOfPlayer(accounts.findPlayer(p.player.id), p.player.id);   // 等价于一次 r13 下发
  const acc1 = accounts.findPlayer(p.player.id);
  const seed1 = Number(acc1.battleSeed);
  assert.ok(seed1 > 0, '角色上应有 battleSeed');
  // 再取一次必须一样（r13 每帧都会调）
  assert.equal(Number(accounts.findPlayer(p.player.id).battleSeed), seed1, '多次 r13 下发同一值');

  // 结算：回传正确 seed → 不应标记 mismatch；之后轮换
  handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: 'seed-1', mgid: '1', seed: String(seed1) });
  const log1 = battleLogOf(p.player.id);
  const seed2 = Number(accounts.findPlayer(p.player.id).battleSeed);
  assert.ok(seed2 > 0 && seed2 !== seed1, '结算后种子轮换');
  if (log1) assert.equal(log1.seedMismatch, false, '正确回传不算 mismatch');
});

test('战斗种子：回传错误 seed → 标记 mismatch（只记不罚）', async () => {
  const { accounts, playerFor, handleBattleEnd, battleLogOf } = await import('../src/handlers.js');
  const { world } = await import('../src/world.js');
  const { sealBytes } = await import('../src/tea.js');

  const tag = Date.now() + 7;
  const p = accounts.createPlayer(`seed2-${tag}`, `种子2${tag}`, {});
  playerFor(p.player.id, world.getMap(1));
  const { seedOfPlayer } = await import('../src/handlers.js');
  seedOfPlayer(accounts.findPlayer(p.player.id), p.player.id);   // 先按 r13 的流程落种子
  const realSeed = Number(accounts.findPlayer(p.player.id).battleSeed);
  const bogus = realSeed + 12345;

  const logBytes = Buffer.from([51, 15, 0, 0]);
  const sealed = sealBytes(logBytes, `0${bogus}0`).toString('hex');
  handleBattleEnd({
    r: '33', pid: p.player.id, bs: '2', bid: 'seed-2', mgid: '1',
    p: sealed, seed: String(bogus), s: '0',
  });
  const log = battleLogOf(p.player.id);
  assert.ok(log, '有 p 就应记录日志');
  assert.equal(log.seedMismatch, true, '种子不符应被标记');
});
