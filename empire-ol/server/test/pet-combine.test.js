// 宠物融合（r=44 预览 + xcombinepet 提交 + xdeletecombinepet 拆解）与出战加成。
//
// 证据：r=44 请求 ai.b(int,int,int) @ ai.java:2510（pid,pet1,pet2,type），
//       响应 ai.k @2515（int[12]）；
//       xcombinepet 参数来自 bi.java:11435-11441，xdeletecombinepet 见 16901-16927。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pets from '../src/pets.js';
import { fighterOf } from '../src/stats.js';
import { ID } from '../src/powers.js';
import { accounts, playerFor, handlePetCombine, handlePetDetail } from '../src/handlers.js';
import { playerEntity, petBattleEntity } from '../src/protocol.js';
import { world } from '../src/world.js';
import { dispatchXCommand } from '../src/xcommands.js';

function makePlayer(tag) {
  const t = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const made = accounts.createPlayer(`uid-${t}`, `宠${t.slice(-6)}`, {});
  assert.equal(made.ok, true);
  playerFor(made.player.id, world.getMap(1));
  return made.player;
}

function twoPets(tag) {
  const p = makePlayer(tag);
  const a = pets.adopt(p, 9001, '主宠').pet;
  const b = pets.adopt(p, 9002, '副宠').pet;
  // 放大副宠属性，确保融合加成可观察
  b.maxHp = 200; b.hp = 200; b.maxMp = 100; b.mp = 100;
  b.atk = 40; b.def = 20; b.speed = 120;
  return { p, a, b };
}

function reader(b, start = 0) {
  let p = start;
  return {
    get pos() { return p; },
    u8() { return b.readUInt8(p++); },
    i16() { const v = b.readInt16BE(p); p += 2; return v; },
    i32() { const v = b.readInt32BE(p); p += 4; return v; },
  };
}

test('r=44 预览：int[12] 布局、字节消费完、不修改宠物', () => {
  const { p, a, b } = twoPets('preview');
  const before = JSON.stringify(pets.list(p));
  const buf = handlePetCombine({ r: '44', pid: String(p.id), pet1: String(a.defId), pet2: String(b.defId), type: '1' });
  const r = reader(buf);
  assert.equal(r.u8(), 44);
  assert.equal(r.i16(), 0);
  assert.equal(r.u8(), 1, 'type');
  for (let i = 0; i < 6; i++) r.i16();
  for (let i = 0; i < 3; i++) r.i32();
  r.u8(); r.u8();
  assert.equal(r.pos, buf.length, 'int[12] 恰好消费完');
  assert.equal(JSON.stringify(pets.list(p)), before, '预览不得改数据');
});

test('r=44 只选主宠（pet2=-1）不能误判 same_pet', () => {
  const { p, a } = twoPets('preview-one');
  const buf = handlePetCombine({ r: '44', pid: String(p.id), pet1: String(a.defId), pet2: '-1', type: '1' });
  const r = reader(buf);
  assert.equal(r.u8(), 44);
  assert.equal(r.i16(), 0, 'status 必须 0，否则客户端弹模态错误框');
  assert.equal(r.u8(), 1, 'type');
  for (let i = 0; i < 6; i++) r.i16();
  for (let i = 0; i < 3; i++) r.i32();
  r.u8(); r.u8();
  assert.equal(r.pos, buf.length, 'int[12] 恰好消费完');
});

test('xcombinepet：主宠保留、副宠消失、属性增加、融合位 +1', () => {
  const { p, a, b } = twoPets('combine');
  const hp0 = a.maxHp;
  const r = dispatchXCommand(p, `xcombinepet ${a.id} 0 ${b.id} 0`);
  assert.equal(r.handled, true);
  assert.equal(r.result.ok, true);
  const list = pets.list(p);
  assert.equal(list.length, 1, '副宠被消耗');
  assert.equal(list[0].id, a.id);
  assert.ok(list[0].maxHp > hp0, '主宠血量上限提升');
  assert.equal(list[0].fusion.slots.length, 1);
  assert.equal(p.activePetId, a.id);
});

test('xdeletecombinepet：拆掉融合位后扣回加成', () => {
  const { p, a, b } = twoPets('delete');
  const r1 = dispatchXCommand(p, `xcombinepet ${a.id} 0 ${b.id} 0`);
  assert.equal(r1.result.ok, true);
  const after = pets.list(p)[0];
  const boosted = after.maxHp;
  const r2 = dispatchXCommand(p, `xdeletecombinepet ${a.id} 1`);
  assert.equal(r2.result.ok, true);
  assert.equal(r2.result.fusionCount, 0);
  assert.ok(pets.list(p)[0].maxHp < boosted, '拆解后加成被扣回');
  assert.equal(dispatchXCommand(p, `xdeletecombinepet ${a.id} 2`).result.reason, 'slot_empty');
});

