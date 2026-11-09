# Dasong local server

Local-only MVP for research around the J2ME title. It binds to `127.0.0.1:8091` by default and uses a local SQLite file. It does not implement or claim the original binary protocol.

```sh
npm install --prefix dasong-server
npm run dasong:dev
curl http://127.0.0.1:8091/healthz
npm run dasong:test
```

The JSON command envelope is `{ "command": "login", "payload": {...} }`; authenticated commands use `Authorization: Bearer <token>`. See `docs/rules-v1.md` for the intentionally original test-world rules.

`src/protocol/legacy-codec.ts` contains only the statically confirmed legacy
request framing (`0x00 0x00` + UTF-8 lines + `0x0A`, 0x200 batch check). It is
not wired in as an original-protocol claim; response binary markers and
server-side command semantics remain evidence-gated.

For HTTP POST bodies, use `encodeLegacyHttpBatch(queue, {protocolSeed})` after
the runtime seed is observed. The codec applies the confirmed little-endian
checksum and chained XOR transform; it does not guess `OO00`.

`src/protocol/legacy-response.ts` only scans the confirmed `0xFFFF`, `0xFFFE`,
`0xFFFD` markers and double-zero-terminated segments. It deliberately leaves
segment meaning and decoding as `unknown`.

## Legacy replay gateway

The server accepts raw research requests at `POST /legacy/<path>`. It hashes
the body and looks up an optional JSONL replay file configured by
`DASONG_LEGACY_REPLAY`:

```json
{"requestSha256":"<64 lowercase hex>","responseBase64":"...","contentType":"application/octet-stream"}
```

An exact hit returns `200` and `x-legacy-replay: hit`; an unknown request
returns `204` and `x-legacy-replay: miss`. Both responses include
`x-legacy-request-sha256`. This is intentionally fail-closed: no business
response is invented for an unobserved request.

Every legacy request is also parsed with the recovered initial seed. The
response headers expose only `x-legacy-parse`, line count, and safe request
kinds; credentials are never echoed.
