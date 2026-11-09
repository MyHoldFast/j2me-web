#!/usr/bin/env python3
"""Catalog non-class resources without extracting or rewriting the JAR."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path


TEXT_EXTENSIONS = {".dat", ".tij", ".spt"}


def printable_score(text: str) -> float:
    if not text:
        return 0.0
    good = sum(1 for char in text if char.isprintable() or char in "\r\n\t")
    return good / len(text)


def decode_candidate(raw: bytes, encoding: str):
    text = raw.decode(encoding, errors="replace")
    replacements = text.count("\ufffd")
    return {
        "encoding": encoding,
        "score": round(printable_score(text) - replacements / max(1, len(text)), 4),
        "replacements": replacements,
        "preview": text[:160],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("jar", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    raw_jar = args.jar.read_bytes()
    resources = []
    counts = Counter()
    encoding_scores = defaultdict(list)
    with zipfile.ZipFile(args.jar) as archive:
        for info in archive.infolist():
            if info.is_dir() or info.filename.startswith("META-INF/") or info.filename.endswith(".class"):
                continue
            raw = archive.read(info.filename)
            ext = Path(info.filename).suffix.lower() or "<none>"
            counts[ext] += 1
            item = {
                "path": info.filename,
                "extension": ext,
                "size": len(raw),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "headHex": raw[:32].hex(),
            }
            if ext in TEXT_EXTENSIONS:
                candidates = [decode_candidate(raw, encoding) for encoding in ("utf-8", "gb18030", "latin-1")]
                item["encodingCandidates"] = candidates
                for candidate in candidates:
                    encoding_scores[candidate["encoding"]].append(candidate["score"])
                item["strings"] = [line[:160] for line in re.findall(r"[^\x00-\x08\x0b\x0c\x0e-\x1f]{3,}", raw.decode("gb18030", errors="replace"))[:20]]
            resources.append(item)
    candidates = []
    for encoding, scores in encoding_scores.items():
        candidates.append({"encoding": encoding, "averageScore": round(sum(scores) / len(scores), 4), "files": len(scores)})
    candidates.sort(key=lambda item: item["averageScore"], reverse=True)
    result = {
        "tool": "tools/dasong/resource-catalog.py",
        "jar": args.jar.name,
        "jarSha256": hashlib.sha256(raw_jar).hexdigest(),
        "counts": dict(sorted(counts.items())),
        "encodingCandidates": [item["encoding"] for item in candidates],
        "encodingScores": candidates,
        "resources": sorted(resources, key=lambda item: item["path"]),
        "evidencePolicy": "format and decoding candidates only; binary fields remain unclassified until repeated evidence",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"resources": len(resources), "counts": dict(counts), "output": str(args.output)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
