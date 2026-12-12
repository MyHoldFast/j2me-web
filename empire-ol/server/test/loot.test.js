import test from 'node:test';
import assert from 'node:assert/strict';
import { rollLoot, normalizeDrop, normalizeDrops, MAX_LOOT_PER_BATTLE } from '../src/loot.js';
import { battles } from '../src/battle.js';
import { accounts, handleBattleEnd, playerFor, handleBattleStart, handleBattleAction, issueBattlePermit } from '../src/handlers.js';
import { world } from '../src/world.js';

const always = () => 0;          // rng 取 0 → 任何 chance>0 都命中
const never = n => n - 1;        // rng 取上界 → 只有 chance=10000 才必中
const mid = () => 5000;

test('掉落配置解析：兼容别名，非法项丢弃', () => {
  assert.deepEqual(normalizeDrop({ defId: 1, chance: 3000, min: 2, max: 3 }),
    { defId: 1, chance: 3000, min: 2, max: 3 });
  assert.deepEqual(normalizeDrop({ id: 2, rate: 500, count: 4 }),
    { defId: 2, chance: 500, min: 4, max: 4 }, 'rate/count 别名');
  assert.equal(normalizeDrop({ defId: 0 }), null);
  assert.equal(normalizeDrop({}), null);
  // chance 超界被夹紧
  assert.equal(normalizeDrop({ defId: 3, chance: 99999 }).chance, 10000);
  assert.equal(normalizeDrops('not-array').length, 0);
});

test('必掉与不掉：chance=10000 / chance=0', () => {
  const defs = [{ id: 1, drops: [{ defId: 11, chance: 10000 }] }, { id: 2, drops: [{ defId: 22, chance: 0 }] }];
  const hit = rollLoot({ defs, members: [{ id: 1 }], rng: never });
  assert.deepEqual(hit.items, [{ defId: 11, count: 1 }]);
  const miss = rollLoot({ defs, members: [{ id: 2 }], rng: always });
  assert.equal(miss.items.length, 0);
});

test('数量区间：min..max 按 rng 取，同 defId 合并', () => {
  const defs = [
    { id: 1, drops: [{ defId: 11, chance: 10000, min: 2, max: 4 }] },
    { id: 2, drops: [{ defId: 11, chance: 10000, min: 1, max: 1 }] },
  ];
  const r = rollLoot({ defs, members: [{ id: 1 }, { id: 2 }], rng: () => 0 });
  // 第一只：min 2（rng 0）；第二只：1 → 合并 3
  assert.deepEqual(r.items, [{ defId: 11, count: 3 }]);
  const r2 = rollLoot({ defs: [defs[0]], members: [{ id: 1 }], rng: n => n - 1 });
  assert.deepEqual(r2.items, [{ defId: 11, count: 4 }], 'rng 上界 → max');
});

test('组级掉落：每场只 roll 一次（BOSS 必掉）', () => {
  const group = { id: 1, drops: [{ defId: 99, chance: 10000 }] };
  const r = rollLoot({ defs: [], members: [{ id: 1 }, { id: 2 }], group, rng: never });
  assert.deepEqual(r.items, [{ defId: 99, count: 1 }], '不是每只怪一份');
});

test('单场上限：超过 12 种就截断并标记', () => {
  const drops = Array.from({ length: MAX_LOOT_PER_BATTLE + 5 }, (_, i) => ({ defId: 100 + i, chance: 10000 }));
  const r = rollLoot({ defs: [{ id: 1, drops }], members: [{ id: 1 }], rng: never });
  assert.equal(r.items.length, MAX_LOOT_PER_BATTLE);
  assert.equal(r.capped, true);
});

test('概率分布：3000 万分比在 20000 次抽样里落在 28%~32%', () => {
  const defs = [{ id: 1, drops: [{ defId: 11, chance: 3000 }] }];
  let hit = 0;
  const N = 20000;
  // 用线性同余生成确定性伪随机，避免测试不稳定
  let seed = 12345;
  const rng = max => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };
  for (let i = 0; i < N; i += 1) {
    if (rollLoot({ defs, members: [{ id: 1 }], rng }).items.length) hit += 1;
  }
  const rate = hit / N;
  assert.ok(rate > 0.28 && rate < 0.32, `实测命中率 ${(rate * 100).toFixed(2)}%`);
});

test('结算幂等：同一条 r=33 重发只发一次奖', () => {
  const tag = Date.now();
  const p = accounts.createPlayer(`loot-${tag}`, `掉落${tag}`, {});
  const map = world.getMap(1);
  playerFor(p.player.id, map);
  const before = (accounts.findPlayer(p.player.id).bag || []).length;

  const pmt = issueBattlePermit(p.player.id, { mapId: 1, groupId: 1 });
  const r1 = handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '1001', mgid: '1', seed: String(pmt.seed), hp: '50', mp: '10' });
  const afterFirst = accounts.findPlayer(p.player.id);
  const bag1 = (afterFirst.bag || []).length;
  const gold1 = afterFirst.gold || 0;
  const exp1 = afterFirst.exp || 0;

  const r2 = handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '1001', mgid: '1', seed: String(pmt.seed), hp: '50', mp: '10' });
  const afterSecond = accounts.findPlayer(p.player.id);

  assert.equal(r1[0], 33);
  assert.equal(r2[0], 33);
  assert.equal(r2.readInt16BE(1), 1, '重发仍回成功包（客户端不卡）');
  assert.equal(afterSecond.gold || 0, gold1, '金币不重复发');
  assert.equal(afterSecond.exp || 0, exp1, '经验不重复发');
  assert.equal((afterSecond.bag || []).length, bag1, '背包不重复增');
  assert.equal(afterSecond.hp, afterFirst.hp, '血线也不重复写');
  assert.ok(bag1 >= before);
});

