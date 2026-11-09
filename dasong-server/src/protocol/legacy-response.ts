export type LegacyResponsePart =
  | {kind: 'marker'; value: 0xffff | 0xfffe | 0xfffd; offset: number}
  | {kind: 'segment'; encoding: 'unknown'; bytes: Buffer; offset: number};

export type LegacyResponseFrame =
  | {kind: 'typed-frame'; type: number; bytes: Buffer; offset: number}
  | {kind: 'text-line'; text: string; bytes: Buffer; offset: number}
  | {kind: 'image-frame'; name: string; bytes: Buffer; offset: number}
  | {kind: 'control-frame'; records: Array<{type: number; bytes?: Buffer; name?: string}>; offset: number};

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

/** Exact structural projection of O0OOOO.OOOOO([B)V and its 127/126/125 branches. */
export function scanLegacyResponseFrames(payload: Uint8Array): LegacyResponseFrame[] {
  const bytes = Buffer.from(payload);
  const frames: LegacyResponseFrame[] = [];
  let offset = 0;
  while (offset < bytes.length - 2) {
    const first = bytes[offset];
    if (first >= 0 && first <= 8 && offset + 2 < bytes.length) {
      const subtype = bytes[offset + 2];
      if (subtype === 127 || subtype === 126 || subtype === 125) {
        const start = offset + 3;
        if (subtype === 127) {
          const end = bytes.indexOf(0x0a, start);
          if (end < 0) break;
          const chunk = bytes.subarray(start, end);
          frames.push({kind: 'text-line', text: decodeUtf8(chunk).trim(), bytes: chunk, offset});
          offset = end + 1;
          continue;
        }
        if (subtype === 126) {
          const end = findZero(bytes, start);
          if (end < 0 || end + 3 >= bytes.length) break;
          const nameBytes = bytes.subarray(start, end);
          const length = bytes[end + 1] | (bytes[end + 2] << 8);
          const imageStart = end + 3;
          const imageEnd = imageStart + length;
          if (imageEnd > bytes.length) break;
          frames.push({kind: 'image-frame', name: decodeUtf8(nameBytes), bytes: bytes.subarray(imageStart, imageEnd), offset});
          offset = imageEnd;
          continue;
        }
        const count = bytes[start];
        let cursor = start + 1;
        const records: Array<{type: number; bytes?: Buffer; name?: string}> = [];
        for (let index = 0; index < count; index += 1) {
          if (cursor + 3 >= bytes.length) return frames;
          const length = bytes[cursor] | (bytes[cursor + 1] << 8);
          const type = bytes[cursor + 2] | (bytes[cursor + 3] << 8);
          if (type === 0xffff) {
            const nameEnd = findZero(bytes, cursor + 4);
            if (nameEnd < 0) return frames;
            records.push({type, name: decodeUtf8(bytes.subarray(cursor + 4, nameEnd))});
            cursor = cursor + length + 5 + (nameEnd - (cursor + 4));
          } else if (type === 0xfffe || type === 0xfffd) {
            if (cursor + 5 >= bytes.length) return frames;
            const target = bytes[cursor + 4] | (bytes[cursor + 5] << 8);
            const dataStart = cursor + 6;
            const dataEnd = dataStart + length;
            if (dataEnd > bytes.length) return frames;
            records.push({type, bytes: bytes.subarray(dataStart, dataEnd), name: String(target)});
            cursor = dataEnd;
          } else {
            records.push({type});
            cursor += length + 4;
          }
        }
        frames.push({kind: 'control-frame', records, offset});
        offset = cursor;
        continue;
      }
      const length = first * 256 + bytes[offset + 1] + 2;
      if (offset + length > bytes.length) break;
      frames.push({kind: 'typed-frame', type: subtype, bytes: bytes.subarray(offset, offset + length), offset});
      offset += length;
      continue;
    }
    const end = bytes.indexOf(0x0a, offset);
    if (end < 0) break;
    const chunk = bytes.subarray(offset, end);
    if (chunk.length && ((chunk[0] >= 0xc0 && chunk[0] <= 0xef) || chunk[0] > 8)) {
      frames.push({kind: 'text-line', text: decodeUtf8(chunk).trim(), bytes: chunk, offset});
    }
    offset = end + 1;
  }
  return frames;
}

function findZero(bytes: Buffer, start: number) {
  return bytes.indexOf(0, start);
}

function decodeUtf8(bytes: Uint8Array) {
  return Buffer.from(bytes).toString('utf8').replaceAll(/[^\u000a-\uffff]/g, '');
}
