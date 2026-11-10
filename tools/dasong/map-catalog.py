#!/usr/bin/env python3
"""Summarize decrypted d/<id>.dat + d/<id>.tij map evidence."""

from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path


def catalog(root: Path):
    maps = []
    for tile_index in sorted(root.glob("d/*.tij")):
        try:
            map_id = int(tile_index.stem)
        except ValueError:
            continue
        tij_raw = tile_index.read_bytes()
        image = root / "d" / f"{map_id}.dat"
        image_raw = image.read_bytes() if image.exists() else b""
        # O0OO0O.O0OO(byte[]) receives .tij data; width/height are bytes 18/19
        # and the 4-byte cell grid starts at offset 20.
        width = tij_raw[18] if len(tij_raw) > 19 else 0
        height = tij_raw[19] if len(tij_raw) > 19 else 0
        grid_bytes = max(0, len(tij_raw) - 20)
        cells = min(grid_bytes // 4, width * height)
        maps.append({
            "id": map_id,
            "imageBytes": len(image_raw),
            "tijBytes": len(tij_raw),
            "width": width,
            "height": height,
            "cellBytes": 4,
            "gridOffset": 20,
            "gridCellsAvailable": cells,
            "blockedCellCount": sum(1 for cell in range(cells) if tij_raw[20 + cell * 4 + 3] & 0x80),
            "tijHeaderHex": tij_raw[:20].hex(),
        })
    return maps


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("resources", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = {"tool": "tools/dasong/map-catalog.py", "maps": catalog(args.resources), "evidencePolicy": "map dimensions/grid fields from CFR-recovered loader; gameplay semantics remain unknown"}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"maps": len(result["maps"]), "output": str(args.output)}))


if __name__ == "__main__":
    main()