test('不同 bid 视为新一场（正常连续战斗不受影响）', () => {
  const tag = Date.now() + 1;
  const p = accounts.createPlayer(`loot2-${tag}`, `掉落2${tag}`, {});
  playerFor(p.player.id, world.getMap(1));
  const pmt1 = issueBattlePermit(p.player.id, { mapId: 1, groupId: 1 });
  handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '2001', mgid: '1', seed: String(pmt1.seed) });
  const g1 = accounts.findPlayer(p.player.id).gold || 0;
  const pmt2 = issueBattlePermit(p.player.id, { mapId: 1, groupId: 1 });
  handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '2002', mgid: '1', seed: String(pmt2.seed) });
  const g2 = accounts.findPlayer(p.player.id).gold || 0;
  assert.ok(g2 > g1, '新 bid 应正常发奖');
});

test('掉落真的进了 r=33 的 inventory 段', () => {
  const tag = Date.now() + 2;
  const p = accounts.createPlayer(`loot3-${tag}`, `掉落3${tag}`, {});
  playerFor(p.player.id, world.getMap(1));
  // 造一个必掉的怪物组
  const map = world.getMap(1);
  const saved = map.monsterDefs;
  const savedGroups = map.monsterGroups;
  map.monsterDefs = [{ id: 7777, name: '测试怪', level: 1, hp: 10, drops: [{ defId: 20001, chance: 10000, min: 2, max: 2 }] }];
  map.monsterGroups = [{ id: 777, members: [{ id: 7777, flag: 0 }] }];
  try {
    const before = (accounts.findPlayer(p.player.id).bag || []).find(x => Number(x.defId) === 20001);
    const beforeCount = before ? before.count : 0;
    const pmt = issueBattlePermit(p.player.id, { mapId: 1, groupId: 777 });
    const resp = handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '3001', mgid: '777', seed: String(pmt.seed) });
    const after = (accounts.findPlayer(p.player.id).bag || []).find(x => Number(x.defId) === 20001);
    assert.ok(after, '金创药进背包');
    assert.equal(after.count, beforeCount + 2, '恰好 +2（掉落 min=max=2）');
    // 回包 inventory 段里应能找到 20001（0x4E21，i16 大端）
    assert.ok(resp.includes(Buffer.from([0x4e, 0x21])), 'inventory 段含 20001(0x4E21)');
  } finally {
    map.monsterDefs = saved;
    map.monsterGroups = savedGroups;
  }
});

test('失败（bs=1）不 roll 掉落', () => {
  const tag = Date.now() + 3;
  const p = accounts.createPlayer(`loot4-${tag}`, `掉落4${tag}`, {});
  playerFor(p.player.id, world.getMap(1));
  const bagBefore = (accounts.findPlayer(p.player.id).bag || []).length;
  const map = world.getMap(1);
  const saved = map.monsterDefs;
  map.monsterDefs = [{ id: 7778, name: '测试怪', level: 1, hp: 10, drops: [{ defId: 20001, chance: 10000 }] }];
  try {
    const pmt = issueBattlePermit(p.player.id, { mapId: 1, groupId: 777 });
    handleBattleEnd({ r: '33', pid: p.player.id, bs: '1', bid: '3002', mgid: '777', seed: String(pmt.seed) });
    assert.equal((accounts.findPlayer(p.player.id).bag || []).length, bagBefore);
  } finally {
    map.monsterDefs = saved;
  }
});

test('cleanup：清掉幂等表（避免测试间串味）', () => {
  battles.settled.clear();
  assert.equal(battles.settled.size, 0);
});

test('r=27 是国家战争窗口，不再回显战斗掉落（掉落只走 r=33/背包）', async () => {
  const { handleBattleReport } = await import('../src/handlers.js');
  const tag = Date.now() + 4;
  const p = accounts.createPlayer(`rep-${tag}`, `战报${tag}`, {});
  playerFor(p.player.id, world.getMap(1));
  const map = world.getMap(1);
  const saved = map.monsterDefs;
  const savedGroups = map.monsterGroups;
  map.monsterDefs = [{ id: 7779, name: '测试怪', level: 1, hp: 10, drops: [{ defId: 20002, chance: 10000, min: 1, max: 1 }] }];
  map.monsterGroups = [{ id: 778, members: [{ id: 7779, flag: 0 }] }];
  try {
    const pmt = issueBattlePermit(p.player.id, { mapId: 1, groupId: 778 });
    handleBattleEnd({ r: '33', pid: p.player.id, bs: '2', bid: '4001', mgid: '778', seed: String(pmt.seed) });
    const rep = handleBattleReport({ r: '27', pid: p.player.id });
    assert.equal(rep[0], 27);
    // 修正后 r=27 只画国家战争状态；掉落通过 r=33 的 inventory 段下发。
    const nameHex = Buffer.from('凝神丹', 'utf8');
    assert.equal(rep.includes(nameHex), false, 'r=27 不应再出现掉落物品名');
    assert.equal(rep[3], 1, 'mode=1（战争状态）');
    const rows = rep.readInt16BE(4);
    let p2 = 6;
    for (let i = 0; i < rows; i++) {
      p2 += 4;
      const len = rep.readUInt16BE(p2); p2 += 2 + len + 4;
    }
    assert.equal(p2, rep.length, 'r=27 字节消费完');
  } finally {
    map.monsterDefs = saved;
    map.monsterGroups = savedGroups;
  }
});
