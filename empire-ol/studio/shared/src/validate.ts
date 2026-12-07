// 内容校验：把「会崩客户端 / 协议错位」的配置错误在发布前挡住。
// 规则来自逆向结论，见仓库 PROTOCOL.md / CONTENT.md：
//   - mob.sprite 必须等于其战斗组某个 def.bz，否则地图模型和战斗模型不一致
//   - def.id 不能落在 9000-9999（客户端会走玩家造型分支）
//   - 战斗 short k/l 是伤害下限/上限，k>l 客户端随机区间为 0 → 除零崩溃
//   - NPC 的 ba.b 必须是 0，怪物必须 3（ba.e() 隐藏语义）
import type {
  GameMap, ValidationIssue, ValidationResult,
} from './types';
import { TILE_PX } from './catalog';
import { parseWorldSchema } from './schema';

const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
};

function issue(path: string, msg: string, severity: 'error' | 'warning'): ValidationIssue {
  return { path, msg, severity };
}

export function validateWorld(state: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (path: string, msg: string) => errors.push(issue(path, msg, 'error'));
  const warn = (path: string, msg: string) => warnings.push(issue(path, msg, 'warning'));

  const shaped = parseWorldSchema(state);
  if (!shaped.ok) {
    for (const i of shaped.issues) err(i.path, i.msg);
    return { ok: false, errors, warnings };
  }

  const world = shaped.data;
  if (world.maps.length === 0) {
    err('maps', '至少需要一张地图');
    return { ok: false, errors, warnings };
  }

  const mapIds = new Set<number>();
  for (const [mi, map] of world.maps.entries()) {
    validateMap(map, `maps[${mi}]`, mapIds, err, warn);
  }

  return { ok: errors.length === 0, errors, warnings };
}

type Sink = (path: string, msg: string) => void;

