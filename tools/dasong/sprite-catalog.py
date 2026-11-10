#!/usr/bin/env python3
"""Catalog CFR-recovered c/*.spt and c/*.img sprite formats."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def u8(data, pos): return data[pos] if pos < len(data) else 0
def u16(data, pos): return u8(data, pos) | (u8(data, pos + 1) << 8)


def parse_spt(path: Path):
    data = path.read_bytes()
    count = u8(data, 1)
    pos = 2 + count * 2
    action_count = u8(data, pos); pos += 1
    actions = []
    for _ in range(action_count):
        length = u8(data, pos); pos += 1
        payload = data[pos:pos + length * 5]; pos += length * 5
        actions.append({'records': length, 'bytes': len(payload)})
    sequence_count = u8(data, pos); pos += 1
    sequences = []
    for _ in range(sequence_count):
        length = u8(data, pos); pos += 1
        payload = data[pos:pos + length]; pos += length
        sequences.append({'frames': length, 'bytes': len(payload)})
    return {'path': str(path), 'type': 'spt', 'fileBytes': len(data), 'frameRefs': count, 'actions': actions, 'sequences': sequences, 'parsedBytes': pos}


def parse_img(path: Path):
    data = path.read_bytes()
    frame_count = u8(data, 2)
    pos = 3 + frame_count * 4
    chunk_count = u8(data, pos); pos += 1
    chunk_length = u16(data, pos) if chunk_count else 0
    pos += 2 if chunk_count else 0
    pos += chunk_count * chunk_length
    return {'path': str(path), 'type': 'img', 'fileBytes': len(data), 'frames': frame_count, 'metadataBytes': frame_count * 4, 'chunks': chunk_count, 'chunkLength': chunk_length, 'imageOffset': pos, 'imageBytes': max(0, len(data) - pos)}


def main():
    parser = argparse.ArgumentParser(); parser.add_argument('resources', type=Path); parser.add_argument('--output', type=Path, required=True); args = parser.parse_args()
    records = []
    for path in sorted((args.resources / 'c').glob('*')):
        if path.suffix == '.spt': records.append(parse_spt(path))
        elif path.suffix == '.img': records.append(parse_img(path))
    result = {'tool': 'tools/dasong/sprite-catalog.py', 'records': records, 'evidencePolicy': 'format fields from CFR OO0OO/OOOO00; image semantics remain asset-level'}
    args.output.parent.mkdir(parents=True, exist_ok=True); args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n'); print(json.dumps({'records': len(records), 'output': str(args.output)}))


if __name__ == '__main__': main()
