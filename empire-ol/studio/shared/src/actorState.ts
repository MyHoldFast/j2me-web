// 角色对象的公共状态模型。
//
// 帝国 OL 的 /ani 描述只给“逐帧图层”，没有 idle/walk/attack 这种语义；
// 状态是**创作台侧的作者信息**：它把帧区间、fps、是否循环固定下来，
// 预览、导出、后续生成帧表都用同一套 API，避免每个页面各写一遍定时器。
//
// 注意：服务端协议不读取 states；它只影响工作室预览和导出时的帧区间元数据。

export type ActorStateName = 'idle' | 'walk' | 'attack' | 'hurt' | 'die';

export interface ActorState {
  name: ActorStateName;
  label: string;
  /** 起始帧（含），0-based。 */
  from: number;
  /** 结束帧（含）。 */
  to: number;
  fps: number;
  loop: boolean;
}

export const ACTOR_STATE_ORDER: ActorStateName[] = ['idle', 'walk', 'attack', 'hurt', 'die'];

export const ACTOR_STATE_META: Record<ActorStateName, { label: string; loop: boolean; fps: number }> = {
  idle: { label: '待机', loop: true, fps: 4 },
  walk: { label: '行走', loop: true, fps: 8 },
  attack: { label: '攻击', loop: false, fps: 8 },
  hurt: { label: '受击', loop: false, fps: 8 },
  die: { label: '死亡', loop: false, fps: 6 },
};

/** 根据帧数给出一套可用的默认状态；所有区间都会被 clamp 到 [0, frameCount-1]。 */
export function defaultActorStates(frameCount: number): ActorState[] {
  const n = Math.max(1, Math.floor(frameCount));
  const last = n - 1;
  const ranges: Record<ActorStateName, [number, number]> = n >= 6
    ? { idle: [0, 1], walk: [2, 3], attack: [4, 5], hurt: [0, 0], die: [5, 5] }
    : n >= 4
      ? { idle: [0, 1], walk: [2, 3], attack: [0, 3], hurt: [0, 0], die: [3, 3] }
      : n >= 3
        ? { idle: [0, 0], walk: [1, 1], attack: [2, 2], hurt: [0, 0], die: [2, 2] }
        : n >= 2
          ? { idle: [0, 0], walk: [1, 1], attack: [0, 1], hurt: [0, 0], die: [1, 1] }
          : { idle: [0, last], walk: [0, last], attack: [0, last], hurt: [0, last], die: [0, last] };
  return ACTOR_STATE_ORDER.map(name => {
    const [from, to] = ranges[name];
    return { name, from, to, ...ACTOR_STATE_META[name] };
  });
}

/** 把用户编辑过的状态表修正到当前帧数：补缺失状态、去掉未知状态、clamp 区间。 */
export function normalizeActorStates(states: unknown, frameCount: number): ActorState[] {
  const last = Math.max(0, Math.floor(frameCount) - 1);
  const defaults = defaultActorStates(frameCount);
  const input = Array.isArray(states) ? states as Array<Partial<ActorState>> : [];
  // 没编排过就直接用默认区间；不能让五个状态都挤在 0..0。
  if (!input.some(s => s && ACTOR_STATE_ORDER.includes(s.name as ActorStateName))) return defaults;
  return ACTOR_STATE_ORDER.map((name, i) => {
    const found = input.find(s => s && s.name === name);
    const fallback = defaults[i];
    const meta = ACTOR_STATE_META[name];
    const from = Math.max(0, Math.min(last, Math.floor(Number(found?.from ?? fallback.from))));
    const to = Math.max(from, Math.min(last, Math.floor(Number(found?.to ?? fallback.to))));
    return {
      name,
      label: String(found?.label || meta.label),
      from,
      to,
      fps: Math.max(1, Math.min(30, Number(found?.fps ?? meta.fps))),
      loop: found?.loop ?? meta.loop,
    };
  });
}

export function stateByName(states: ActorState[], name: ActorStateName): ActorState {
  return states.find(s => s.name === name) ?? states[0] ?? defaultActorStates(1)[0];
}

/** 状态内按时间取帧；非循环状态播到末帧就停住。 */
export function frameAt(state: ActorState, elapsedMs: number): number {
  const span = Math.max(1, state.to - state.from + 1);
  const step = Math.max(0, Math.floor((Number(elapsedMs) || 0) / 1000 * Math.max(1, state.fps)));
  if (state.loop) return state.from + (step % span);
  return Math.min(state.to, state.from + step);
}

/** 当前帧落在哪个状态里；用于从帧滑杆反推状态标签。 */
export function stateAtFrame(states: ActorState[], frame: number): ActorState | null {
  return states.find(s => frame >= s.from && frame <= s.to) ?? null;
}
