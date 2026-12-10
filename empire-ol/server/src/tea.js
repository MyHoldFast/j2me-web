// TEA 混淆层（客户端把战斗日志打包发给服务端时用）。
//
// 证据：decompiled/an.java（65 行，完整可读）
//   an(byte[] key)       → 取 key 的前 16 字节，小端拼成 4 个 int（a[0..3]）
//   an.a(int[] words)    → 对 words[1..2], words[3..4], … 两两做 32 轮迭代
//                          delta = -1640531527 = 0x9E3779B9（TEA 常量）
//   an.a(byte[], int[], n)→ 把 bytes 按**大端**塞进 words[n..]，4 字节/字
//   an.a(int[], n, len)  → words → 大端 bytes
//
// 注意这里不是教科书 TEA：原码把轮函数写成
//   v0 += ((((v1<<4) + k0) ^ v1) + ((sum ^ (v1>>>5)) + k1))
//   v1 += ((((v0<<4) + k2) ^ v0) + ((sum ^ (v0>>>5)) + k3))
// 即把 TEA 的「三段异或」拆成了「两段相加」。这个写法仍然可逆——
// 因为 v0 的新值只依赖旧的 v1，而 v1 的新值只依赖**已更新的** v0。
// 所以解密就按反顺序：先扣 v1（用当前 v0），再扣 v0（用还原后的 v1）。
//
// ★ 能解出来的意义：r=33 的 p 是**逐动作战斗日志**（ce.b(Vector)，每条 4 字节），
//   配上 seed 就能让服务端重放整场战斗 —— 这是 PvE 从「信任客户端」走到
//   「服务端可校验」的唯一入口。

export const TEA_DELTA = -1640531527; // 0x9E3779B9 的有符号 int 表示
export const TEA_ROUNDS = 32;

/** 有符号 32 位加法（JS 的 + 会溢出到 double） */
const add = (a, b) => (a + b) | 0;

/** key 字符串 → 4 个 int（不足 16 字节补 0，小端） */
export function keyWords(keyText) {
  const raw = Buffer.from(String(keyText ?? ''), 'utf8');
  const buf = Buffer.alloc(16);
  raw.copy(buf, 0, 0, Math.min(16, raw.length));
  const k = new Array(4);
  for (let i = 0; i < 4; i += 1) {
    k[i] = buf.readInt32LE(i * 4);
  }
  return k;
}

/** 轮函数 F（作用在 v0 上，输入 v1） */
function F(v1, sum, k0, k1) {
  return add(add((((v1 << 4) + k0) ^ v1), (sum ^ (v1 >>> 5))), k1) | 0;
}

/** 轮函数 G（作用在 v1 上，输入 v0） */
function G(v0, sum, k2, k3) {
  return add(add((((v0 << 4) + k2) ^ v0), (sum ^ (v0 >>> 5))), k3) | 0;
}

/** 加密一对 int（与原码同序：先加 sum，再更新 v0，再更新 v1） */
export function encryptPair(v0, v1, key) {
  const [k0, k1, k2, k3] = key;
  let a = v0 | 0;
  let b = v1 | 0;
  let sum = 0;
  for (let r = 0; r < TEA_ROUNDS; r += 1) {
    sum = add(sum, TEA_DELTA);
    a = add(a, F(b, sum, k0, k1));
    b = add(b, G(a, sum, k2, k3));
  }
  return [a, b];
}

/** 解密一对 int（严格反序：先扣 v1，再扣 v0，最后扣 sum） */
export function decryptPair(v0, v1, key) {
  const [k0, k1, k2, k3] = key;
  let a = v0 | 0;
  let b = v1 | 0;
  let sum = (TEA_DELTA * TEA_ROUNDS) | 0;
  for (let r = 0; r < TEA_ROUNDS; r += 1) {
    b = add(b, -G(a, sum, k2, k3));
    a = add(a, -F(b, sum, k0, k1));
    sum = add(sum, -TEA_DELTA);
  }
  return [a, b];
}

/** int[] → 大端 bytes（对应 an.a(int[], n, len)） */
export function wordsToBytes(words, start = 0, length = words.length * 4) {
  const out = Buffer.alloc(length);
  let wi = start;
  let bi = 0;
  for (let i = 0; i < length; i += 1) {
    out[i] = (words[wi] >> (24 - (i % 4) * 8)) & 0xff;
    if ((i + 1) % 4 === 0) wi += 1;
    bi += 1;
  }
  return out;
}

/** bytes → int[]（对应 an.a(byte[], int[], n)：大端塞入 words[n..]） */
export function bytesToWords(bytes, words, start = 1) {
  words[start] = 0;
  let wi = start;
  let shift = 24;
  for (let i = 0; i < bytes.length; i += 1) {
    words[wi] = (words[wi] | ((bytes[i] & 0xff) << shift)) | 0;
    shift -= 8;
    if (shift < 0) {
      shift = 24;
      wi += 1;
      if (wi < words.length) words[wi] = 0;
    }
  }
  return words;
}

/** 客户端 an 实例化 + an.a(int[]) 的等价加密（供测试/自检） */
export function sealBytes(bytes, keyText) {
  const key = keyWords(keyText);
  // words 数量 = ceil(len/8)*2 + 1（原码 n4 = (len/8 + (len%8?1:0)) << 1）
  const blocks = Math.ceil(bytes.length / 8);
  const words = new Array(blocks * 2 + 1).fill(0);
  words[0] = bytes.length;
  bytesToWords(bytes, words, 1);
  for (let i = 1; i + 1 < words.length; i += 2) {
    const [a, b] = encryptPair(words[i], words[i + 1], key);
    words[i] = a;
    words[i + 1] = b;
  }
  return wordsToBytes(words, 0, words.length * 4);
}

/**
 * 解开 r=33 的 p（客户端 an 打包 + TEA）。
 * @param {string} hex p 的 hex
 * @param {string|number} seed cr.a（seed 参数）
 * @param {string|number} bZ 会话里的 s / bZ
 * @returns {{valid:boolean, bytes?:Buffer, reason?:string}}
 */
export function unsealBytes(hex, seed, bZ) {
  const text = String(hex ?? '').trim();
  if (!text) return { valid: false, reason: 'empty' };
  if (!/^[0-9a-fA-F]+$/.test(text) || text.length % 2 !== 0) return { valid: false, reason: 'not_hex' };
  const raw = Buffer.from(text, 'hex');
  if (raw.length < 4) return { valid: false, reason: 'too_short' };
  // p 一定是 words*4 字节
  if (raw.length % 4 !== 0) return { valid: false, reason: 'not_word_aligned' };
  const key = keyWords(`0${seed}${bZ}`);
  const words = new Array(raw.length / 4);
  for (let i = 0; i < words.length; i += 1) words[i] = raw.readInt32BE(i * 4);
  for (let i = 1; i + 1 < words.length; i += 2) {
    const [a, b] = decryptPair(words[i], words[i + 1], key);
    words[i] = a;
    words[i + 1] = b;
  }
  const total = words[0];
  if (!Number.isFinite(total) || total < 0 || total > raw.length) {
    return { valid: false, reason: `bad_length:${total}` };
  }
  const bytes = wordsToBytes(words, 1, total);
  return { valid: true, bytes, declaredLength: total };
}
