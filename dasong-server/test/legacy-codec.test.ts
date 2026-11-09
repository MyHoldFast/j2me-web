import {describe, expect, it} from 'vitest';
import {encodeLegacyBatch, decodeLegacyTextLines} from '../src/protocol/legacy-codec.js';

describe('confirmed legacy request framing', () => {
  it('starts with two zero bytes and appends UTF-8 lines', () => {
    const result = encodeLegacyBatch(['登录', 'map move']);
    expect(result.payload.subarray(0, 2)).toEqual(Buffer.from([0, 0]));
    expect(result.payload.subarray(2).toString('utf8')).toBe('登录\nmap move\n');
    expect(result.remaining).toEqual([]);
  });

  it('leaves the next queue item when the 512-byte batch limit is reached', () => {
    const result = encodeLegacyBatch(['a'.repeat(509), 'next']);
    expect(result.payload.length).toBe(512);
    expect(result.remaining).toEqual(['next']);
  });
});

describe('bounded legacy response text extraction', () => {
  it('returns trimmed LF-delimited UTF-8 fragments', () => {
    expect(decodeLegacyTextLines(Buffer.from('  <r>walk\n<r>fight  \n'))).toEqual(['<r>walk', '<r>fight']);
  });

  it('does not claim binary bytes are valid text', () => {
    expect(decodeLegacyTextLines(Buffer.from([0xff, 0x00, 0x01]))).toEqual([]);
  });
});
