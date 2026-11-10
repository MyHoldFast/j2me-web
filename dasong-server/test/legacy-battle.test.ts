import {describe, expect, it} from 'vitest';
import {classifyLegacyBattleEvent} from '../src/protocol/legacy-battle.js';

describe('confirmed legacy battle events', () => {
  it('parses battle lifecycle and targeting', () => {
    expect(classifyLegacyBattleEvent('<r>fight')).toEqual({kind: 'fight-start'});
    expect(classifyLegacyBattleEvent('<r>combat123')).toEqual({kind: 'combat', id: 123});
    expect(classifyLegacyBattleEvent('<r>select8,enemy')).toEqual({kind: 'target-select', targetType: 8, payload: 'enemy'});
    expect(classifyLegacyBattleEvent('<r>endfight')).toEqual({kind: 'battle-end'});
  });

  it('parses movement updates and auto mode', () => {
    expect(classifyLegacyBattleEvent('<r>step42')).toEqual({kind: 'step', id: 42});
    expect(classifyLegacyBattleEvent('<r>lm42,12,13')).toEqual({kind: 'location', id: 42, x: 12, y: 13});
    expect(classifyLegacyBattleEvent('<r>auto1')).toEqual({kind: 'auto', enabled: true});
  });
});
