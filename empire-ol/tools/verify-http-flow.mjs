#!/usr/bin/env node
// HTTP 层端到端自检（不依赖 J2ME 客户端）：
//   r60 登录 → r63 创建角色 → r65 进游戏 → r13 首包（bit13/16/17）
//   → r12 ce type50 进场握手 → r33 结算发奖
//   → 另一个角色不握手直接 r33 → 必须 -112 拒绝
//
// 用法：先启动服务端，然后
//   node tools/verify-http-flow.mjs [http://127.0.0.1:8910]
//
// 注意：默认创建全新账号（带时间戳），不会动已有角色；适合本机验收。

import http from 'node:http';

const BASE = process.argv[2] || 'http://127.0.0.1:8910';
const url = new URL(BASE);
const HOST = url.hostname;
const PORT = Number(url.port || 80);
let failures = 0;

function ok(cond, msg, extra = '') {
  if (cond) {
    console.log(`ok  : ${msg}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${msg}${extra ? ` (${extra})` : ''}`);
  }
}

function req(qs, { ip = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      host: HOST, port: PORT, path: `/m/h?${qs}`, method: 'GET', localAddress: ip,
    }, res => {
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

async function createPlayer(tag) {
  const un = `verify-${tag}`;
  const pwd = 'pw';
  const login = await req(`r=60&un=${un}&pwd=${pwd}&v=1`);
  ok(login[0] === 60 && login.readInt16BE(1) >= 0, `r60 登录 ${un}`);
  let o = 3;
  const uid = readUtf(login, o); o = uid.next;
  const key = readUtf(login, o);
  const create = await req(`r=63&un=${un}&pwd=${pwd}&uid=${uid.s}&key=${key.s}&cn=${hexUtf(`验收${tag}`)}&d=00010101&lan=0`);
  ok(create[0] === 63 && create.readInt16BE(1) > 0, `r63 创建角色 ${un}`, create.readInt16BE(1));
  const pid = create.readInt32BE(3);
  const main = await req(`r=65&pid=${pid}&map=1`);
  ok(main[0] === 65 && main.readInt16BE(1) === 0, `r65 进游戏 pid=${pid}`, main.readInt16BE(1));
  return { un, pwd, uid: uid.s, key: key.s, pid };
}

async function main() {
  console.log(`== verify-http-flow ${BASE} ==`);
  const tag = Date.now().toString(36);

  const a = await createPlayer(`a${tag}`);
  const map = await req(`r=13&pid=${a.pid}&map=1&b=2304&t=1`);
  ok(map[0] === 13, 'r13 响应头 13');
  const flags = map.readInt32BE(29);
  ok((flags & 8192) !== 0, 'r13 首包含 bit13（怪物 ba）');
  ok((flags & 0x10000) !== 0, 'r13 首包含 bit16（怪物组）');
  ok((flags & 0x20000) !== 0, 'r13 首包含 bit17（怪物定义）');
  ok(map.includes(Buffer.from('荒野狼', 'utf8')) || map.includes(Buffer.from('野猪', 'utf8')), 'r13 载荷含怪物名');
  const seed = map.readInt32BE(33 + 59);
  ok(seed > 0, 'r13 玩家实体携带战斗种子', String(seed));

  const hb = await req(`r=12&pid=${a.pid}&map=1&d=${type50Hex(Number(a.pid), 1)}&t=1`);
  ok(hb[0] === 12, 'r12 进场握手有响应');

  const end = await req(`r=33&pid=${a.pid}&bs=2&mgid=1&seed=${seed}&hp=80&mp=20`);
  ok(end[0] === 33 && end.readInt16BE(1) === 1, 'r33 带 permit 正常结算', end.readInt16BE(1));
  const exp = end.readInt32BE(10);
  const gold = end.readInt32BE(14);
  ok(exp > 0 && gold > 0, 'r33 发放经验/金币', `${exp}/${gold}`);

  // ── Top 菜单（12-13 语义修正）：r=56 分类表 → r=55 排行榜 ─────────
  // 证据：ai.e @4129 / ai.C @5561；见 PROTOCOL.md §19。
  const cats = await req(`r=56&pid=${a.pid}`);
  const catCount = cats.readInt16BE(1);
  ok(cats[0] === 56 && catCount > 0, 'r=56 分类表有内容', String(catCount));
  let cp = 3;
  const catRows = [];
  for (let i = 0; i < catCount; i++) {
    const code = cats[cp++];
    const nm = readUtf(cats, cp); cp = nm.next;
    catRows.push([code, nm.s]);
  }
  ok(cp === cats.length, 'r=56 字节完全消费');
  const goldCat = catRows.find(([, n]) => n === '金币榜');
  ok(!!goldCat, 'r=56 含金币榜分类', JSON.stringify(catRows));
  // 金币榜可能已有大量角色（PG 持久化时 pid 不在第一页），逐页找自己。
  let found = null;
  let consumedOk = true;
  for (let page = 0; page < 20 && !found; page++) {
    const rank = await req(`r=55&pid=${a.pid}&type=${goldCat ? goldCat[0] : 3}&page=${page}&psize=20&sort=0&f=0`);
    ok(rank[0] === 55 && rank.readInt16BE(1) === 0, `r=55 排行榜响应 page=${page}`, rank.readInt16BE(1));
    let rp = 5;
    const rn = rank.readInt16BE(3);
    const rows = [];
    for (let i = 0; i < rn; i++) {
      const id = rank.readInt32BE(rp); rp += 4;
      const nm = readUtf(rank, rp); rp = nm.next;
      const value = rank.readInt32BE(rp); rp += 4;
      rows.push({ id, name: nm.s, value });
    }
    if (rp !== rank.length) consumedOk = false;
    found = rows.find(r => r.id === a.pid && r.value > 0) || null;
    if (!rows.length) break;
  }
  ok(consumedOk, 'r=55 字节完全消费');
  ok(!!found, '金币榜含刚结算的角色且 value>0');

  const b = await createPlayer(`b${tag}`);
  const map2 = await req(`r=13&pid=${b.pid}&map=1&b=2304&t=1`);
  const seed2 = map2.readInt32BE(33 + 59);
  ok(seed2 > 0, '第二个角色也有种子');
  const cheat = await req(`r=33&pid=${b.pid}&bs=2&mgid=1&seed=${seed2}`);
  ok(cheat[0] === 33 && cheat.readInt16BE(1) === -112, '没有 permit 的 r33 被拒绝', cheat.readInt16BE(1));

  // ── 聊天段编码（12-13 回归调研）───────────────────────────────
  // r13 bit1024 → ai.n `case 1024: ai.u(dis)`（ai.java:5336）→ 载荷
  //   `[u8 频道][i32 pid][readUTF 名字][u8 长度][打包文本]`，
  //   文本段经 `new String(av.b(bytes), "UTF-8")`（ai.java:4824）→ 必须 2 字节/字符大端。
  const chatText = '有人在吗';
  await req(`r=12&pid=${b.pid}&map=1&t=1&msg=${encodeURIComponent(chatText)}`);
  const chatBuf = await req(`r=13&pid=${a.pid}&map=1&b=1024&t=2`);
  ok(chatBuf[0] === 13, 'r13 b=1024 有响应');
  const chatPacked = Buffer.alloc(chatText.length * 2);
  for (let i = 0; i < chatText.length; i++) chatPacked.writeUInt16BE(chatText.charCodeAt(i), i * 2);
  ok(chatBuf.includes(chatPacked), '聊天内容按 av.c 打包流下发', chatPacked.toString('hex'));
  ok(!chatBuf.includes(Buffer.from(chatText, 'utf8')), '内容段不再是裸 UTF-8');
  ok(chatBuf.includes(Buffer.from(`验收b${tag}`, 'utf8')), '名字段仍是 readUTF（modified-UTF8）');

  // ── 竞技场配对不得用 head=35 走心跳（ai.java:4438 只接受 head==12）──
  await req(`r=12&pid=${a.pid}&map=1&t=2&msg=&cmd=xapplymatch`);
  await req(`r=12&pid=${b.pid}&map=1&t=2&msg=&cmd=xapplymatch`);
  const hbPvp = await req(`r=12&pid=${a.pid}&map=1&t=3`);
  ok(hbPvp[0] === 12, '配对后心跳仍是 head=12（不是被丢弃的 head=35）', String(hbPvp[0]));
  const pvpStart = await req(`r=35&pid=${a.pid}&tid=${b.pid}&map=1&t=1`);
  ok(pvpStart[0] === 35, 'r=35 才回 head=35 开局包', String(pvpStart[0]));

  if (failures) {
    console.error(`\n${failures} 项失败`);
    process.exit(1);
  }
  console.log('\n全部通过');
}

main().catch(e => { console.error(e); process.exit(1); });
