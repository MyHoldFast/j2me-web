import {describe, expect, it} from 'vitest';
import {decodeLegacySocketBatch, encodeLegacySocketBatch, encodeLegacySocketHandshake} from '../src/protocol/legacy-socket-codec.js';

describe('confirmed legacy socket framing', () => {
  it('builds the CONNECT handshake and rr mode for a user-agent', () => {
    expect(encodeLegacySocketHandshake('line#ignored', 'alice', Buffer.from([1, 2, 3, 4])).toString('hex')).toBe('434f4e4e454354206c696e650a805e7272806b6177610a616c6963650a01020304');
  });

  it('applies the LCG-derived rotated length and chained XOR', () => {
    const result = encodeLegacySocketBatch(['<getua>0'], {prefix: Buffer.from([1, 2, 3, 4]), lcg: 0});
    expect(result.payload?.toString('hex')).toBe('0102030400123c5b3e4a3f5e60505a');
    expect(result.remaining).toEqual([]);
    expect(decodeLegacySocketBatch(result.payload!, {prefix: Buffer.from([1, 2, 3, 4]), lcg: 0}).lines).toEqual(['<getua>0']);
  });
});
