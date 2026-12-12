// 命令字命名常量：把裸 r=NN 变成可读的名字 + 分域。
//
// 为什么需要这一层：帝国 OL 的 r 值是**客户端写死的**（`ai.java` 里
// `String s = "r=107"` 这种硬编码），改不了也重排不了。能做的只有两件事：
//   1. 在服务端侧给它起名字、按域归类，避免 handlers 里到处出现魔法数字；
//   2. 用分段文档把「哪些 r 属于同一业务」讲清楚，新人不用逐条翻反编译。
//
// 分域思路借自 Rhynn（它的消息号是 20xx USER / 21xx CHARACTER / 23xx PLAYFIELD
// / 24xx ITEM / 27xx–28xx GAME），但帝国 OL 的号段不连续，所以这里用**逻辑域**
// 而不是数值区段——同一个域里的 r 号可能差很远。
//
// 数据来源：analysis/protocol-commands.md（65 条）+ server/src/index.js 的注册表。

/** 命令字（数值即客户端写死的 r 值，**不可改**） */
export const CMD = {
  // ── 心跳 / 地图同步 ─────────────────────────────
  HEARTBEAT: 12,          // 心跳 + 命令队列回执（d=ce 队列，★ 不能拆）
  MAP: 13,                // 地图段位图（bit1..bit26）
  BROADCAST: 18,          // 状态广播
  // ── 登录链 ─────────────────────────────────────
  SERVER_LIST: 59,        // 区服/网络配置
  LOGIN: 60,              // 账号登录（返回 uid/key/bx 角色列表）
  CREATE_PLAYER: 63,      // 创建角色
  MAIN_LOGIN: 65,         // 进游戏（status=0 才能过）
  ZONE_LOGIN: 54,         // 区服登录变体
  SESSION_CHECK: 64,      // 会话校验（un/key）
  VERSION_CHECK: 57,      // 版本校验
  ACCOUNT_OP: 68,         // 账号操作（改名/改密）
  CAPTCHA: 67,
  REGISTER: 66,
  // ── 移动 / 场景 ─────────────────────────────────
  MOVE: 15,               // 移动（d=ce type1/2）
  WORLD_MAP: 90,          // 世界地图 / 选图
  MAP_UPDATE: 77,
  // ── 战斗 ───────────────────────────────────────
  BATTLE_START: 35,       // 开局（tid=对手 pid 即 PvP；tid=-1 是收尾轮询）
  BATTLE_ACTION: 30,      // 回合指令（r36 同构，自动战斗）
  BATTLE_AUTO: 36,
  BATTLE_END: 33,         // 结算（bs 结果码）
  BATTLE_REPORT: 27,
  ATTACK: 21,
  // ── 物品 / 装备 / 商店 ───────────────────────────
  ITEM_OP: 22,            // 穿/卸/用/丢
  ITEM_USE: 81,            // 使用结果（药品）
  ITEM_DETAIL: 92,
  INVENTORY_LIST: 20,
  EQUIPMENT: 40,
  WAREHOUSE: 42,
  MERCHANT: 76,           // 商人列表（108 同构）
  MERCHANT_ALT: 108,
  SHOP: 80,
  SHOP_ENTER: 97,
  SHOP_LEAVE: 98,
  SHOP_FARM: 105,
  GEM: 96,
  AUCTION: 95,
  // ── 技能 / 属性 ────────────────────────────────
  RANK_LIST: 55,        // Top 菜单排行榜一页（不是技能表）
  AUCTION_SEARCH: 93,   // 寄售/拍卖搜索
  ITEM_OP: 94,          // 物品/商店操作结果
  ACTIVITY: 91,         // 活动列表/详情（不是技能详情）
  ATTRIBUTES: 87,
  PROFILE: 41,
  // ── 列表 / 排行 / 社交 ──────────────────────────
  LIST_23: 23,
  LIST_24: 24,
  LIST_25: 25,
  LIST_26: 26,
  RANK_48: 48,
  RANK_52: 52,
  ARENA_INFO: 49,
  ARENA_DETAIL: 51,
  NATION_TEXT: 83,
  NATION_INFO: 84,
  NATION: 85,
  MAIL: 43,
  MERCENARY: 45,
  PET: 44,
  TASK: 107,
  QUERY_28: 28,
  // ── 以下为实测/注册表补充（早期未命名，按 handler 语义命名）──
  STRING_TABLE: 56,       // 字符串表（r56）
  SESSION_CHECK_58: 58,   // 会话校验变体（r58）
  ARENA_OPPONENTS: 47,    // 竞技场对手列表（r47）
  TEXT_88: 88,            // 文本消息（r88，89 同构）
  TEXT_89: 89,
  SKILL_DETAIL_79: 79,    // ⚠ 客户端从不发送 r=79（全码无此字面量）
  CAPTCHA_REG: 69,        // 注册验证码（r69）
  MARRIAGE_INFO: 50,      // 婚姻信息（r50）
  MARRIAGE: 46,
};

