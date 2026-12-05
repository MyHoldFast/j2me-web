import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateQueue, decodeCommand, decodeCommandQueue } from '../src/commands.js';

// 按 ce.c(byte[]) @ ce.java:196 构造压缩流（测试夹具，仅用于验证逆变换）
function pack(pid, records) {
  const head = Buffer.alloc(4);
  head.writeInt32BE(pid, 0);
  const parts = [head];
  for (const r of records) {
    if (r.type === 1) parts.push(Buffer.from([0xe0 | (r.e & 0x0f)]));
    else if (r.type === 2) parts.push(Buffer.from([0xf0 | (r.e & 0x0f)]));
    else {
      const b = Buffer.alloc(8);
      b[0] = r.type;
      (r.args || Buffer.alloc(7)).copy(b, 1);
      parts.push(b);
    }
  }
  return Buffer.concat(parts).toString('hex');
}

test('ce.d 解压：type1/type2 短命令还原成 12 字节并共享 head(pid)', () => {
  const recs = inflateQueue(Buffer.from(pack(19, [{ type: 1, e: 5 }, { type: 2, e: 3 }]), 'hex'));
  assert.equal(recs.length, 2);
  assert.equal(recs[0][0], 1);
  assert.equal(recs[0][5], 5);
  assert.equal(recs[1][0], 2);
  assert.equal(recs[1][5], 3);
  for (const r of recs) {
    assert.equal(r.length, 12);
    assert.equal(r.readInt32BE(1), 19);   // 共享 l
  }
});

test('ce.d 解压：普通命令 8 字节 → 12 字节，参数落在 [5..11]', () => {
  const args = Buffer.from([1, 2, 3, 4, 5, 6, 7]);
  const recs = inflateQueue(Buffer.from(pack(19, [{ type: 7, args }]), 'hex'));
  assert.equal(recs.length, 1);
  assert.equal(recs[0][0], 7);
  assert.equal(recs[0].readInt32BE(1), 19);
  assert.deepEqual(recs[0].subarray(5, 12), args);
});

test('ce.d 的 0xC0..0xDF 分支按源码丢弃', () => {
  const head = Buffer.alloc(4); head.writeInt32BE(7, 0);
  const buf = Buffer.concat([head, Buffer.from([0xd0, 0xe1])]);
  const recs = inflateQueue(buf);
  assert.equal(recs.length, 1);
  assert.equal(recs[0][0], 1);
  assert.equal(recs[0][5], 1);
});

test('decodeCommand 按 ce.i()/ce.b() 布局还原字段', () => {
  const raw = Buffer.alloc(12);
  raw[0] = 7;
  raw.writeInt32BE(19, 1);
  Buffer.from([1, 2, 3, 4, 5, 6, 7]).copy(raw, 5);
  const c = decodeCommand(raw);
  assert.equal(c.type, 7);
  assert.equal(c.mapped, true);
  assert.deepEqual(c.fields, { l: 19, e: 1, f: 2, g: 3, i: 0x0405 });
});

test('未登记布局的 type 不猜字段，但保留 l / args / raw', () => {
  const raw = Buffer.alloc(12);
  raw[0] = 121;
  raw.writeInt32BE(42, 1);
  const c = decodeCommand(raw);
  assert.equal(c.mapped, false);
  assert.deepEqual(c.fields, {});
  assert.equal(c.l, 42);
  assert.equal(c.raw.length, 24);
});

test('decodeCommandQueue 完整流程', () => {
  const args = Buffer.from([1, 2, 3, 4, 5, 6, 7]);
  const q = decodeCommandQueue(pack(19, [
    { type: 1, e: 5 },
    { type: 7, args },
    { type: 2, e: 9 },
  ]));
  assert.equal(q.valid, true);
  assert.equal(q.count, 3);
  assert.equal(q.pid, 19);
  assert.deepEqual(q.commands.map(c => c.type), [1, 7, 2]);
  assert.equal(q.commands[1].fields.i, 0x0405);
});

test('空 / 非法 hex 安全返回', () => {
  assert.equal(decodeCommandQueue('').count, 0);
  assert.equal(decodeCommandQueue('xyz').valid, false);
  assert.equal(decodeCommandQueue('0a0b').valid, false);
});
