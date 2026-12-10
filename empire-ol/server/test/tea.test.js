import test from 'node:test';
import assert from 'node:assert/strict';
import {
  keyWords, encryptPair, decryptPair, sealBytes, unsealBytes,
  bytesToWords, wordsToBytes, TEA_DELTA, TEA_ROUNDS,
} from '../src/tea.js';
import { decodeBattleOrders } from '../src/commands.js';

test('TEA 常量与 key 展开：小端 4 个 int，不足 16 字节补 0', () => {
  assert.equal(TEA_DELTA, -1640531527, '0x9E3779B9 的有符号形式');
  assert.equal(TEA_ROUNDS, 32);
  const k = keyWords('0123');
  // '0','1','2','3' → 0x33323130 小端
  assert.equal(k[0], 0x33323130 | 0);
  assert.equal(k[1], 0, '不足部分补 0');
});

test('单对加解密可逆（含负数/高位溢出）', () => {
  const key = keyWords('013340');
  for (const [v0, v1] of [[1, 2], [0x7fffffff, 0x80000000], [0x01234567, 0x89abcdef], [-1, -2]]) {
    const [a, b] = encryptPair(v0, v1, key);
    const [c, d] = decryptPair(a, b, key);
    assert.equal(c | 0, v0 | 0, `v0 roundtrip ${v0}`);
    assert.equal(d | 0, v1 | 0, `v1 roundtrip ${v1}`);
  }
});

test('bytes↔words 大端往返（对应 an.a(byte[],int[],n) / an.a(int[],n,len)）', () => {
  const data = Buffer.from([0x33, 0x0f, 0x00, 0x00, 0x37, 0x0f, 0x00, 0x02]);
  const words = new Array(3).fill(0);
  words[0] = data.length;
  bytesToWords(data, words, 1);
  assert.deepEqual(words.map(x => x >>> 0), [8, 0x330f0000, 0x370f0002]);
  assert.ok(wordsToBytes(words, 1, 8).equals(data));
});

test('整包 seal → unseal 往返：hex + seed + bZ 一致才解得开', () => {
  const data = Buffer.from([51, 15, 0, 0, 55, 15, 0, 2]);
  const hex = sealBytes(data, '012340').toString('hex');
  const ok = unsealBytes(hex, 1234, 0);
  assert.equal(ok.valid, true);
  assert.equal(ok.declaredLength, 8);
  assert.ok(ok.bytes.equals(data));

  // 密钥不对（seed 变了）→ 要么长度字段离谱判无效，要么解出来是乱码。
  // 不能断言"必定无效"：随机长度的第 0 个字也可能落在合法区间。
  const bad = unsealBytes(hex, 9999, 0);
  assert.ok(!bad.valid || !bad.bytes.equals(data), '错误 seed 解不出原文');
});

test('解出来的就是战斗动作序列（每条 4 字节）', () => {
  const orders = Buffer.concat([
    Buffer.from([51, 15, 0, 0]),   // 普攻 我方15 → 敌0
    Buffer.from([53, 15, 0, 0]),   // 防御
    Buffer.from([55, 15, 0, 3]),   // 技能槽 3
    Buffer.from([58, 15, 0, 0]),   // 跳过
  ]);
  const hex = sealBytes(orders, '077123').toString('hex');
  const open = unsealBytes(hex, 771, 23);
  assert.equal(open.valid, true);
  const parsed = decodeBattleOrders(open.bytes.toString('hex'));
  assert.equal(parsed.orders.length, 4);
  assert.deepEqual(parsed.orders.map(o => o.type), [51, 53, 55, 58]);
  assert.equal(parsed.orders[2].slot, 3, '技能槽 index 保留');
});

test('异常输入：非 hex / 长度不对 / 空，都判无效而不是抛异常', () => {
  assert.equal(unsealBytes('').valid, false);
  assert.equal(unsealBytes('zz').valid, false);
  assert.equal(unsealBytes('abcd').valid, false, '4 字节是 1 个 word，不构成一对');
});

test('端到端：r=33 带 TEA 打包的 p → 服务端解出动作序列', async () => {
  const { accounts, playerFor, handleBattleEnd, battleLogOf } = await import('../src/handlers.js');
  const { world } = await import('../src/world.js');
  const tag = Date.now();
  const p = accounts.createPlayer(`tea-${tag}`, `茶${tag}`, {});
  playerFor(p.player.id, world.getMap(1));

  const seed = 4242;
  const bZ = '7';
  const logBytes = Buffer.concat([
    Buffer.from([51, 15, 0, 0]),
    Buffer.from([55, 15, 0, 1]),
  ]);
  const sealed = sealBytes(logBytes, `0${seed}${bZ}`).toString('hex');

  handleBattleEnd({
    r: '33', pid: p.player.id, bs: '2', bid: 'tea-1', mgid: '1',
    p: sealed, seed: String(seed), s: bZ,
  });

  const log = battleLogOf(p.player.id);
  assert.ok(log, '应记录解码结果');
  assert.equal(log.count, 2);
  assert.deepEqual(log.orders.map(o => o.type), [51, 55]);
  assert.equal(log.orders[1].slot, 1, '技能槽保留');
});
