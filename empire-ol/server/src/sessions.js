// 在线会话表（多玩家世界同步）。
//
// 证据：地图上的其他玩家只来自 r13 bit8（bx 实体列表）/bit9（名字等级），
// 客户端渲染 v.b(graphics) 遍历 ai.e()（h 表），位置字段来自 bx 记录。
// 服务器没有原版的推送通道，只能在客户端自己的 r12/r13 响应里携带
// 「同地图其他在线玩家」的 bit8/bit9 段（客户端会合并进 h）。
//
// 位置来源：每个玩家自己的移动指令（r12/r13 的 d 队列）在服务端落地后，
// 记录到该 pid 的会话里；其他玩家的 bit8 就用各自记录的格坐标。
const TTL_MS = 90 * 1000;   // 90s 无请求视为离线（心跳 30s）

export class SessionStore {
  constructor() {
    this.byPid = new Map();   // pid(String) -> session
  }

  touch(pid, patch = {}) {
    const key = String(pid || '0');
    if (!key || key === '0') return null;
    const now = Date.now();
    let s = this.byPid.get(key);
    if (!s) {
      s = { pid: key, createdAt: now };
      this.byPid.set(key, s);
    }
    s.lastSeen = now;
    Object.assign(s, patch);
    return s;
  }

  get(pid) {
    return this.byPid.get(String(pid || '0')) || null;
  }

  // 同地图其他玩家（排除自己）
  others(mapId, pid) {
    const now = Date.now();
    const out = [];
    for (const [key, s] of this.byPid) {
      if (now - (s.lastSeen || 0) > TTL_MS) { this.byPid.delete(key); continue; }
      if (key === String(pid)) continue;
      if (s.mapId != null && mapId != null && Number(s.mapId) !== Number(mapId)) continue;
      if (s.x == null || s.y == null) continue;
      out.push(s);
    }
    return out;
  }

  onlineCount() {
    const now = Date.now();
    let n = 0;
    for (const [key, s] of this.byPid) {
      if (now - (s.lastSeen || 0) > TTL_MS) { this.byPid.delete(key); continue; }
      n++;
    }
    return n;
  }
}

export const sessions = new SessionStore();
