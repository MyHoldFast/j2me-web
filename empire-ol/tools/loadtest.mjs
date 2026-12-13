#!/usr/bin/env node
// 只读压测：测单进程 + PG 的实际吞吐/延迟，不做破坏性写操作。
//
//   node tools/loadtest.mjs --base http://127.0.0.1:18790 --seconds 10 --concurrency 50
//   node tools/loadtest.mjs --path '/m/h?r=59&pid=1' --concurrency 50 --seconds 10
//
// 输出：总请求数、RPS、错误率、p50/p90/p99/max 延迟。
// 注意：这只压 HTTP 层与路由，不代表整场战斗的 CPU 成本；战斗压测需要真实账号/会话。
import http from 'node:http';
import { performance } from 'node:perf_hooks';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? String(process.argv[i + 1] ?? '') : fallback;
}

const BASE = arg('base', 'http://127.0.0.1:18790');
const PATH = arg('path', '/healthz');
const SECONDS = Math.max(1, Number(arg('seconds', '10')) || 10);
const CONCURRENCY = Math.max(1, Number(arg('concurrency', '50')) || 50);
const TIMEOUT_MS = Math.max(1000, Number(arg('timeout', '5000')) || 5000);
const url = new URL(PATH, BASE);
const agent = new http.Agent({ keepAlive: true, maxSockets: CONCURRENCY });

function once() {
  return new Promise(resolve => {
    const started = performance.now();
    const req = http.request({
      host: url.hostname,
      port: Number(url.port || 80),
      path: url.pathname + url.search,
      method: 'GET',
      agent,
      timeout: TIMEOUT_MS,
    }, res => {
      res.resume();
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 400, ms: performance.now() - started, status: res.statusCode }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', e => resolve({ ok: false, ms: performance.now() - started, error: e.message }));
    req.end();
  });
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

async function main() {
  console.log(`loadtest ${url.href} concurrency=${CONCURRENCY} duration=${SECONDS}s`);
  const lat = [];
  const errors = new Map();
  let ok = 0;
  let bad = 0;
  let limited = 0;
  const deadline = performance.now() + SECONDS * 1000;

  async function worker() {
    while (performance.now() < deadline) {
      const r = await once();
      lat.push(r.ms);
      if (r.ok) ok += 1;
      else if (r.status === 429) {
        // 限流不是服务端过载；单独统计，避免压测被 120/10s 的默认限流误判为失败。
        limited += 1;
      } else {
        bad += 1;
        const key = r.error || `HTTP ${r.status}`;
        errors.set(key, (errors.get(key) || 0) + 1);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  agent.destroy();

  lat.sort((a, b) => a - b);
  const total = ok + bad;
  const rps = total / SECONDS;
  console.log('---');
  console.log(`requests: ${total}  ok: ${ok}  bad: ${bad}  rateLimited(429): ${limited}  errorRate: ${total ? ((bad / total) * 100).toFixed(2) : '0.00'}%`);
  console.log(`rps: ${rps.toFixed(1)}`);
  console.log(`latency ms: p50=${percentile(lat, 50).toFixed(1)} p90=${percentile(lat, 90).toFixed(1)} p99=${percentile(lat, 99).toFixed(1)} max=${(lat[lat.length - 1] || 0).toFixed(1)}`);
  if (errors.size) {
    console.log('errors:');
    for (const [k, n] of [...errors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      console.log(`  ${n} × ${k}`);
    }
  }
  if (limited) {
    console.log('提示：命中 /m/h 默认限流（EMPIRE_RATE_LIMIT=120/10）。压容量请在被测服务端调高限流。');
  }
  // 只读压测下 5xx/超时 > 1% 视为失败；429 单独统计，不算失败。
  if (total === 0 || (bad / Math.max(1, ok + bad)) > 0.01) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exit(1); });