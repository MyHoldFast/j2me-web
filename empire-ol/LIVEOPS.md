# 运营系统 API（商店 / 任务 / 邮件 / 社交 / 竞技 / 拍卖 / 账号 / GM）

与 J2ME 的 `/m/h` 协议并存。新 Web/WS 客户端、GM 后台、客服工具统一走
`/api/*` JSON 接口。所有玩家作用域接口需要 `Authorization: Bearer <token>`
（token 从 `POST /api/auth/login` 获取），且只能操作 token 所属账号下的角色；
`admin` / `cs` 角色可以越权。

错误统一为 `{ "ok": false, "error": "..." }`，HTTP 状态码表达语义：
`400` 参数/业务错误，`401` 未登录，`403` 无权限，`404` 不存在，`429` 限流。

## 账号

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | `{un,pwd}` → `{token,uid,role,players}` |
| POST | `/api/auth/logout` | 撤销当前 token |
| POST | `/api/auth/forgot` | `{un}` → 生成 15 分钟一次性验证码；`EMPIRE_SHOW_RESET_CODE=1` 时响应带 `code`（仅开发） |
| POST | `/api/auth/reset` | `{un,code,pwd}` 重置密码 |
| GET | `/api/me` | 当前 token 的账号/角色 |
| POST | `/api/account/password` | `{un?,oldPwd,newPwd}` 改密（会轮换会话 key） |
| POST | `/api/account/rename` | `{pid,name}` 角色改名 |
| POST | `/api/account/delete` | `{pid}` 删除自己的角色 |

J2ME 侧：`r64` 删角（需 `un/key`）、`r68 op=1` 改密 / `op=2` 改名。

## 经济与商店

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/shop?pid=&map=` | 商店列表（含玩家持有数） |
| POST | `/api/shop/buy` | `{pid,defId,count,map?,ref?}`；同 `ref` 幂等 |
| POST | `/api/shop/sell` | `{pid,defId,count,map?,ref?}`；50% 回收价 |
| GET | `/api/ledger?pid=&limit=` | 金币余额 + 最近账本 |

金币一律经 `economy.js` 记账；战斗、任务、邮件、拍卖、GM 发放都写 `goldLedger`。
J2ME 侧：`r80` 列表，`r94 op=1` 买 / `op=2` 卖 / `op=4` 拍卖撤单。

## 任务

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/quests?pid=` | 全部任务及状态 `available/active/done/claimed` |
| POST | `/api/quests/accept` | `{pid,id}` |
| POST | `/api/quests/claim` | `{pid,id}`，必须 `done`；奖励幂等 |

内置任务：1001 初次狩猎、1002 山贼清剿、1003 备药、1004 野猪威胁。
`r33` PvE 胜利时按怪物定义 id 自动推进击杀任务，掉落入包时推进收集任务。
J2ME 侧：`r107` 返回真实任务列表。

## 邮件

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/mail?pid=` | 收件箱 |
| POST | `/api/mail/read` | `{pid,id}` |
| POST | `/api/mail/claim` | `{pid,id}` 领取附件（金币+物品），幂等 |
| POST | `/api/mail/send` | `{pid,title,body,gold?,items?,fromPid?}`；玩家发附件需 `fromPid` 且从该角色扣除 |

J2ME 侧：`r47` 邮件列表。

## 好友 / 公会 / 国家

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/friends?pid=` | 好友列表 |
| POST | `/api/friends/add` | `{pid,targetPid}` |
| POST | `/api/friends/remove` | `{pid,targetPid}` |
| GET | `/api/guilds` | 公会列表 |
| POST | `/api/guilds/create` | `{pid,name}` |
| POST | `/api/guilds/join` | `{pid,guildId}` |
| POST | `/api/guilds/leave` | `{pid}` |
| GET | `/api/nations` | 国家列表 |
| POST | `/api/nations/create` | `{pid,name}` |
| POST | `/api/nations/join` | `{pid,nationId}` |
| POST | `/api/nations/leave` | `{pid}` |

J2ME 侧：`r45/46` 好友（原雇佣兵窗口）；`r83/r84/r85` 国家文本/成员/成员列表。

