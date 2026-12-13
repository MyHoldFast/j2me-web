import test from 'node:test';
import assert from 'node:assert/strict';
import { accounts, handleMove } from '../src/handlers.js';
import * as pets from '../src/pets.js';

// 客户端宠物窗命令（bi.java:11440 / 16927）：
//   xcombinepet <主宠槽> <主宠id> <副宠槽> <副宠id>
//   xdeletecombinepet <宠物id> <融合位1..3>
// 发送链是 ai.f(String) → ai.a(false,8,...) → `&cmd=` + ai.h()（UTF-8 字节 hex，
// ai.java:1998/6105）。服务端必须 hex 解码后执行，否则命令被当未知文本丢弃。

const hex = s => Buffer.from(s, 'utf8').toString('hex');

function makePlayer(tag) {
  const acc = accounts.findOrCreate(`pet-cmd-${tag}-${Math.random().toString(36).slice(2, 6)}`, 'pw');
  const made = accounts.createPlayer(acc.uid, `宠令${tag}${Math.random().toString(36).slice(2, 5)}`, {});
  assert.equal(made.ok, true);
  return made.player;
}

test('宠物融合/拆解：&cmd= hex 命令在服务端执行', () => {
  const p = makePlayer('A');
  assert.equal(pets.adopt(p, 9001, '荒野幼狼').ok, true);
  assert.equal(pets.adopt(p, 9002, '小山贼').ok, true);
  const [main, vice] = p.pets.map(x => x.id);

  const r1 = handleMove({
    pid: String(p.id), map: '1', t: '1', d: '',
    cmd: hex(`xcombinepet 0 ${main} 1 ${vice}`),
  });
  assert.equal(r1[0], 15);
  assert.equal(p.pets.length, 1, '副宠被消耗');
  assert.equal(p.pets[0].fusion.slots.length, 1);
  assert.equal(p.pets[0].fusion.slots[0].fromPetId, vice);

  const r2 = handleMove({
    pid: String(p.id), map: '1', t: '1', d: '',
    cmd: hex(`xdeletecombinepet ${main} 1`),
  });
  assert.equal(r2[0], 15);
  assert.equal(p.pets[0].fusion.slots.length, 0, '拆解后融合位清空');
});