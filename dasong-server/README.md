# Dasong local server

Local-only MVP for research around the J2ME title. It binds to `127.0.0.1:8091` by default and uses a local SQLite file. It does not implement or claim the original binary protocol.

```sh
npm install --prefix dasong-server
npm run dasong:dev
curl http://127.0.0.1:8091/healthz
npm run dasong:test
```

The JSON command envelope is `{ "command": "login", "payload": {...} }`; authenticated commands use `Authorization: Bearer <token>`. See `docs/rules-v1.md` for the intentionally original test-world rules.