/** 逻辑域 → 该域包含的命令字（文档/校验用） */
export const DOMAIN = {
  heartbeat: [CMD.HEARTBEAT, CMD.MAP, CMD.BROADCAST, CMD.MAP_UPDATE],
  auth: [CMD.STRING_TABLE, CMD.SESSION_CHECK_58, CMD.CAPTCHA_REG, CMD.SERVER_LIST, CMD.LOGIN, CMD.CREATE_PLAYER, CMD.MAIN_LOGIN, CMD.ZONE_LOGIN, CMD.SESSION_CHECK, CMD.VERSION_CHECK, CMD.ACCOUNT_OP, CMD.CAPTCHA, CMD.REGISTER],
  movement: [CMD.MOVE, CMD.WORLD_MAP],
  battle: [CMD.BATTLE_START, CMD.BATTLE_ACTION, CMD.BATTLE_AUTO, CMD.BATTLE_END, CMD.BATTLE_REPORT, CMD.ATTACK],
  item: [CMD.ITEM_OP, CMD.ITEM_USE, CMD.ITEM_DETAIL, CMD.INVENTORY_LIST, CMD.EQUIPMENT, CMD.WAREHOUSE, CMD.MERCHANT, CMD.MERCHANT_ALT, CMD.SHOP, CMD.SHOP_ENTER, CMD.SHOP_LEAVE, CMD.SHOP_FARM, CMD.GEM, CMD.AUCTION],
  character: [CMD.SKILL_DETAIL_79, CMD.RANK_LIST, CMD.AUCTION_SEARCH, CMD.ITEM_OP, CMD.ACTIVITY, CMD.ATTRIBUTES, CMD.PROFILE],
  social: [CMD.ARENA_OPPONENTS, CMD.TEXT_88, CMD.TEXT_89, CMD.MARRIAGE_INFO, CMD.LIST_23, CMD.LIST_24, CMD.LIST_25, CMD.LIST_26, CMD.RANK_48, CMD.RANK_52, CMD.ARENA_INFO, CMD.ARENA_DETAIL, CMD.NATION_TEXT, CMD.NATION_INFO, CMD.NATION, CMD.MAIL, CMD.MERCENARY, CMD.PET, CMD.TASK, CMD.QUERY_28, CMD.MARRIAGE],
};

/** 数值 → 名字（日志/断言用） */
const BY_VALUE = new Map();
for (const [name, value] of Object.entries(CMD)) {
  if (!BY_VALUE.has(value)) BY_VALUE.set(value, name);
}

/** 数值 → 名字；未登记返回 'R<num>' */
export function nameOf(r) {
  const n = Number(r);
  return BY_VALUE.get(n) || `R${Number.isFinite(n) ? n : '?'}`;
}

/** 数值 → 逻辑域；未登记返回 'unknown' */
export function domainOf(r) {
  const n = Number(r);
  for (const [domain, list] of Object.entries(DOMAIN)) {
    if (list.includes(n)) return domain;
  }
  return 'unknown';
}

/** 该命令是否属于某域 */
export function isDomain(r, domain) {
  return (DOMAIN[domain] || []).includes(Number(r));
}

/** 全部已登记命令（调试/文档生成用） */
export function allCommands() {
  return Object.entries(CMD).map(([name, value]) => ({
    name, value, domain: domainOf(value),
  }));
}