function validateMap(map: GameMap, p: string, mapIds: Set<number>, err: Sink, warn: Sink): void {
  if (!(int(map.id) > 0)) err(`${p}.id`, '地图 id 必须是正整数');
  else if (mapIds.has(int(map.id))) err(`${p}.id`, `地图 id ${map.id} 重复`);
  else mapIds.add(int(map.id));
  if (!map.name) warn(`${p}.name`, '地图名称为空');

  const w = int(map.width), h = int(map.height);
  if (!(w >= 5 && w <= 64)) err(`${p}.width`, 'width 需在 5..64');
  if (!(h >= 5 && h <= 64)) err(`${p}.height`, 'height 需在 5..64');

  for (const key of ['entry', 'spawn'] as const) {
    const e = map[key];
    if (!e) { err(`${p}.${key}`, '缺少入口坐标'); continue; }
    const gx = Math.floor(int(e.x) / TILE_PX), gy = Math.floor(int(e.y) / TILE_PX);
    if (!(gx >= 0 && gx < w && gy >= 0 && gy < h)) {
      err(`${p}.${key}`, `入口 (${gx},${gy}) 越界（地图 ${w}x${h}）`);
    }
  }

  const tiles = map.tiles ?? [];
  if (tiles.length === 0) err(`${p}.tiles`, '没有图块组，客户端无法渲染地面');
  let totalTiles = 0;
  for (const [ti, t] of tiles.entries()) {
    const cols = int(t.cols), rows = int(t.rows);
    if (!Number.isInteger(int(t.id))) err(`${p}.tiles[${ti}].id`, '图块 id 必须是整数');
    if (!(cols >= 1 && cols <= 15)) err(`${p}.tiles[${ti}].cols`, 'cols 需在 1..15（4bit 编码）');
    if (!(rows >= 1 && rows <= 15)) err(`${p}.tiles[${ti}].rows`, 'rows 需在 1..15（4bit 编码）');
    totalTiles += (cols || 1) * (rows || 1);
  }

  if (map.grid.length !== h) err(`${p}.grid`, `grid 行数 ${map.grid.length} != height ${h}`);
  for (let y = 0; y < map.grid.length; y++) {
    const row = map.grid[y] ?? [];
    if (row.length !== w) {
      err(`${p}.grid[${y}]`, `该行宽度 ${row.length} != width ${w}`);
      continue;
    }
    for (let x = 0; x < row.length; x++) {
      const v = int(row[x]);
      if (!(v >= 0 && v < totalTiles)) {
        err(`${p}.grid[${y}][${x}]`, `图块索引 ${row[x]} 超出 0..${totalTiles - 1}`);
      }
    }
  }

  for (const [bi, b] of (map.bas ?? []).entries()) {
    const bp = `${p}.bas[${bi}]`;
    if (!(int(b.x) >= 0 && int(b.x) < w && int(b.y) >= 0 && int(b.y) < h)) {
      err(bp, `坐标 (${b.x},${b.y}) 越界`);
    }
    if (int(b.kind) === 0 && int(b.b) !== 0) {
      warn(`${bp}.b`, 'NPC 的 b 建议为 0：b=3 会在对话后调用 ba.e() 消失 1000 帧');
    }
    if (int(b.kind) !== 1 && int(b.b) === 3) {
      warn(`${bp}.b`, 'b=3 表示交互后消失约 50s（怪物语义）');
    }
  }

  const groups = map.monsterGroups ?? [];
  const defs = map.monsterDefs ?? [];
  const groupById = new Map<number, (typeof groups)[number]>();
  const gidSeen = new Set<number>();
  for (const [gi, g] of groups.entries()) {
    const gp = `${p}.monsterGroups[${gi}]`;
    const gid = int(g.id);
    if (!(gid > 0)) err(`${gp}.id`, '怪物组 id 必须是正整数');
    else if (gidSeen.has(gid)) err(`${gp}.id`, `怪物组 id ${gid} 重复`);
    else { gidSeen.add(gid); groupById.set(gid, g); }
    if (!Array.isArray(g.members) || g.members.length === 0) {
      warn(`${gp}.members`, '空怪物组，开战会没有敌人');
    }
    for (const [mi, m] of (g.members ?? []).entries()) {
      if (!defs.some(d => int(d.id) === int(m.id))) {
        err(`${gp}.members[${mi}].id`, `引用了不存在的怪物定义 ${m.id}`);
      }
    }
  }

  const defById = new Map<number, (typeof defs)[number]>();
  const defIdSeen = new Set<number>();
  for (const [di, d] of defs.entries()) {
    const dp = `${p}.monsterDefs[${di}]`;
    const did = int(d.id);
    if (!(did > 0)) err(`${dp}.id`, '怪物定义 id 必须是正整数');
    else if (did >= 9000 && did <= 9499) {
      err(`${dp}.id`, `${did} 落在 9000-9499：客户端会按玩家造型加载（bt/bv），怪物外观会错`);
    } else if (did >= 9500 && did <= 9999) {
      err(`${dp}.id`, `${did} 落在 9500-9999：客户端会从 bz 高低字节取玩家造型`);
    } else if (defIdSeen.has(did)) {
      err(`${dp}.id`, `怪物定义 id ${did} 重复`);
    } else { defIdSeen.add(did); defById.set(did, d); }

    const hp = int(d.hp);
    if (!(hp > 0)) err(`${dp}.hp`, 'HP 必须 > 0');
    if (!(int(d.bz) >= 0)) err(`${dp}.bz`, 'bz（战斗模型 id）必须是非负整数');
    if (!(int(d.level) >= 1 && int(d.level) <= 255)) err(`${dp}.level`, '等级需在 1..255');
    const shorts = d.shorts ?? [];
    if (shorts.length !== 15) warn(`${dp}.shorts`, `战斗属性应为 15 个 short，当前 ${shorts.length}`);
    const lo = int(shorts[0] ?? 0), hi = int(shorts[1] ?? 0);
    if (lo > hi) {
      err(`${dp}.shorts`, `伤害下限 k=${lo} > 上限 l=${hi}：客户端随机区间为 0 会除零崩溃`);
    }
  }

  for (const [mi, mob] of (map.mobs ?? []).entries()) {
    const mp = `${p}.mobs[${mi}]`;
    if (!(int(mob.x) >= 0 && int(mob.x) < w && int(mob.y) >= 0 && int(mob.y) < h)) {
      err(mp, `坐标 (${mob.x},${mob.y}) 越界`);
    }
    const g = groupById.get(int(mob.groupId));
    if (!g) { err(`${mp}.groupId`, `怪物组 ${mob.groupId} 不存在`); continue; }
    const groupBz = (g.members ?? [])
      .map(m => int(defById.get(int(m.id))?.bz))
      .filter(Number.isFinite);
    if (groupBz.length && !groupBz.includes(int(mob.sprite))) {
      warn(`${mp}.sprite`, `地图模型 ${mob.sprite} 与战斗模型 [${groupBz.join(', ')}] 不一致：进战斗后形象会变`);
    }
    const range = int(mob.range ?? 0);
    if (!(range >= 0 && range <= 9)) err(`${mp}.range`, 'range 需在 0..9');
  }

  for (const [pi, pr] of (map.props ?? []).entries()) {
    const pp = `${p}.props[${pi}]`;
    if (!(int(pr.gx) >= 0 && int(pr.gx) < w && int(pr.gy) >= 0 && int(pr.gy) < h)) {
      warn(pp, `装饰坐标 (${pr.gx},${pr.gy}) 越界，客户端会丢弃`);
    }
    if (!Number.isFinite(int(pr.id)) || int(pr.id) <= 0) {
      err(`${pp}.id`, '装饰资源 id 必须是正整数');
    }
  }

  for (const key of ['inventory', 'warehouse', 'shopItems'] as const) {
    const list = map[key];
    if (!Array.isArray(list)) { err(`${p}.${key}`, '应为数组'); continue; }
    for (const [ii, it] of list.entries()) {
      const ip = `${p}.${key}[${ii}]`;
      if (!(int(it.id) > 0)) err(`${ip}.id`, '物品 id 必须是正整数');
      const slot = int(it.slot);
      if (!(slot >= 0 && slot <= 255)) err(`${ip}.slot`, 'slot 需在 0..255');
      if (key === 'warehouse' && Number.isFinite(slot) && slot < 50) {
        warn(`${ip}.slot`, '仓库物品槽位通常是 50+');
      }
      if (key === 'shopItems' && Number.isFinite(slot) && slot >= 50) {
        warn(`${ip}.slot`, '商店/装备槽位通常 < 50');
      }
    }
  }

  for (const [ei, e] of (map.equipment ?? []).entries()) {
    const ep = `${p}.equipment[${ei}]`;
    if (!(int(e.id) > 0)) err(`${ep}.id`, '装备 id 必须是正整数');
    if (!e.name) warn(`${ep}.name`, '装备名称为空');
  }

  for (const [si, s] of (map.skills ?? []).entries()) {
    if (!(int(s.id) > 0)) err(`${p}.skills[${si}].id`, '技能 id 必须是正整数');
    if (!s.name) warn(`${p}.skills[${si}].name`, '技能名称为空');
  }
}
