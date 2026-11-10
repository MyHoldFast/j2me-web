export type LegacyBattleEvent =
  | {kind: 'fight-start'}
  | {kind: 'combat'; id: number}
  | {kind: 'target-select'; targetType: number; payload: string}
  | {kind: 'step'; id: number}
  | {kind: 'location'; id: number; x: number; y: number}
  | {kind: 'auto'; enabled: boolean}
  | {kind: 'battle-end'}
  | {kind: 'opaque'; raw: string};

export function classifyLegacyBattleEvent(raw: string): LegacyBattleEvent {
  if (raw === '<r>fight') return {kind: 'fight-start'};
  if (raw.startsWith('<r>combat')) {
    const id = Number(raw.slice(9));
    if (Number.isInteger(id)) return {kind: 'combat', id};
  }
  if (raw.startsWith('<r>select')) {
    const comma = raw.indexOf(',');
    const targetType = Number(raw.slice(9, comma));
    if (comma > 9 && Number.isInteger(targetType)) return {kind: 'target-select', targetType, payload: raw.slice(comma + 1)};
  }
  if (raw.startsWith('<r>step')) {
    const id = Number(raw.slice(7));
    if (Number.isInteger(id)) return {kind: 'step', id};
  }
  if (raw.startsWith('<r>lm')) {
    const [id, x, y] = raw.slice(5).trim().split(',').map(Number);
    if ([id, x, y].every(Number.isInteger)) return {kind: 'location', id, x, y};
  }
  if (raw.startsWith('<r>auto')) return {kind: 'auto', enabled: raw.charAt(7) === '1'};
  if (raw === '<r>endfight') return {kind: 'battle-end'};
  return {kind: 'opaque', raw};
}
