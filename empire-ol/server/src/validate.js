// 出包自校验：客户端对异常字节极度脆弱，服务端必须自己先当"验包人"。
//
// 背景（PROTOCOL.md §8.5 的两次实机事故）：
//   - r=13 段顺序写错 → 客户端按 bit 升序读，错位后把 count 读成 256 →
//     UTFDataFormatException → 直接退回登录
//   - 背包段写错 flag（bit16 当 bit4）→ NegativeArraySizeException
// 这两次都是"服务端出了结构对的包，但内容错位"，客户端没有容错。
//
// 所以这里做三件事：
//   1. 信封自检：包长 >= 3、head 与命令一致（允许白名单例外，如心跳回 head=15）
//   2. 段顺序断言：r13 的段必须按 bit 严格升序
//   3. 出包失败兜底：handler 抛异常或包非法 → 回最小成功包 + 记录 bad_packet，
//      而不是把异常抛给客户端（Rhynn 的做法是 handler 返回 false 就踢线，
//      这里选择"回空成功包"——因为帝国 OL 一旦断线就要重登，代价更高）
import { u8, i16 } from './protocol.js';

/** 允许「响应头 != 请求 r」的命令（心跳会回 head=15 的战斗开局包） */
export const HEAD_EXCEPTIONS = {
  12: [12, 15, 35],   // 心跳：正常回 12；调试注入回 15/35
  59: [59],
  60: [28, 60],       // 登录成功回 28（loginResponse 的信封）
};

/**
 * 校验模式：
 *   'log'（默认）—— 只记录诊断，**不动出包**。因为有些命令的响应头本来就与
 *                  请求 r 不同（r36 回 30、r76/108 共用），贸然替换反而更糟。
 *   'strict'     —— 非法包直接换成最小成功包（调试/上线前自查用）。
 */
let MODE = 'log';
export function setValidationMode(mode) {
  MODE = mode === 'strict' ? 'strict' : 'log';
  return MODE;
}
export function validationMode() { return MODE; }

/** 最小成功包：客户端至少能读到 head，不会 EOF */
export function minimalOk(r) {
  return Buffer.concat([u8(Number(r) & 0xff), i16(0)]);
}

/**
 * 信封自检。
 * @param {Buffer} buf 出包
 * @param {number} r 请求命令字
 * @returns {{ok:boolean, reason?:string}}
 */
export function assertEnvelope(buf, r) {
  if (!Buffer.isBuffer(buf)) return { ok: false, reason: 'not_a_buffer' };
  if (buf.length < 3) return { ok: false, reason: `too_short:${buf.length}` };
  const head = buf[0];
  const allowed = HEAD_EXCEPTIONS[Number(r)];
  if (allowed && !allowed.includes(head)) {
    return { ok: false, reason: `head_mismatch:${head}!=${allowed.join('|')}` };
  }
  if (!allowed && Number(r) > 0 && head !== (Number(r) & 0xff)) {
    return { ok: false, reason: `head_mismatch:${head}!=${Number(r) & 0xff}` };
  }
  return { ok: true };
}

/**
 * r=13 段位图顺序断言：flag 必须严格升序（客户端 for j=0..31 顺序读）。
 * @param {number[]} bits 实际下发的段位
 */
export function assertSegmentOrder(bits = []) {
  for (let i = 1; i < bits.length; i += 1) {
    if (Number(bits[i]) <= Number(bits[i - 1])) {
      return { ok: false, reason: `segment_order:${bits[i - 1]}>=${bits[i]}` };
    }
  }
  return { ok: true };
}

/**
 * 包装 handler：异常 / 非法包都转成最小成功包，并回传诊断信息。
 * @param {Function} handler
 * @param {number} r
 * @param {(diag:object)=>void} [onBad]
 */
export function withValidation(handler, r, onBad) {
  return (params, ctx) => {
    let out;
    try {
      out = handler(params, ctx);
    } catch (e) {
      onBad?.({ r, kind: 'throw', message: String(e?.message || e) });
      // 抛异常没有可用的半成品包，只能回最小成功包
      return minimalOk(r);
    }
    const env = assertEnvelope(out, r);
    if (!env.ok) {
      onBad?.({ r, kind: 'bad_envelope', reason: env.reason, head: out?.[0], len: out?.length });
      return MODE === 'strict' ? minimalOk(r) : out;
    }
    return out;
  };
}
