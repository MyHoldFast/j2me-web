// 家园/温泉数据（r=51 type=1 仓库 / type=2 温泉；r=52 温泉可领物品）。
//
// 客户端只有这两个请求构造点（全工程无第二处 r=51/52）：
//   ai.a((byte)1) → r=51&type=1&pid（bi.java:9026 浏览家园仓库）
//   ai.a((byte)2) → r=51&type=2&pid（bi.java:9075 升级温泉）
//   ai.I()        → r=52&pid（bi.java:9082 领取温泉物品）
// 响应：ai.m @ ai.java:2976（bt）/ ai.l @ ai.java:2951（id+名称列表）。
export const SPA_ITEMS = [
  { id: 20001, name: '金创药' },
  { id: 20002, name: '凝神丹' },
];

export function homeOf(player) {
  if (!player) return null;
  if (!player.home || typeof player.home !== 'object') {
    player.home = { warehouseLevel: 1, spaLevel: 1, lastSpaDay: '' };
  }
  player.home.warehouseLevel ||= 1;
  player.home.spaLevel ||= 1;
  if (player.home.lastSpaDay == null) player.home.lastSpaDay = '';
  return player.home;
}

/** 温泉每日领一次；返回结果（由 xcommands 包成统一响应）。 */
export function claimSpaItem(player, id, addItem) {
  const h = homeOf(player);
  if (!h) return { ok: false, reason: 'no_player' };
  const def = SPA_ITEMS.find(x => Number(x.id) === Number(id)) || SPA_ITEMS[0];
  const day = new Date().toISOString().slice(0, 10);
  if (h.lastSpaDay === day) return { ok: false, reason: 'already_today', defId: def.id };
  addItem(player, def.id, 1);
  h.lastSpaDay = day;
  return { ok: true, defId: def.id, name: def.name, count: 1, day };
}
