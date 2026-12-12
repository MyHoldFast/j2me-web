#!/usr/bin/env node
// 重启重连自检（真正 kill 进程再拉起来，验证持久化）：
//   1. 起服务（临时 EMPIRE_DATA_DIR）；
//   2. r60/r63/r65 建号 → r13 拿种子 → r12 type50 签战斗 permit；
//   3. SIGTERM 杀进程，用同一个数据目录重启；
//   4. 重启后直接 r33（不再登录/进场）→ 必须凭持久化的 permit 结算成功；
//   5. 重启后 r13（不带登录）→ 会话绑定已恢复，不能被 unbound 拒绝。
//
// 用法：node tools/verify-reconnect.mjs
// 退出码 0 = 全过；1 = 有失败。
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '..', 'server');
const PORT = Number(process.env.EMPIRE_RECONNECT_PORT || 18792);
const HOST = '127.0.0.1';
const DATA_DIR = mkdtempSync(path.join(tmpdir(), 'empire-reconnect-'));

let failures = 0;
function ok(cond, msg, extra = '') {
  if (cond) console.log(`ok  : ${msg}`);
  else { failures += 1; console.error(`FAIL: ${msg}${extra ? ` (${extra})` : ''}`); }
}

function req(qs) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: HOST, port: PORT, path: `/m/h?${qs}`, method: 'GET' }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    r.on('error', reject);
    r.end();
  });
}

function readUtf(b, o) {
  const n = b.readUInt16BE(o);
  return { s: b.subarray(o + 2, o + 2 + n).toString('utf8'), next: o + 2 + n };
}

function hexUtf(s) {
  const body = Buffer.from(s, 'utf8');
  const b = Buffer.alloc(2 + body.length);
  b.writeUInt16BE(body.length, 0);
  body.copy(b, 2);
  return b.toString('hex');
}

function type50Hex(l, i) {
  const b = Buffer.alloc(12);
  b[0] = 50; b.writeInt32BE(l, 1); b.writeInt32BE(0, 5); b[9] = 0; b.writeInt16BE(i, 10);
  const out = Buffer.alloc(12);
  b.copy(out, 0, 1, 5);
  out[4] = 50;
  b.copy(out, 5, 5, 12);
  return out.toString('hex');
}

function startServer() {
  const env = {
    ...process.env,
    EMPIRE_SERVER_PORT: String(PORT),
    EMPIRE_DATA_DIR: DATA_DIR,
    EMPIRE_WORLD_SOURCE: 'content',
  };
  // EMPIRE_RECONNECT_JSON=1：指向一个必然连不上的 PG，强制走 JSON 落盘分支，
  // 这样同一份脚本能分别验证 PG 与 JSON 两种持久化后端。
  if (process.env.EMPIRE_RECONNECT_JSON === '1') {
    env.EMPIRE_PG_URL = 'postgres://empire:empire@127.0.0.1:1/empire';
  }
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', d => log.push(String(d)));
  child.stderr.on('data', d => log.push(String(d)));
  return { child, log };
}

async function waitReady(child, timeoutMs = 15_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child.exitCode != null) throw new Error(`server exited early: ${child.exitCode}`);
    try {
      const res = await fetch(`http://${HOST}:${PORT}/healthz`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error('server did not become ready');
}

async function stopServer(s) {
  s.child.kill('SIGTERM');
  await new Promise(resolve => {
    if (s.child.exitCode != null) return resolve();
    s.child.once('exit', resolve);
    setTimeout(() => { try { s.child.kill('SIGKILL'); } catch {} resolve(); }, 5000);
  });
}

async function createPlayer(tag) {
  const un = `reconnect-${tag}`;
  const login = await req(`r=60&un=${un}&pwd=pw&v=1`);
  ok(login[0] === 60 && login.readInt16BE(1) >= 0, 'r60 登录');
  let o = 3;
  const uid = readUtf(login, o); o = uid.next;
  const key = readUtf(login, o);
  const create = await req(`r=63&un=${un}&pwd=pw&uid=${uid.s}&key=${key.s}&cn=${hexUtf(`重连${tag}`)}&d=00010101&lan=0`);
  ok(create[0] === 63 && create.readInt16BE(1) > 0, 'r63 建角', create.readInt16BE(1));
  const pid = create.readInt32BE(3);
  const main = await req(`r=65&pid=${pid}&map=1`);
  ok(main[0] === 65 && main.readInt16BE(1) === 0, 'r65 进游戏', main.readInt16BE(1));
  return { pid };
}

async function main() {
  console.log(`== verify-reconnect port=${PORT} data=${DATA_DIR} ==`);
  let s = startServer();
  await waitReady(s.child);

  const tag = Date.now().toString(36);
  const a = await createPlayer(tag);

  const map = await req(`r=13&pid=${a.pid}&map=1&b=2304&t=1`);
  ok(map[0] === 13, 'r13 响应头 13', String(map[0]));
  const seed = map.readInt32BE(33 + 59);
  ok(seed > 0, 'r13 携带战斗种子', String(seed));

  // 进场握手发 type50 → 签发 permit（落盘）
  const hb = await req(`r=12&pid=${a.pid}&map=1&d=${type50Hex(Number(a.pid), 1)}&t=1`);
  ok(hb[0] === 12, 'r12 type50 签 permit');

  await stopServer(s);
  console.log('-- server killed, restarting with same data dir --');

  s = startServer();
  await waitReady(s.child);

  // 1) 重启后不重新登录/进场，直接用持久化 permit 结算
  const end = await req(`r=33&pid=${a.pid}&bs=2&mgid=1&seed=${seed}&hp=80&mp=20`);
  ok(end[0] === 33 && end.readInt16BE(1) === 1, '重启后 r33 仍可结算（permit 已恢复）', end.readInt16BE(1));
  const exp = end.readInt32BE(10);
  const gold = end.readInt32BE(14);
  ok(exp > 0 && gold > 0, '重启后结算仍发经验/金币', `${exp}/${gold}`);

  // 2) 重启后带 pid 的请求不能被 unbound 拒绝（会话绑定已恢复）
  const map2 = await req(`r=13&pid=${a.pid}&map=1&b=0&t=2`);
  ok(map2[0] === 13 && map2.readInt16BE(1) === 0, '重启后 r13 未被 unbound 拒绝', `${map2[0]}/${map2.length > 2 ? map2.readInt16BE(1) : '?'}`);

  // 3) 同一张 permit 不能二次结算（consumed 标记跨重启）。
  //    协议约定：重复结算回「空结算包」（status=1、exp/gold=0），不是错误码。
  const again = await req(`r=33&pid=${a.pid}&bs=2&mgid=1&seed=${seed}&hp=80&mp=20`);
  ok(again[0] === 33 && again.readInt16BE(1) === 1, '重启后同一 permit 回空结算', again.readInt16BE(1));
  ok(again.readInt32BE(10) === 0 && again.readInt32BE(14) === 0, '重复结算不再发经验/金币',
    `${again.readInt32BE(10)}/${again.readInt32BE(14)}`);

  await stopServer(s);

  if (failures) {
    console.error(`\n${failures} 项失败`);
    process.exit(1);
  }
  console.log('\n全部通过');
}

main().catch(e => { console.error(e); process.exit(1); });