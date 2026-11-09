import {describe, expect, it} from 'vitest';
import {scanLegacyResponse, scanLegacyResponseFrames, type LegacyResponsePart} from '../src/protocol/legacy-response.js';

describe('confirmed legacy response markers', () => {
  it('recognizes control markers and double-zero terminated segments', () => {
    const parts = scanLegacyResponse(Buffer.from([
      0xff, 0xff,
      0x72, 0x3e, 0x77, 0x61, 0x6c, 0x6b, 0x00, 0x00,
      0xff, 0xfe,
      0x01, 0x02, 0x00, 0x00,
    ]));
    expect(parts).toEqual<LegacyResponsePart[]>([
      {kind: 'marker', value: 0xffff, offset: 0},
      {kind: 'segment', encoding: 'unknown', bytes: Buffer.from('r>walk'), offset: 2},
      {kind: 'marker', value: 0xfffe, offset: 10},
      {kind: 'segment', encoding: 'unknown', bytes: Buffer.from([1, 2]), offset: 12},
    ]);
  });
});

describe('CFR-confirmed response frame structure', () => {
  it('scans a typed frame and a 127 text frame', () => {
    const frames = scanLegacyResponseFrames(Buffer.from([
      0, 3, 10, 1, 2,
      0, 0, 127, 0x3c, 0x72, 0x3e, 0x77, 0x61, 0x6c, 0x6b, 0x0a,
    ]));
    expect(frames[0]).toMatchObject({kind: 'typed-frame', type: 10});
    expect(frames[1]).toMatchObject({kind: 'text-line', text: '<r>walk'});
  });
});
