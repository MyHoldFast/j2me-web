// 抓包落盘：把客户端每次请求/响应原样保存成 JSONL，供后续逆向协议用。
//
// requests.jsonl  —— 请求（一直有）
// responses.jsonl —— 响应（12-13 新增）。**为什么需要**：重放要做「预测 HP == ehp」的
//   等价证明，光有请求不够——r=33 的 p/hp/ehp 里没有当时的攻防数值，
//   必须把同一场战斗前后 r13 bit1（玩家实体）/ r87（属性表）的响应一起留下来，
//   才能反推客户端当时用的属性输入。
//   ⚠ 响应里含会话 key（r=60）等敏感字段，捕获目录只应放在本机开发环境。
import fs from 'node:fs';
import path from 'node:path';

let seq = 0;
let rseq = 0;

export function makeCapture(config) {
  fs.mkdirSync(config.captureDir, { recursive: true });
  const reqFile = path.join(config.captureDir, 'requests.jsonl');
  const resFile = path.join(config.captureDir, 'responses.jsonl');

  const capture = function capture(req, body) {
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
    fs.appendFileSync(reqFile, JSON.stringify(record) + '\n');
  };

  /** 记录响应字节（与请求用同一个开关）。 */
  capture.response = function captureResponse(url, status, buf) {
    if (!config.captureRequests) return;
    const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf ?? []);
    const record = {
      seq: ++rseq,
      ts: new Date().toISOString(),
      url,
      status: Number(status) || 200,
      bodyHex: bytes.toString('hex'),
      bodyLength: bytes.length,
    };
    fs.appendFileSync(resFile, JSON.stringify(record) + '\n');
  };

  return capture;
}

function safeText(buf) {
  const s = buf.toString('utf8');
  // 控制字符太多就只留可读片段
  const controls = [...s].filter(c => c.charCodeAt(0) < 32 && c !== '\n' && c !== '\r' && c !== '\t').length;
  if (controls > s.length / 10) return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '.');
  return s;
}
