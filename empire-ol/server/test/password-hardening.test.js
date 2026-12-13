// 密码硬化：scrypt 新格式 + 历史 sha256 平滑升级 + 改密不破坏二级密码。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore } from '../src/accounts.js';

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empire-pwd-'));
  const store = new AccountStore(dir);
  return { store, dir };
}

function legacyHash(pwd, salt) {
  return crypto.createHash('sha256').update(`${salt}:${pwd}`).digest('hex');
}

test('新账号：pwdAlgo=scrypt、hash 为 32 字节、正确/错误密码', () => {
  const { store, dir } = tmpStore();
  const r = store.findOrCreate('alice', 'secret1');
  assert.equal(r.ok, true);
  const acc = store.findByName('alice');
  assert.equal(acc.pwdAlgo, 'scrypt');
  assert.equal(acc.pwdHash.length, 64);
  assert.equal(acc.salt.length, 32, '16 字节 salt');

  assert.equal(store.findOrCreate('alice', 'secret1').ok, true);
  const bad = store.findOrCreate('alice', 'wrong');
  assert.equal(bad.ok, false);
  assert.equal(bad.code, -104);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('历史 sha256 账号：登录成功后就地升级为 scrypt（salt 不变）', () => {
  const { store, dir } = tmpStore();
  const salt = 'legacy-salt';
  store.state.accounts.old = {
    uid: '9001', salt, pwdHash: legacyHash('oldpw', salt), key: 'k0',
    role: 'player', banned: false, createdAt: 1, lastLoginAt: 1,
  };
  const r = store.findOrCreate('old', 'oldpw');
  assert.equal(r.ok, true);
  const acc = store.findByName('old');
  assert.equal(acc.pwdAlgo, 'scrypt', '登录后升级');
  assert.equal(acc.salt, salt, '升级不换 salt（旧二级密码仍可用）');
  assert.notEqual(acc.pwdHash, legacyHash('oldpw', salt));

  // 升级后错误密码仍然失败
  assert.equal(store.findOrCreate('old', 'nope').code, -104);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('改密：旧密码校验 + 新密码生效 + 二级密码不失效', () => {
  const { store, dir } = tmpStore();
  store.findOrCreate('bob', 'pw-old');
  assert.equal(store.setSecondaryPwd('1', '123456').ok, true);
  assert.equal(store.verifySecondaryPwd('1', '123456').ok, true);

  const bad = store.changePassword('bob', 'wrong', 'pw-new');
  assert.equal(bad.ok, false);
  assert.equal(bad.code, -104);

  const ok = store.changePassword('bob', 'pw-old', 'pw-new');
  assert.equal(ok.ok, true);
  assert.equal(store.findOrCreate('bob', 'pw-old').ok, false, '旧密码失效');
  assert.equal(store.findOrCreate('bob', 'pw-new').ok, true, '新密码生效');
  // 改密会换主 salt；二级密码必须仍然可校验（独立 secondarySalt）
  assert.equal(store.verifySecondaryPwd('1', '123456').ok, true, '二级密码不被主密码轮换破坏');
  assert.equal(store.verifySecondaryPwd('1', '000000').ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('历史二级密码（sha256 + 主 salt）仍可校验，改密后仍可用', () => {
  const { store, dir } = tmpStore();
  const salt = 'legacy2';
  store.state.accounts.carol = {
    uid: '9002', salt, pwdHash: legacyHash('pw', salt), key: 'k',
    secondaryHash: legacyHash('654321', salt),   // 旧存档：没有 secondarySalt/Algo
    role: 'player', banned: false, createdAt: 1, lastLoginAt: 1,
  };
  assert.equal(store.verifySecondaryPwd('9002', '654321').ok, true);
  // 改密前把旧二级密码的 salt 固定下来
  assert.equal(store.changePassword('carol', 'pw', 'pw22').ok, true);
  assert.equal(store.verifySecondaryPwd('9002', '654321').ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('重置密码也使用 scrypt，并轮换 session key', () => {
  const { store, dir } = tmpStore();
  const first = store.findOrCreate('dave', 'pw0');
  const key0 = first.key;
  const r = store.resetPassword('dave', 'pw11');
  assert.equal(r.ok, true);
  assert.notEqual(r.key, key0, '重置后 session key 轮换');
  const acc = store.findByName('dave');
  assert.equal(acc.pwdAlgo, 'scrypt');
  assert.equal(store.findOrCreate('dave', 'pw11').ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});