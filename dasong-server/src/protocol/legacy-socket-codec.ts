export type LegacySocketState = {
  prefix: Buffer;
  lcg: number;
};

export type LegacySocketBatch = {
  payload: Buffer | null;
  remaining: string[];
  state: LegacySocketState;
};

export type DecodedLegacySocketBatch = {
  prefix: Buffer;
  lines: string[];
  state: LegacySocketState;
};

/** CFR-confirmed O0OOOO.O0O00() socket batch transform. */
export function encodeLegacySocketBatch(queue: readonly string[], state: LegacySocketState, limit = 512): LegacySocketBatch {
  if (state.prefix.length !== 4) throw new RangeError('socket prefix must be exactly 4 bytes');
  const raw: number[] = [...state.prefix, 0, 0];
  let consumed = 0;
  for (const value of queue) {
    const encoded = Buffer.from(value, 'utf8');
    if (raw.length + encoded.length > limit) break;
    raw.push(...encoded, 0x0a);
    consumed += 1;
  }
  if (raw.length === 6 && raw.every(byte => byte === 0)) return {payload: null, remaining: queue.slice(consumed), state};
  const nextLcg = (Math.imul(state.lcg, 214013) + 2531011) >>> 0;
  const rotation = (((nextLcg & 0xf0000) >>> 16) + state.prefix[0]) & 0xf;
  const encoded = Buffer.from(raw);
  let length = encoded.length - 6;
  length = ((length >>> rotation) | (length << (16 - rotation))) & 0xffff;
  encoded[4] = length & 0xff;
  encoded[5] = length >>> 8;
  let previous = encoded[4];
  for (let index = 6; index < encoded.length; index += 1) {
    encoded[index] ^= previous;
    previous = encoded[index];
  }
  return {payload: encoded, remaining: queue.slice(consumed), state: {prefix: Buffer.from(state.prefix), lcg: nextLcg}};
}

export function encodeLegacySocketHandshake(route: string, userAgent: string, prefix: Uint8Array): Buffer {
  if (prefix.length !== 4) throw new RangeError('socket prefix must be exactly 4 bytes');
  const head = Buffer.from(`CONNECT ${route.split('#', 1)[0]}\n`, 'utf8');
  const mode = Buffer.from(userAgent.length < 2 ? 'xx' : 'rr', 'ascii');
  return Buffer.concat([head, Buffer.from([0x80, 0x5e]), mode, Buffer.from([0x80]), Buffer.from('kawa\n', 'ascii'), userAgent.length > 1 ? Buffer.concat([Buffer.from(userAgent, 'utf8'), Buffer.from([0x0a]), Buffer.from(prefix)]) : Buffer.alloc(0)]);
}

export function decodeLegacySocketBatch(payload: Uint8Array, state: LegacySocketState): DecodedLegacySocketBatch {
  const encoded = Buffer.from(payload);
  if (encoded.length < 6) throw new Error('socket frame is shorter than its header');
  const prefix = encoded.subarray(0, 4);
  const nextLcg = (Math.imul(state.lcg, 214013) + 2531011) >>> 0;
  const rotation = (((nextLcg & 0xf0000) >>> 16) + prefix[0]) & 0xf;
  const rotated = encoded[4] | (encoded[5] << 8);
  const length = ((rotated << rotation) | (rotated >>> (16 - rotation))) & 0xffff;
  const decoded = Buffer.from(encoded);
  let previous = encoded[4];
  for (let index = 6; index < decoded.length; index += 1) {
    decoded[index] = encoded[index] ^ previous;
    previous = encoded[index];
  }
  if (decoded.length < length + 6) throw new Error('socket frame payload is truncated');
  const body = decoded.subarray(6, length + 6).toString('utf8');
  return {prefix: Buffer.from(prefix), lines: body.split('\n').filter(Boolean), state: {prefix: Buffer.from(prefix), lcg: nextLcg}};
}
