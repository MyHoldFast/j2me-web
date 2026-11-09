#!/usr/bin/env python3
"""Small evidence-oriented bytecode listing for selected JAR classes."""

from __future__ import annotations

import argparse
import importlib.util
import zipfile
from pathlib import Path


HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("class_index", HERE / "class-index.py")
CLASS_INDEX = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(CLASS_INDEX)


CP_OPS = {
    0x13: 2, 0x14: 2, 0xb2: 2, 0xb3: 2, 0xb4: 2, 0xb5: 2,
    0xb6: 2, 0xb7: 2, 0xb8: 2, 0xbb: 2, 0xbd: 2, 0xc0: 2, 0xc1: 2,
}


def operand_length(opcode: int) -> int:
    if opcode == 0x12:
        return 2
    if opcode in CP_OPS:
        return 3
    if opcode in (0xb9, 0xba):
        return 5
    if opcode == 0xc5:
        return 4
    if opcode in (0x10, 0x15, 0x16, 0x17, 0x18, 0x19, 0x36, 0x37, 0x38, 0x39, 0x3a, 0xa9, 0xbc):
        return 2
    if opcode in (0x11, 0x84):
        return 3
    if 0x99 <= opcode <= 0xa8 or opcode in (0xc6, 0xc7):
        return 3
    if opcode in (0xc8, 0xc9):
        return 5
    return 1


def cp_text(pool, index: int) -> str:
    value = pool[index] if 0 < index < len(pool) else None
    if not value:
        return f"cp#{index}"
    if value[0] == 8:
        return repr(CLASS_INDEX.utf8(pool, value[1]))
    if value[0] == 1:
        return repr(value[1])
    if value[0] in (9, 10, 11):
        return CLASS_INDEX.member_ref(pool, index)
    if value[0] == 7:
        return CLASS_INDEX.class_name(pool, index)
    return str(value)


def listing(code: bytes, pool):
    pc = 0
    lines = []
    while pc < len(code):
        opcode = code[pc]
        length = operand_length(opcode)
        text = f"{pc:04x}: op_{opcode:02x}"
        if opcode == 0x12 and pc + 1 < len(code):
            text += f" #{code[pc + 1]} {cp_text(pool, code[pc + 1])}"
        elif opcode in CP_OPS or opcode in (0xb9, 0xba, 0xbb, 0xbd, 0xc0, 0xc1, 0xc5):
            if pc + 2 < len(code):
                index = int.from_bytes(code[pc + 1 : pc + 3], "big")
                text += f" #{index} {cp_text(pool, index)}"
        elif length > 1:
            text += f" {code[pc + 1 : pc + length].hex()}"
        lines.append(text)
        if opcode == 0xaa:
            aligned = (pc + 4) & ~3
            if aligned + 12 > len(code):
                break
            low = int.from_bytes(code[aligned + 4 : aligned + 8], "big", signed=True)
            high = int.from_bytes(code[aligned + 8 : aligned + 12], "big", signed=True)
            length = aligned + 12 + max(0, high - low + 1) * 4 - pc
        elif opcode == 0xab:
            aligned = (pc + 4) & ~3
            if aligned + 8 > len(code):
                break
            count = int.from_bytes(code[aligned + 4 : aligned + 8], "big", signed=True)
            length = aligned + 8 + max(0, count) * 8 - pc
        pc += max(length, 1)
    return lines


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("jar", type=Path)
    parser.add_argument("class_name")
    parser.add_argument("--method")
    args = parser.parse_args()
    class_name = args.class_name if args.class_name.endswith(".class") else args.class_name + ".class"
    with zipfile.ZipFile(args.jar) as archive:
        parsed = CLASS_INDEX.parse_class(archive.read(class_name), include_code=True)
    for method in parsed["methods"]:
        if args.method and method["name"] != args.method:
            continue
        print(f"\n.method {method['name']} {method['descriptor']} code={method.get('codeLength', 0)}")
        if method.get("codeHex"):
            for line in listing(bytes.fromhex(method["codeHex"]), parsed["_pool"]):
                print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