## 宠物 / 竞技场 / 拍卖 / 宝石

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/pets?pid=` | 宠物列表 + 图鉴 |
| POST | `/api/pets/adopt` | `{pid,defId,name?}`，最多 5 只 |
| POST | `/api/pets/active` | `{pid,petId}` 出战 |
| POST | `/api/pets/feed` | `{pid,petId,gold?}` 金币换经验 |
| POST | `/api/pets/combine` | `{pid,pet1,pet2,type?}` 宠物融合 |
| POST | `/api/pets/fusion/remove` | `{pid,petId,slot}` 拆解融合位 |
| GET | `/api/arena?pid=&limit=` | 队列 + 积分榜 + 我的排名 |
| POST | `/api/arena/queue` | `{pid}` 排队并尝试匹配（等级 ±5） |
| POST | `/api/arena/leave` | `{pid}` 退出队列 |
| GET | `/api/rank?limit=` | 积分榜 |
| GET | `/api/auction?status=open` | 挂单列表 |
| POST | `/api/auction/sell` | `{pid,defId,count,price}` |
| POST | `/api/auction/buy` | `{pid,listingId}`；5% 交易税 |
| POST | `/api/auction/cancel` | `{pid,listingId}` 退回物品 |
| GET | `/api/gems?pid=` | 宝石库存 |
| POST | `/api/gems/combine` | `{pid,type,level}`；3 颗同级 → 1 颗高一级 |

### 求购单自动撮合（12-13）

玩家发布求购（r=92 type=2 / `auction.placeOrder`）时金币进入托管。现在：

- 卖家上架 **fixed** 且存在「同物品、同数量、托管 ≥ 挂单价」的求购单 → 立即成交；
- 发布求购时已存在「同物品、同数量、价格 ≤ 求购总价」的 fixed 挂单 → 立即成交；
- 成交价 = 卖家挂单价，求购总价的差额退回买家；
- 只做**整单匹配**（数量不同不拆分；竞价单不走这条路径）；
- 买家离线也能成交：物品/退款写入角色数据并落库（`index.js` 注入 persister）。

### 结婚 / 婚礼 / 祝福

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/weddings?pid=` | 婚礼列表 + 我的婚姻/婚礼摘要 |
| GET | `/api/marriages?pid=` | 我的婚姻 + 待处理求婚 |
| POST | `/api/marriages/propose` | `{pid,targetPid,style?}` 求婚 |
| POST | `/api/marriages/accept` | `{pid,fromPid}` 接受求婚 |
| POST | `/api/marriages/reject` | `{pid,fromPid}` 拒绝求婚 |
| POST | `/api/marriages/divorce` | `{pid}` 自助离婚 |
| POST | `/api/weddings/marry` | 管理员：`{hostPid,spousePid,style?}` 建立婚姻 |
| POST | `/api/weddings/divorce` | 管理员：`{pid}` 离婚并清空双方配偶 |
| POST | `/api/weddings/apply` | `{pid,style,slot}` 加入或主持（399 金） |
| POST | `/api/weddings/bless` | `{pid,weddingId}` 祝福（同一场只计一次） |
| POST | `/api/weddings/invite` | `{pid,targetPid}` 邀请宾客 |
| POST | `/api/weddings/ready` | `{pid}` 宾客准备 |
| POST | `/api/weddings/start` / `vows` / `candy` / `restart` | 仪式阶段 |

`/companion` 玩家页已移除：玩家功能必须在 J2ME 客户端内（宠物融合走
`xcombinepet`，婚礼走 `xwedding_*`，国家建筑走 `xcountrybuild` 等）。
婚姻玩家入口是客户端聊天命令：`#marry/#propose/#accept/#reject <角色名>`。
下面的 `/api/*` 仅保留给创作台/运营后台，不再作为玩家入口。

PvP 结算（`r35` 开局 + `r30/36` 回合 + `r33` 结束）服务端权威：胜方 +10 积分，
负方 +2，金币走账本。J2ME 侧：`r43/r44` 宠物、`r48/r49/r52` 排行/竞技场、
`r95` 拍卖、`r96` 宝石。

## 工单

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/tickets/create` | 玩家 | `{pid,title,body}` |
| GET | `/api/tickets?status=` | 玩家/客服 | 玩家只看自己的 |
| POST | `/api/tickets/reply` | 玩家/客服 | `{id,text}`；`by=player` 时置回 `open` |
| GET | `/api/admin/tickets?pid=&status=` | admin/cs | 全部工单 |
| POST | `/api/admin/tickets/reply` | admin/cs | `{id,text}` |
| POST | `/api/admin/tickets/close` | admin/cs | `{id}` |

## GM / 客服后台

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/overview` | 玩家数/在线/liveops 统计/金币总量 |
| GET | `/api/admin/players?q=&page=` | 玩家分页检索（已有） |
| GET | `/api/admin/player?pid=` | 角色 + 账号状态 + 账本尾部 + 快照 |
| POST | `/api/admin/ban` | `{pid,banned,reason?}` 封禁/解封 |
| POST | `/api/admin/grant` | `{pid,gold?,items?,reason?}`；发放前自动快照 |
| POST | `/api/admin/mail` | `{pid,title,body,gold?,items?}` 补偿邮件 |
| POST | `/api/admin/snapshot` | `{pid}` 手动快照（每角色保留 20 份） |
| GET | `/api/admin/snapshots?pid=` | 快照列表 |
| POST | `/api/admin/rollback` | `{pid,snapshotId?}` 回滚到快照 |
| GET | `/api/admin/audit?limit=` | 审计日志（最近 2000 条） |
| POST | `/api/admin/broadcast` | `{channel,text}` WS 广播（已有） |

