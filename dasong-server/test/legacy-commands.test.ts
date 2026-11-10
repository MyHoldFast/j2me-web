import {describe, expect, it} from 'vitest';
import {classifyLegacyCommand} from '../src/protocol/legacy-commands.js';

describe('confirmed legacy command vocabulary', () => {
  it('parses character creation and line selection', () => {
    expect(classifyLegacyCommand('<create>2:宋江')).toEqual({kind: 'create', slot: 2, name: '宋江'});
    expect(classifyLegacyCommand('\u001bselectLine11')).toEqual({kind: 'select-line', line: 11});
  });

  it('keeps map and target payloads opaque', () => {
    expect(classifyLegacyCommand('map move 2,4')).toEqual({kind: 'map-move', payload: ' 2,4'});
    expect(classifyLegacyCommand('~map move 2,4 17 42')).toEqual({kind: 'map-move', payload: '2,4 17 42', zone: 17, destination: 42});
    expect(classifyLegacyCommand('<r>select8,attack')).toEqual({kind: 'select-target', targetType: 8, payload: 'attack'});
    expect(classifyLegacyCommand('t c npc 1 2 3 4 5')).toEqual({kind: 'map-event', event: 'c', payload: 'npc 1 2 3 4 5'});
    expect(classifyLegacyCommand('~t l 42')).toEqual({kind: 'map-event', event: 'l', payload: '42'});
  });
});
