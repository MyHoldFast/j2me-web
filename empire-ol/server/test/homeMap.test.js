// 家园地图（121）：客户端 Home → 进入家园 固定发 ce type4 m=121
// （bi.java:13667 `ce.b(10,10,pid,121)`），服务端必须有 121 号图，
// 且 PG 权威地图模式要能合并 content-only 的 121。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorldStore } from '../src/world.js';

const PACK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'world.v2.json');

function withPack(fn) {
  const old = process.env.EMPIRE_CONTENT_FILE;
  process.env.EMPIRE_CONTENT_FILE = PACK;
  try {
    return fn();
  } finally {
    if (old == null) delete process.env.EMPIRE_CONTENT_FILE;
    else process.env.EMPIRE_CONTENT_FILE = old;
  }
}

test('121 号家园地图：内容包可加载，入口格可走，北侧有返回传送门', () => {
  withPack(() => {
    const w = new WorldStore();
    const m = w.getMap(121);
    assert.equal(m.id, 121);
    assert.equal(m.name, '家园');
    assert.equal(m.width, 12);
    assert.equal(m.height, 12);
    assert.equal(w.isWalkable(m, 10, 10), true, '客户端固定落点 (10,10) 必须可走');
    assert.equal(w.isWalkable(m, 0, 0), false, '边界不可走');

    const portal = w.portalAt(121, 10 * 24 + 1, 9 * 24 + 1);
    assert.ok(portal, '家园内要有返回传送门');
    assert.equal(portal.targetMapId, 1, '传送门回到荒村');
  });
});

test('PG 权威地图：applyDbMaps 保留 content-only 的 121', () => {
  withPack(() => {
    const w = new WorldStore();
    // 模拟 PG 里 1..8 都在（生产常态），内容是权威的 1..8 + content-only 121
    const dbRows = Array.from({ length: 8 }, (_, i) => ({
      id: i + 1, name: `PG-${i + 1}`, width: 16, height: 12,
    }));
    assert.equal(w.applyDbMaps(dbRows, { mergeContentOnly: true }), 9);
    assert.deepEqual(w.allMaps().map(m => Number(m.id)).sort((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8, 121]);
    assert.equal(w.getMap(121).name, '家园', '内容包地图未被 PG 覆盖');
    assert.equal(w.getMap(1).name, 'PG-1', 'PG 已有地图不被内容包覆盖');
  });
});