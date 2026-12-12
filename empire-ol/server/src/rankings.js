// 排行榜：分类表（r=56）与行数据（r=55）。
//
// ── 客户端证据（这三个命令以前被接错了）──────────────────────────────
// 请求：
//   ai.z()            @ ai.java:2135  → "r=56&pid="
//   ai.b(byte,byte,byte,byte,int) @ ai.java:1886 → "r=55&pid=&type=&sort=0&page=&psize=20&f=0"
// 触发链（bi.java）：
//   menu "Top"（av.d(780)="Top"，bi.java:13220）→ 若 ai.br/ai.bs 为空则发 r=56
//   → 响应做成窗口 29 的分类菜单（bi.b(String[],int[]) @ bi.java:19677）
//   → 点分类（bi.D(s,int) @ bi.java:12590）→ r=55&type=<code>&page=0
//   → 列表点某行（bi.f(ae,int) @ bi.java:14620）→ 再弹窗口 31 换分类（ai.g(name) → code）
// 解析：
//   r=56: ai.e(byte[]) @ ai.java:4129
//         [u8 56][i16 count][(u8 code, UTF name) × count]
//         → ai.bs（code[]）/ ai.br（name[]），这是**唯一**数据源：
//           `ai.b(byte)` 给 r=55 列表当标题，`ai.g(String)` 做 name→code 反查。
//   r=55: ai.C(byte[],Vector) @ ai.java:5561
//         [u8 55][i16 status][i16 count][(i32 id, UTF name, i32 value) × count]
//         → bi.b(byte,Vector) @ bi.java:9798 画成「name | value」，20 条/页，
//           标题 = ai.b(type) + " (起-止)"。
//
// ★ 结论修正：r=56 **不是**通用 UI 字符串表（那些来自 JAR 资源 /t4、/t5，
//   bi.java:6177），r=55 **不是**技能列表（技能列表/详情走 r=91 的 op=0/1/2/3）。
//   以前把 256 条 UI 文案当 r=56、把已学技能当 r=55，会让 "Top" 菜单变成
//   256 条乱码分类、点进去看到自己的技能——是典型的「假接通」。
//
// ★ 客户端不内置任何分类：分类表 100% 由服务端定义（code 是 8 位）。
//   下面的分类是**内容选择**（让 Top 菜单可用），不是字节码事实。
export const CATEGORIES = [
  { code: 1, name: '等级榜', key: 'level' },
  { code: 2, name: '战力榜', key: 'power' },
  { code: 3, name: '金币榜', key: 'gold' },
  { code: 4, name: '竞技场榜', key: 'arena' },
];

/** r=56 的条目：`[code, name]`，直接喂 protocol.stringTableResponse(_, 56)。 */
export function categoryEntries() {
  return CATEGORIES.map(c => [c.code, c.name]);
}

/** 战力口径（内容选择）：等级 + 攻防 + 血量的加权，保证单调可解释。 */
function powerOf(p = {}) {
  const lv = Number(p.level ?? 1) || 1;
  const atk = Number(p.atk ?? 0) || 0;
  const def = Number(p.def ?? 0) || 0;
  const hp = Number(p.maxHp ?? p.hp ?? 0) || 0;
  return lv * 100 + atk * 10 + def * 10 + hp;
}

function scoreOf(key, p = {}) {
  switch (key) {
    case 'power': return powerOf(p);
    case 'gold': return Math.max(0, Math.trunc(Number(p.gold ?? 0) || 0));
    case 'arena': return Math.max(0, Math.trunc(Number(p.arenaPoints ?? 0) || 0));
    case 'level':
    default: return Math.max(1, Math.trunc(Number(p.level ?? 1) || 1));
  }
}

/**
 * r=55 的一页数据。
 * @param {number} code   分类 code（来自 r=56 表；未知 code 回退等级榜）
 * @param {Array} players 角色列表
 * @param {{page?:number,size?:number}} opts 客户端固定 20/页
 * @returns {Array<{id:number,name:string,value:number,rank:number}>}
 */
export function rowsOf(code, players = [], { page = 0, size = 20 } = {}) {
  const cat = CATEGORIES.find(c => c.code === Number(code));
  const key = cat?.key || 'level';
  const sorted = [...players]
    .map(p => ({ p, value: scoreOf(key, p) }))
    .sort((a, b) => (b.value - a.value)
      || ((Number(b.p.level ?? 1) || 1) - (Number(a.p.level ?? 1) || 1))
      || (Number(a.p.id ?? 0) - Number(b.p.id ?? 0)))
    .map(({ p, value }, i) => ({
      id: Math.trunc(Number(p.id ?? 0) || 0),
      name: p.name ?? '',
      value,
      rank: i + 1,
    }));
  const pg = Math.max(0, Math.trunc(Number(page) || 0));
  const sz = Math.max(1, Math.min(200, Math.trunc(Number(size) || 20)));
  return sorted.slice(pg * sz, pg * sz + sz);
}