const LEGACY_BATCH_LIMIT = 0x200;

export type LegacyBatch = {
  payload: Buffer;
  remaining: string[];
};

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
