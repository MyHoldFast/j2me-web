#!/usr/bin/env python3
"""Extract and decrypt resources using O00O000.OO000OO(byte[], byte)."""

from __future__ import annotations

import argparse
import hashlib
import json
import zipfile
from pathlib import Path


def decrypt(data: bytes) -> bytes:
    out = bytearray(data)
    key = len(out) & 0xFF
    for index in range(len(out) - 1, 0, -1):
        out[index] ^= out[index - 1]
    if out:
        out[0] ^= key
    return bytes(out)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("jar", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--paths", help="comma-separated encrypted archive paths; default is d/, t/, and csys/ resources")
    args = parser.parse_args()
    with zipfile.ZipFile(args.jar) as archive:
        paths = [item for item in archive.namelist() if not item.endswith("/") and (item.startswith(("d/", "t/", "csys/")) and item.endswith((".dat", ".tij")))] if not args.paths else [item for item in args.paths.split(",") if item]
        records = []
        for name in paths:
            raw = archive.read(name)
            decoded = decrypt(raw)
            destination = args.output / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(decoded)
            records.append({"path": name, "inputSha256": hashlib.sha256(raw).hexdigest(), "outputSha256": hashlib.sha256(decoded).hexdigest(), "size": len(decoded)})
    manifest = {"jar": args.jar.name, "algorithm": "reverse previous-byte XOR; first byte XOR length&0xff", "count": len(records), "resources": records}
    (args.output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"count": len(records), "output": str(args.output)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
