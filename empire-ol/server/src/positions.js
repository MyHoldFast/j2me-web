// 每玩家权威坐标（像素）持久化。
//
// 为什么需要：
//   客户端只在登录（r=65）时按 r13 头部重置落点；服务端进程重启后 playerPos 归零，
//   下一次移动会从 entry 重新算起，而客户端人物还停在原地 → 服务端/客户端错位，
//   碰撞判定全部失效。把位置落盘后，服务端重启不会再把已经对齐的会话拽回出生点。
//
// 注意：
//   - 玩家重新登录（handleMainLogin）仍然强制重置到 entry 并覆盖这里；
//   - 写盘做 100ms 防抖，定时器 unref，不影响测试进程退出；
//   - 文件与 world.json 同级：server/.data/positions.json。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.EMPIRE_DATA_DIR || path.join(HERE, '..', '.data');
const FILE = path.join(DATA_DIR, 'positions.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return j && typeof j === 'object' ? j : {};
  } catch {
    return {};
  }
}

const state = load();
let timer = null;

function flush() {
  timer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, FILE);
  } catch {
    /* 落盘失败不影响游戏 */
  }
}

function schedule() {
  if (timer) return;
  timer = setTimeout(flush, 100);
  if (typeof timer.unref === 'function') timer.unref();
}

export const positions = {
  all: () => state,
  get: (pid) => state[String(pid ?? '0')] || null,
  set(pid, pos) {
    if (!pos) return;
    state[String(pid ?? '0')] = {
      x: Math.round(pos.x ?? 0), y: Math.round(pos.y ?? 0), dir: Math.round(pos.dir ?? 0),
    };
    schedule();
  },
  /** 全量快照（tick 落 PG 用） */
  snapshot(mapIdOf = null) {
    const now = Date.now();
    return Object.entries(state).map(([pid, pos]) => ({
      pid,
      mapId: mapIdOf ? mapIdOf(pid) : (pos.mapId ?? 1),
      x: pos.x, y: pos.y, dir: pos.dir, lastSeen: now,
    }));
  },
  // 测试隔离用：清掉某个 pid 的持久化坐标，回落到 map.spawn/entry。
  clear(pid) {
    delete state[String(pid ?? '0')];
    schedule();
  },
};
