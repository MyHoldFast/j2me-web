export type LegacyResponsePart =
  | {kind: 'marker'; value: 0xffff | 0xfffe | 0xfffd; offset: number}
  | {kind: 'segment'; encoding: 'unknown'; bytes: Buffer; offset: number};

const CONTROL_MARKERS = new Set([0xffff, 0xfffe, 0xfffd]);

/**
 * Evidence-level response scanner. OOOOOO checks three 16-bit control values;
 * O00O0OO/O0OO00O scan ordinary parts to a zero byte and advance by two bytes.
 * This function intentionally does not assign business meaning or decode the
 * binary part as text/image.
 */
export function scanLegacyResponse(payload: Uint8Array): LegacyResponsePart[] {
  const bytes = Buffer.from(payload);
  const parts: LegacyResponsePart[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 1 < bytes.length) {
      const marker = bytes.readUInt16BE(offset);
      if (CONTROL_MARKERS.has(marker)) {
        parts.push({kind: 'marker', value: marker as 0xffff | 0xfffe | 0xfffd, offset});
        offset += 2;
        continue;
      }
    }
    const terminator = bytes.indexOf(0, offset);
    if (terminator < 0) {
      parts.push({kind: 'segment', encoding: 'unknown', bytes: bytes.subarray(offset), offset});
      break;
    }
    parts.push({kind: 'segment', encoding: 'unknown', bytes: bytes.subarray(offset, terminator), offset});
    offset = Math.min(bytes.length, terminator + 2);
  }
  return parts;
}