test('融合位最多 3 个', () => {
  const p = makePlayer('cap');
  const main = pets.adopt(p, 9001, '主宠').pet;
  for (let i = 0; i < 3; i++) {
    const vice = pets.adopt(p, 9001, `副${i}`).pet;
    const r = pets.combine(p, main.id, vice.id, 1);
    assert.equal(r.ok, true, `第 ${i + 1} 次融合`);
  }
  const extra = pets.adopt(p, 9001, '多余').pet;
  assert.equal(pets.combine(p, main.id, extra.id, 1).reason, 'fusion_full');
});

test('出战宠物给服务端战斗加属性（fighterOf）', () => {
  const p = makePlayer('fight');
  const base = fighterOf(p);
  const pet = pets.adopt(p, 9003, '战宠').pet;
  pet.maxHp = 300; pet.hp = 300; pet.maxMp = 120; pet.mp = 120;
  pet.atk = 50; pet.def = 30; pet.speed = 130;
  p.activePetId = pet.id;
  const buffed = fighterOf(p);
  assert.ok(buffed[ID.MAX_HP] > base[ID.MAX_HP], '血量上限提高');
  assert.ok(buffed[ID.MELEE_ATK] > base[ID.MELEE_ATK], '攻击提高');
  assert.ok(buffed[ID.MELEE_DEF] > base[ID.MELEE_DEF], '防御提高');
  assert.ok(buffed[ID.SPEED] > base[ID.SPEED], '速度提高');
  assert.ok(buffed[ID.HP] <= buffed[ID.MAX_HP], '当前血不超过上限');
});

test('r=43 查看指定玩家的指定宠物（petid/tid），不是自己的出战宠', () => {
  const owner = makePlayer('owner');
  const viewer = makePlayer('viewer');
  const pet = pets.adopt(owner, 9003, '展示宠').pet;
  pet.maxHp = 321; pet.hp = 300;
  const buf = handlePetDetail({
    r: '43', pid: String(viewer.id),
    petid: String(pet.id), tid: String(owner.id),
  });
  assert.equal(buf[0], 43);
  assert.equal(buf.readInt16BE(1), 0);
  const id = buf.readInt32BE(3);
  const n = buf.readUInt16BE(7);
  const name = buf.subarray(9, 9 + n).toString('utf8');
  assert.equal(id, Number(pet.defId));
  assert.equal(name, '展示宠');
});

test('r13 玩家实体带出战宠物 bL（独立单位），aR>0 才会进战斗', () => {
  const p = makePlayer('r13pet');
  const pet = pets.adopt(p, 9001, '出战宠').pet;
  pet.maxHp = 300; pet.hp = 288; pet.mp = 10; pet.maxMp = 10;
  p.activePetId = pet.id;

  const buf = playerEntity({ id: p.id, name: p.name, pet });
  const noPet = playerEntity({ id: p.id, name: p.name });
  assert.ok(buf.length > noPet.length, '带宠物实体更长');
  assert.ok(buf.includes(Buffer.from('出战宠')), '嵌套 bL 里包含宠物名字');

  const e = petBattleEntity(pet);
  let q = 0;
  const u8 = () => e.readUInt8(q++);
  const i16 = () => { const v = e.readInt16BE(q); q += 2; return v; };
  const i32 = () => { const v = e.readInt32BE(q); q += 4; return v; };
  const utf = () => { const n = e.readUInt16BE(q); q += 2; const s = e.subarray(q, q + n).toString('utf8'); q += n; return s; };
  assert.equal(i32(), 9001, 'bk=defId');
  assert.equal(utf(), '出战宠');
  u8(); u8(); u8();                         // bzLow/bzHigh/aI
  assert.equal(u8(), 1, 'bw=level');
  assert.equal(utf(), '');                  // aJ
  i32(); i32();                             // W/X
  i16(); i16();                             // as/aK
  u8();                                     // j
  i32(); i32(); i32();                      // b/k/l
  for (let i = 0; i < 6; i++) i16();        // N/O/S/R/Q/P
  for (let i = 0; i < 6; i++) u8();         // aL..aQ
  for (let i = 0; i < 7; i++) i16();        // aT..aW
  for (let i = 0; i < 6; i++) i32();        // c/e/g/d/f/h
  utf(); utf(); utf();                      // al/am/an
  assert.equal(u8(), 100, 'aR=饱食度，>0 才参战');
  u8();                                     // aS
  assert.equal(i32(), 288, 'U=当前 HP');
  i16();                                    // V
  for (let i = 0; i < 4; i++) i16();        // aq[4]
  assert.equal(u8(), 0, '宠物技能表 0 条');
  assert.equal(q, e.length, '宠物实体字节恰好消费完');
});
