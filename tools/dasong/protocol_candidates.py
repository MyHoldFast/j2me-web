#!/usr/bin/env python3
"""Project class-index evidence into request/response state-machine candidates."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


REQUEST_MARKERS = (
    "<login", "<logon", "<create>", "<getua", "<r>", "map move", "attack ",
    "wp/login", "wp/register", "wp/home", "CLIENTUA", "prompt=", "userwt",
)
RESPONSE_MARKERS = ("O0OOOO.OOOOO([B)V", "O0OOOO.OOOOOO([BI)I", "getResponseCode", "openDataInputStream")


def literals(method):
    return sorted({call[4:] for call in method.get("calls", []) if call.startswith("LDC:")})


def evidence_item(class_name, method, reason):
    values = literals(method)
    return {
        "class": class_name,
        "method": method["name"],
        "descriptor": method["descriptor"],
        "literals": values,
        "calls": method.get("calls", []),
        "reason": reason,
        "confidence": "candidate",
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("index", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    index = json.loads(args.index.read_text())
    requests = []
    responses = []
    queue_writers = []
    for item in index["classDetails"]:
        class_name = item["class"]
        for method in item["methods"]:
            values = literals(method)
            joined = "\n".join(values)
            calls = method.get("calls", [])
            if any(marker.lower() in joined.lower() for marker in REQUEST_MARKERS):
                requests.append(evidence_item(class_name, method, "request marker literal"))
            if "java/util/Vector.addElement(Ljava/lang/Object;)V" in calls and "O00O000.O00OOO0Ljava/util/Vector;" in calls:
                queue_writers.append(evidence_item(class_name, method, "writes shared outbound Vector candidate"))
            if any(marker in calls for marker in RESPONSE_MARKERS) or class_name == "O0OOOO.class" and method["name"] in ("OOOOO", "OOOOOO"):
                responses.append(evidence_item(class_name, method, "network/response consumer reference"))
    result = {
        "tool": "tools/dasong/protocol-candidates.py",
        "sourceJarSha256": index["jarSha256"],
        "requestCandidates": requests,
        "outboundQueueWriters": queue_writers,
        "responseConsumers": responses,
        "policy": "candidate state-machine edges only; no field semantics inferred",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"requests": len(requests), "queueWriters": len(queue_writers), "responses": len(responses)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
