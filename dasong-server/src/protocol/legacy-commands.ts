export type LegacyCommand =
  | {kind: 'create'; slot: number; name: string}
  | {kind: 'select-line'; line: number}
  | {kind: 'map-move'; payload: string; zone?: number; destination?: number}
  | {kind: 'select-target'; targetType: number; payload: string}
  | {kind: 'map-event'; event: string; payload: string}
  | {kind: 'unknown'; raw: string};

/** Commands assembled by the client UI/network queue, with no server inference. */
export function classifyLegacyCommand(raw: string): LegacyCommand {
  if (raw.startsWith('<create>')) {
    const separator = raw.indexOf(':', 8);
    if (separator > 8) return {kind: 'create', slot: Number(raw.slice(8, separator)), name: raw.slice(separator + 1)};
  }
  if (raw.startsWith('\u001bselectLine')) {
    const line = Number(raw.slice('\u001bselectLine'.length));
    if (Number.isInteger(line)) return {kind: 'select-line', line};
  }
  if (raw.startsWith('~map move')) {
    const parts = raw.slice(9).trim().split(/\s+/);
    if (parts.length >= 3 && parts.every((part, index) => index < 1 || /^\d+$/.test(part))) return {kind: 'map-move', payload: raw.slice(9).trim(), zone: Number(parts[1]), destination: Number(parts[2])};
  }
  if (raw.startsWith('map move')) return {kind: 'map-move', payload: raw.slice(8)};
  if (raw.startsWith('<r>select')) {
    const comma = raw.indexOf(',');
    if (comma > 9) return {kind: 'select-target', targetType: Number(raw.slice(9, comma)), payload: raw.slice(comma + 1)};
  }
  if (raw.startsWith('t ') || raw.startsWith('~t ')) {
    const body = raw.startsWith('~') ? raw.slice(1) : raw;
    const event = body.slice(2, 3);
    if (event && body.length >= 4) return {kind: 'map-event', event, payload: body.slice(4)};
  }
  return {kind: 'unknown', raw};
}
