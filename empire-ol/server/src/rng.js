// Java `java.util.Random` 的精确移植（客户端战斗 RNG 就是它）。
//
// 证据：decompiled/cr.java
//   private Random m = new Random();          // 默认构造
//   cr(long l, bv[] units, int n, byte by) { this.a = l; this.m.setSeed(this.a); ... }
//   private int b(int n)  { return Math.abs(this.m.nextInt()) % n; }   // ← 唯一的取数封装
//   private int a(int n, int n2) { ... n + b(n2 - n + 1) ... }
//
// 所以只要实现 nextInt() 和 nextInt(bound) 的位级行为，就能复现客户端每一次掷骰。
// Java 的实现（OpenJDK 8+）：
//   setSeed(s):  seed = (s ^ 0x5DEECE66D) & ((1<<48)-1)
//   next(bits):  seed = (seed * 0x5DEECE66D + 0xB) & mask
//                return seed >>> (48 - bits)         // 有符号 int（22 位以内可正）
//   nextInt():   next(32)                         // 可能为负
//   nextInt(n):  n 是 2 的幂 → (n * next(31)) >> 31
//                否则 do { bits = next(31) } while (bits - (val = bits % n) + (n-1) < 0)
//   nextBoolean/nextDouble/nextLong 按文档
//
// 正确性用真实 JDK 跑出来的序列锁死（见 test/rng.test.js 的 fixture）。

const MASK = (1n << 48n) - 1n;
const MULT = 0x5deece66dn;
const ADD = 0xbn;
const INIT = 0x5deece66dn;

/** 32 位有符号转换 */
const i32 = v => v | 0;

export class JavaRandom {
  /** @param {number|bigint|string} seed Java 的 long 种子 */
  constructor(seed = 0) {
    this.setSeed(seed);
  }

  setSeed(seed) {
    // Java 用 long（64 位）。注意不能先过 Number()：像 9007199254740993 这种
    // 超过 2^53 的种子会被 double 截掉精度，导致序列和 Java 不一致。
    const raw = typeof seed === 'bigint' ? seed
      : (typeof seed === 'string' ? BigInt(seed) : BigInt(Math.trunc(Number(seed) || 0)));
    const s = BigInt.asIntN(64, raw);
    this.seed = (s ^ INIT) & MASK;
    return this;
  }

  /** next(bits) → 有符号 int */
  nextBits(bits) {
    this.seed = (this.seed * MULT + ADD) & MASK;
    const v = Number(this.seed >> BigInt(48 - bits));
    // next(32) 的结果按 Java 规则当作 int（第 31 位为符号位）
    if (bits === 32) return v | 0;
    return v;
  }

  /** nextInt()：可能为负 */
  nextInt(bound) {
    if (bound === undefined) return this.nextBits(32);
    const n = Number(bound);
    if (!Number.isFinite(n) || n <= 0) throw new RangeError('bound must be positive');
    if ((n & -n) === n) {
      // 2 的幂：Java 用 (n * next(31)) >> 31，避免取模偏差
      const bits = this.nextBits(31);
      return Math.floor((n * bits) / 2147483648);
    }
    let bits;
    let val;
    do {
      bits = this.nextBits(31);
      val = bits % n;
    } while (bits - val + (n - 1) < 0);   // 拒绝采样，保持均匀
    return val;
  }

  nextBoolean() {
    return this.nextBits(1) !== 0;
  }

  nextDouble() {
    const hi = this.nextBits(26);
    const lo = this.nextBits(27);
    return (hi * 134217728 + lo) / 9007199254740992;
  }

  nextLong() {
    const hi = BigInt(this.nextBits(32));
    const lo = BigInt(this.nextBits(32));
    return BigInt.asIntN(64, (hi << 32n) + (lo & 0xffffffffn));
  }

  /** 客户端封装 cr.b(n)：abs(nextInt()) % n */
  absMod(n) {
    const v = this.nextInt();
    return Math.abs(v) % n;
  }

  /** 客户端封装 cr.a(n, n2)：区间 [n, n2] */
  range(min, max) {
    if (min === max) return min;
    return min + this.absMod(max - min + 1);
  }
}

/** 便捷：按种子建一个与客户端等价的发生器 */
export function seededRandom(seed) {
  return new JavaRandom(seed);
}

/**
 * 把战斗种子规范成 32 位 int（r=35/33 里传的是 int，客户端读成 long 再 setSeed）。
 * 服务端生成种子时走这里，保证来回一致。
 */
export function battleSeed() {
  // 用 48 位内的正数，避免 int 溢出后符号不一致
  return Math.floor(Math.random() * 0x7fffffff);
}
