const LEGACY_BATCH_LIMIT = 0x200;

export type LegacyBatch = {
  payload: Buffer;
  remaining: string[];
};

export type LegacyHttpCodecOptions = {
  protocolSeed: number;
};

export const INITIAL_LEGACY_HTTP_PROTOCOL_SEED = 1;

/**
 * Confirmed from O0OOOO.O0000O0()[B.
 * The method emits two zero bytes, then consumes UTF-8 queue entries with LF
 * separators while the current batch remains at or below 0x200 bytes.
 */
export function encodeLegacyBatch(queue: readonly string[], limit = LEGACY_BATCH_LIMIT): LegacyBatch {
  if (!Number.isInteger(limit) || limit < 2) throw new RangeError('legacy batch limit must be at least 2');
  const output: number[] = [0, 0];
  let consumed = 0;
  for (const value of queue) {
    const encoded = Buffer.from(value, 'utf8');
    if (output.length + encoded.length > limit) break;
    for (const byte of encoded) output.push(byte);
    output.push(0x0a);
    consumed += 1;
  }
  return {payload: Buffer.from(output), remaining: queue.slice(consumed)};
}

/**
 * Exact HTTP body transform recovered from CFR's O0OOOO.O0000O0()[B.
 * `protocolSeed` is the runtime value of OO00 + (int) O0O00O; static analysis
 * proves the transform but cannot assign the server/session seed.
 */
export function encodeLegacyHttpBatch(queue: readonly string[], options: LegacyHttpCodecOptions = {protocolSeed: INITIAL_LEGACY_HTTP_PROTOCOL_SEED}, limit = LEGACY_BATCH_LIMIT): LegacyBatch {
  const raw = encodeLegacyBatch(queue, limit).payload;
  const result = Buffer.from(raw);
  const checksum = ((result.length - 2) ^ options.protocolSeed) >>> 0;
  result[0] = checksum & 0xff;
  result[1] = (checksum >>> 8) & 0xff;
  let previous = result[0];
  for (let index = 2; index < result.length; index += 1) {
    result[index] ^= previous;
    previous = result[index];
  }
  const consumed = queue.length - encodeLegacyBatch(queue, limit).remaining.length;
  return {payload: result, remaining: queue.slice(consumed)};
}

export function decodeLegacyHttpBatch(payload: Uint8Array, options: LegacyHttpCodecOptions = {protocolSeed: INITIAL_LEGACY_HTTP_PROTOCOL_SEED}): string[] {
  const decoded = Buffer.from(payload);
  if (decoded.length < 2) throw new Error('legacy HTTP body is shorter than header');
  let previous = decoded[0];
  for (let index = 2; index < decoded.length; index += 1) {
    const encoded = decoded[index];
    decoded[index] = encoded ^ previous;
    previous = encoded;
  }
  const declared = decoded[0] | (decoded[1] << 8);
  const expected = ((decoded.length - 2) ^ options.protocolSeed) & 0xffff;
  if (declared !== expected) throw new Error(`legacy HTTP checksum mismatch: declared=${declared} expected=${expected}`);
  return decoded.subarray(2).toString('utf8').split('\n').filter(Boolean);
}

/**
 * Conservative subset of O0OOOO.OOOOO([B)V.
 * It only returns fragments when the whole buffer is valid UTF-8 and contains
 * LF-delimited text. Binary framing, compression, and special byte markers
 * remain intentionally unimplemented until a response sample confirms them.
 */
export function decodeLegacyTextLines(payload: Uint8Array): string[] {
  const text = Buffer.from(payload).toString('utf8');
  if (text.includes('\ufffd')) return [];
  return text.split('\n').map(line => line.trim()).filter(Boolean);
}
