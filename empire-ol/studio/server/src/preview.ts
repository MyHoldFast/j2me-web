import type { PreviewR13, PreviewR90, WorldV2 } from '@empire/studio-shared';
import { config } from './config.js';

async function fetchGame(query: string, timeoutMs = 5000): Promise<Buffer> {
  const url = `${config.gameServer}/m/h?${query}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`游戏服务端返回 HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    const msg = (e as Error).name === 'AbortError' ? '请求超时' : (e as Error).message;
    throw new Error(`无法连接游戏服务端 ${config.gameServer}（${msg}）。先启动 bash tools/server.sh start。`);
  } finally {
    clearTimeout(timer);
  }
}

export async function previewR13(map: string, b: string, pid: string): Promise<PreviewR13> {
  const buf = await fetchGame(`r=13&pid=${encodeURIComponent(pid)}&map=${encodeURIComponent(map)}&b=${encodeURIComponent(b)}`);
  if (buf.length < 41 || buf[0] !== 13) {
    throw new Error(`响应不是 r13 地图包（首字节 ${buf[0] ?? '空'}，长度 ${buf.length}）`);
  }
  return {
    cmd: 'r13', pid, map, b, bytes: buf.length,
    hex: buf.subarray(0, 256).toString('hex'),
    head: {
      mapId: buf.readInt32BE(5),
      x: buf.readInt32BE(17),
      y: buf.readInt32BE(21),
      dir: buf.readInt32BE(25),
      flags: buf.readInt32BE(29),
    },
  };
}

export async function previewR90(map: string, pid: string, state: WorldV2): Promise<PreviewR90> {
  const buf = await fetchGame(`r=90&pid=${encodeURIComponent(pid)}&map=${encodeURIComponent(map)}&type=1`);
  return {
    cmd: 'r90', bytes: buf.length, hex: buf.toString('hex'),
    maps: (state.maps ?? []).map(m => ({
      id: m.id, name: m.name, x: m.world?.x ?? 0, y: m.world?.y ?? 0,
      lv: [m.world?.levelMin ?? 1, m.world?.levelMax ?? 10] as [number, number],
    })),
  };
}
