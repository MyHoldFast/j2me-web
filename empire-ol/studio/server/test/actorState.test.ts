import { describe, expect, it } from 'vitest';
import {
  defaultActorStates, frameAt, normalizeActorStates, stateAtFrame, stateByName,
} from '@empire/studio-shared';

describe('角色公共状态模型', () => {
  it('6 帧模型给出 idle/walk/attack/hurt/die 的默认区间', () => {
    const states = defaultActorStates(6);
    expect(states.map(s => s.name)).toEqual(['idle', 'walk', 'attack', 'hurt', 'die']);
    expect(stateByName(states, 'idle')).toMatchObject({ from: 0, to: 1, loop: true, fps: 4 });
    expect(stateByName(states, 'walk')).toMatchObject({ from: 2, to: 3, loop: true });
    expect(stateByName(states, 'attack')).toMatchObject({ from: 4, to: 5, loop: false });
    expect(stateByName(states, 'die')).toMatchObject({ from: 5, to: 5 });
  });

  it('没有编排过时直接返回默认区间，而不是把五个状态挤在 0..0', () => {
    const states = normalizeActorStates(undefined, 6);
    expect(stateByName(states, 'idle')).toMatchObject({ from: 0, to: 1 });
    expect(stateByName(states, 'walk')).toMatchObject({ from: 2, to: 3 });
    expect(stateByName(states, 'attack')).toMatchObject({ from: 4, to: 5 });
  });

  it('用户状态表会被补齐、排序并 clamp 到帧数范围', () => {
    const states = normalizeActorStates([
      { name: 'attack', from: 99, to: -3, fps: 0, loop: true },
      { name: 'idle', from: 1, to: 2, fps: 99, loop: false },
    ], 4);
    expect(states).toHaveLength(5);
    expect(stateByName(states, 'idle')).toMatchObject({ from: 1, to: 2, fps: 30, loop: false });
    expect(stateByName(states, 'attack')).toMatchObject({ from: 3, to: 3, fps: 1, loop: true });
    expect(stateByName(states, 'walk').from).toBeGreaterThanOrEqual(0);
    expect(stateByName(states, 'walk').to).toBeLessThanOrEqual(3);
  });

  it('frameAt：循环状态绕回起帧，非循环状态停在末帧', () => {
    const loop = { name: 'idle', label: '待机', from: 2, to: 4, fps: 10, loop: true } as const;
    expect(frameAt(loop, 0)).toBe(2);
    expect(frameAt(loop, 100)).toBe(3);
    expect(frameAt(loop, 300)).toBe(2); // 3 帧，300ms 绕回
    const once = { ...loop, loop: false };
    expect(frameAt(once, 1000)).toBe(4);
  });

  it('stateAtFrame 能把帧滑杆反推到状态', () => {
    const states = defaultActorStates(6);
    expect(stateAtFrame(states, 0)?.name).toBe('idle');
    expect(stateAtFrame(states, 3)?.name).toBe('walk');
    expect(stateAtFrame(states, 5)?.name).toBe('attack');
  });
});