封禁会在登录（`-115`）和 `requirePlayer` 守卫处生效；已有 token 也会被后续
游戏请求拒绝。管理操作写 `liveops.state.audit`，便于追责与回滚。

## 客户端动作（r91 / 心跳命令队列）

- `r=91` 是**活动窗口**（`cq`：Date/Title），不是技能；技能是 `r55/r79/r92`。
- 活动/任务条目来自 `catalogs.quests` + `catalogs.activities`。
- 客户端点击「Enter event map」会把 `ce type15`（`e=4, j=条目 id`）放进
  `r=12` 的 `d` 队列；服务端在 `handleHeartbeat` 里执行：
  任务可接则接、可领则领；活动可领则领，否则进入活动。
- 另外支持 `ce type4` 扩展动作（`e`=动作码，`m`=主参数）：
  1 接任务 / 2 领任务 / 3 读邮件 / 4 领邮件 / 5 拍卖购买 / 6 撤单 /
  7 入公会 / 8 入国家 / 9 领活动。
- 动作执行后立即落库；客户端下次拉 r91/r107/r47/r95 就能看到新状态。
  HTTP 客户端没有推送，只能靠面板轮询刷新。

## 内容包（V2）

```bash
cd server
npm run content:check                 # 校验 .data/world.json
npm run content:check -- content/world.v2.json
npm run content:export                # 导出当前内容到 content/world.v2.json
EMPIRE_CONTENT_FILE=content/world.v2.json npm run dev
```

完整字段见 `CONTENT.md` 开头的 V2 示例；校验覆盖怪物组/任务/掉落/商店/
NPC/地图摆放的所有 id 引用。

## 会话 / 设备

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/auth/sessions` | 当前账号的 token 列表（脱敏） |
| POST | `/api/auth/sessions/revoke-all` | 撤销该账号全部 token |

改密/重置密码会自动撤销该账号所有 token。

## 聊天

- WS `chat` 帧经过长度/控制字符/敏感词过滤（`EMPIRE_CHAT_BLOCK_WORDS`）。
- 禁言：`POST /api/admin/mute {pid,seconds}`，`{pid,unmute:true}` 解除；
  WS `system:gm` 只有 admin/cs 可订阅，工单创建会广播到这里。
- 历史：`GET /api/chat/history?channel=chat:global&limit=50`。

## 社交审批

- 好友：`/api/friends/request|accept|decline`（旧的 `/add` 仍保留）。
- 公会：`joinMode=approval` + `/api/guilds/apply|approve|rank|mode`；
  `memberRanks` 支持 leader/officer/member。
- 国家：`/api/nations/apply|approve|tax`；支持 `taxRate` 0..0.5。

## PvP 赛季 / 防互刷

- 匹配按等级 + 积分接近度；排队 10 秒后放宽等级、20 秒后放宽积分。
- 同一对玩家 24h 内：前 2 场积分倍率 1，3-4 场 0.5，之后 0。
- 赛季：`GET /api/arena` 返回 `season`；
  `POST /api/admin/season/start {name,durationDays,resetPoints}`；
  `GET /api/admin/season/history`。

## GM 控制台 / 复核

- 浏览器打开 `http://127.0.0.1:18790/gm`，用 admin/cs 账号登录。
- 高额补发（`EMPIRE_GM_APPROVAL_THRESHOLD` 金币以上）会生成审批单：
  `GET /api/admin/approvals`、`POST /api/admin/approvals/approve {id}`；
  同一个人不能自我复核（除非显式 `allowSelfApprove`）。

## 邮件 / 技能 / 经济

- 邮件默认 30 天过期（`EMPIRE_MAIL_TTL_MS`）；`POST /api/mail/claim-all` 一键领取。
- 技能：`GET /api/skills?pid=`、`POST /api/skills/learn`、`POST /api/skills/slot`；
  战斗回合会校验蓝耗与冷却。
- 经济：`GET /api/economy/summary?pid=` 返回账本收支、每日额度、风控标记。

## 数据与扩展

- `liveops.json`：公会/国家/拍卖/工单/找回码/快照/审计。
- 角色自身数据仍在 `accounts/players`（JSON 或 PostgreSQL JSONB）。
- 多实例部署前需要把 liveops 集合拆到 PG/Redis，并给拍卖/竞技场队列加锁。
- 找回验证码目前只生成并返回（开发模式），生产要接短信/邮件网关。
