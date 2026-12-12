// r=28：二级（安全）密码。证据：
//   请求 ai.a(byte type, String pwd) @ ai.java:1600（r=28&pid=&type=&pwd=）。
//   响应 ai.b(byte[]) @ ai.java:3901：[u8 28][i16 status][UTF msg][u8 code]，
//     msg 在 status 判断之前读取（错误包也必须带 UTF）。
//   客户端 bi.java:6863-6900：code 1=设置成功（弹保存菜单）、2=校验通过
//     （av.bs=true）、3/4 是本地保护开关位（bo 8/16），服务端不参与。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleQuery28 } from '../src/handlers.js';

function parseR28(buf) {
  let p = 0;
  const head = buf.readUInt8(p++);
  const status = buf.readInt16BE(p); p += 2;
  const len = buf.readUInt16BE(p); p += 2;
  const msg = buf.subarray(p, p + len).toString('utf8'); p += len;
  if (status < 0) return { head, status, msg, code: null, consumed: p };
  const code = buf.readUInt8(p++);
  return { head, status, msg, code, consumed: p };
}

function newPlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const acc = accounts.findOrCreate(`un-${t}`, 'pw');
  const p = accounts.createPlayer(acc.uid, `安${t.slice(-6)}`, {}).player;
  return { acc, p };
}

test('r=28 type=1 设置二级密码：code=1，且只存 hash；type=2 校验通过 code=2', () => {
  const { acc, p } = newPlayer('sec');
  const set = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '1', pwd: 'abcdef' }));
  assert.equal(set.head, 28);
  assert.equal(set.status, 0);
  assert.equal(set.code, 1, '设置成功 code=1');
  assert.equal(set.consumed, handleQuery28({ r: '28', pid: String(p.id), type: '1', pwd: 'abcdef' }).length);

  const rec = accounts.findAccountByUid(acc.uid);
  assert.ok(rec.secondaryHash && rec.secondaryHash.length === 64, '存 sha256');
  assert.equal(rec.secondaryHash.includes('abcdef'), false, '不能明文');

  const ok = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '2', pwd: 'abcdef' }));
  assert.equal(ok.status, 0);
  assert.equal(ok.code, 2, '校验通过 code=2');

  const bad = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '2', pwd: 'wrong1' }));
  assert.equal(bad.head, 28);
  assert.ok(bad.status < 0, '错误 status<0');
  assert.ok(bad.msg.length > 0, '错误包必须带 UTF 消息');
  assert.equal(bad.consumed, bufLen(bad));
});

function bufLen(parsed) { return parsed.consumed; }

test('r=28 设置太短/未设置就校验/未知 type 的行为', () => {
  const { p } = newPlayer('sec2');
  const short = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '1', pwd: '123' }));
  assert.ok(short.status < 0, '至少 6 位');

  const noSet = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '2', pwd: 'abcdef' }));
  assert.ok(noSet.status < 0, '未设置二级密码');

  const unknown = parseR28(handleQuery28({ r: '28', pid: String(p.id), type: '9', pwd: 'x' }));
  assert.equal(unknown.status, 0);
  assert.equal(unknown.code, 0, '未知 type 保持 no-op');
});

test('r=28 无 pid/未登录：回 code=0 且字节消费完', () => {
  const b = handleQuery28({ r: '28', type: '1', pwd: 'abcdef' });
  const got = parseR28(b);
  assert.equal(got.status, 0);
  assert.equal(got.code, 0);
  assert.equal(got.consumed, b.length);
});
