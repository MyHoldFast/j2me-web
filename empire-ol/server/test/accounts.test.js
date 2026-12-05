import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore } from '../src/accounts.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));

test('首次登录即注册', () => {
  const s = new AccountStore(tmp());
  const r = s.findOrCreate('alice', 'pw1');
  assert.equal(r.ok, true);
  assert.equal(r.created, true);
  assert.ok(r.uid);
  assert.ok(r.key);
});

test('同账号同密码可重复登录，uid 不变 key 会换', () => {
  const dir = tmp();
  const a = new AccountStore(dir).findOrCreate('bob', 'pw');
  const b = new AccountStore(dir).findOrCreate('bob', 'pw');   // 重新加载，验证持久化
  assert.equal(b.ok, true);
  assert.equal(b.created, false);
  assert.equal(a.uid, b.uid);
  assert.notEqual(a.key, b.key, '每次登录应换新 session key');
});

test('同账号错密码被拒', () => {
  const dir = tmp();
  new AccountStore(dir).findOrCreate('carol', 'right');
  const bad = new AccountStore(dir).findOrCreate('carol', 'wrong');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /[Pp]assword/);
});

test('空账号 / 空密码被拒', () => {
  const s = new AccountStore(tmp());
  assert.equal(s.findOrCreate('', 'x').ok, false);
  assert.equal(s.findOrCreate('u', '').ok, false);
});

test('uid 递增且唯一', () => {
  const s = new AccountStore(tmp());
  const ids = ['u1', 'u2', 'u3'].map(n => s.findOrCreate(n, 'p').uid);
  assert.equal(new Set(ids).size, 3);
});

test('角色创建与重名检查', () => {
  const s = new AccountStore(tmp());
  const acc = s.findOrCreate('dave', 'p');
  const p1 = s.createPlayer(acc.uid, '战士甲');
  assert.equal(p1.ok, true);
  assert.equal(s.playersOf(acc.uid).length, 1);
  const p2 = s.createPlayer(acc.uid, '战士甲');
  assert.equal(p2.ok, false, '重名应被拒');
});

test('会话校验', () => {
  const s = new AccountStore(tmp());
  const acc = s.findOrCreate('eve', 'p');
  assert.equal(s.verifySession('eve', acc.key), true);
  assert.equal(s.verifySession('eve', 'bogus'), false);
});
