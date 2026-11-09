import {describe, expect, it} from 'vitest';
import {encodeLegacyBatch, encodeLegacyHttpBatch, decodeLegacyHttpBatch, decodeLegacyTextLines} from '../src/protocol/legacy-codec.js';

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

describe('confirmed legacy HTTP body transform', () => {
  it('writes the little-endian checksum and chained XOR bytes', () => {
    const encoded = encodeLegacyHttpBatch(['<getua>0'], {protocolSeed: 0x1234});
    expect(encoded.payload.toString('hex')).toBe('3d120166037702635d6d67');
    expect(decodeLegacyHttpBatch(encoded.payload, {protocolSeed: 0x1234})).toEqual(['<getua>0']);
  });

  it('rejects a body with the wrong runtime seed', () => {
    const encoded = encodeLegacyHttpBatch(['sendData1'], {protocolSeed: 7});
    expect(() => decodeLegacyHttpBatch(encoded.payload, {protocolSeed: 8})).toThrow(/checksum mismatch/);
  });

  it('uses the statically recovered initial seed when options are omitted', () => {
    const encoded = encodeLegacyHttpBatch(['<getua>0']);
    expect(decodeLegacyHttpBatch(encoded.payload)).toEqual(['<getua>0']);
  });
});
