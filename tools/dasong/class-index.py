#!/usr/bin/env python3
"""Read-only Java class-file indexer for the Dasong JAR.

It deliberately does not require a JVM or a decompiler.  The output is an
evidence index: constant-pool references, method signatures, and network
related strings/call targets.  It never writes to the input archive.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
import zipfile
from pathlib import Path


NETWORK_WORDS = (
    "Connector",
    "Connection",
    "HttpConnection",
    "StreamConnection",
    "SocketConnection",
    "javax/microedition/io",
    "javax/wireless/messaging",
    "http://",
    "https://",
    "datagram",
)


class Reader:
    def __init__(self, data: bytes):
        self.data = data
        self.pos = 0

    def take(self, size: int) -> bytes:
        out = self.data[self.pos : self.pos + size]
        if len(out) != size:
            raise ValueError("truncated class file")
        self.pos += size
        return out

    def u1(self) -> int:
        return self.take(1)[0]

    def u2(self) -> int:
        return struct.unpack(">H", self.take(2))[0]

    def u4(self) -> int:
        return struct.unpack(">I", self.take(4))[0]

    def skip_attributes(self) -> None:
        for _ in range(self.u2()):
            self.u2()
            self.take(self.u4())


def parse_constant_pool(reader: Reader):
    pool = [None]
    index = 1
    count = reader.u2()
    while index < count:
        tag = reader.u1()
        if tag == 1:
            pool.append((tag, reader.take(reader.u2()).decode("utf-8", "replace")))
        elif tag in (3, 4):
            pool.append((tag, reader.u4()))
        elif tag in (5, 6):
            pool.append((tag, reader.take(8)))
            pool.append(None)
            index += 1
        elif tag in (7, 8, 16, 19, 20):
            pool.append((tag, reader.u2()))
        elif tag in (9, 10, 11, 12, 17, 18):
            pool.append((tag, reader.u2(), reader.u2()))
        elif tag == 15:
            pool.append((tag, reader.u1(), reader.u2()))
        else:
            raise ValueError(f"unsupported constant-pool tag {tag}")
        index += 1
    return pool


def utf8(pool, index: int) -> str:
    value = pool[index] if 0 < index < len(pool) else None
    return value[1] if value and value[0] == 1 else f"<cp:{index}>"


def class_name(pool, index: int) -> str:
    value = pool[index] if 0 < index < len(pool) else None
    return utf8(pool, value[1]) if value and value[0] == 7 else f"<cp:{index}>"


def member_ref(pool, index: int) -> str:
    value = pool[index] if 0 < index < len(pool) else None
    if not value or value[0] not in (9, 10, 11):
        return f"<cp:{index}>"
    owner = class_name(pool, value[1])
    name_type = pool[value[2]]
    if name_type and name_type[0] == 12:
        return f"{owner}.{utf8(pool, name_type[1])}{utf8(pool, name_type[2])}"
    return f"{owner}.<unknown>"


def constant_ref(pool, index: int) -> str:
    value = pool[index] if 0 < index < len(pool) else None
    if not value:
        return f"<cp:{index}>"
    if value[0] == 8:
        return utf8(pool, value[1])
    if value[0] == 1:
        return value[1]
    if value[0] == 3:
        return str(value[1])
    if value[0] == 4:
        return f"float:{value[1]}"
    if value[0] in (5, 6):
        return f"numeric:{value[1].hex()}"
    return f"<cp:{index}>"


def bytecode_references(code: bytes, pool):
    """Return constant-pool member references used by a method's bytecode."""
    refs = []
    pc = 0
    while pc < len(code):
        opcode = code[pc]
        if opcode == 0x12 and pc + 1 < len(code):
            refs.append(f"LDC:{constant_ref(pool, code[pc + 1])}")
            pc += 2
            continue
        if opcode in (0x13, 0x14) and pc + 2 < len(code):
            refs.append(f"LDC:{constant_ref(pool, struct.unpack('>H', code[pc + 1:pc + 3])[0])}")
            pc += 3
            continue
        if opcode in (0x13, 0x14, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xbb, 0xbd, 0xc0, 0xc1):
            if pc + 2 < len(code):
                index = struct.unpack(">H", code[pc + 1 : pc + 3])[0]
                if opcode in (0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8):
                    refs.append(member_ref(pool, index))
            pc += 3
            continue
        if opcode in (0xb9, 0xba):
            if pc + 2 < len(code):
                refs.append(member_ref(pool, struct.unpack(">H", code[pc + 1 : pc + 3])[0]))
            pc += 5
            continue
        if opcode == 0xc5:
            pc += 4
            continue
        if opcode == 0xaa:
            base = pc
            aligned = (pc + 4) & ~3
            if aligned + 12 > len(code):
                break
            low = struct.unpack(">i", code[aligned + 4 : aligned + 8])[0]
            high = struct.unpack(">i", code[aligned + 8 : aligned + 12])[0]
            pc = aligned + 12 + max(0, high - low + 1) * 4
            if pc <= base:
                break
            continue
        if opcode == 0xab:
            base = pc
            aligned = (pc + 4) & ~3
            if aligned + 8 > len(code):
                break
            count = struct.unpack(">i", code[aligned + 4 : aligned + 8])[0]
            pc = aligned + 8 + max(0, count) * 8
            if pc <= base:
                break
            continue
        lengths = {
            0x10: 2, 0x11: 3, 0x15: 2, 0x16: 2, 0x17: 2, 0x18: 2, 0x19: 2,
            0x36: 2, 0x37: 2, 0x38: 2, 0x39: 2, 0x3a: 2, 0x84: 3,
            0x99: 3, 0x9a: 3, 0x9b: 3, 0x9c: 3, 0x9d: 3, 0x9e: 3,
            0x9f: 3, 0xa0: 3, 0xa1: 3, 0xa2: 3, 0xa3: 3, 0xa4: 3,
            0xa5: 3, 0xa6: 3, 0xa7: 3, 0xa8: 3, 0xa9: 2,
            0xbc: 2, 0xc6: 3, 0xc7: 3, 0xc8: 5, 0xc9: 5, 0xc4: 4,
        }
        pc += lengths.get(opcode, 1)
    return sorted(set(refs))


