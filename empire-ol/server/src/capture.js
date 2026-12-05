// 抓包落盘：把客户端每次请求原样保存成 JSONL，供后续逆向协议用。
import fs from 'node:fs';
import path from 'node:path';

let seq = 0;

export function makeCapture(config) {
  fs.mkdirSync(config.captureDir, { recursive: true });
  const file = path.join(config.captureDir, 'requests.jsonl');

  return function capture(req, body) {
    if (!config.captureRequests) return;
    const record = {
      seq: ++seq,
      ts: new Date().toISOString(),
      method: req.method,
      url: req.url,
      headers: req.headers,
      bodyHex: body.toString('hex'),
      bodyText: safeText(body),
      bodyLength: body.length,
    };
    fs.appendFileSync(file, JSON.stringify(record) + '\n');
  };
}

function safeText(buf) {
  const s = buf.toString('utf8');
  // 控制字符太多就只留可读片段
  const controls = [...s].filter(c => c.charCodeAt(0) < 32 && c !== '\n' && c !== '\r' && c !== '\t').length;
  if (controls > s.length / 10) return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '.');
  return s;
}
