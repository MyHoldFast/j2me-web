// az 全量格式 d..o：三组任务前置条件（12-13）。
// 证据：
//   组装 bp.java:962-1010 —— 三组分别取 (d,e,g,f) / (h,i,k,j) / (l,m,o,n)，
//     然后交给 14 参工厂按 type16 节点的 (m,n,i,f)(o,p,j,g)(q,r,k,h) 执行；
//   门禁 bp.java:452-586 —— 每组 = (code, op, param, expected)：
//     code<=0 → 恒通过；op: 0=≥、1===、2=≤；
//     code 是属性 id（默认分支 entity.c(code)，10=等级）或
//     83=背包某物品数量、82=任务状态位、87=已接、88=已完成、89=背包格数、108/110/111=全局。
import test from 'node:test';
import assert from 'node:assert/strict';
import { missionRow } from '../src/protocol.js';
import { questWireRow } from '../src/handlers.js';

/** 跳过 a/utf b/utf c，读出三组前置条件 */
function readPrereqs(buf) {
  let p = 2 + 2 + buf.readUInt16BE(2) + 2 + (() => {
    const at = 2 + 2 + buf.readUInt16BE(2);
    return buf.readUInt16BE(at);
  })();
  const groups = [];
  for (let i = 0; i < 3; i++) {
    const code = buf.readUInt8(p); p += 1;
    const op = buf.readUInt8(p); p += 1;
    const param = buf.readInt32BE(p); p += 4;
    const expected = buf.readInt16BE(p); p += 2;
    groups.push({ code, op, param, expected });
  }
  return { groups, end: p };
}

test('missionRow 写出三组前置条件（等级 / 背包物品 / 前置任务）', () => {
  const buf = missionRow({
    id: 1001, name: '狼患', desc: '击败 3 只',
    prereqs: [
      { code: 10, op: 0, expected: 20 },                    // 等级 ≥ 20
      { code: 83, op: 0, expected: 5, param: 20001 },       // 金创药 ≥ 5
      { code: 87, op: 1, expected: 1, param: 1004 },        // 前置任务已接
    ],
  });
  const { groups } = readPrereqs(buf);
  assert.deepEqual(groups, [
    { code: 10, op: 0, param: 0, expected: 20 },
    { code: 83, op: 0, param: 20001, expected: 5 },
    { code: 87, op: 1, param: 1004, expected: 1 },
  ]);
});

test('没有前置条件时三组全 0（门禁 code<=0 恒通过）', () => {
  const { groups } = readPrereqs(missionRow({ id: 1, name: 'n', desc: 'd' }));
  assert.deepEqual(groups.map(g => g.code), [0, 0, 0]);
});

test('questWireRow 只为内容里真实存在的字段生成前置条件', () => {
  const plain = questWireRow({ id: 1, name: 'n', desc: 'd', count: 1, targetDefIds: [5001] });
  assert.deepEqual(plain.prereqs, [], '没有 minLevel/requiresItems/requiresQuest 就不造条件');

  const lv = questWireRow({ id: 2, name: 'n', desc: 'd', count: 1, minLevel: 8 });
  assert.deepEqual(lv.prereqs, [{ code: 10, op: 0, expected: 8, param: 0 }]);

  const items = questWireRow({ id: 3, name: 'n', desc: 'd', count: 1, requiresItems: [{ defId: 20001, count: 3 }] });
  assert.deepEqual(items.prereqs, [{ code: 83, op: 0, expected: 3, param: 20001 }]);

  const chain = questWireRow({ id: 4, name: 'n', desc: 'd', count: 1, requiresQuest: 1001 });
  assert.deepEqual(chain.prereqs, [{ code: 87, op: 1, expected: 1, param: 1001 }]);

  // 最多三组（客户端只有三组门禁）
  const many = questWireRow({
    id: 5, name: 'n', desc: 'd', count: 1, minLevel: 3,
    requiresItems: [{ defId: 513, count: 1 }], requiresQuest: 1001,
  });
  assert.equal(many.prereqs.length, 3);
});