def parse_methods(reader: Reader, pool, include_code=False):
    methods = []
    for _ in range(reader.u2()):
        access, name_index, descriptor_index = reader.u2(), reader.u2(), reader.u2()
        method = {
            "name": utf8(pool, name_index),
            "descriptor": utf8(pool, descriptor_index),
            "access": access,
        }
        # Consume attributes. Code metadata is intentionally summarized only.
        for _ in range(reader.u2()):
            attr_name = utf8(pool, reader.u2())
            size = reader.u4()
            payload = reader.take(size)
            if attr_name == "Code" and len(payload) >= 8:
                code_length = struct.unpack(">I", payload[4:8])[0]
                method["codeLength"] = code_length
                code = payload[8 : 8 + code_length]
                if include_code:
                    method["codeHex"] = code.hex()
                method["calls"] = bytecode_references(code, pool)
                method["networkReferences"] = [
                    ref for ref in method["calls"]
                    if any(word.lower() in ref.lower() for word in NETWORK_WORDS)
                ]
        methods.append(method)
    return methods


def parse_class(data: bytes, include_code=False):
    reader = Reader(data)
    if reader.u4() != 0xCAFEBABE:
        raise ValueError("not a Java class file")
    minor, major = reader.u2(), reader.u2()
    pool = parse_constant_pool(reader)
    access, this_class, super_class = reader.u2(), reader.u2(), reader.u2()
    interfaces = [class_name(pool, reader.u2()) for _ in range(reader.u2())]
    fields = []
    for _ in range(reader.u2()):
        field_access, name_index, descriptor_index = reader.u2(), reader.u2(), reader.u2()
        fields.append({"name": utf8(pool, name_index), "descriptor": utf8(pool, descriptor_index), "access": field_access})
        reader.skip_attributes()
    methods = parse_methods(reader, pool, include_code=include_code)
    reader.skip_attributes()
    strings = sorted({value[1] for value in pool if value and value[0] == 1})
    refs = sorted({member_ref(pool, index) for index, value in enumerate(pool) if value and value[0] in (9, 10, 11)})
    result = {
        "class": class_name(pool, this_class).replace("/", ".") + ".class",
        "super": class_name(pool, super_class).replace("/", ".") if super_class else None,
        "interfaces": [item.replace("/", ".") for item in interfaces],
        "fields": fields,
        "major": major,
        "minor": minor,
        "methods": methods,
        "strings": strings,
        "references": refs,
    }
    if include_code:
        result["_pool"] = pool
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("jar", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    raw_jar = args.jar.read_bytes()
    classes = []
    errors = []
    with zipfile.ZipFile(args.jar) as archive:
        for name in archive.namelist():
            if not name.endswith(".class"):
                continue
            try:
                classes.append(parse_class(archive.read(name)))
            except (ValueError, struct.error) as error:
                errors.append({"class": name, "error": str(error)})
    classes.sort(key=lambda item: item["class"])
    network = []
    for item in classes:
        evidence = sorted(
            value
            for value in item["strings"] + item["references"]
            if any(word.lower() in value.lower() for word in NETWORK_WORDS)
        )
        if evidence:
            network.append({"class": item["class"], "methods": item["methods"], "references": evidence})
    result = {
        "tool": "tools/dasong/class-index.py",
        "jar": args.jar.name,
        "jarSha256": hashlib.sha256(raw_jar).hexdigest(),
        "classCount": len(classes),
        "classes": [item["class"] for item in classes],
        "classDetails": classes,
        "networkCallSites": network,
        "parseErrors": errors,
        "evidencePolicy": "constant-pool and method-table evidence only; no inferred protocol fields",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"classCount": len(classes), "networkClasses": len(network), "output": str(args.output)}, ensure_ascii=False))
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
