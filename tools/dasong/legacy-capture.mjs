#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';

const MAX_BODY = 8 * 1024 * 1024;

export function createCaptureServer({host = '127.0.0.1', port = 8092, outputDir, recordBody = false, responseBody = Buffer.alloc(0)} = {}) {
  if (!outputDir) throw new Error('outputDir is required');
  fs.mkdirSync(outputDir, {recursive: true});
  const logPath = path.join(outputDir, 'requests.jsonl');
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) {
        res.writeHead(413, {'content-type': 'text/plain'});
        res.end('capture body too large');
        return;
      }
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    const record = {
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.url || '/',
      headers: {'content-type': req.headers['content-type'] || null, 'content-length': req.headers['content-length'] || null, 'x-online-host': req.headers['x-online-host'] || null},
      length: body.length,
      sha256: crypto.createHash('sha256').update(body).digest('hex'),
    };
    if (recordBody) record.bodyBase64 = body.toString('base64');
    fs.appendFileSync(logPath, JSON.stringify(record) + '\n');
    res.writeHead(204, {'content-length': '0', 'x-capture-recorded': '1'});
    res.end(responseBody.length ? responseBody : undefined);
  });
  server.captureAddress = {host, port};
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 1) {
    if (process.argv[i].startsWith('--')) args.set(process.argv[i], process.argv[i + 1] || true);
  }
  const server = createCaptureServer({
    host: String(args.get('--host') || '127.0.0.1'),
    port: Number(args.get('--port') || 8092),
    outputDir: String(args.get('--out') || 'analysis/dasong/captures'),
    recordBody: args.has('--record-body'),
  });
  server.listen(server.captureAddress.port, server.captureAddress.host, () => {
    const address = server.address();
    console.log(JSON.stringify({listening: true, host: address.address, port: address.port, outputDir: String(args.get('--out') || 'analysis/dasong/captures')}));
  });
  process.on('SIGINT', () => server.close(() => process.exit(0)));
}
