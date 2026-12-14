# 烬野 / Emberwild 逆向复活进度

## 最新进展（2026-12-14 续：国家邀请/踢人真机闭环 + 心跳尾部聊天通道）

### 1. 国家邀请：客户端请求窗是死代码 → 改走聊天命令

- 逆向确认：`ce type41`（`l`=邀请者、`m`=被邀请者，`ce.java:544`）解析后会
  `ce.b(ce)` 进 `ce.d`；但把 `ce.d` 变成可见请求列表的 `bi.q()`
  （`bi.java:5407`）**没有任何调用点**，窗口 69/70 与其中的
  `xcountryacceptinvite <l>`（`bi.java:5401`）全是死代码。
- 服务端补齐：`social.inviteNation` / `acceptNationInvite` / `kickNationMember`；
  `xcommands` 新增 `xcountryacceptinvite`（短别名 `xi <邀请者pid>`）、
  `xcountrykick`（短别名 `xk <pid>`，客户端菜单 `av.d(356)` 发长名）。
- 邀请时同时下发聊天提示「国家「X」邀请你加入，聊天输入 xi <id> 接受」；
  接受/踢人都同步 `pushNationInfo`，客户端国家 id/官阶/名字实时变化。

### 2. ★ 心跳尾巴本来就能带聊天/命令段

- `ai.k` 解析完 r=12 的 ce 命令后还会调 `ai.u(dis)`（`ai.java:4463`），
  格式与 r13 bit1024 聊天段一致。以前没利用，导致 `push.notify/control`
  只能等换图（r13 一轮加载结束后客户端不再请求）。
- 现在 `handleHeartbeat` 把 `chatSegmentFor` 追加到响应尾部：
  邀请提示、国家命令、竞技配对通知等都在 ≤10s 内到达客户端。
  真机验证：`xi 24` 接受后客户端下一次心跳就出现 `bG=1/bI=1/bH=测试国`；
  `xk 1000` 踢人后客户端 `bG=0/bI=0/bH=""`。

### 3. 单 token 命令被客户端静默丢弃（真机踩坑）

- `bi.b(String)` 第一行 `if (arr.length < 2) return;`（`bi.java:19239`），
  所以 `xreset_country`、`xfullupdate` 必须带占位参数（`xreset_country 0`）。
  之前踢人后客户端国家不消失就是这个原因。

### 4. 测试

- 新增 `server/test/nationInvite.test.js`；`marriage-chat` / `regression-audit`
  / `nation-push` 按「通知在心跳尾部」调整断言。
- 全量：**698 单测（697 通过 + 1 PG 跳过）**，`content:check` 保持通过。

---


## 最新进展（2026-12-13 续：推送通道接入 + NPC 菜单打通）

承接上午的回归调研，这一轮把「后端有、客户端没入口」的系统真正接上，并破解了 NPC 菜单。

### 1. A 线：xalter 推送通道（`server/src/push.js`）

- 新增**定向推送队列**（每人上限 20、15s 去重、90s TTL、消费即丢），随 r13 bit1024 下发，
  分两类：`notice`（聊天泡泡文本）与 `control`（`xalter*` 命令，客户端不显示、直接执行）。
- **弹窗闭环**：`xalteropenmail <mailId>` → 客户端回头发 `r=88&df=0&m1=5&m2=<id>`
  （bi.java:19270-19279 → ai.java:1648-1652）→ 服务端回邮件正文
  （`handleTextMessage` 新增 m1=5 分支，`ai.b(byte[],StringBuffer)` @ ai.java:4155 是 **readUTF**）。
  于是 GM 补发、拍卖成交这类事件能**当场弹给玩家**，不再只躺在邮箱里。
- 接线：`mail.send(..., {popup:true})`、`gm.sendMail`（带金币/附件默认弹窗）、
  拍卖（被超价退款 / 有人出价 / 成交到账）与公会科技、国战结算 → 定向通知。
  客户端不在主场景（`b != 10`）时会忽略开信命令，所以重要事件同时落邮件兜底。
- ★ **纠正上一轮的错误结论**：`xalterplayer` 改不了金币——`bx.a(byte,int)`
  （bx.java:980-998）只认 attr 30(`bn` 状态位)/32(`bB` 换装位图)/113(`bC`)，
  其它 `return false`。数值纠偏只能重新下发窗口，`push.setAttr` 已按白名单拒绝。

### 2. 邮件 id 必须是 i32（查出的真缺陷）

`mail.js` 过去用 `mail_<base36时间>_<seq>` 字符串 id，协议侧再 `replace(/\D/g,'')` 剥数字；
base36 时间戳本身含数字 → 数字 id 会撞（点 A 读到 B），且客户端
`xread_mail`/`xalteropenmail` 都是按整数解析的。改为持久化单调整数
（`liveops.state.mailSeq`），`numericId()` + `sameId()` 兼容历史字符串存档。

### 3. B 线：NPC 菜单文法破解（PROTOCOL.md §12）

- 拿到 `ba` 实体的逐字段线上格式（`ba.a(dis,1)` @ ba.java:137-240）并写了 JS 复刻解析器，
  对拍要求「字节恰好消费完」——结论：**服务端 `baSegment` 一直是对的**，菜单不是格式坏掉。
- 三组条目的真实语义（bp.java:835-935）：
  `options(o/p/q/r)` = **type-31 节点**，选中执行 `ai.C(p)`，**p 是怪物组 id**；
  `extra(s/t/u/v)` = **type-40 节点**，选中执行 `bi.a(t)` 打开**客户端内置窗口**；
  `actions(i/j/k/l/m/n)` = type-9 节点。
- **病根**：旧实现把 `q` 当「语义标记」填 1/2/3，而闸门是 `q==0 ? 可见 : az.h(q)==r`
  （bp.java:1394 / az.java:426 读客户端任务状态位图）→ 条目被闸门吞掉；
  同时把商店/任务 id 塞进 `p` → 点下去会拿商店 id 去开战。
  现在 `world.npcMenuRows()` 统一生成：`q` 恒为 0、`p` 只放本图怪物组 id，
  并补上了 `placements.objects(kind=npc)` 分支（此前那条分支完全不生成菜单，
  而同一 NPC 若同时出现在 npcs 与 objects 里，走的正是 objects）。
- 内置窗口代号表（bi.java:5605+）：49=家园仓库、50=温泉、44=婚礼列表、
  45/52=婚礼日记、20/33/34/32=各内置窗、40/41/43=r46/r45/r47 请求。
  → 老客户端的入口不用新造 UI，NPC 挂 `windows:[{name,code}]` 即可。
- 内容：`monsterGroups[1]` 补名「荒野狼群」，守林人加 `attackGroupIds:[1]`，
  内置图守林人加「野猪林·挑战」。

### 4. 又挖出一个静默覆盖（这次是真因）

改了上面所有东西后，r13 里**仍然看不到菜单条目**——原因是运行内容的优先级：
`EMPIRE_CONTENT_FILE` > `.data/world.json` > 内置默认，且**连着 PG 时启动会被
`world.applyDbMaps()` 用库里的旧地图整体覆盖**（创作台写入路径）。
两处都是静默生效，谁都不报错。现在：
- `WorldStore.driftWarning()`：内容包比运行文件新 → 启动告警（实测抓到 132h 的旧 dump）；
- 新增 `EMPIRE_WORLD_SOURCE=content` 显式忽略库内地图（不删数据），默认模式下
  启动会打 `[world] 运行内容以 PG 的 N 张图为准…`；`.env.example` 已注明。
- 用 `EMPIRE_WORLD_SOURCE=content` 重启后，真响应字节里确认出现
  内置图的 `野猪林·挑战` 与内容包的 `荒野狼群`。

### 5. 任务系统的客户端侧模型（PROTOCOL.md §13）

顺着 §12 往下挖，发现客户端把**任务状态存在自己身上**，服务端要靠 r13 两个段位驱动：

| value | 位 | 客户端 | 本轮动作 |
|---|---|---|---|
| 4 | bit2 | `case 4` 整块 `read(byte[1000])` → `az.ak` 状态位图（ai.java:5195） | **新增** `questFlagSegment()`：2 bit/任务，`bit0=已接 az.d`、`bit1=已完成 az.a`（az.java:356-372/411-424）；`available→0 / active,done→1 / claimed→3` |
| 8 | bit3 | `case 8` → `az.aj` **已接任务列表**（ai.java:5158-5192，最多 10 槽） | **改错**：这一段过去被我们当成「NPC 列表」写 `npcEntity`，客户端却按 az 轻格式解析 → `aj` 里全是垃圾条目。新增 `questListSegment()`（逐字段照抄 `az.a(dis,true)`，az.java:304-410） |

- BASE 段集补上 value 4，并把段表改成 `[2,'questflags'] [3,'quests']`；
  菜单分支依据（bp.java:863-870）：已接未完成→交付(2)、已接→进度(4)、未接→可接(3)、已完成→不列。
- 内置图 1 的「商人」补成 bit13 的 ba 实体：它此前只挂在 bit3，
  也就是说**在地图上根本不可交互**（bit13 才是实体段）。
- 对拍测试 `test/quest-protocol.test.js`（5 项）：位图打包不串扰、az 轻格式字节恰好消费完、
  10 槽上限、接任务后 r13 bit2/bit3 真下发。

**接任务最后一环也打通了**（PROTOCOL.md §14）：
- 定义下发：`bit14` → `ba.a(dis,2)`，客户端 `ai.a(az)` 注册进 `ai.bH` + `ba.c` 当菜单源
  （ba.java:236-243）。不注册的话 `az.a(2,id)` 直接 `return -3`。新增 `missionSegment()`（az 全量）。
- 状态迁移：`ce type12 / e=82` → `az.a((byte)m, i)`（ce.java:1155-1166），
  12 字节布局 `[0]=12 [1..4]=l [5..8]=m(mask) [9]=e [10..11]=i`（ce.java:2206-2212）；
  `mask=2` 接任务（客户端自己放进 `aj`、置位、刷新）、`mask=8` 完成/交付。
  新增 `ceMissionCommand()` + `heartbeatCommands()`；`quests.accept/claim` 成功后
  `push.mission(pid,id,2|8)`，心跳命令块一次性下发（head 仍 12）。
- 于是 `options.p` 不必再被任务占用——`options` 只服务进战，任务走「bit14 定义 + type12 命令」。
- `test/mission-accept.test.js`（6 项）：12 字节布局、az 全量逐字节对拍、按 NPC 分组、
  接取/交付命令真出现在心跳里且不重复、bit14 真下发。

### 5.5 r20 背包窗数据源（PROTOCOL.md §15）

`bi.b case 20` 非 100 分支 → `ai.w` → `ai.b(dis,Vector)` 的 **cf 行**（ai.java:2631-2662）。
布局本来就是对的（`cfListResponse`），坏在数据源：一直返回地图静态 `cfItems`，
玩家捡到的东西在背包窗里看不到。现在改成**玩家真实背包**
（`a`=行 uid、`b`=defId、`c`=名字、`e`=描述、`h`=数量，其余 0；`l..q/k/s` 的渲染语义未核实不猜）。
`test/bag-window.test.js`（3 项）：cf 行逐字节对拍、真实背包替代静态清单、空背包不打不开窗。

### 5.6 三币种：账本 + 兑换 + 增量回推（PROTOCOL.md §16）

- 客户端三币种 = `bv` 的 attr **15/16/17**（`bv.J/K/L`），`bv.a(byte,int)` 是**增量**语义。
- 回推通道就是 #8 的 `x` 命令：`xalter_money1/2/3 <delta>` → `ai.g.a((byte)15/16/17, n)`
  （bi.java:19506-19525，命令名来自字符串表 349/350/351）。
- 兑换：`xexchangemoney1to2/1to3/2to3 <金额>`（bi.java:18908-18912，窗口 66/67/68）；
  客户端只发金额 → **汇率是纯服务端策略**（1 金 = 100 银 = 10000 铜）。
- 实现：`push.moneyDelta/drainMoney`（同周期合并）、`economy.moneyOf/recordMoney/exchange`
  （任一币种不足则整体失败）、`recordGold` 自动回推金币增量、r65 登录推绝对余额。
- `test/three-currency.test.js`（7 项：原子性、三档兑换、增量推送、合并、登录同步、&cmd=）。

### 5.7 任务进度 / 奖励字段 / 背包增量（PROTOCOL.md §14.4–14.5、§16.5）

- **进度增量**：`ce type12 / e=99` → `ai.a(entity, 目标id, 增量)`（ai.java:785-838），
  客户端自己 `az2.s += 增量`（上限 99）并刷新 "x任务名 目标(当前/需求)"。
  `onKill/onItemGain/onTalk/onVisit` 全部自动排队（同一目标按心跳周期合并）。
- **奖励字段**：`J`=经验、`K`=银币、`L`=铜币、`ah`=声望、`ai`=国家贡献、4 组物品奖励
  （`B/al/C`…`H/ao/I`，负数=可选奖励）；`p` 落在物品 id 段还会画物品图标。
  ★ az **没有金币字段**——金币仍走 `grantGold` + `xalter_money1`。
- **背包增量**：`xalter_bag_change <defId> <负增量>`（bi.java:19526-19530 → am.a），
  `items.removeItem()` 自动镜像；只支持负增量，新增物品仍走 bit4 整段。

### 5.8 背包窗显示修正 + 新增物品增量（PROTOCOL.md §15.1–15.2）

- `bi.z()`（背包窗渲染）读 `cf.s` 当状态位：**0=Unread**、2=已接收、3=已删除、4=已拒收
  → 我们一直传 0，所以**每件物品都带 "(Unread)"**；`cf.r` 是获得时间，传 0 显示 1970。
  现在 `items.addItem` 记 `at`，`cfListResponse` 写 i64 时间，`s` 固定 1。
- `ce type14 / e=1` 是**加物品**的增量命令（`f>0 → am.a(itemDef,count)`，f 是 i8），
  与只能扣的 `xalter_bag_change` 互补；`items.addItem` 自动排队，按 127 拆条、按 defId 合并。

### 5.9 邮件 id 宽度修正（PROTOCOL.md §15.3）

- `be` 行是 `[u8 a][utf c][i32 b]`，`a` **只有 1 字节且有符号**（255→-1 是特殊项）。
  #10 把 id 改成 epoch 整数（~17 亿）→ 截断成垃圾，客户端回读必失败；
  更早的 `mail_xxx` 字符串则剥数字撞号。
- 现在 `nextId(player)` 取「本角色 1..254 最小未占用序号」，`b` 改为未读标记
  （已读 0 / 未读 1，客户端显示 "N Unread"）。历史字符串 id 仍能用 `numericId` 命中。
- `test/mail-protocol.test.js`（3 项：id 宽度、未读标记、整数/字符串双命中）。

### 5.10 `bu` 物品行两个 16 位陷阱（PROTOCOL.md §15.4）

- 物品 id 客户端用 `av.c(short)` 读 = **u16**；我们的 `i16()` 直接 `writeInt16BE`
  → 32768..65535 的 id 会抛 RangeError/写错值。改为按 `& 0xffff` 截断再转有符号。
- `bu.k` 过期时间：客户端 `-1 = 永久`，否则 `now ± k`（分钟/天）→ 我们默认 0
  等于「立即过期」。默认改为 **-1**。
- 顺带核了 `bu.w()` 的类型推导（27→3、28→5、12..25|36→1、29..31|35→4、其余→2），
  `buItem` 的分支与此一致（r80 商店行、背包、邮件附件共用这条写手）。

### 5.11 双扣/双加修复：客户端本地事务的静默边界（PROTOCOL.md §17）

- 抓到：`ce type15 e=6` 在客户端是**完整本地事务**（`ce.java:1446-1471`：先扣 15/16/17 三币、
  再本地加物品），之后才上报；我们上一批加了三币回推 + `ce type14` 加物品回推 →
  这条路径会**双扣 + 双加**。
- 修法：`push.inSilence(pid, fn)`（可嵌套、异常安全）；`activities.dispatchCommands` 的
  type14/15 整体包在静默里（只落账本、不回推）；服务端/HTTP 发起的变更照常回推。
- 已知口径差：客户端按「金→银→铜」三段拆价，服务端 `shop.buy` 仍单扣 gold →
  不会再双扣，但两端余额可能不同步（重登才对齐）。下一步要把服务端计价改成三段拆分。

### 5.12 商店三段价对齐（PROTOCOL.md §17.3）

- 商店条目 `cb` 尾部就是 `i32 as/at/au`（金/银/铜，ai.java:4027-4062），
  客户端购买时**直接扣这三个数**（ce.java:1419-1445），不自己拆价。
- 旧实现 r76/108 发 `m.merchants`（三段价全 0）→ 客户端认为 0 价，服务端却扣 `v1`
  → 显示价与实扣价分裂。现在 `handleMerchant` 从 `shopItems` 统一生成
  （`as=单价`、`at=au=0`），与 `shop.buy` 一致。

### 5.13 结算声明反作弊（PROTOCOL.md §18）

- 先把**公式一致性**钉死：客户端 `cr.java` 的 case 63/65/66/67/70/72 与 `FORMULAS.md`
  （助手 APK GameBattle）逐条同构（抵抗 ×150/(等级+12) 夹 0..75、命中 max(30,·)、
  `(100−抵抗)×AP×rand(95..105)/10000`、魔法用元素命中乘子、下限 1）。
  → 公式本体不用重写，`clientReplay` 已按同序掷骰。
- 动作类战斗命令 = `cr.java:500-535` 的 kind 映射 **51/53/54/55/56/58**。
- 新增 `clientReplay.verifyBattleClaim()`：默认只拒**可证明不可能**的声明——
  `ehp` 越界（<0 / >32767）、报胜但日志可解且非空却没有动作类命令；
  `EMPIRE_VERIFY_BATTLE=1` 时再加「报胜却不带日志」。拒绝回 `-113`，且在发奖/掉落之前，
  无副作用。
- 为在发奖前判定，把 r=33 的 `p` 解码块整体前移，并把 `bs/victory` 的声明提到 permit 之前。
- `test/anti-cheat-claim.test.js`（8 项）：动作表、纯函数边界、**合法胜利照常发奖**、
  作弊日志 -113 且不发奖、ehp 越界 -113、败退放行、严格模式空日志 -113、
  破甲 id 对齐（客户端 c(62)）。
- 顺带修属性口径：抵抗里的破甲在客户端是 **c(62)**（cr.java:1297/1312），
  我们原来用 helper 的 124 → `ID.ARMOR_PEN_CLIENT=62`，`resistOf` 优先 62、124 兜底。

### 5.14 真实样本验证 + 客户端属性口径（PROTOCOL.md §18.5）

- **真实 r=33 样本回归**：12-10 抓包里 53 条 r=33（49 条带 `p`），用 `bZ="0"` 解出 48 条，
  `verifyBattleClaim` 全量跑 **48/48 通过 = 零误判**；已内嵌成
  `test/real-battle-samples.test.js`（含「胜利局必含动作类命令」这条规则依据本身）。
- 53 条样本里 `ehp > hp` 一次都没有，但治疗技能可突破 → 只记录、不硬拒。
- 新增 `clientReplay.clientFighter()`：按 bv.java 复刻防御/护甲/等级口径
  （`(2*体质+敏捷)*5 + power` → 百分比放大 → + flat；非出战直取缓存），
  **仅供重放**，不动 PvP 平衡（那需要带属性快照的真机样本回归）。
- 重放升级为硬判还差三样：装备 power→attr 聚合语义、技能数值表、带属性快照的样本。

### 5.15 `bi.a(short)` 代号补全（PROTOCOL.md §12.3）

- 补齐 23/25/26/27/28/33/34/36/37/42/3999 的行为；其中：
  · **23 = 拍卖行列表窗**（类型 61，条目 `av.aq` = 我的寄售/寄售物品/我的订单/已购/代购/补给/最新成交，字符串 816-822）；
  · **32 = 见战斗/资料库**（`av.ar`，字符串 916/917）。
- ★ 但 **23 是半残入口**：窗口类型 61 的点击处理器（`bi.java:12268` → `bi.a(s,String,int)` @13064）
  按**主菜单标签**分派，`av.aq` 的拍卖标签没有分支 → 挂上 23 会打开一个点不动的列表。
  拍卖仍走 `/api/auction` + r=95 + `xalteropenmail` 通知。这条已写进协议文档，避免后人再踩。

### 5.16 响应抓包（补齐等价验证的数据源）

- 发现：现有抓包只有 `requests.jsonl`，而 r=33 的 `p/hp/ehp` **不含当时攻防数值**——
  这是「重放 vs ehp」等价证明无法完成的原因。
- 现在 `capture.response()` 也落 `responses.jsonl`（同 `EMPIRE_CAPTURE_DIR` 开关），
  实测 r=65/r=56 的响应字节已完整落盘。下一条真机样本就能形成
  「请求 r=33 + 同 pid 的 r13&b=2 / r87 响应」配对，用来还原属性输入。
- ⚠ 响应含会话 key，捕获目录仅限本机开发环境（已写进文档）。

### 5.17 `az` 前置条件 `d..o` 语义（PROTOCOL.md §14.6）

- 读通四参门禁 `bp.a(byte,byte,short,int)`（bp.java:452-586）与 14 参组装
  （bp.java:981-1013 / 771-792）：每组 = `code(i8) op(i8) param(i32) expected(i16)`，
  `code<=0` 该组不启用；`op`：**0=≥、1===、2=≤**，其它值恒 false。
- `code` 默认就是属性 id（`object.c(code)`），所以 10=等级、4=力量；
  特殊码：82=任务状态位、83=背包物品数、84/85/86=任务状态 1/2/3、
  87=已接、88=已完成、89=背包格数、108/110/111=全局条件（ai.T/K/G）。
  特例：code 13/14 且 expected=0 直接通过；code 94 + `ai.V()&&!ai.W()` 强制不通过。
- 服务端以前把三组写死 0（安全但功能缺失）。现在 `missionRow` 按真实字节序写三组，
  `questWireRow` 从内容字段生成：`minLevel→(10,≥)`、`requiresItems→(83,≥,道具id)`、
  `requiresQuest→(87,==,任务id)`；没有这些字段就写 0，不凭空造限制。
- `test/quest-prereqs.test.js`（3 项）：三组字节对拍、全 0 时门口恒通过、字段→条件映射与上限 3 组。

### 5.18 Top 菜单语义修正：r=56 是分类表、r=55 是排行榜（PROTOCOL.md §19）

- 读通触发链：`av.d(780)="Top"` → r=56 → 窗口 29 分类菜单 → 点分类发 r=55 →
  窗口 30 两列列表（name | value，20/页）→ 点行再换分类。
- **纠错**：以前 r=56 回 256 条 UI 文案（Top 会弹出 256 条乱分类）、r=55 回已学技能
  （点分类看到自己的技能）。UI 文案其实来自 JAR 资源 `/t4`、`/t5`（`bs.a/bs.b`），
  技能列表/详情走 r=91；客户端**从不发 r=79**（全码无 `"r=79"`）。
- 新增 `server/src/rankings.js`：分类表（等级/战力/金币/竞技场）+ 分页行；
  `handleStringTable` 改回分类表，`handleSkillList` → `handleRankList`（旧名留别名）。
- `test/rankings.test.js`（7 项）：r=56/r=55 逐字节对拍（consumed===total）、
  金币/等级/竞技场/战力口径、20 条分页与越界页、handler 端本角色出现在正确页。

### 5.19 游戏内寄售/拍卖闭环（PROTOCOL.md §20）

- 读通 r=92/r=93 的真实语义：r=92 是**寄售上架(type=1)/购买(type=2)确认**，
  `sl` 是 19 字节命令的 hex（数量、金/银/铜、物品 id）；r=93 是**寄售搜索**
  （type=1 我的挂单 / 2 按名搜索 / 3 翻页），**status 必须为 1** 客户端才开结果框。
- **纠错**：以前 r=92 被当成「技能学习/升级」（还开了个无鉴权写技能通道），
  r=93 回的是商店商品；现在改成真实实现：
  · type=1 → `auction.sell`（校验背包/绑定/价格）
  · type=2 → 按 (物品,数量,总价) 精确匹配 open 挂单 → `auction.buy`
  · 失败回 `status<0 + UTF`（客户端弹框）；UTF 在 status 判断前读，错误包也必须带。
- 三币种折算：`1 金=100 银=10000 铜`（economy.EXCHANGE_RATES）。
- `test/auction-in-game.test.js`（5 项）：r=92/r=93 逐字节对拍、我的寄售隔离、
  上架→搜索→购买闭环（扣物品/扣金币/给物品/挂单成交）、三币种折算、失败包消费完。
- **鉴权回归**：改名后 `middleware.GUARDS` 有 3 个键变 `undefined` 合并（等于丢鉴权）；
  已补 55/91/92/93/94，并加测试禁止 `undefined` 键。

### 5.20 寄售语义二修：求购单 / r=94 撤单 / r=95 kind（PROTOCOL.md §20.6）

- 继续读菜单与对话框，发现 5.19 的 `type=2` 也不对：
  · **Acquisition Agent (av.d(818)) = 发布求购**，不是立即买挂单；
  · 买挂单走 **r=94 op=3**（ao(88) 详情确认，mid=au.a），商店购买走 op=1；
  · **r=94 op=2 = 撤回自己的寄售**（av.d(839)，旧实现错接成「卖店」）；
    op=4 = 撤销收购（av.d(827)）。
- 挂单 id 改为数字串（`liveops.state.auctionSeq`）：客户端 `au.a` 是 i32，
  r=94 会原样回传当 `mid`；旧 `auc_...` 数据回退到列表序号。
- r=95 kind：1=我的求购(c)、2=某物品在售(b)、3=最新成交(c+b)、0=全部在售；
  行首 a=挂单 id、h=总价、d=数量、e=物品 id、f=单价、g=对方 pid。
- 求购单：`auction.placeOrder` 托管金币并登记（`matchable=false`），
  `r=95 type=1` 可查；**自动撮合尚未实现**，已在协议文档标注。
- `test/auction-in-game.test.js` 增至 7 项：求购托管、r=94 op=3 买挂单、
  r=95 三种 kind 逐字节对拍；`liveops.test.js` 的 op=2 改为撤单退回物品。

### 5.21 r=93 type=3 四字节过滤器（PROTOCOL.md §20.7）

- 读通筛选菜单：`av.aO`（byte[4]）→ `av.e()` 压包 → `r=93&type=3&value=<i32>`；
  四字节 = 部位(av.x) / 品质(av.u) / 等级段(av.v) / 货币(av.w) 的下标。
- 实现品质、等级段、货币三种过滤（部位映射未验证，暂只记录）；货币只支持金币，
  银币/铜币筛选必然为空。
- 删掉「空结果退回静态 itemDetails 样例」：客户端本来就会提示「没有寄售请求」，
  退回样例会让搜索/过滤结果失真。
- `test/auction-in-game.test.js` 增至 8 项：黄金/银币、等级段命中/落空、品质落空、空搜索结果。

### 5.22 心跳命令队列：type 4 绝对坐标 + type 12 布局（PROTOCOL.md §14.7）

- 用真机抓包统计 `d` 的真实类型分布：**1/2/4/12/50**；所谓 type 5 并不存在——
  `ce.i()`/`ce.b(byte[])` 都没有 case 5，现场看到的「5」是 type14 的 e 字段
  （`ce.b(byte e,byte f,byte g,int l,int m)` 固定 o=14，e=5 即「使用复活道具」）。
- **type 4 = 绝对格坐标**：`ce.b(e,f,pid,m)`（o=4）→ 客户端 `bx.b(e,f)` 直接设 bp/bq，
  br=bs=*24；真机样本 `0400000013 00002329 03 04 00`（l=19,m=9001,e=3,f=4）。
  以前只认 type 1/2，这条被丢掉 → 服务端位置落后、r=13 把角色拉回旧格。
- 补齐 `LAYOUTS[12]`（e=[9], i=[10..11], m=[5..8]，ce.java:2391），
  真机样本 `0c00450945200000` → l=19,m=4524357,e=32,i=0。
- `test/heartbeat-commands.test.js`（6 项）：真机样本字段对拍、type5 保持 unmapped、type4 落点、
  移动+绝对坐标混合（0xE5 压缩）、pid 不一致丢弃、type12 不当移动。

### 5.23 type15 子码 e=1/e=2 镜像（PROTOCOL.md §14.8）

- 读通 ce.java:1251-1478 的全部子码：1=按物品 id 买、2=按背包槽位卖、
  3=学技能、4=使用/装备、5=实体清理、6=按商店定义买。
- 补上 e=1（`shop.buy`，限定「当前地图商店真的在卖」）与 e=2（**j 是槽位**，
  先取 defId 再 `shop.sell`），两者仍在 `push.inSilence` 内，避免双扣双加。
- `test/silent-local-actions.test.js` 增至 7 项：e=1 买/ e=2 卖 的静默镜像、
  不在售 id 不凭空成交。

### 5.24 type14 e=5 复活道具（PROTOCOL.md §14.9）

- 客户端「使用复活道具」(av.d(113)) 用 `am.a((byte)92)` 找背包里 `D/F==92` 的物品，
  发 type14 e=5；但客户端执行分支 `case 5` 直接跳过——**必须服务端生效**。
- 服务端：`attr.revive(pct)`（hp<=0 时回 pct% 生命、清空状态）+ 消耗 1 个；
  活着用返回 `not_dead` 不消耗；没有 attr 92 的物品返回 null 不猜效果。
- powers 新增 `REVIVE_AFTER_BATTLE: 92`，attr.applyAttr 与 `ID.REVIVE` 同走 revive。
- `test/revive-item.test.js`（3 项）：复活成功/活着无效不消耗/普通药水不生效。

### 5.25 r94 op=1 是「买挂单」不是商店购买（PROTOCOL.md §20.8）

- 证据：op=1 的 mid = `bu.ae`，而 `bu.ae` **只在 r=93 搜索行**赋值（ai.java:6393）；
  商店 r=80 的 bu 不读 ae（ai.b @2667）。真正的商店购买走 ce type15 e=1/e=6。
- 服务端 op=1 改为与 op=3 共用挂单解析（id → au.a → pos 序号），不再调用 shop.buy；
  商店买卖仍由 type15 镜像通道处理。
- `test/liveops.test.js` 的 r94 用例重写：上架 → op=1 买下（扣钱/成交）→ op=2 撤单退回物品。

### 5.26 r94 op=4 撤销求购单（PROTOCOL.md §20.9）

- `av.d(827)`「Revoke the acquisition of」作用于 r=95 kind=1 的 `au` 行，
  而 kind=1 行首 `a` 就是求购单 id → op=4 先按求购单撤销（退还托管金币），
  找不到才回落撤挂单。
- `test/auction-in-game.test.js` 增至 9 项：求购托管 → r=95 kind=1 可见 →
  op=4 撤销并退回金币。

### 5.27 r95 行字段口径纠正（PROTOCOL.md §20.10）

- 按 `ao.f() @ao.java:136-183` 的列定义重写：`h`=剩余数量、`d`=需求数量、
  `e/f/g`=单价三币种、`a`=id、`c`=物品名、`b`=供货方名；
  服务端存总价，显示时按 `ceil(total/count)` 折单价。
- kind=3 纠正为「别人的求购单列表」（窗口标题 av.d(832)「Demand order」，
  列用 au.c 物品名），不是「最新成交」；之前按菜单文案 t4-822 猜错了。
- `test/auction-in-game.test.js` 的 r95 用例按新列定义重写（单价=总价/数量、
  kind3 列出所有 open 求购）。

### 5.28 type15 e=4/e=5 结论 + 进入活动地图落点（PROTOCOL.md §14.10）

- type15 e=4 = **使用技能**（`bv.e(j)` 取 bz；f=1 目标换成坐骑/宠物；attr 78=技能点），
  技能效果引擎未复刻，暂不镜像；e=5 = 「Close shop」本地清理，服务端无对应状态。
- 纠正一个易混点：`ce.java:859` 顶层 switch 的 `case 4/5` 是 **type** 4/5；
  type15 的 e=4/5 在 `case 15` 内部嵌套 switch（1248-1478）。
- 「Enter event map」：`ce.b(ah.f, ah.g, pid, ah.e)`（o=4）→ e/f 是格坐标、m 是**地图 id**；
  r91Rows 改为从内容 `enterMap/mapId` + `enterX/enterY` 生成，没配就发 0（客户端隐藏入口）。
- 修复 `isMap` 谓词：不能用 `world.getMap`（未知 id 回落到 maps[0]），
  改为真实地图 id 集合，活动/任务 id 不再被误判为地图。
- `test/activity-enter-map.test.js`（3 项）：r91 行字段、心跳 type4 进图 →
  r13 头 mapId/坐标、活动 id 不被误传送。

### 5.29 r=91 op=2/3 活动选项（PROTOCOL.md §14.11）

- op=2：返回内容 `options:[{id,label}]` 的 `(i,j)` 列表；客户端第一项自动加
  「取消」(-1)（bi.java:6774）。
- op=3：`&arg=<选项 id>` 提交；服务端记录 `player.activities[id].vote`，
  arg<=0 清空；非法选项/未知活动回 `k="操作失败"` 不写状态。
- `test/r91-options.test.js`（2 项）：mode2/mode3 逐字节对拍、提交与取消、非法选项。

### 5.30 type15 e=4 技能点加点镜像（PROTOCOL.md §14.12）

- 读通 e=4：技能窗 `av.d(57)` → `ce.b(4,...,<skillId>,pid)`（o=15）；
  执行时 `bv.e(j)` 取**已学**技能，`bz.c(实体)` 按 `(o/b)*(b+1)*b/2` 算升级成本，
  再调 attr 78（技能点）+ 三币 —— 是「技能点加点/升级」，不是施法。
- 服务端用 `skills.upgradeSkill` 在 `push.inSilence` 内镜像（校验已学/等级/技能点）。
- ★ 原版三角公式的具体倍率待真机 e=4 样本对齐（现有抓包没有 type15）；
  `test/silent-local-actions.test.js` 增至 9 项：升级成功扣点/未学技能不改数据。

### 5.31 r=30/36 回合包相位/回显（PROTOCOL.md §21）

- 读通 ai.m：head/round/bid/seconds/phase + ai.o 动作脚本 + ai.u 聊天；相位来自客户端
  引擎 cr.a() 的 1..5（3=双方无可用单位、2/1=单方、4=回合≥30、5=继续）。
- 12 不是相位，是「本次轮询无更新」哨兵；旧兜底包发 `round=0,seconds=0,phase=12`
  会把回合数清零、计时立刻超时。
- 修正：兜底包回显请求 `rnd`/`bid`、`seconds=30`、相位 5；r=36 响应头回 36
  （case 30/36 共用 ai.m）。抓包 r=36 高频是 5 秒轮询，不是死循环。
- `test/battle-round-wire.test.js`（3 项）：复刻 ai.m 逐字节对拍、r=36 头回显、
  相位 1..5、兜底 round/bid/seconds。

### 5.32 收口：type15 e=5 与 r95 kind=3 不需要服务端动作

- e=5（Close shop）：客户端只做 `bn=0` + 背包临时行清理并另发 r=18；服务端无商店
  会话状态（r=97/98 只是回包），所以 no-op 正确。
- r=95 kind=3（Demand order）：`ao(89)` 菜单只有查看/返回，没有成交入口；
  “卖给出价者”在 UI 上不存在，服务端列出 open 求购即为闭环。

### 5.33 r=28 二级（安全）密码（PROTOCOL.md §22）

- 请求 `r=28&pid=&type=1|2&pwd=`；响应 ai.b：[28][i16 status][UTF msg][u8 code]，
  msg 在 status 判断前读取。
- 客户端 code：1=设置成功（弹保存菜单）、2=校验通过（av.bs=true）、3/4=本地保护位。
- 服务端：`accounts.setSecondaryPwd`（≥6 位，只存 sha256）、`verifySecondaryPwd`；
  handleQuery28 按 type 回 1/2，错误回 status<0 + UTF；未知 type 保持 no-op。
- `test/secondary-pwd.test.js`（3 项）：设置/校验/错误包逐字节对拍、长度与未设置分支、
  未登录 no-op。

### 5.34 r=27 改为国家战争窗口（PROTOCOL.md §23）

- 读通 ai.r：mode1 = 国家名/国力/兵力（状态 129 只看不点），mode2=See fighting，
  mode3=Information base；请求 type=1 带 wmap/warDate。
- **纠错**：旧实现把 r=33 的战利品塞进 mode1（国家名列显示物品名）。
- 现在 mode1 来自 `social.warRows()`（未结算战争、攻守双方各一行，国库=国力、
  战争储备=兵力）；mode2/3 无内容回空列表；掉落只走 r=33 inventory 段。
- `test/war-report.test.js`（3 项）：无战争空列表、有战争两行（国库/兵力）、
  mode2/3 空列表且字节消费完；`loot.test.js` 改为断言 r=27 不再出现掉落名。

### 5.35 r=45 完整 bv 行逐字节复核（PROTOCOL.md §24）

- 复刻 ai.e @2262-2340 的完整 bv 读取（bk..ak、丢弃 i32、bz[]=ai.q 技能记录、aq[]），
  与 protocol.bvEntity 逐项对比一致；尾部两个 0 计数不会让客户端 EOF。
- `test/r45-mercenary.test.js`（4 项）：空列表、构造行 30+ 字段全对齐、
  handleMercenary 真实链路、bvEntity 尾部计数。

### 5.36 r=43 宠物/角色详情逐字节复核（PROTOCOL.md §25）

- 复刻 ai.a(dis,true,false) @3632-3712 的完整字段（含 al/am/an 静态读取、
  bz 高低字节、aq[4]、技能向量 u8 n + n×(u8+bz)）。
- `test/r43-pet-detail.test.js`（3 项）：构造实体全字段落位、id<=0 的 null 分支、
  handlePetDetail 真实链路；全部 consumed===total。

### 5.37 战斗会话/结算幂等持久化（PROTOCOL.md §26）

- `BattleStore({persist,state,save})`：会话（30min TTL）与 `pid:bid` 幂等键（5min TTL）
  快照到 liveops.state；start/startPvp/round/end/claimSettlement/resetSettlement 写快照。
- 重启后 `new BattleStore({persist:true})` 恢复会话继续 round；重复 r=33 的 bid
  仍被判重复，不会二次发奖。
- 生产单例开 persist；测试默认关闭，测试用例用独立 state 注入避免竞态。
- `test/battle-persistence.test.js`（4 项）：重启恢复/幂等跨重启/end 清理/非持久化隔离。

### 5.38 战斗凭证/竞技场配对持久化（PROTOCOL.md §27）

- `BattlePermitStore({persist,state,save})`：permit 快照到 `state.battlePermits`，
  issue/consume/clear/过期删除都落盘；重启后未消费凭证仍可用、已消费不复活；
  `verify` 对过期项仍返回 `expired`。
- `PvpPendingStore`（新文件 src/pvpPending.js）：配对关系 + notified 标记快照到
  `state.pvpPending`（120s TTL），重启后不重复推泡泡、r35 仍认配对结果。
- `test/battle-permit-persistence.test.js`（4 项）、`test/pvp-pending-persistence.test.js`
  （4 项）；两文件都用注入 state，避免与其它用例串味。

### 5.39 会话绑定持久化（PROTOCOL.md §28）

- `SessionBindingStore({persist,state,save,saveIntervalMs})`：pid 绑定 + IP 登录记录
  快照到 `state.sessionBindings`；noteLogin/bind/clear 强制落盘，滑动续期按 30s 节流。
- 重启后已登录客户端不会因 `unbound` 被拒；过期项在恢复时清理。
- `test/session-binding-persistence.test.js`（5 项）：恢复、滑动续期落盘、
  过期清理、非持久化隔离、节流与强制落盘。

### 5.40 会话 token 持久化（PROTOCOL.md §29）

- `SessionTokenStore({persist,state,save,saveIntervalMs})`：token→record 快照到
  `state.sessionTokens`，byUid 索引恢复时重建；issue/bindPid/revoke/revokeUid 强制落盘，
  verify 滑动续期按 30s 节流；过期项恢复时清理。
- 重启后 WS/HTTP 客户端用同一个 token 重连仍有效。
- `test/session-token-persistence.test.js`（5 项）：恢复、过期清理、撤销同步、
  续期节流、非持久化隔离。

### 5.41 PG 启动加载后重新 hydrate + 真机式重启自检（PROTOCOL.md §30）

- 真机重启自检发现：PG 模式下 `liveops.attachRepo` 直接换 state 对象，导致
  import 时持有旧引用的 store（battlePermits/pvpPending/sessionBindings/
  sessionTokens/battles）既不重新 restore、写快照也静默丢失 → 重启后 r33 -113。
- 修复：`#replaceState` 原地替换保持引用稳定；新增 `liveops.onStateLoaded(fn)`；
  5 个 store 增加 `reload()` 并在生产单例注册回调。
- 新增 `tools/verify-reconnect.mjs`（`npm run verify:reconnect`）：spawn→SIGTERM→
  同目录重启，验证 permit 结算、绑定不 unbound、二次结算不发奖；PG 与
  `EMPIRE_RECONNECT_JSON=1` 两种后端全过。
- `test/liveops-state-hydration.test.js`（1 项）：引用稳定 + 5 个 store 重新 hydrate。

### 5.42 P0 上线硬化（安全默认值 + 部署/备份/压测）

- **抓包默认关闭**（`EMPIRE_CAPTURE_REQUESTS=false`）：`capture.js` 对 URL、
  参数 body、Authorization/Cookie 脱敏；敏感 body 不再保留 bodyHex。
- **日志脱敏**：`index.js` 访问日志走 `redactUrl`，r=60 的 `pwd=` 不再进日志。
- **`/debug/state` 默认 404**；`EMPIRE_DEBUG_STATE=1` 开启后仍要求 admin token（普通 token 403）。
- **生产 CORS/WS 默认同源**：`NODE_ENV=production` 时 `wsOrigin/corsOrigin` 为空；
  CORS 白名单不再「未命中回退第一个」，WS 空配置按 Host 校验同源。
- **密码 scrypt**：新账号 scrypt(N=16384,r=8,p=1)；历史 sha256 登录成功时原地升级
  （保留 salt），定长 timingSafeEqual；改密/重置也走 scrypt。
- **二级密码独立 salt + scrypt**：改主密码不再让二级密码失效；旧 sha256 二级密码兼容。
- **PG 持久化修复**：`saveAccounts` 的 upsert 现在更新 `salt/pwd_hash/pwd_algo` 与
  二级密码列（此前改密在 PG 模式下不落库、二级密码完全没入库）；schema 新增列。
- **部署**：`deploy/Dockerfile`、`docker-compose.yml`（pg + game、健康检查、只读 JAR 挂载）、
  systemd 单元、`backup.sh`/`restore.sh`（pg_dump + 内容包 + 保留天数）、`deploy/README.md`。
- **压测**：`tools/loadtest.mjs`（keep-alive、RPS、p50/p90/p99、429 单独统计）。
- **自检**：`tools/verify-hardening.mjs`（生产默认值起真实进程，验证 6 项）。

### 5.43 求购单自动撮合（PROTOCOL.md §31 / LIVEOPS.md）

- `auction.placeOrder` 不再只登记：发布求购时匹配同物品/同数量、价格不高于
  求购总价的 fixed 挂单；`auction.sell` 上架时匹配已有求购单。
- 成交价 = 挂单价，托管差额退回买家；5% 税照常；只做整单匹配（不拆单）。
- 买家离线也成交：物品/退款写进角色数据，`index.js` 注入 persister
  （`accounts.updatePlayer`）确保落库。
- `test/auction-order-match.test.js`（4 项）：双向撮合、差价退回、不匹配、不能自买。

### 5.44 内置默认技能补齐 power 词条

- `world.js` 内置默认的 1/2/3 号技能与 `content/world.v2.json` 对齐，带
  `power1/powerValue1/power2/powerValue2/kind/attackType`，不加载内容包时也不会
  退回默认伤害。
- `test/world-defaults.test.js`（1 项）锁住这一点。

### 5.45 结婚 / 婚礼 / 祝福（PROTOCOL.md §32 / LIVEOPS）

- 婚姻从静态占位改为真实状态：`marriages` 双向记录，登录/结婚时推
  `xalter_coupleid/name`（客户端 bv.aG/aH）。
- 婚礼时段（20 槽 × 中式/西式）、399 金主持、宾客加入、祝福计数去重、
  invite/ready/start/vows/candy/restart；推送 `xalter_wedding_state/ready`。
- r=50 四模式改为真实数据：祝福列表 / 本人婚礼摘要 / 婚礼列表 / 申请列表；
  逐字节复刻 ai.f/g/h。
- 边界：客户端没有求婚请求，婚姻由 `/api/weddings/marry|divorce` 建立；
  祝福的时限增益未实现（只记祝福数）。
- `test/wedding.test.js`（8 项）：双向婚姻/推送、399 金主持、祝福去重、
  仪式推送、离婚清空、xcommand、r=50 四种模式字节消费完。

### 5.46 内容扩充：枯木沼泽 / 废弃矿洞

- `server/content/world.v2.json` 从 2 图扩到 4 图：
  · 枯木沼泽（3）：毒沼蛙/沼泽巨蟒/沼泽巫医，NPC 沼泽药师 + 商店，
    任务 1005-1007（含前置链），传送门 2/3；
  · 废弃矿洞（4）：矿洞蝙蝠/石甲虫/矿洞守卫，NPC 矿工头目 + 商店，
    任务 1008-1010，传送门 4。
- 新增 6 怪 / 4 组 / 6 物品 / 3 装备 / 3 技能 / 6 任务 / 2 NPC / 2 商店 / 3 传送门。
- 内容校验通过：4 图 / 11 怪 / 7 组 / 14 物品 / 5 装备 / 6 技能 / 10 任务 /
  2 活动 / 4 商店 / 5 NPC / 4 传送门。
- 加载 `EMPIRE_CONTENT_FILE=content/world.v2.json` 起服务，r=13 对 map 1-4
  均返回 head=13、status=0，地图 3/4 载荷约 41KB。

### 5.47 宠物融合 + 出战加成（PROTOCOL.md §33）

- 纠正 r=44：不是宠物属性详情，而是融合预览（ai.b@2510 → ai.k@2515）。
  `handlePetCombine` 返回 int[12]；无宠物/失败走负状态 + UTF。
- `pets.combine/previewCombine/removeFusion`：主宠保留、副宠消失、
  最多 3 个融合位、每点加成可拆解扣回；`xcombinepet` 参数按 id/defId/槽位兼容。
- 出战宠物给 `fighterOf` 加 HP/MP/攻/防/速度（服务端 PvP/服务端 PvE）。
- 心跳持久化补 `pets/activePetId`（此前通过 xcommand 改宠物会丢）。
- `test/pet-combine.test.js`（5 项）：预览不改数据、融合、拆解、3 位上限、出战加成。

### 5.48 Web 伴侣页 + 自助求婚/公会科技（PROTOCOL §32 / LIVEOPS）

- 新增 `/companion` 静态页（server/src/webapp.js）：登录（Bearer token）→
  选角 → 求婚/接受/拒绝/离婚、公会科技研究、宠物融合/拆解。
- 新增玩家自助求婚 API：`/api/marriages/propose|accept|reject|divorce`，
  目标离线登录时提示待处理请求；婚姻仍可被管理员解除。
- 公会科技研究已有 `/api/guilds/research`，现在有 Web 入口；宠物融合新增
  `/api/pets/combine`、`/api/pets/fusion/remove`。
- API 实跑：propose→inbox 1→accept 成功；guild create→donate 2000→research
  成功；pets adopt×2→combine fusionCount=1→remove=0。
- `test/companion.test.js`（1 项）：页面 200 + 关键入口文案。

### 5.49 内容曲线：8 图 / 23 怪 / 18 任务（CONTENT-CURVE.md）

- 新增 4 图：风蚀峡谷（15–21）、黑鸦堡垒（19–25）、熔岩裂谷（23–29）、
  天空祭坛（27–32）；每图 3 怪 + 精英/BOSS + NPC/商店 + 2 任务。
- 新增 12 怪 / 8 组 / 9 物品 / 5 装备 / 4 技能 / 8 任务 / 4 NPC / 4 商店 / 9 传送门；
  4→5→6→7→8 传送门串起来，回程门齐全。
- 新增 `CONTENT-CURVE.md`：世界观顺序、等级段、怪物 HP、任务经验/金币、
  经济与技能曲线、扩内容检查清单。
- `content:check`：8 图 / 23 怪 / 15 组 / 23 物品 / 10 装备 / 10 技能 / 18 任务 /
  2 活动 / 8 商店 / 9 NPC / 12 传送门，OK。
- `content.test.js` 增加 8 图、等级段覆盖到 30+ 的断言。

### 5.50 r=43 宠物查看按 petid/tid 解析

- r=43 请求是 `pid,petid,tid`（ai.e @2140），响应 ai.j @5757 返回被查看的
  bv 宠物实体；以前固定回自己的出战宠，查看别人宠物/宠物技能时数据错。
- `handlePetDetail` 现在按 petid（id/defId）优先、tid（所属角色）回退，
  跨角色可查看；找不到才回退当前出战宠/内容默认。
- `test/pet-combine.test.js` 增加跨角色查看断言（612 单测）。

### 5.51 宠物真正参战：r13 嵌套 bL 独立单位

- 纠正：r13 bit2 的玩家实体 `ai.n` 末尾是 `bL = ai.a(dis,true,true)`；
  `playerEntity` 以前发 `i32(0)`，客户端 `ai.g.bL=null` → 宠物不会进战斗。
- 新增 `petBattleEntity`（完整 bv：stats/HP/MP/饱食度 aR/技能表 0）；
  `playerEntity({pet})` 下发 activePet；客户端 `bi.a(bv[]) @9966` 把宠物放到
  战斗槽 14（有怪物时 10），是**独立单位**，不是助战加成。
- `aR=100`（饱食度）满足 `bv.f()` 的进场条件；等级 <= 玩家等级。
- 实测：adopt 后 r13 响应含宠物名，长度增加；pet-combine 新增 r13 bL 逐字节断言。
- 服务端 PvP 仍保留 `combatBonus` 属性近似（客户端 PvP 行不含宠物单位）。

### 5.52 品牌交付补齐：站点 JAR 不再漏替换

- **现象**：站点启动客户端后仍看到 “Powered by Lakoo / 拉阔” 启动 Logo。
- **根因**：`tools/e2e.sh` 只做 `patch-jar` / `patch-i18n` / `patch-auto-send`，
  **没有调用 `apply-branding.mjs`**。服务端 `/empire.jar` 走了品牌流水线，但站点
  `games/jar/帝国OL-local-*.jar` 是未替换的原始包，MANIFEST 仍是
  `lakoo.cn <HandlerUI-Mod>`、`title/logo/0.png` 仍是原作图。
- **修复**：
  - `e2e.sh` 在 URL patch 前强制执行 `apply-branding`，并删除旧命名的
    `帝国OL-local*.jar`；站点只保留 `emberwild-local-<hash>.jar`。
  - `apply-branding` 新增 `BG.png`（原版 “Handler's Mod by dzebb” 水印）、
    class 常量池裸 `lakoo`、旧支付域名（`211.147.250.193` / `gmp.i139.cn` /
    `10.0.0.172`）、`lkt/bbs` 路径、主菜单底部 `©2011 Pinoyden.com.ph`
    以及 HandlerUI 设置页的 `HUI 2.02` / `More Handler App` 的替换。
  - `MIDlet-Name` 从 `EmberwildHandlerUI` 改为 `Emberwild`，不再保留 HandlerUI 后缀。
  - 新增**品牌残留检查**：`lakoo/拉阔/Empire/帝国/©2009/dzebb/mzoneph/ykhandler/
    旧支付域名/lkt/bbs` 任一命中就报错并拒绝输出 JAR；`jar-service` 随之失败，
    不会再把脏包发给客户端。
  - `jar-service.brandMtime()` 纳入工具脚本和 `analysis/i18n-zh.json` 的 mtime，
    只改脚本不改配置时也会使缓存失效。
  - `site-deploy/jar`、移动端 `apps/mobile/web/jar`、Android assets 的
    `jar/` + `jar-manifest.json` + `jar-icons/` 同步为
    `emberwild-local-4bcb90f6.jar`，旧 `帝国OL-local-4295d754.jar` 全部删除。
- **验证**：解包站点 JAR：`MIDlet-Name: Emberwild`，
  `grep -ri 'lakoo|拉阔|dzebb|211.147|gmp.i139|帝国|Empire'` 无命中；
  `/__jars` 显示 `Emberwild | Emberwild Studio`；`title/logo/icon/BG.png`
  均为 Emberwild 原创资源。
- **注意**：浏览器 IndexedDB 里已导入的旧 `帝国OL-local-*` 本机游戏不会被服务端删除，
  需要在该站「本机」页手动移除；服务端已不再提供旧包。

### 5.53 角色造型修复 + 玩家功能回客户端

- **造型根因**（真机反馈：创建角色选完造型，进图仍是默认造型）：
  客户端 `bx` 的渲染造型不是 `by4`，而是 `bx.a((byte)2,false)` @ bx.java:169-177
  从 **`bz`/`bA` 的最高 2 位**还原：
  `face = (bz>>30&3) | ((bA>>30&3)<<2)`。
  r=60（选人）、r=54（区服登录）、r=63（创建响应）、r=13 bit256（进图自身）、
  角色详情都走这套；服务端以前把 `bz/bA` 发 0，所以进图 `face=0`。
- **修复**：新增 `protocol.packFaceCoords/unpackFaceCoords`；
  `handleCreatePlayer` 回 `by2`（性别/种族/职业位域）+`by3`（等级）并把 face
  打进 `bz/bA`；`loginFullResponse` / `zoneLoginResponse` / `bxListResponse` /
  `bxDetailEntity` 全部 pack。
- **测试**：`protocol.test.js` 新增 r63 造型、r60/r54/详情、进图 bit256 自身造型
  三组断言；server **619 单测（618 通过 + 1 PG 跳过）**。
- **真机字节**：创建 `d=00010103` → r13 bit256 `bz=0xC0000000`，
  `unpackFaceCoords=3`，不再是默认 0。
- **玩家功能回客户端**：删除 `/companion` 玩家页（`server/src/webapp.js`）；
  Web 只保留创作台/运营 API。宠物融合/婚礼本来就有客户端命令
  （`xcombinepet` / `xwedding_*`），不再用 Web 当玩家入口。
- **“公会科技”纠正**：原作是**国家建筑「魔法研究所/技能所」**，不是公会科技。
  证据：game-strings.json 733 `Magic Research`、1129
  `Provide scientific and technological research`、725-744 国家建筑列表；
  客户端命令 `xcountrybuild/xcountryupgrade/xcountrybuilingremove`
  （bi.java:12681/12709/1382）。新增 `nations.buildings` 与
  `social.buildNationBuilding/upgradeNationBuilding/removeNationBuilding`，
  `xcommands.js` 已接；`test/nation-building.test.js` 3 项通过。
  `/api/guilds/research` 不再作为玩家入口。
- **r=83 type=2 建筑列表已实现**：`nationBuildingResponse` 按
  `ai.a(DataInputStream,bf)` @ ai.java:3715 编码
  `L[]`（槽位/类型/等级/剩余秒）和 `M[]`（类型/下一级/金银铜/铁木石/时间/
  前置建筑）；`handleNationText` 按 `type` 分派 1=总览 / 2=建筑 / 3=国家文本。
  客户端 `ck` 建筑窗现在能拿到建造/升级/拆除后的状态。
  `test/nation-building.test.js` 增加 r83 列表逐字节对拍（共 4 项）。
- **婚姻入口回客户端**：`handleChatSend` 拦截客户端聊天命令
  `#marry/#propose <角色名>`、`#accept/#reject <角色名>`，按角色名解析并调用
  `wedding.propose/acceptProposal/rejectProposal`；求婚提示改为
  “回复 #accept/#reject”，不再提示去 Web 端。`test/marriage-chat.test.js` 2 项通过。

### 5.54 国家窗真机打通：&msg 命令 / 国家身份 / 建筑窗

- **实机复现**：等级 12 角色进入「国家 → 国家管理」以前一直弹「你没有国家！」，
  建筑窗打不开。逐层定位到 4 个独立问题，全部按反编译证据修复。
- **1) 客户端窗口命令走 `&msg=`**：`bi.e(String)` → `ai.aP`，
  `ai.java:1998-2019` 把文本按 **2 字节/字符打包流 hex** 拼进 `&msg=`。
  实机抓包 `msg=00780063...` = `xcountrybuild 0 59`。服务端以前只认 `&cmd=`，
  把命令当聊天广播。新增 `codec.decodeClientText()`；r=12/r=15 先按 x 命令执行，
  未命中才当聊天（顺带修好真机聊天中文显示）。
- **2) 国家 id 必须是数字**：`bv.bG` 是 int（bx.java:881 readInt），
  liveops 的 `n_xxx` 会被 `av.a(String,0)` 解析成 0。新增
  `social.nationNumId/nationByNumId`（`liveops.state.nationSeq` 自增），
  推送/协议/`xcountryjoin` 统一用数字 id。
- **3) 官阶字节 `bI` 必须随 bit1 下发**：`ai.n` case 2（ai.java:3390）
  每次地图同步都会用实体里的 `bI` 覆盖 `bv.bI`，`bv.l()`（bx.java:89）
  要求 `bG>0 && bI>1`。`playerEntity` 现在带 `nationRank`（4=国王/3=官员/1=国民）。
- **4) 登录推送国家身份**：`handleMainLogin` 推
  `xalter_countryid/countryname/countryrank`（或 `xreset_country`）；
  国家类命令执行后立即补推。
- **真机证据**：客户端「国家 → 国家管理 → 建筑」发
  `r=83&type=2&cid=1&pid=24`；窗口显示 `9: 2级魔法研究`（L[]）和
  15 个槽位的建造目录（M[]）；树内点「建造建筑」发出
  `xcountrybuild 0 59`，服务端扣国库 1200 并落库，重开窗口显示等级 2。
- **测试**：`test/nation-push.test.js` 3 项（登录推送/命令后补推/bit1 官阶）、
  `test/nation-building.test.js` 增至 7 项（含 r=15/r=12 `&msg=` 命令、
  `decodeClientText`）。server **628 单测（627 通过 + 1 PG 跳过）**。

### 5.55 宠物窗/建筑滚动槽实机验证 + `&cmd=` hex

- **建筑窗 13–15 槽**：在国家建筑窗按 num8 滚动到底，逐槽截图确认
  `13: 无建筑`、`14: 无建筑`、`15: 无建筑`，已建的 `9: 2级魔法研究` 保持红字。
- **`&cmd=` 也是 2 字节/字符打包流 hex**：`ai.f(String)` → `ai.a(false,8,...)` →
  `ai.java:6105`；宠物/婚礼命令都走这条链。实测 `xcombinepet` 让 2 只宠物
  变 1 只并生成融合位，`xdeletecombinepet` 清空融合位
  （`test/pet-command.test.js` 覆盖）。
- **宠物窗**：实机 `宠物 → 宠物属性` 打开 `cp(38)`，四页签
  基本/进阶/数据/融合；num3 可切到「融合」页。
- **婚礼窗（边界）**：客户端没有菜单入口，`xwedding_*`/`xhome_bless` 只出现在
  婚礼场景的 bj 对象（bi.java:5680-5770）；玩家入口明确采用聊天命令，
  仪式/祝福的客户端场景入口不在本轮范围内。

### 5.56 宠物融合页打通 + 客户端文本编码纠正

- **编码纠正（关键）**：客户端 `ai.h()` 的 `&msg=`/`&cmd=` hex 是
  `av.c()` 的 **2 字节/字符打包流**（ASCII `00 xx`，CJK 为 UTF-16BE），
  不是 UTF-8 hex。上一版按 UTF-8 解会得到 `\0x\0y` 并被控制字符判断拒绝，
  真实客户端的命令仍被当聊天丢弃。`codec.decodeClientText` 改为先按
  UTF-16BE 解，再校验控制字符/替换字符。
- **融合页数据**：`protocol.petBattleEntity` 把 `fusion.slots` 前 3 位写进
  `c/e/g`：取绝对值最大的一项，hp→2(最大生命)、mp→3(最大法力)、
  atk→4(力量)、def→5(体质)、speed→8(敏捷)；`d/f/h` 发 0（无天赋）。
  五项加成仍是权威数据，客户端只显示主属性。
- **实机证据**：融合位 hp20 在宠物「融合」页显示
  `融合1 最大生命+20`；点 OK 弹出
  `效果:最大生命+20 技能:没有` 的放弃确认；确认后客户端发
  `xdeletecombinepet 9001 1`（日志 cmd=0078...），服务端清空融合位，
  页签回到 `--`，PG `fusion.slots=[]`。
- **测试**：`test/pet-command.test.js` 覆盖 hex 融合/拆解与实体
  `c=2002` 打包；`decodeClientText` 测试改用客户端编码。
  server **632 单测（631 通过 + 1 PG 跳过）**。

### 5.57 宠物训练师 NPC + 客户端格坐标同步

- **内容**：`world.v2.json` 新增 NPC 8200「宠物训练师」，
  `windows:[{name:'宠物融合', code:37}]` → ba.extra t=37
  （type-40 → `bi.a(short 37)` → `new bd()` 融合窗）。放在地图 1 登录点右侧。
- **坐标单位修正（关键）**：`baSegment` 的 `bp/bq` 是格坐标，内容包摆放是像素；
  `world.js` 之前直接下发像素，所有 NPC 都在地图外格（商人 120,100）。
  统一 `tileOf(v)=floor(v/24)` 后，商人 (5,4)、训练师 (3,2)。
- **登录补 ce type4**：客户端自己的 `bp/bq` 只在移动命令里更新，登录为 (0,0)，
  交互目标格算错。r=12 首次心跳补 `ce type4`（`ce.java:2401`：e=byte9、
  f=byte10、l=bytes1..4）。实机 tooltip 从 `荒村(0,0)` 变为 `荒村(2,2)`。
- **测试**：`test/npc-menu.test.js` 新增训练师 extra=37、格坐标、ce type4
  字节断言；`middleware.test.js` 心跳预热（一次性坐标包）。server
  **634 单测（633 通过 + 1 PG 跳过）**。
- **仍未完成**：在本机运行时里按 OK 仍未弹出训练师菜单（tooltip 正确、NPC 已
  在格 3,2），说明还差客户端 ba 交互目标/facing 或 ba 表注册的最后一环；
  下一步需要在运行时里直接读 `ai.g.bp/bq/bo` 与 `ai.D.c()` 返回值。

### 5.58 婚礼司仪 NPC（按用户选择：补客户端入口）

- 用户确认走「加婚礼 NPC/场景入口」路线。内容包新增 NPC 8201「婚礼司仪」，
  `windows:[{name:'婚礼列表',code:44},{name:'举办婚礼',code:45}]`，
  放在地图 1 登录点右侧 (4,2)。
- 44 → `bi.a(short 44)`：婚礼列表 / 申请举办 / 我的祝福；
  45 → 举办婚礼。`handleMarriage` 已实现 r=50 type 0（祝福列表）、
  1（本人婚礼）、2/3（时段列表）。
- 测试：`npc-menu.test.js` 新增婚礼司仪 extra=44/45 与格坐标断言。
  server **635 单测（634 通过 + 1 PG 跳过）**。
- 待完成：与宠物训练师同一个「NPC 菜单最后一步」——本机运行时按 OK
  仍未弹出菜单，需在运行时读 `ai.g.bp/bq/bo` 与 `ai.D.c()` 返回值定位。

### 5.59 训练师融合窗真机闭环（客户端发起 xcombinepet）

- **NPC 菜单打通**：修好 `tileOf()` + 首次心跳 `ce type4` 后，真机在 (2,2)
  面向右按 OK，`ai.D.c(3,2)` 命中训练师，弹出
  「对话 / 宠物融合 / 离开」。运行时 dump：地图 5 个 ba 的
  `bp/bq/J/F` 全部正确，训练师在 (3,2)、婚礼司仪在 (4,2)。
- **宠物栏**：bit4 背包段把玩家 pets 转成 bu(type=27, 槽 20..49,
  `e=defId` → `bu.v()==defId`)；避开地图模板背包占用的 20/21 槽
  （`am.a` 不覆盖，先到者得）。真机融合窗主宠/副宠列表出现
  「荒野幼狼 1级 / 小山贼 1级」。
- **bu case3 字节修正**：type 27 在 `e` 后直接 L/M/N/O，没有 f/g/h 与
  ag/ah/ai；多写 9 字节会让背包段错位 → 客户端退回登录（真机复现）。
- **r=44 单宠预览**：选完主宠时客户端用 pet2=-1 拉预览；服务端回主宠自身
  数据，不再误判 same_pet 弹模态框。
- **真机闭环**：主宠荒野幼狼 + 副宠小山贼 → 左软键确认 → 确定 →
  客户端发 `xcombinepet 22 9001 23 9002`（r=15 的 `&cmd=` UTF-16BE hex）。
  服务端落库：副宠消耗，主宠 hp 60→80、mp 10→11、atk 8→10、def 3→4、
  speed 100→110，fusion.slots[0]={hp:20, fromName:'小山贼'}。
  重新登录后 `宠物 → 宠物属性 → 融合` 显示 `融合1 最大生命+20`。
- **测试**：新增 `test/pet-bag.test.js`（4 项：bu 字段、逐字节消费、槽位避让、
  r13 含宠物名）；`pet-combine.test.js` 增加单宠预览；`protocol.test.js` /
  `auction-in-game.test.js` 的 bu 解析按 case3 修正。server
  **639 单测（638 通过 + 1 PG 跳过）**。
- **仍未完成**：婚礼司仪 NPC 菜单/婚礼列表真机验证（同一条 ba 链路已通，
  需要控制走位避开训练师）；商店/邮件/公会/任务/拍卖/竞技逐项真机验证。

### 5.60 婚礼入口/商店入口/邮件入口真机核对

- **婚礼司仪（8201）真机通过**：走位避开训练师（(3,2) 挡路）到 (4,3) 面向上，
  OK → 问候文本 → 继续 → 菜单「对话 / 婚礼列表 / 举办婚礼 / 离开」；
  选「婚礼列表」打开 44 窗口（列表项：Wedding list players / Application
  happy nest / I have been blessed / 返回）。选第一项后客户端发
  `r=50&type=0&mapid=-1&pid=24&page=0`，服务端回祝福列表（当前无婚礼），
  客户端提示「There are currently no marriage information」。44/45 与 r=50
  链路已通。
- **商店 NPC 入口**：商人 8001 有 `shopId:1001`，但 `npcMenuRows` 没下发
  extra → 客户端菜单里没有商店。已修：`shopId>0` 时追加
  `extra:{name:商店名,id:shopId}`；客户端 `bp(40)` → `bi.a(short)` → 尾部分支
  发 `r=80&shop=<id>`，服务端 `handleShop` 按 shopId 反查地图并出商品
  （直接请求 r=80&shop=1001 返回 status 0 / 2 件商品）。
- **真机现象（未闭环）**：商人菜单已出现「荒村 商店」，但按 OK 后**没有**
  发出 r=80（`docker logs` 无请求，运行时 `ai.M` 仍为 -1）。婚礼 44/45 走同一
  `bp(40)` 树形结构却能触发，差异在 `bi.a(short)` 尾部；需要在运行时对
  `bi.a(short)` 下断点或读 `bp` 选中节点确认。
- **邮件入口（r=20 type=100）**：社交 → 邮箱能打开「邮件系统」，空邮箱时
  客户端提示「E-mail list failed to obtain system」（客户端把 0 行当错误）。
  通过 `/api/mail/send` 给 pid 24 发一封后，运行时读取 `o.c` 已包含
  `  *系统测试邮件(1封Unread)`，但列表体没有绘制（只有「写信」一行），
  按方向键还会让游戏退出 → 需要查 `o.a(Graphics)` 的行绘制/异常。
- **测试**：`npc-menu.test.js` 增加商人 extra=1001；`shop-merchant.test.js`
  增加 r=80&shop=1001 出商品。server **642 单测（641 通过 + 1 PG 跳过）**。

### 5.61 商店真机闭环 + 任务定义首次下发

- **商店真机闭环**：上一轮「按 OK 没反应」是脚本多按了一次 down，选中的是
  「离开」。实际不按 down、直接 OK 后客户端发出
  `r=80&pid=24&shop=1001&type=1`，打开商店窗：上半「商店」格子（红宝石/短剑，
  带金/银/铜价），下半「背包」格子。商店入口与商品列表已在客户端可见。
- **任务定义首次下发**：排查发现 bit14(16384) 从未在 BASE 里，客户端
  `ba.c` 永远为空 → NPC 菜单没有任务。已把 bit14 加进 BASE；运行时 dump：
  商人 8001 的 `ba.c` 有任务 1001/1002，长者 8002 有 1003/1004。
- **af/ag 保持 0**：`missionRow` 尾部 af/ag 若填真实 map/npc，客户端
  `ba.a(az,ba)` 会返回 true 并把可接任务**跳过**（bp.java:861）；保持 0
  才会把任务列进 NPC 菜单。已在代码注释里写清。
- **测试**：新增首次 r13 必带 bit14 的断言；server **643 单测
  （642 通过 + 1 PG 跳过）**。
- **仍未闭环**：真机走位脚本偶发失灵（80ms 按键有时不触发移动），本轮
  没能稳定复现商人任务菜单；任务接取/任务窗显示仍待真机确认。

### 5.62 任务接取真机闭环（NPC 菜单 → ce type12 → 任务窗）

- **bit14 副作用**：客户端 `ai.a(baArray,D)` 合并完会无条件
  `bp.a = ai.a(ba2, ai.g.bo)`（ai.java:5790），把最后一个任务 NPC 的对话
  直接弹出。加上 bit14 后进图会被长者对话挡住、方向键全被吃掉。
- **修复**：内容新增空 NPC 8999「任务锚点」（无对话/任务/窗口），
  bit14 末尾追加 `{id:8999, quests:[]}`；`bp.a(ba2)` 返回 null，进图不再弹窗。
- **服务端处理 ce type12**：以前 `dispatchCommands` 只处理 4/14/15，
  客户端接任务发的 `type12/e=82/m=6/i=<quest>` 被丢掉。现在：
  mask&2 → `quests.accept`，mask&8 → `quests.claim`，并校验 `l == pid`。
- **真机闭环**：走到 (6,4) 面向左 → 商人菜单「初次狩猎(任务) / 山贼清剿(任务)」
  → OK 接取，客户端提示「你接受了「初次狩猎」」；`az.aj` 运行时从 0→1；
  客户端发 `r=15&d=000000180C000000065203E9`（ce12/e82/m6/i1001）；
  服务端落库 `{"1001":{"state":"active","claims":0,"progress":0}}`；
  重新登录后 `角色 → 任务` 显示 `1: 初次狩猎  未完成`。
- **测试**：bit14 末尾锚点断言、ce type12 接任务落库断言。
  server **644 单测（643 通过 + 1 PG 跳过）**；content:check OK。

### 5.63 邮件窗真机闭环（列表绘制 + 详情信件）

- **列表绘制/按键退出根因**：客户端 `o` 的参数构造只按联系人行
  （`be.a == -1`）建 `b[]`，但渲染/按键无条件访问 `b[0..2]`
  （o.java:115-121 / 214-232）。没有联系人行时 `b.length=1`，画第二行就
  ArrayIndexOutOfBoundsException，整个 iframe 被顶掉。
- **第二个越界**：`o.i` 固定 11（o.java:21），方向键能把选中项推到 10；
  `o.a(n)` 用 `n2 > d.length`（> 而非 >=）取 `d[n2]`，1 封邮件时 a=6 就
  `d[3]` 越界。修复：`beListResponse` 固定补 8 条联系人行（真邮件排最前），
  保证 `d.length >= 8`。
- **邮件详情**：客户端点邮件发 `r=20&type=<mailId>`（bi.java:9453），
  期望 cf 行：c=发件人、b=发件人 id、f=正文、t=附件 bu、l=金币、
  k=附件数量（ak.java:40-110）。以前落进背包分支，详情显示成背包物品。
  现在 `handleInventory` 先按 mailId 命中邮件，返回单行 cf。
- **真机证据**：邮件列表完整显示
  `写信 / Contact players / 联系客服 / 系统测试邮件(1封Unread) / 客服…其他`；
  方向键不再退出（ALIVE true）；选中邮件 → 110 页
  `12月13日 20:59 系统 (Unread)` → 查看菜单 → 信件窗
  「发件人 nbmxlj618y / 消息内容 这是一封服务端下发的测试邮件。」
- **测试**：be 列表 9 行、邮件详情 cf 行断言。server **658 单测
  （657 通过 + 1 PG 跳过）**；content:check OK。

### 5.64 拍卖入口真机闭环（拍卖师 → 市场 → r=93/r=94）

- **入口定位**：客户端 `bi.a(short 23)` 打开市场菜单 `av.aq`
  （我的寄售物品 / 寄售物品 / 求购 / 新获得信息 / 采购代理 / 供应 /
  新收购信息，bi.java:5873）。该窗口只能由 NPC extra 触发。
- **内容**：新增 NPC 8202「拍卖师」，`windows:[{name:'市场',code:23}]`，
  放在地图 1 (2,5)（像素 48,120），登录点正下方。
- **真机**：走到 (2,4) 面向下 → 拍卖师菜单「市场 / 市场 / 离开」→ 市场 →
  窗口 23；选「我的寄售物品」→ `r=93&pid=24&type=1&value=0&page=0&psize=30`；
  列表显示「红宝石 100」；选中 → 物品详情 + 「撤销寄售」→
  `r=94&pid=24&op=2&mid=1`；服务端 listing.status 变为 `cancelled`。
- **测试**：npc-menu 新增拍卖师 extra=23 / 格坐标断言。
  server **659 单测（658 通过 + 1 PG 跳过）**；content:check OK。

### 5.65 竞技/比武入口真机闭环（r=47 列表 + xapplymatch）

- **入口定位**：客户端窗口码 **43** → `ai.A()` = `r=47&pid=`（bi.java:5790），
  r=47 响应 `ai.j` 解析成 `b` 窗（比武场列表）。以前没有对应 NPC。
- **内容**：新增 NPC 8203「竞技场管理员」，`windows:[{name:'比武场',code:43}]`，
  放在地图 1 (4,4)（像素 96,96）。
- **服务端**：`handleMail` 的 r=47 分支本来就返回 `arena.opponentsOf`
  （按等级差 ≤10 过滤），无需改协议。
- **真机**：走到 (4,3) 面向下 → 菜单「比武场 / 比武场 / 离开」（e 文本 + extra 43）
  → r=47 → 列表「验收amxlg5tpw Lv5」；选中 → 选项（查看详情/观战/参战/返回）
  → 参战 → 确认框（金币 80 / 银 10 / 铜 5）→ 确定 →
  客户端发 `xapplymatch 2`（r=15 的 `&cmd=` UTF-16BE）；
  `/api/arena` 返回 `me.queued=true`、`queue.size=1`。
- **测试**：npc-menu 新增竞技场管理员 extra=43 / 格坐标断言。
  server **660 单测（659 通过 + 1 PG 跳过）**；content:check OK。

### 5.66 公会入口核对（结论：客户端没有独立公会系统）

- 客户端字符串表没有「公会」（`game-strings.json` 只有队伍/国家），
  decompiled 也没有 guild 相关窗口；原版的群体系统是
  **队伍**（社交 → 队伍）与 **国家**（菜单 0）。
- 真机：菜单 `*` 社交 → 队伍，子菜单为「邀请入队 / 已加入队伍 / 竞技」；
  选择后走附近玩家列表（当前只有自己，显示「荒村(2,2) 没有人」）。
- 因此「公会」在本作应对应 **国家**（已验证：国家管理/建筑/成员）+
  **队伍**（邀请/加入），不存在需要额外接入的独立公会窗口。
- 队伍邀请需要第二名在线玩家，本轮未造双客户端；邀请/踢人链路仍待验证。

### 5.67 金币/银币/铜币三字段修复（ai.g.J/K/L）

- **根因**：r13 响应头 n4/n5/n6 被直接赋给 `ai.g.J/K/L`
  （ai.n case 256，ai.java:5109），客户端这三个字段是**三币种**：
  购买校验 `ai.g.J >= bu.ab`（bi.java:15891）、主界面金币
  `String.valueOf(ai.g.J)`（bi.java:13317）。服务端以前发的是像素坐标，
  于是「买 50 金币」界面显示「Now has: 48金币 48银币」，本地校验直接拒绝。
- **修复**：头 n4/n5/n6 与 playerEntity 的 J/K/L 都改为
  `moneyOf(acc)`（金币/银币/铜币）。玩家坐标仍走 bit8/bit9 的 bx 实体
  （bx.java:815 `b(bx)` 拷贝 bp/bq），实测登录/走位坐标不变。
- **真机**：购买确认框显示 `Now has:1078金币 0银币 0铜币`，购买成功。
- **测试**：protocol 头字段/实体字段、activity 进图落点改为断言 bit8 会话
  坐标；server **662 单测（661 通过 + 1 PG 跳过）**。

### 5.68 拍卖购买真机闭环（r=93 type=3 → r=94 op=1）

- **r=93 status 语义**：客户端 `bi.java:8188` 按 status 打开不同结果窗：
  - type=1（我的寄售）→ status=1 → `cg(46)`，选项只有「撤销寄售」；
  - type=2/3（搜索/过滤器）→ status=2/3 → `cg(45)`，选项含「购买」。
  以前一律回 1，导致搜索别人的挂单也显示「撤销寄售」。
- **真机**：拍卖师 → 市场 → 收购 → 过滤「确定」→
  `r=93&type=3` → 列表「红宝石 50」→ 详情出现「购买」→ 确认框 →
  `r=94&pid=24&op=1&mid=2`。
- **落库**：listing #2 `status=sold, buyerPid=24`；金币 1078→1028；
  背包红宝石 1→2。
- **测试**：r=93 type=2/3 断言 status=2；auction-in-game 相应更新。

### 5.69 商店购买真机闭环（ce type15 e=1，j=货架下标）

- **真机抓包**：`d=000000180F01010103E90002` →
  `type=15 e=1 f=1 g=1 i=1001 j=2`。
  `i` 是商店 id，`j` 是 `ai.c(j)` 的**货架下标**（ai.java:889），不是 defId。
  服务端以前把 j 当 defId，导致客户端本地买成功、服务端不落库。
- **修复**：`activities.dispatchCommands` 的 type15 e=1 按 `i`+`j`
  解析 `map.shopItems[j]` 再 `shop.buy`；e=6 保持按 defId。
- **内容**：新增 46581「交易卡」（type=0），荒村商店 1001 上架（10 金）。
  客户端 `ai.e(ai.g)` 用 46581-46584 判定寄售资格。
- **真机**：商店第 3 格 交易卡 → 购买 → 提示「花费了黄金10」→
  `r=15 ... 0F01010103E90002`；落库金币 1028→1018、背包新增 46581。
- **测试**：shop-merchant 新增 type15 e=1 下标语义断言。

### 5.70 任务击杀推进 → 交付领奖真机闭环

- **接取**：商人菜单「初次狩猎(任务)」→ ce type12/e=82 → quests.1001 active。
- **击杀**：运行时读 `ai.D.m` 怪物 ba 实时 bp/bq，走到相邻格面向怪物再按方向键
  → 客户端 r=33（mgid/bs/ehp/seed）→ 服务端 `quests.onKill`。
  第一场（组 1，5001+5002）进度 0→2；第二场（再杀组 1）2→3，state=done。
- **交付**：商人菜单首项「完成 <初次狩猎>」→ ce type12 mask=8 →
  `quests.1001 state=claimed, claims=1`；经验 28→156、金币 1028→1078；
  奖励窗「固定奖励物品: 金创药 x 2」。
- **真机证据**：`/tmp/qc7-1-menu.png`（完成<初次狩猎>）、
  `/tmp/qc7-2-confirm.png`（奖励）、`/tmp/fight2-*.png`（战斗）。

### 5.71 寄售上架 r=92 真机闭环（交易卡 + 表单 + 落库）

- **交易卡可见性**：客户端 `ai.e(ai.g)` 只扫 `am.d(46581..46584)`，
  而 `am.d` 只看 20..h 槽（am.java:193-200）；bit4 以前只发地图模板，
  买到的交易卡重登即丢。新增 `cardBagRows`：把玩家背包里的 46581-46584
  追加进 bit4，槽位避开模板/宠物（本机落在 23）。
- **上架表单**：拍卖师 → 市场 → 寄售物品 → 提示 → 背包 →
  选红宝石 → 寄售 → Form（数量/金/银/铜）→ 确定 → 预览
  「寄售物品的总价 50 黄金 / 税费 15 银币」→ 确定 →
  `r=92&pid=24&sl=140001000000320000...0201&type=1`
  （sl 末 4 字节 = defId 513）。
- **落库 BUG**：`handleAuctionConfirm` type=1 只调 `auction.sell`
  （内存扣物品）却没 `persistItems/updatePlayer`，重登物品会回来。
  已补同步 + 落库；复测第二次上架后 DB 背包 513 数量 2→1、金币不变，
  新挂单 #4 price=10 落库。
- **表单输入**：J2ME Form 的文本框在 Web 端映射成 `input.lc-input`
  （数量/金/银/铜四个），直接改 DOM + `input` 事件再按软键「确定」即可。
- **真机截图**：`/tmp/sell5-2-bag.png`（寄售窗）、
  `/tmp/sellB-2-preview.png`（总价/税费预览）、
  `/tmp/sellB-3-after.png`（上架后）。
- server **663 单测（662 通过 + 1 PG 跳过）**。

### 5.72 邮件领附件真机闭环（xread_mail → 金币/物品到账）

- **造数据**：用 admin token 给 pid 24 发一封带 `gold=500` +
  `46581 交易卡 x1` 的邮件（id=2）。
- **真机**：社交 → 邮箱 → 选中「附件测试邮件」→ 110 页 → 查看 →
  信件窗显示「附件 X 1 交易卡」「赠送 500」。
- **领取由客户端自动触发**：打开信件后心跳 `msg=` 带
  `0078 0072 0065 0061 0064 005F 006D 0061 0069 006C 0020 0032`
  = `xread_mail 2`（UTF-16BE），服务端 `xcommands` 走 `mailbox.claim`。
- **落库**：金币 `1008→1508`（+500）；背包 46581 `2→3`（+1）；
  邮件 `gold=0 items=[] claimedAt` 已置位。
- **证据**：`/tmp/mail10-2-letter.png`（附件/赠送）、
  `docker logs` 的 `xread_mail 2`、PG 玩家数据。

### 5.73 队伍邀请：客户端与协议缺口（未闭环，待决策）

- **服务端现状**：`server/src` 里没有任何队伍模型/函数
  （grep `队伍|team` 为空），邀请/接受/离队全部会落空。
- **客户端邀请**：社交 → 队伍 →「邀请组队」(av.d(37)) 打开附近玩家窗，
  选中后发 **ce type50**（`ce.a((byte)0, targetPid, selfPid, 0)`，
  ce.java:494）——与战斗进场握手的 type50 共用类型号。
- **客户端接受**：请求窗条目回调把 **ce type1**（`e=0,f=6,g=0,l=邀请者`）
  排进队列（bi.java:5384-5388）。
- **缺口 A**：请求列表 `ce.d` 在客户端反编译里**没有任何写入点**
  （只有 removeElement/读取），服务端也没有下发它的通道；
  现有 push 仅支持聊天文本与 `xalter*` 控制命令。
- **缺口 B**：队伍归属靠 bx.bF（队长 pid）在 bit8 里表达
  （ai.java:696-712 用 bF 组队），需要服务端把 bF 落库并随实体下发。
- **结论**：要闭环队伍，需要新增一套服务端队伍协议 + 让客户端看到请求
  （要么补 `ce.d` 的生产者，要么走客户端已有的数据通道），
  属于需要确认方案的功能开发，不是补一个字段能解决。

### 5.74 队伍链路（服务端模型 + 客户端协议 + 聊天通道）

- **服务端模型**：新增 `server/src/team.js`（invite/accept/leave/applyCommands/
  bFOf），归属落 `player.teamLeader`（队长=自己、队员=队长）。
- **客户端协议**（反编译核实）：
  - 邀请 ce **type37** `l=self,m=target`（bi.java:16057 → ce.c(int,int)）；
  - 请求下发 r=12 命令块 ce **type37** `l=邀请者,m=被邀请者`
    → ai.java:4463 `ce.b(ce)` 进 `ce.d`，客户端请求列表可见；
  - 接受 ce **type4** `e=0,l=m=邀请者,f=m 低 8 位`（ce.b(byte,byte,int,int)）；
  - 离队 ce **type36** `l=self,m=队长`。
- **bit8**：bx 列表带 `bF`（-1/队长 pid），客户端 `ai.g()` 按 bF 组队；
  `bxListResponse` 默认值改为 -1。
- **聊天可见通道**：`xteam invite|accept|leave|list`。实机发现客户端聊天
  文本带频道前缀（`txteam accept`），x 命令判定前剥掉首字母后生效。
- **真机**：两个客户端（pid 24 / pid 1000 队友乙）：
  - A 社交→队伍→邀请入队→队友乙 → 服务端收到
    `r=12 d=0000001825000003E8000000`（ce37，m=1000）并登记邀请；
  - B 客户端请求列表显示「国建618y邀请你入队」；
  - B 聊天发送 `xteam accept` → 服务端 `team.accept` 成功；
  - PG：`players(24).teamLeader=24`、`players(1000).teamLeader=24`。
- **测试**：team.test.js 覆盖邀请/下发 ce37/接受/离队/解散 + xteam 命令；
  server **666 单测（665 通过 + 1 PG 跳过）**。

### 5.75 bit8 bx.bF 组队状态：客户端运行时验证

- 两个客户端在线（A=24 国建618y，B=1000 队友乙），B 登录在 A 之后，
  B 的 r13 快照包含 A。
- 服务端 bit8 下发：A 实体 `bF=24`（队长）、B 实体 `bF=24`（队员）。
- 通过 CDP 读取 B 客户端运行时队伍结构（不是猜字段）：
  ```
  B team {"self":1000,"leader":24,"members":[1000]}
  ```
  - `self` = `ai.g.bk`
  - `leader` = `ai.g.bK.bk`（队长实体 24）
  - `members` = 队长实体 `bJ` 向量（包含 1000）
- 这组数据就是「队伍→已加入队伍」窗口渲染的数据源：窗口按 `bK` 找队长、
  按 `bK.bJ` 列队员，因此 B 侧会显示「国建618y（队长）/ 队友乙」。
- 说明：headless 键盘焦点在社交二级菜单里不稳定，自动截图“已加入队伍”
  窗口多次被 `*`/方向键带偏（甚至触发返回角色列表），未能稳定截到窗口；
  但客户端运行时队伍对象已由上述字段直接验证。
- A 侧在 A 登录时 B 尚未在线，快照里没有 B，所以 A 的 `leader=0`；
  双方都在线后重新登录/同步即可互相显示（与好友列表同源限制）。

### 5.76 竞技配对：客户端触发点与配对逻辑

- **客户端触发点**（反编译）：
  - 比武列表「参战」确认（窗口 200）→ `xapplymatch <pid>`（bi.java:11680）；
  - 「观战」确认（窗口 202）→ `r=35&tid=<pid>`（bi.java:11698）。
  - 服务端 `xapplymatch` 入队并 `arena.tryMatch`；命中后
    `queueArenaPush` 写 `pvpPending`，双方 r35 用配对结果覆盖 tid 开局
    （handleBattleStart 已有 PvP 分支）。
- **测试**（arena-match.test.js）：
  - `tryMatch` 两个报名玩家配对成功且双双出队；
  - `xapplymatch` 命令命中已有队列时回调 `onArenaMatch`；
  - `opponentsOf` 等级差 >10 不进列表。
- **真机状态**：双客户端进入比武场的菜单/列表按键时序不稳定
  （NPC 菜单 → 比武场 → 列表 的焦点多次错位），本轮未稳定完成
  “双方报名→配对→进战斗→结算”整链；已把客户端触发点与服务端
  配对逻辑固定下来，后续按「参战（报名）+ 观战（r35）」两步驱动即可。
- server **669 单测（668 通过 + 1 PG 跳过）**。

### 5.77 竞技战斗/结算真机闭环（r35 序号→pid 映射）

- **根因**：客户端「观战」确认发的是列表**序号**（实机 `r=35&tid=2`），
  不是对手 pid。服务端以前把 tid 直接当 pid，导致去打 pid=2 的验收号。
- **修复**：r47 时记录该玩家最近一次对手顺序 `arenaRows`；
  r35 无 pvpPending 时用 `resolveArenaTid` 反查：
  先按 pid，再按序号（含“返回”占位，试 n-1 / n-2）。
- **真机**（积分先重置为 0）：
  - A2(24) 打开比武场 → 观战 → `r=35&pid=24&tid=2`
    → 服务端 `[arena] r35 24 tid 2 -> 1000`；
  - 客户端回合 `r=36&bid=...&pid=24&rnd=2`；
  - r35 tid=-1 收尾结算（PvP 不走 r33）。
  - `/api/arena`：24 `0→10`、1000 `0→2`（胜/败积分），pid2 不再变化。
- **原生「参战」仍未稳定发 xapplymatch**：菜单焦点在 headless 下会漂，
  但「观战 r35」路径已能完成配对→战斗→结算，且由 r47 快照映射到队友。
- 测试：`resolveArenaTid` 序号/pid 两种语义；server **670 单测
  （669 通过 + 1 PG 跳过）**。

### 5.78 宠物被动加成真机验证（融合 +20 最大生命）

- 出战宠：pid24 荒野幼狼 9001（融合槽 `hp:20`）。
- 真机进 PvE 战斗后读客户端宠物战斗实体（`ai.g.bL`）：
  ```
  {"bk":9001,"bw":1,"U":80,"V":11,"c":2002,"e":0,"g":0,"b":10,"k":4,"l":110}
  ```
  - `bk`=9001 宠物模板；
  - `U`=80 = 基础 60 + 融合 20（被动生效）；
  - `c`=2002 = 融合位「最大生命 +20」（`fusionSlotPack({hp:20})`）；
  - `b`=10 攻击、`k`=4 防御、`l`=110 速度，与 `petBattleEntity` 下发一致。
- 战斗截图 `/tmp/petpassive-battle.png`：宠物在战斗左侧独立出战。
- **主动技能未验证/未实现**：`bvDetailEntity` 末尾技能条数固定写 `0`
  （protocol.js），服务端宠物模型也没有技能表；客户端宠物技能窗因此为空。
  要验证“释放宠物主动技能”，需要先补宠物技能数据 + bz 记录下发，
  再在 PvE 战斗日志里确认宠物槽位的技能指令（type55）。

### 5.79 宠物技能下发（技能窗真机可见）

- **协议**：`bvDetailEntity` 末尾技能段 = `u8 条数` +
  每技能 `u8 槽位 + bzRecord`（ai.a(dis,false) @ ai.java:3511
  先读槽位再读 bz）。之前固定 `u8(0)`，宠物技能永远为空。
- **数据**：`pets.skillsOf` 给模板默认技能（9001→基础剑术、
  9002→烈火斩、9003→疾风步）；`petSkillRows` 映射 bz 字段。
- **真机**：宠物→宠物技能窗口显示
  `0/0 剩余技能点 / 技能 / (天赋)基础剑术(1级) / 主动技能 / 自动释放`
  （`/tmp/psk-3-skills.png`）。
- **踩坑**：第一版漏了每技能前面的槽位字节 → r13 解析错位，
  客户端卡在选角；补上后登录恢复。
- **战斗**：r33 的 p 解出动作序列显示宠物槽位 14 也在行动
  （`type:51 actor:14`），但**尚未看到 type55 技能释放**：
  当前 bz 的 q/r/t/u 效果字段为 0，客户端自动 AI 仍按普攻处理。
  下一步需要把技能的伤害/效果字段映射进 bz，再验证自动释放。
- 测试：pet-skill.test.js（技能行字段、slot 字节、多技能顺序）；
  server **673 单测（672 通过 + 1 PG 跳过）**。

### 5.80 宠物技能字段修正（c=自动释放 / p=MP），仍未 type55

- 按客户端读取逻辑修正 bz 映射：
  - `bz.c` = 技能类型（1 被动 / 2 自动释放 / 3 主动；
    `ai.c(bv)` 主动菜单只收 c==3），宠物用 2；
  - `bz.p` = MP 消耗（`ai.a(bv,byte)` 比较 `bv.V < bz.p`），
    以前误填 maxLevel。
- 真机重打一场，r33 的 p 动作序列仍只有普攻：
  ```
  [{"type":51,"actor":15,...},{"type":51,"actor":14,...}, ...]
  ```
  宠物槽位 14 正常出手，但没有 `type:55`（技能指令）。
- 结论：只改 c/p 不足以触发自动释放；还需把技能伤害/效果字段
  （f/g/h/i 与 q/r/t/u）按客户端战斗公式补齐，或从
  「宠物战斗指令」菜单显式选择技能。
- server **673 单测（672 通过 + 1 PG 跳过）**。

### 5.81 宠物主动技能真机释放（type55 + MP 消耗）

- **根因（5.79/5.80 只差最后一步）**：宠物自动 AI 是 `cr.b(bv)`
  （cr.java:904-960）的 `bx.bP` 分支，它只收 `bz.c == 3`；
  目标由 `bz.n` 决定：`cr.e`（cr.java:2170）里十位 1 = 敌方、
  个位 1 = 单体，所以敌方单体是 **11**（21 是己方单体）。
  伤害来自 `bz.q=60`（技能攻击力）+ `bz.r`：
  `cr` 的 `a(byte68)` 用 `bv.c(49) + bz.a()` 叠加，`bz.a()`
  只在 `q==60` 时取 `r`。攻击类型走 `bz.l`（1 近战/2 远程/3 魔法）。
- **修复**：`petSkillRows` 发 `c=3, n=11, l=attackType, q=60,
  r=powerValue1, p=useMP`；9001 默认技能改为疾风步（MP 8），
  便于用 MP 变化量化验证。
- **真机证据**（pid24，荒野幼狼 9001）：
  - 客户端收到的技能记录：
    ```json
    {"a":3,"b":1,"c":3,"l":2,"n":11,"p":8,"q":60,"r":18}
    ```
  - 战斗第 2 回合本方指令：
    ```json
    [{"o":51,"e":15,"f":0,"g":0},
     {"o":55,"e":14,"f":1,"g":0}]
    ```
    `o=55` 技能指令、`e=14` 宠物槽、`f=1` 敌方槽、`g=0` 技能槽 0。
  - 宠物 MP `11 → 3`（扣 8），HP 保持 80（不再打自己）。
  - 战斗画面（`/tmp/petcast-battle-2.png`）显示
    **「荒野幼狼: 疾风步」** 并对怪物造成 47 伤害。
  - 第 7–8 回合 MP=3 < 8 后，宠物指令退回普攻
    `{"o":51,"e":14,"f":1}`——证明技能是 MP 门控、不是常驻平A。
- 测试：`pet-skill.test.js` 增加客户端 `cr.b/cr.e` 选择逻辑的
  逐字段对拍（c=3、MP 门控、n=11 敌方单体、n=21 己方单体不选）；
  server **674 单测（673 通过 + 1 PG 跳过）**。

### 5.82 竞技原生「参战」真机闭环（xapplymatch + 双人配对）

- **客户端链路**（b.java:100-140 / bi.java:8988-9010 / 11680）：
  r=47 列表（窗口 198）→ `53` 打开 4 项菜单 → `56×2` 选
  「Will participate in resorting to violence」→ `53` 打开确认框
  （窗口 200，按钮 取消/确定）→ `56` 选「确定」→ `53` →
  `xapplymatch <opponentPid>`（ai.f → r=15 `&cmd=`，UTF-16BE hex）。
- **真机**（A=24、B=1000 各一个客户端）：
  - 菜单选中项文本（运行时读 `s.J/ct.a`）：
    `查看比武详情 / 观看比武战斗 / Will participate... / 返回`；
  - 确认框按钮：`取消 / 确定`，选中 `确定`；
  - 客户端最后发出的 URL：
    ```
    r=15&pid=24&...&cmd=00780061... = "xapplymatch 1000"
    r=15&pid=1000&...&cmd=00780061... = "xapplymatch 24"
    ```
  - 服务端队列：A 单独报名后
    `{"size":1,"pids":["24"]}`、`me.queued=true`；
    B 报名后
    `{"size":0,"pids":[]}`（24 与 1000 都 `queued=false`）——
    `arena.tryMatch` 只有命中才会同时删两条，即**配对成功**。
- **顺带修正**：r47 行的 `g/h/i` 在客户端是报名费（金/银/铜），
  以前误发 hp/atk/def，确认框显示「费用:1/10/5」；现在发 0，
  确认框只显示文案 + 取消/确定。
- 测试：`client-loop.test.js` 增加 r47 行报名费字段解析断言；
  server **675 单测（674 通过 + 1 PG 跳过）**；`content:check` OK。

### 5.83 副本战斗结算修复 + 活动/副本闭环（矿洞清剿）

- **根因（真机日志）**：
  ```
  [permit] issue 24 map 4 group null seed 2144299792 i -5
  [battle] permit 24 reason map map 1 ... permitMap 4
  ```
  r=33 请求不带 `map`，`mapOf(params)` 默认 1，strict 凭证因
  `reason=map` 拒绝 → 击杀不推进任务。
- **修复**：
  - `handleBattleEnd`：`params.map` 缺失时按
    `战斗 permit.mapId > sessions.mapId > 1` 回填地图；
  - `killed` 组成员兼容两种内容形态：V2 是 `{id,flag}`、
    内置默认是裸数字（旧代码只读 `m.id`，默认世界击杀恒为 0）。
- **真机闭环**（活动 10003「矿洞清剿」→ 废弃矿洞 map 4）：
  1. 活动窗 →「矿洞清剿」→「进入活动地图」，客户端 `ai.aJ=4`；
  2. 矿工头目接取任务 1008（`state=active`）；
  3. 第 1 场矿洞虫群：`progress 0→2`；
  4. 第 2 场：`progress 2→4`，`state=done`；
  5. 回矿工头目 → 菜单「完成 <矿洞入口>」→ 交付：
     `state=claimed, claims=1`，金币 `1818→2618`（+800）、
     经验 `776→1976`（+1200）、背包 20006 `+2`。
- 测试：`battlePermit.test.js` 新增「非 1 号地图 r33 不带 map」
  用例（permit 地图结算 + 整组击杀计数）；
  server **676 单测（675 通过 + 1 PG 跳过）**；`content:check` OK。

### 5.84 农场最小闭环（状态 + r105 三模式 + xfarm 命令 + 进农场）

- **服务端**（新 `server/src/farm.js`）：
  - `player.farm`：类型/农场点/4 栋建筑（池塘/矿场/森林/田地）；
  - r105：type=1 生产总览（t 对象计时）、type=2 建设管理
    （cs 列表）、type=3 建筑详情（ai.p case 3 布局）；
  - `xfarmcreate <1..5>` / `xfarmdelete` / `xfarmproduce <slot> <workers>`
    / `xfarmharvest <slot>`，生产时长按建筑类型 30–90s；
  - 进入农场：ce type4 `m=0x20000000|owner`（bi.java:19201
    `co.d(pid)`，e/f=10/10）→ pendingMaps 保留农场 id；
  - r13 bit25（0x2000000）农场段：`u8 4 / i32 owner / UTF name /
    i16 points / u8 aY,aZ,ba / u8 n / 每栋 kind,level,slot,objId,layer,flag`
    （ai.g(dis) @ ai.java:3046）。
- **真机**（客户端主菜单 → Home → …）：
  - 「创建农场」→ 类型窗（普通/矿产/农业/林业/渔业）→ 选普通 →
    `xfarmcreate 1`，`/api/admin/player` 出现 4 栋建筑；
  - 「生产总览」窗口显示：农场主 / 农场点 0 / 4 栋建筑 / 守卫「无」
    （`/tmp/farm-overview.png`）；
  - 「建设管理」打开 ck 列表（4 行）；
  - 「进入农场」→ 客户端 `ai.aJ=536870936`（0x20000000|24），
    农场图场景里 4 个 ap 的 `a` 分别被写成 1/2/3/4
    （运行时 `CO_N` dump：e=13/14/9/7，对应 layer 1/2/8/9）。
- **踩坑**：
  - 客户端在普通地图也请求 bit25，非农场图必须回 `u8(0)`，
    否则后续段错位、客户端退回登录；
  - r13 的 `d` 里也会带 ce type4（农场 entry 就在 r13），
    以前只在 r12 分发 → 农场进不去；
  - 农场图 id 会被 `world.getMap` 回落成 1，`enterMapFor` 必须保留原 id。
- **建筑交互（12-15 补）**：客户端农场建筑点击走
  `bi.java:18918 a(ba)`，需要 bit13 下发 4 个 `bz=0` 的隐形 ba
  （`bk=slot+1`，`co.e(bk)` 反查 `ap.i`），场景段 id 必须是
  `0x20000000|pid`（`co.c(场景id)==2` 才进农场分支）。
  真机闭环：走到 (10,6) 顶一下建筑 → 窗口 156
  「农场任务 / 生产、收获产物 / 返回」→ 选生产 → r105 type3
  → bn 窗口 → 左软键 → `xfarmproduce 2 1 0 0`，建筑变为
  growing（`/tmp/farm-156.png`、`/tmp/farm-bn.png`）。
- **一次性静态段**：场景(2048)/贴图(524288)/ba(8192) 只在进图
  第一个 r13 下发；每包都发会让客户端反复「正在创建地图…」，
  贴图永远加载不完（已修）。
- **建筑贴图（12-15 续）**：已显示。最终走客户端 JAR 的 `/building/`
  资源回退（`ar.java:894/960/525`），服务端不再下发 9701–9704 的
  `co.w`：
  - `tools/inject-art.mjs` 往 JAR 注入 `building/9701-9704`
    的 `.spr`（帧+动作+状态段）、`.fr`（帧矩形）、`.png`；
  - 服务端 bit25 每栋的 `level` 字节写 **0**：`ar.a(ap.b, ap.c)` 会把
    帧号打进资源名高位（`level=1` → `/building/75237.spr`），写 0 才
    落到 `/building/9701.spr`；
  - `e2e.sh` 与 `jar-service.js` 都在打补丁后跑注入，站点 JAR 换哈希名。
  - `r.a()` 的边界只在 `ar.e`（状态段）非空时计算；`.spr` 的状态段不能省，
    否则 `r.m/r.n=0`，场景物件整栋不绘制（实机踩过）。
  - 真机：`ap.j` 非空、`m0` 图像非空、`k/l=108/144`、`m/n=32/32`，
    截图四栋建筑（池塘/矿场/森林/田地）可见；生产→收获仍闭环
    （背包 20002 4→5）。
- **多客户端重登**：`handleMainLogin` 清理 `farmSceneSent/farmStateSent`，
  新客户端首个农场 r13 仍会拿到场景+建筑+bit25。
- 测试：`server/test/farm.test.js`（创建/生产/收获/r105 三模式/
  xfarm 命令/ce type4 进农场 + bit25 段）；
  server **681 单测（680 通过 + 1 PG 跳过）**；`content:check` OK。

### 5.85 家园（121 号图）接入

- **客户端证据**：主菜单 `Home` 子菜单第 1 项 `Into the home`
  （`av.M = ["Into the home", ...]`，bi.java:1621/13656）→
  `ce type4 e=10 f=10 m=121`（bi.java:13667）。
- **内容**：`server/content/world.v2.json` 新增 `maps[121] 家园`：
  12×12 石砖室内、边界不可走、固定落点 (10,10)，3 个装饰物，
  (10,9) 一格传送门回荒村（world.portalAt 在移动后切图）。
- **PG 权威模式**：`world.applyDbMaps(rows,{mergeContentOnly:true})`
  只补 PG 里没有的 content-only 图（121），不覆盖已有图；
  `index.js` 启动调用时传该选项。
- **真机**：Home → 进入家园 → `ai.aJ=121`、落点 (10,10)、
  场景稳定（`/tmp/home-map2.png`）；向北走一格 → 传送门回 1 号图。
- 测试：`server/test/homeMap.test.js`（内容加载/落点/传送门/
  PG 合并）与 `content.test.js` 地图计数 9。

### 5.86 家园/温泉（r=51/52 + xhome_*）

- **先更正一个前提**：温泉在客户端**不是地图**。全工程只有两处
  `r=51/52` 请求构造点（`ai.java:2940/2946`），都来自家园/温泉：
  `ai.a((byte)1)` → 仓库、`ai.a((byte)2)` → 温泉、`ai.I()` → 温泉物品；
  对应窗口 121/122（升级信息）、222（确认）、223（温泉菜单）、225
  （可领物品）。客户端没有任何 `ce type4 m=122` 或第二张温泉图。
- 服务端新增 `server/src/home.js` + `r=51`（bt 布局：k,a,b,c,d,j,e,f,g,h,i）
  和 `r=52`（`[i32 id, UTF 名称]` 列表）；`xhome_upgrade1/2` 提升
  仓库/温泉等级，`xhome_get_item <id>` 每日领一次并进背包。
- 单测：`server/test/homeSpa.test.js`（r51 完全消费、r52 列表、
  升级 + 每日领取）。
- **客户端入口状态**：`bi.a(short)` 的 case 50（温泉菜单）只由
  `bi.java:13243` 的「命令字符串 → 菜单 id」路径调用，而该路径的
  字符串表 `av.a(false)` 只含商城/时装（`av.java:510-523`）；本 J2ME
  包把这条入口裁掉了。没有可点的客户端入口，因此无法在真机上打开
  温泉窗口；服务端协议与数据已就绪。

### 6. 验证

- server：**660 单测（659 通过 + 1 条 PG 按需跳过）**，新增
  `test/nation-building.test.js`（4 项：国家建筑建造/升级/拆除、r83 列表逐字节、
  权限、国库/上限）、`test/marriage-chat.test.js`（2 项：聊天求婚/接受、拒绝/找不到角色）、
  `protocol.test.js` 的造型三组断言，新增
  `test/push-notify.test.js`（9 项：定向隔离/一次性/TTL/打包流/attr 白名单/
  邮件弹窗闭环/拍卖与公会事件）、`test/npc-menu.test.js`（7 项：ba 逐字节对拍、
  内容包与内置图菜单约束、窗口代号 round-trip、编码不混用、内容漂移告警）、
  `test/quest-protocol.test.js`（5 项：ak 位图不串扰、az 轻格式字节恰好消费完、
  10 槽上限、接任务后 bit2/bit3 真下发）、`test/mission-accept.test.js`（6 项：ce12 布局、
  az 全量对拍、bit14 定义下发、接取/交付命令进心跳）、
  `test/bag-window.test.js`（3 项：cf 行对拍、真实背包、空背包）。
- `tools/verify-http-flow.mjs` 增加聊天编码 + 竞技场 head 两组断言，全部通过；
  `verify-ws-flow.mjs` 全通；studio typecheck + 21 测试通过；`content:check` 通过。

### 7. 仍未闭环

- `bi.a(short)` 代号表只核实了常用一部分（23/25/26/36/37/42 未展开），用前需自读。
- 背包窗 `l..q/k/s` 的渲染语义未核实（名字/数量已对，属性列仍为 0）。
- PvE 反作弊仍只记录；断线重连/多实例 Redis/支付/运行时 i18n 未做。

## 上一版（2026-12-13 回归调研：修掉两个「假接通」）

上一轮宣称「已接通」的动作链路，本轮逐条回到 `decompiled/` 字节码复核，
证实并修掉两个**实际不生效**的实现。协议规格见 PROTOCOL.md §11。

### 1. 聊天文本是乱码（P0，已修）

- r13 `bit1024` 的布局一直是对的（`ai.n case 1024` → `ai.u`，ai.java:5336/4812），
  但**内容段不是 UTF-8**：客户端读回后走 `new String(av.b(bytes), "UTF-8")`（ai.java:4824），
  `av.b` 是「2 字节/字符」打包流（av.java:722，等价 UTF-16BE，`U+FEFF` 为填充、奇数长度丢尾字节）。
  旧实现直接 `Buffer.from(text,'utf8')` → `'A','b'` 被解成 U+4162，中文整条废掉。
- 新增 `protocol.packText()`（av.c 等价）+ `unpackText()`（av.b 复刻，测试对拍用）；
  聊天段改为打包流，截断落在**偶数边界**（254 上限）。
- 顺带补了**角色私有通知通道** `chat:pm:<pid>`：只有本人能收到，
  服务端→客户端的定向提醒不用再蹭世界频道。

### 2. 竞技场「心跳推 head=35」是死代码（P0，已修）

- `ai.k(byte[])` @ ai.java:4432 第一行就是 `if (readByte() != 12) return 255;`
  （ai.java:4438-4440）→ r=12 响应带任何非 12 的 head 都被整包丢弃，
  上一版「配对成功后下一次心跳推 `head=35 mode=2`」客户端根本收不到。
- 客户端开局是**主动**的：`ai.b(int tid, String d)` @ ai.java:2013-2022 构造
  `r=35&pid=&tid=<目标>&map=&t=&b=`，触发点 bi.java:16196（选菜单项后本地切状态 35）。
- 改为：`pvpPending` 保留，`handleBattleStart`（r=35）用**服务端配对结果覆盖客户端 tid**，
  并通过 §1 的私有通知把对手 id 推给玩家，让他发出 r=35；心跳恢复恒定 `head=12`。
- 过期配对（>120s）现在会被清掉，不再无限占位。

### 3. 纠正了两条错误认知

- **`ce type4` 不是攻击**：`case 4` 执行的是 `bx.b((byte)e, f)` @ bx.java:583-589，
  只赋值 `bp/bq` 与像素位 `br/bs = *24` 后 `x()`，**不发请求、不开战**。
  所以窗口行只要 `l`（实体 id）填 0/不存在就安全；「点了没反应」的真因是 §2。
- **`ce` 命令记录是 12 字节定长**：ai.java:4510-4518 `av.a(dis,buf,0,12)` → `ce.b(byte[12])`；
  字段 `e/f/g`=u8、`i/j/k`=i16、`l`=i32、`o`=type（ce.java:311-356），
  服务端 `heartbeatBattleResponse()` 的 12 字节与此吻合（原实现没错，但此前无人核对）。

### 4. 新发现：聊天段同时是「命令推送」通道（可用于补客户端入口）

ai.java:4824 解出文本后先问 `bi.a(String)`（bi.java:19212），以 `xalter/xreset/xfullupdate/
xenter/xnewtopic` 开头的**不显示**，直接进 `bi.b(String)`（bi.java:19231+）分词执行。
已逐条定位：`xalterplayer pid attr value`（数值纠偏，正好治 §11.7 的金币回跳）、
`xalteropenmail mailId`（弹邮件窗）、`xalter_store_id`（开商店）、`xalter_weather`、
`xalternextmap`、`xalter_playername`。→ 公会科技/国家战争/拍卖这类「后端有、前端无入口」
的系统，不必新造窗口，先用这些现成钩子。明细见 PROTOCOL.md §11.8。

### 5. 内容校验的假绿灯（已修）

`npm run content:check` 的 `DEFAULT_FILE` 指向 `server/.data/world.json`（服务端运行时 dump，
gitignore、随进程落盘，quests/activities 会被运行期状态覆盖），而不是作者填写的
`server/content/world.v2.json`。结果：内容包里明明有 4 任务/2 活动，check 却报
`stats.quests=0, stats.activities=0` 且仍然 `OK` —— 校验的根本不是那份文件。
现在默认目标改为 `content/world.v2.json`（`EMPIRE_CONTENT_FILE` 仍可覆盖），
并在 `test/content.test.js` 加了一条断言钉住默认目标。

### 6. 仍未闭环（别当已验证）

- **NPC 菜单 `q/r` 语义与任务接取入口**（§11.5）：各 r 的窗口载荷是逐 r 各写一套，
  没有统一行结构，尚未读到确切的 read 序列 → **当前状态视为未验证**。
- **背包窗数据源**（§11.6）：`r20` 非 100 分支仍返回地图静态 `cfItems`，
  条目结构与尾部字段未逐字节对齐。
- **三币种**（§11.7）：客户端 type15 在本地扣伪槽 15/16/17/109（ce.java:1280-1299），
  服务端只扣 gold → 同步必回跳。**后续已解决**（§16：`xalter_money1/2/3` 增量回推 + 兑换）。
- PvE 反作弊仍只记录不拒绝；多实例 Redis/支付/运行时 i18n 未做；
  内容量 12-13 扩充到 4 图/11 怪/10 任务（仍是可玩 Demo 规模，不是完整资料片）。

### 7. 验证

- server：**423 单测（422 通过 + 1 条 PG 按需跳过）**，新增
  `test/regression-audit.test.js` 12 项断言（含 av.b/av.c 对拍、UTF-8 反例、
  r13 bit1024 必须是打包流、心跳必须 head=12、配对走 r=35 开局）。
- 原 `client-loop.test.js` 里「下一次心跳推 head=35」这条断言本身就是错的
  （它验证的是被客户端丢弃的行为），已改为断言 `head=12` + `r=35` 回 `head=35`。

## 上一版（2026-12-12 老客户端真实入口 + 长线系统）

这一版按反编译证据修正了客户端动作链路，并把之前“只有 /api”的长期系统接到游戏内。

### 1. 客户端动作路径修正（重点）

- **「Enter event map」是 `ce type4`，不是 type15**：
  活动窗 `cq.java:78` → `bi.java:16714` → `ce.java:600` 设置 `o=4`，
  字段 `e=行.f / f=行.g / m=行.e`（目标 id）。服务端改为**按 `m` 在
  活动/任务命名空间分发**，不再把 `e` 当动作码。
- `ce type15 e=4` 的真实语义是宠物技能菜单（`bi.java:16657`，“技能给予”），
  已移除误分发；type15 现在处理 `e=3` 学技能、`e=6` 商店购买。
- `ce type14` 补齐字段布局，镜像客户端本地背包变更（加/扣/移除/数量）。
- r91 修正：详情模式读 `op`（`ai.java:1696`），活动 id 必须 ≥10000
  （`ai.n()` 阈值），r91 只放活动，任务移出。
- `r94 op=3` 改为拍卖**购买**（`bi.java:2806`），`op=5` 才是服务端扩展上架。
- `r47` 修正为比武/竞技场对手列表（`bi.java:8052`），邮件列表走 `r20 type=100`。
- r20 type=100 下发角色真实邮件；`xread_mail` 读取时同时领取附件。

### 2. `&cmd=` / `&msg=` 通道（原客户端按钮真正入口）

- 新增 `server/src/xcommands.js`：URL 解码 + 命令路由，覆盖
  `xrelationadd/xrelationdel`、`xcountrycreate/join/leave/accept/modify/upgrade*`、
  `xcontribute`、`xread_mail/xnewmail`、`xachievereward`、`xapplymatch`、
  `xjoinworldwar`、`xsettitle`、`xenter`、`xpetname` 等。
- r15 与 r12 都会解析；未知命令返回明确失败并记录，不再静默丢弃。
- 竞技场配对成功后，双方下一次心跳会收到 `head=35 mode=2` 开局推送。

### 3. 长线系统（后端 + 游戏内入口）

- 公会：科技树（6 项 0..10 级）、捐献、仓库、公告、踢人/转让、贡献榜。
- 国家：国库/税率、官职、外交关系（中立/同盟/敌对）、
  宣战→备战→战斗→结算状态机（储备金托管、胜方拿储备、战报）。
- 拍卖：竞价（加价、被超退款）、一口价、到期结算/流拍退回、5% 税入国家国库。
- 安全/持久化：PG 账号表补 `role/banned/ban_reason`，删角真正落库；
  `/m/h` 64KB body 上限 + 默认 120 次/10s 限流；
  r12/r15 命令队列 pid 与请求 pid 不一致时整包丢弃。

### 4. 待办

- 真机 MicroEmulator 回归（本次仍以协议单测 + 命令字节样例为主）。
- r40 好友/黑名单、r49/51/52 家园/温泉、r105 农场等窗口的数据源仍待逐个对齐。
- 内容量仍为演示规模；`server/content/world.v2.json` 可继续填。

## 上一版（2026-12-11 内容流水线 + 客户端动作链路）

这一版把「内容可填」和「J2ME 里能点」补齐：

### 1. V2 内容模型（填内容不改代码）

- `studio/shared/src/v2.ts` 扩展：技能完整 GameSkill 字段、掉落（万分比）、
  任务（kill/collect/talk/visit + 前置/等级/自动接取/任务链/NPC/奖励）、
  活动（r91 窗口 + action 码 + 时间窗/奖励）、商店（库存/补货/货币/回收率）、
  NPC 关联商店/任务/活动。
- `studio/shared/src/validateV2.ts` + `server/src/contentPack.js` 双层校验：
  怪物组→怪物、任务→怪物/物品/技能、掉落→物品、商店→物品/NPC、NPC→任务/活动/
  商店、地图摆放→目录、玩家初始槽位、任务链环检测。
- `server/content/world.v2.json`：可直接编辑的完整起点（12-13 扩充为 4 图 /
  11 怪 / 6 技能 / 10 任务 / 2 活动 / 4 商店 / 14 物品）。
- `npm run content:check` / `content:export`；`EMPIRE_CONTENT_FILE` 可指向内容包。
- 启动时 `bootstrapContent()` 把 `catalogs.skills/quests/activities` 注入运行时；
  新角色自动接取 `playerDefaults.quests` 与 `autoAccept` 任务。

### 2. r91 / ce 动作分发（修复“按钮是死的”）

- **r91 修正为活动窗口**（`cq`：Activity/Date/Title，`game-strings 823/840/841`）；
  技能回到 `r55/r79/r92`。
- `server/src/activities.js`：活动定义、r91 条目、领奖、按 id 执行自然动作。
- `handleHeartbeat` 解析 `ce type15`（`e=4, j=条目 id`）与 `ce type4`
  （扩展动作码：接/领任务、读/领邮件、拍卖买卖/撤单、入会/入国、领活动），
  执行后立即落库；客户端下次拉面板即可看到新状态。

### 3. 运营基础设施

- `liveops_state` PG 表 + `LiveOpsStore.attachRepo()`（写后缓存，失败回落 JSON）；
  启动/优雅退出都会刷盘。
- `/gm` 单页 GM 控制台（登录、搜索、发放、快照、封禁、邮件、工单、审计）。
- 高额补发双人复核（`EMPIRE_GM_APPROVAL_THRESHOLD` + `/api/admin/approvals/*`）。
- 工单创建广播到 WS `system:gm`；聊天敏感词/禁言/历史；
  改密/找回自动撤销该账号全部 token，新增设备列表/一键下线。
- PvP：积分接近匹配、同对手 24h 重复交手倍率 1→0.5→0、赛季开启/历史。
- 邮件 30 天过期 + 一键领取；技能扩到 10 条完整数值 + 技能栏 + 回合冷却；
  金币每日收支/大额风控摘要。

验证：单测 **356（355 通过 + 1 条 PG 按需跳过）**；内容包
`npm run content:check` 通过；HTTP/WS E2E 仍全通。

边界（**12-12 已修正**：真实入口是 `ce type4`，见顶部最新进展）；
多实例仍需 Redis。

## 上一版（2026-12-11 运营系统）：经济 / 任务 / 邮件 / 社交 / 竞技 / GM

把「能进游戏」推进到「能运营」：金币账本、商店买卖、任务、邮件、好友/公会/国家、
宠物、竞技场匹配、拍卖、宝石、账号找回、工单与 GM 后台全部落地。新模块默认
只在 `/api/*` 与既有 r 命令的 handler 层生效，J2ME 客户端协议不变。

| 系统 | 模块 | 协议 / API | 说明 |
|---|---|---|---|
| 金币账本 | `economy.js` | 内部 | 所有金币增减走 `recordGold/grantGold/spendGold`，`ref` 幂等 |
| 商店 | `shop.js` | r80 列表、r94 op1/2、`/api/shop*` | 价格取地图 `shopItems.v1`，出售 50% 回收 |
| 任务 | `quests.js` | r107 列表、`/api/quests/*` | 接取/击杀/收集进度/领奖，r33 胜利自动推进 |
| 邮件 | `mail.js` | r47 列表、`/api/mail/*` | 附件金币/物品、领取幂等、GM 补发 |
| 好友/公会/国家 | `social.js` | r45/46 好友、r83/r84/r85 国家、`/api/friends|guilds|nations` | 单进程 JSON；多实例需独立表 |
| 宠物 | `pets.js` | r43/r44、`/api/pets/*` | 领养/出战/金币喂养升级 |
| 竞技场 | `arena.js` | r48/r49/r52、`/api/arena*` | 等级 ±5 匹配、积分榜（胜 +10/负 +2） |
| 拍卖 | `auction.js` | r95、`/api/auction/*` | 挂单/购买/撤单，5% 交易税 |
| 宝石 | `gems.js` | r96、`/api/gems/combine` | 3 颗同级合成高一级 |
| 账号 | `accounts.js` | r64 删角、r68 op1/2、`/api/account/*` | 改密/改名/删角；`/api/auth/forgot|reset` 找回 |
| GM/客服 | `gm.js`、`liveopsApi.js` | `/api/admin/*` | 封号、补发、邮件、快照/回滚、工单、审计 |

客户端协议侧的变化：

- `r94` 现在是真正的商店动作（客户端 `op=1` 购买 / `op=2` 出售 / `op=4` 撤单），
  不再是空动作；无 pid 的探测包仍回无副作用成功包。
- `r107` 返回真实任务状态（id/名称/描述/进度/奖励/可领取）。
- `r47` 返回玩家自己的邮件；`r43/r44` 返回出战宠物属性。
- `r45/46` 映射好友列表；`r83/r84/r85` 在国家数据存在时返回真实国家成员。
- `r48/r49/r52` 从真实角色榜生成；`r55/r79/r91/r92` 技能表使用 `skills.js` 的
  GameSkill 字段（攻击力/命中/蓝耗/等级上限/已学等级）。
- `r64` 删角需要 un/key（或 Bearer token），且只能删自己账号下的角色。
- `r68` 支持改密/改名；封禁账号在 `requirePlayer` 处直接 `-115`。

验证：单测 **340（339 通过 + 1 条 PG 按需跳过）**，新增
`test/liveops.test.js`（10 条）与 `test/liveopsApi.test.js`（13 条）。
接口清单见 `LIVEOPS.md`。

边界：liveops 数据（公会/国家/拍卖/工单/审计）目前是 `liveops.json` 单进程落盘；
接 PG 后应拆表。拍卖成交/邮件附件的物品转移是简化实现；玩家私聊/公会审批流
未逆向完整，先提供直接添加/加入。经济系统没有反作弊风控（异常金币只记审计）。

## 上一版（2026-12-11 双栈）：WebSocket 网关 + token 鉴权 + 最小 GM API

保留 J2ME HTTP 客户端，同时在同一个 `http.Server` 上挂 `/ws`：

- `server/src/wsGateway.js`：hello/login/token 认证、`req` 复用 router/handlers、
  二进制回包 `[u32 id][u32 bodyLen][body]`、chat/presence 频道、心跳/限流/Origin 校验。
- `server/src/sessionTokens.js`：多设备 token（24h 滑动续期、绑定 pid、撤销），
  不再只靠 IP 绑定。
- `server/src/httpApi.js`：`/api/auth/login|logout`、`/api/me`、`/api/presence`、
  `/api/admin/players`、`/api/admin/broadcast`、`/healthz`、`/readyz`。
- `server/src/presence.js`：在线连接/pid/频道订阅；`server/src/rateLimit.js`：
  登录/WS 消息限流。
- HTTP `/m/h` 也支持 `Authorization: Bearer <token>`（原客户端不带 token 时继续走 IP/key）。
- 新工具：`tools/verify-ws-flow.mjs`；文档：`WEBSOCKET.md`。

验证：单测 **317（316 通过 + 1 PG 按需跳过）**；`verify-ws-flow` 全通
（hello → login → r63 → r65 → r13 → 订阅聊天 → 广播）。

边界：token/presence/频道目前是单进程内存；多实例需要 Redis pub/sub + 网关路由。
聊天未接审核/持久化；GM API 是最小可用，不是完整运营后台。

## 上一版进展（2026-12-11 P0）：怪物段恢复 + 一次性战斗凭证 + pid 会话绑定

### 1. r13 三件套恢复（bit13 / bit16 / bit17）

上一版为了修「登录退回选人页」，把 bit16/17 的载荷清空、bit13 只发 NPC，
结果客户端地图里没有任何怪物来源，撞怪也进不了状态 27。本次按客户端源码恢复：

| 段 | 客户端解析器 | 服务端实现 | 内容 |
|---|---|---|---|
| bit13 (8192) | `ba.a(dis,1)` @ ba.java:137 | `baSegment` | NPC + 怪物（`mobToBaObject`，bj=1、p[0]=组 id、b=3） |
| bit16 (65536) | `ai.i(dis)` @ ai.java:3202 | `monsterGroupsSegment` | u8 组数 + 每组 i16 id/u8 bC/u8 成员数 + 成员(i16 定义 id,u8) |
| bit17 (131072) | `ai.h(dis)` + `ai.a(dis,false)` @ ai.java:3140 | `monsterDefsSegment` | 怪物定义（名称/模型/等级/HP/15 个 short/4 组动作）+ 空外观表 |

`BASE` 现在同时包含 `8192 | 0x10000 | 0x20000`；缺 bit17 时 `bF` 为空 →
`ai.A(组id)` 返回 null → 状态 27 直接退出（源码级证据：ai.java:6212）。

**测试不再放过这个回归**：`protocol.test.js` 的「bit13 ba 含怪物」现在用
`EMPIRE_MAP_MASK_OVERRIDE` 只下发三件套，按客户端字段顺序逐字节解析，
断言 ba 数量/NPC+怪物 id/`p[0]=groupId`、bit16 组表、bit17 定义表都能完整消费。

### 2. 一次性战斗凭证（battle permit）

PvE 战斗在客户端本地完成，服务端只收 r=33；之前任何能发 HTTP 的人都能直接
`r=33&bs=2` 领经验/金币/掉落。新增 `server/src/battlePermit.js`：

- 客户端进场发 `ce type50`（i=组 id / i=-5）时，服务端签发 permit，
  绑定 **pid + mapId + groupId + seed（r13 下发的 ai.aF）**；同一场战斗的两次
  type50 复用同一个 permit id。
- r=33 必须带同一 permit：group/seed 匹配、未过期、只用一次；否则回
  `[33][i16 -112][UTF]`，不发任何奖励。
- **permit.id 同时作为 PvE 结算幂等键**。PvE 的 r=33 没有 `bid`，旧实现用
  `pid:nosession` 会把 5 分钟内第二场正常战斗当成重发；现在每场握手一个新 id。
- `EMPIRE_BATTLE_PERMIT=strict|warn|off`，默认 strict。
- seed 不符时仍写 `lastBattleLog`（`reason='seed'`、`seedMismatch=true`）供排障。

### 3. pid → 登录会话绑定

原始客户端后续请求只带 pid、不带 key，所以 `server/src/sessionBinding.js` 用
「r60/r54 登录 IP + r63/r65 的 key/IP」把 pid 绑定到会话：

- r=60/r=54 成功后记录 `ip → uid/key`；
- r=63 校验 key；r=65 优先认 key，否则用同 IP 最近登录补绑；
- r=12/r=13/r=15/r=22/r=33 等带 pid 的写操作加 `requirePidOwner`：
  key 匹配或来源 IP 与绑定一致才放行，否则 `-113 会话未绑定`。
- `EMPIRE_AUTH_MODE=strict|warn|off`，默认 strict；`EMPIRE_TRUST_PROXY=1` 时才信
  `X-Forwarded-For`，否则用 socket 地址（防伪造头）。

同时去掉了「空账号/空密码自动登录 test1234」的后门，改为显式
`EMPIRE_ALLOW_TEST_LOGIN=1` 才启用。

### 4. 验证

- 单测 **295（294 通过 + 1 条 PG 集成按需跳过）**。
- `node tools/verify-http-flow.mjs`：r60→r63→r65→r13→r12(type50)→r33 全通；
  无 permit 的 r33 返回 -112。
- **真实客户端（MicroEmulator + build/empire-zh-latest.jar）实机回归**：
  登录 → 选角/进图 → 走到山贼格 → 状态 27 战斗（回合 1/30→2/30→3/30）→
  结算回图；服务端账本 exp=22 / gold=11 / 掉落进背包，证明 r12 type50 签发的
  permit 被 r33 正确消费。

### 边界

- permit 不是强反作弊：客户端仍可伪造一次「进场」再伪造结算；它挡住的是
  「完全不打架直接刷 r33」以及重放/串场。逐回合校验仍需服务端重放整场战斗。
- pid 绑定是内部演示级保护：同一 NAT/反代后的玩家共享 IP，彼此无法区分；
  公开运营需要给客户端打补丁，把会话 key 带进每个请求。
- 商店购买、任务进度、社交系统仍是占位；内容量仍是 2 张图/5 只怪。

## 上一版进展（2026-12-10 RNG）：Java Random 精确移植 + 战斗种子契约

- `decompiled/cr.java:10,42`：战斗 RNG 是 `java.util.Random`，`cr(long seed, ...)` 里
  `this.m.setSeed(this.a)`；唯一取数封装 `cr.b(n) = abs(nextInt()) % n`（1197 行），
  `cr.a(n,n2)` 再包一层区间。
- 新增 `server/src/rng.js`：`JavaRandom`（48 位 LCG、setSeed、nextInt、nextInt(bound)
  的拒绝采样、nextBoolean/Double/Long、客户端的 `absMod/range` 封装）。
  **用真实 JDK 17 跑出 5 个种子 × 3 组调用序列做 fixture**，逐位一致（含 2^53+1 的大种子）。
- `ai.aF`（战斗种子）追到 `ai.java:3389` 读自 **r=13 的玩家实体**；`bi.java:10409`
  `new cr(ai.aF, units)`。修正了一个会让校验永远失败的老实现：原来 `seed` 用
  `Date.now()+id*7919` **每帧 r13 都变**，客户端缓存的 aF 与我们记的对不上。
  现在角色上有稳定的 `battleSeed`，每次 r13 下发同一值、每场 r33 结算后轮换；
  r33 回传的 `seed=` 必须匹配，不符记 `seedMismatch`（默认只记不罚）。
- 测试 **270（269 通过 + 1 条 PG 集成按需跳过）**，新增 `test/rng.test.js` 9 条：
  Java 序列 fixture、bound 拒绝采样、absMod、setSeed 重放、2^53 精度、种子稳定/轮换/不符。

### 边界（必须说清）
**Java RNG 对齐了，但「整场逐回合重放」还没做完**：要复现每一次掷骰，
必须把客户端 `cr.java` 的战斗引擎（出手排序、命中、伤害、状态分支里的全部
`b()/a()` 调用）按同样顺序搬过来。那是一个几千行的 obfuscated 类，不是一层 RNG
能替代的。当前达到的是「**强绑定 + 可观测**」：
`r=33` 的 `p` 解出整场动作序列 + `seed` 与服务端下发一致 + 公式层做合理性检查。

## 上一版进展（2026-12-10 深挖）：r=33 战斗日志解码（TEA）

- 读完 `decompiled/an.java`（65 行）：这是**改版 TEA**（delta=0x9E3779B9，32 轮），
  key = `("0" + seed + bZ).getBytes()` 补到 16 字节、小端拆 4 个 int。
  轮函数被写成「两段相加」而非教科书的三段异或，但每步只依赖已更新的另一半，
  所以严格反序（先扣 v1 再扣 v0）就能解。
- 结构：`words[0] = 原始字节数`（不加密），`words[1..]` 两两加密；每字大端。
  解密后得到 `ce.b(Vector)` 的产物 = **整场战斗的动作序列**（每条 4 字节
  `[type][e][f][g]`），可直接用 `commands.decodeBattleOrders` 解析。
- 新增 `server/src/tea.js`：`keyWords / encryptPair / decryptPair / sealBytes /
  unsealBytes`（`sealBytes` 是我们按原码镜像出来的编码器，用于自检往返）。
- `handleLogin` 记录客户端登录串里的 `&s=<bZ>`（会话级，不落库）；
  `handleBattleEnd` 解 `p` → 存 `lastBattleLog`（`battleLogOf(pid)` 可查），
  `EMPIRE_VERIFY_BATTLE=1` 时做基础校验（报胜却没有任何攻击/技能动作 → 记警告）。
- 测试 **261（260 通过 + 1 条 PG 集成按需跳过）**，新增 `test/tea.test.js` 7 条：
  常量与 key 展开、单对往返（含负数/高位）、bytes↔words、整包 seal→unseal、
  动作序列还原、异常输入、以及「r=33 带 p → 解出动作序列」的端到端。

## 上一版进展（2026-12-10 P1）：r=30 指令包破解 + 战报回显

- **推翻旧结论**：`r=30` 的 `p` **不是加密队列**。证据 `ce.b(Vector) @ ce.java:290`
  —— 每条动作只序列化前 4 字节 `[type][e][f][g]`，N 条 = N×4 字节，再 `av.d()` 成 hex。
  （`d` 才是压缩流：`ce.a(Vector,true)` → `ce.c` 压缩，两者格式不同，之前混淆了。）
- **动作码全表**（`ce.i()` 工厂 + `cr.java` 处理分支）：51 普攻(e=出手,f=目标)、
  53 防御、54 逃跑、55 技能(e=出手,g=技能槽)、56 道具(e=出手,f=目标,g=物品槽)、
  58 跳过（定身/无法行动时客户端自己填）。服务端现在能按玩家真实指令结算 PvP，
  不再"只能自动挑最优技能"。
- **修掉一个真 bug**：`battle.asFighter()` 没把 `statusFlags` 透传给公式，导致
  **防御/无敌/物免/魔免在实战里全部无效**（单测测不出来，因为它们直接构造 fighter 表）。
  新增的「防御指令 → 伤害减半」测试直接抓到了它。
- `battle.round()` 支持 `order`：防御挂 `STATUS.DEFENSE`（伤害 >>1，回合末过期）、
  逃跑立即结束且无奖励、跳过不发动作。
- **r=27 战报回显战利品**：结算时记一份 `lastLoot`（10 分钟有效），`r=27` 把
  「金创药 ×2」这类条目追加进报告，客户端结算界面能看到掉了什么。
- 测试 **254（253 通过 + 1 条 PG 集成按需跳过）**，新增 `test/orders.test.js` 6 条
  + 掉落战报 1 条。

## 上一版进展（2026-12-10 P0）：结算幂等 + 掉落

- **先修幂等再上掉落**（顺序按方案执行）。`BattleStore` 加结算认领表
  `claimSettlement(pid, bid)`：同一条 r=33 重发直接回「空结算包」（不改血、不发物品），
  5 分钟窗口自动过期；开新战斗/新 bid 会清标记，正常连续战斗不受影响。
- **掉落**（`src/loot.js`）：万分比整数概率 + 逐只怪 roll + 组级 roll（BOSS 必掉）
  + 同 defId 合并 + 单场 12 种上限。掉落直接进 `bag`，并通过
  **r=33 回包的 `inventory` 段**下发（`protocol.battleEndResponse` 早支持这个参数，
  之前一直传空数组）。
- 默认内容已配掉落：荒野狼 30% 金创药 / 5% 布衣，山贼 8% 短剑 / 20% 凝神丹。
- 端到端实测（走 PG）：r33#1 无掉落 + gold 14/exp 28；r33#2 同 bid **完全无变化**；
  r33#3 新 bid → 回包 len 123 含 20001、金创药 5→7 瓶。
- 测试 **247（246 通过 + 1 条 PG 集成按需跳过）**，新增 `test/loot.test.js` 11 条
  （含 20000 次抽样的概率分布校验、包级 inventory 断言、幂等与"新 bid 正常发奖"）。

## 上一版进展（2026-12-10 服务端底座）：PostgreSQL + tick 循环

- **持久化换 PostgreSQL 16**（按要求不用 SQLite）：新增 `src/db/schema.sql`、
  `src/db/pg.js`（连接池 + 自动建表）、`src/db/repository.js`（JSONB 快照 + 热点列 +
  审计表）。角色数据不是逐字段建表，而是「热点列（level/exp/hp/mp/gold/map/x/y/dir）
  + `data jsonb`」，`inventory/equipment` 这类派生行不入库（避免与 bag/worn 打架）。
- **写后缓存**：内存仍是读的唯一来源（68 个 handler 同步读不动），写走
  「防抖 80ms + tick 兜底」批量 upsert；失败把脏标记放回集合等下一轮重试。
  没有 PG 时自动回落 JSON 落盘，单机开发/单测不断档。
- **tick 循环**（`src/tick.js`）：1s 周期做四件事——战斗回合超时（turn 的 40s
  deadline 终于有执行者）、会话 TTL 清扫、写后缓存刷盘、在线位置落库。
  用 `EMPIRE_TICK_MS` 调频率；上一轮没跑完就跳过，不堆积。
- **迁移**：首次接库若库为空，自动把 `accounts.json` 一次性灌进去；库有数据则以库为准。
- **实测**：起服务 → r60 建账号 → r63 建角 → r22 穿装备 → r33 结算（hp 42/exp 28/gold 14）
  → **kill 重启后 r=40 仍返回 2 件装备**（数据从 PG 回载）；`player_audit` 每次落库追加。
- 交付 `docker-compose.yml`（PG 16，端口 55432 避开 5432）、`DATABASE.md`、
  `npm run db:up` / `npm run test:pg`。
- 测试 **236（235 通过 + 1 条 PG 集成按需跳过）**；带 `EMPIRE_PG_URL` 时
  `test:pg` 4/4 通过（含真实写库→回载）。

## 上一版进展（2026-12-10 工程化）：路由命名 / 守卫中间件 / 出包自校验

对照 Rhynn 的四条实践落地（详见 `ARCHITECTURE.md`）：

- **命令字命名**（`src/rcommands.js`）：`CMD.*` + 逻辑域 `DOMAIN` + `nameOf/domainOf`。
  帝国 OL 的 r 号客户端写死不能改，只在服务端起名字；号段不连续，所以按**业务域**
  而不是数值区段归类。补齐了 8 个此前未命名的已注册命令（47/50/56/58/69/79/88/89）。
- **条件校验中间件**（`src/middleware.js`）：`requirePlayer / requireAlive /
  requireInBattle / requireSession`，按命令查表自动挂，拒绝时回
  `[u8 r][i16 负状态][UTF 原因]`（不能回 head=0，客户端按 head 分发）。
  灰度开关 `EMPIRE_GUARD_MODE=warn`。
- **出包自校验**（`src/validate.js`）：信封头校验 + r13 段顺序断言 +
  handler 异常兜底。默认 `log` 模式**只诊断不改包**——因为 r36 回 head=30、
  r76/108 共用等天然不一致，贸然替换会毁掉正确包；`EMPIRE_VALIDATE_MODE=strict`
  才替换。
- **r=12 心跳语义保持不变**：仍是「心跳 + ce 命令队列回执 + 时间戳」三合一，
  没有拆成独立 ping/pong（拆了移动/进场就失联），并有测试锁住该不变量。
- 回归：**224/224**（新增 `test/middleware.test.js` 13 条）。
- 端到端复核：正常链路 r65/r13/r12/r55/r40 全通；脏包（假 pid、缺 pid）
  分别返回 -104 / -2，且 `bad-packet` 诊断计数为 0（说明没有非法出包）。

## 上一版进展（2026-12-10 补数据）：经验曲线已挖到并接入

- **找到助手 App 的资料库接口**（反编译 `Library/c.java` + `Library/e.java`）：
  `https://www.fooapp.com/empire/library/library.json`，
  页面 `{library}/data/exp/` 是**官方「角色升级经验一览表」1..65 级**。
- 抓下来存 `server/src/data/exp-table.json`（65 级真表，41~43 级有分段跳变，
  所以不拟合公式），新增 `server/src/level.js`：`expToNext / applyExp / expTable`。
- `applyExp` 接进三处升级结算（r=33、PvP 结算、r=35 收尾），支持一次连升多级，
  替换掉原来 `100 + level*50` 的假公式。
- 新增 `DATA-HUNTING.md`：5 条数据挖掘路线（资料库网页 ✅ / 助手加密 API ⏳ /
  JAR 明文表 ⏳ / 一键端 SQL ⏳ / 私服抓包 ⏳），每条带可复现命令。
- 测试 **211/211**（新增 `test/level.test.js` 6 条：真表取值、外推、余量结转、连升、上限保护）。

## 上一版进展（2026-12-10 收尾）：Buff 队列接入

- **round 语义定案**：`skill.round` = **总生效回合数**（byte3），不是剩余回合数。
  `round=3` 的 +10 暴击：第 1 回合生效、第 2/3 回合保持、**第 4 次结算**取负撤销。
- **到期是「取负再应用」**（`-s`），不是消失；`round=0` 是即时效果，不入队、不撤销。
- **同类上限 3 层**，第 4 个顶掉最早的；死亡/逃跑状态下不施加（a.java:627-676）。
- **DoT 的真相**：客户端只在 `b==0` 分支改一次属性，所以原版客户端的「中毒」
  只掉一次血；真 DoT 依赖服务端每回合重发。我们的 `tickStatuses` 是自研扩展，已标注。
- 新增 `server/src/buff.js`：`createBuff / tickBuff / tickBuffs / buffFromPower`，
  外加 `POWER_TO_ATTR` 词条→属性映射（暴击 46→57、出手速度 41→48、近战攻击力 54→49…）。
- `battle.#applySkillStatuses` 现在同时挂状态位与属性 buff，回合末先跑 `tickBuffs`
  再跑状态结算，撤销顺序与原版一致。
- 测试 **205/205**（新增 `test/buff.test.js` 10 条，含「技能挂 3 回合暴击 buff → 自动撤销」的战斗集成）。

## 上一版进展（2026-12-10 深夜）：g() 的真相 / 复活与 DoT 顺序

- **推翻误判**：`b()` 开头的 `g()` 不是状态清理，只是把 4 张「动作类型→出手槽位」
  映射表重置为 -1（a.java:1767）。复活、状态递减、DoT 都不在其中。
- **状态没有计时字段**：`GameEntity.status` 只是 int 位掩码，`setStatus` 只做 `|=`/`&=~`，
  `lastStatus` 是上一份快照。持续回合靠 AFFECT_BUFF 的回合参数，由动画层处理。
- **DoT 无独立 tick**：中毒/火烧走「属性=当前生命(d.f151) + 负值」的通用路径，
  和普通扣血同一条实现（这也解释了为什么 `ANIME_TYPE_HPDOT` 没有使用点）。
- **复活 f145**：`hp = min(pct×最大生命/100, 最大生命)`，然后 **`status = 0` 全清**
  （m.java:1536-1549）。所以 DoT 与复活先后在本回合内不敏感（两条路径终值相同，
  已写对拍测试），但**必须排在结果码之前**——`e()` 看 `hp>0` 判负。
- **修正速度语义**：技能给的 `(速度×百分比)/100` 是**增量**，落地是
  `speed += 增量`（m.java:1550）。加速 50% 是 120→180，再加速 150% 是 180→450。
- 新增 `server/src/attr.js`（按属性 id 分派：加算 / 百分比复利 / 位操作 / 复活），
  `percentCompound()` 照抄 f183 双公式（−50% 实际 ×100/150）。
- 测试 **195/195**（新增 `test/attr.test.js` 9 条，含 DoT→死亡→复活→结果码的完整对拍）。

## 上一版进展（2026-12-10 晚）：回合结构与出手顺序

- **出手顺序**：按 `d.f142` 出手速度降序（选择排序、相等不交换 → 同速保序），
  排序后再把 `ctype==53`（BATTLE_DEFEND 防御）整体提到最前。证据 a.java:213-259。
- **回合流程**：`g()` 清理 → 收主动指令(ad.f97)/自动指令(ad.f98) → 两侧排序 →
  合并执行 → 回合数 ++ → 超时 `now + 40000ms`。证据 a.java:112-131。
- **槽位布局确认**：敌方 0..9 只扫偶数槽、我方 10..19 只扫奇数槽，玩家固定 15
  （a.java:783-790）。同侧单位之间必然隔一个空槽。
- **结果码**：`e()` 里敌方灭=2、我方灭=1、都灭=3、都活着且 `l>=30` 才 4（超时）。
  以前只是照着 PROTOCOL 的结论写，现在有代码级依据。
- **速度增益**：`(当前速度 × 百分比) / 100` 覆盖式乘算（r.java:2748），非加算。
- 新增 `server/src/turn.js`（槽位/结果码/排序/超时/速度百分比），`battle` 的 PvE 与
  PvP 回合都改成「先排序再逐个出手」，结果码统一走 `resultOf`。
- 测试 **186/186**（新增 `test/turn.test.js` 10 条：槽位奇偶、速度降序、同速稳定、
  防御前置、结果码 1/2/3/4/5、40 秒超时、速度覆盖式修改、以及「速度快的一方先出手」
  的战斗集成）。

## 上一版进展（2026-12-10 傍晚）：战斗状态位系统

- **状态位入库**：`GameBattleStatus` 16 个位 + 3 个组合掩码、`GameSkillStatusType`
  0..15 全部拿到（名字用 aapt2 解析 resources.arsc 的 string 池解决，
  `2131626214..230` → Escape/Defense/Dead/Poisoning/…/Immune）。
- **规律**：技能 statusBit 下标 n ⇔ 战斗状态位 `1<<n`，两套枚举严格对齐。
- **生效规则全部带行号**：定身 BATTLE_NO_ACTION、混乱随机目标、封魔技能失效、
  防御伤害减半、无敌/物免/魔免免伤、免疫控制挡控制类减益、中毒/火烧 DoT、
  持续回血回蓝。
- 新增 `server/src/status.js`（位表 + 施加/免疫/tick），把 ATTACK_TYPE 迁到
  `powers.js` 解开 formulas ↔ status 的循环依赖，`formulas.resolveAttack` 增加
  免伤与防御减半两个入口，`battle` 接入 canAct/isSilenced/isChaotic 与回合末结算。
- 攻击类型修正：**1 近战 2 远程 3 魔法 4 诅咒 5 辅助**（之前 4/5 只当作「特殊」）。
- 测试 **176/176**（新增 `test/status.test.js` 10 条，含一条战斗集成：定身不出手 /
  封魔退普攻不扣蓝 / 中毒回合末掉血）。

## 上一版进展（2026-12-10 下午）：战斗公式与属性体系从 APK 移植

- 源的真相：`Downloads/base.apk (1).1` 是 **360 加固**包（libjiagu + StubApp，
  classes.dex 仅 1.2MB、中文串 2 条），静态读不出东西；改用仓库里未加固的旧版助手
  `apk/classes.dex`（743 个 helper 类）反编译（jadx 1.5.7）。
- **属性体系入库**：`tools/gen-powers.py` 从 `GamePowerType`(103 条) 与
  `GameAttributeType`(68 条) 自动生成 `server/src/powers.js`，同时给出
  公式用的常量 `ID`（闪避 55 / 命中 56 / 暴击 57 / 韧性 123 / 破甲 124 …）。
- **公式移植**：新增 `server/src/formulas.js`，逐条对应 `GameBattle.java` 的
  case 分支（命中≥30、元素命中≥10、抵抗 0..75、伤害 = (100−抵抗)×AP×rand(95..105)/10000、
  暴击 1.5×/超 100 掷 1.7×、韧性千分比减伤、魔法穿透分支、1..32767 夹紧、
  生命吸收/反射）。Java 的 int 截断用 `Math.trunc` 对齐。
- **技能模型对齐 GameSkill**：`skills.js` 改用 `power1/powerValue1 + useMP + attackType`
  等真实字段（技能攻击力=60、技能命中=61，见 r.java:2559/2564），老写法仍兼容。
- **接入**：`stats.fighterOf()` 产出 ATTR id 键属性表；`battle` 普攻与技能都走公式；
  `items.ATTR` 词条 id 从自造的 1..7 换成官方值（之前 1 被当成攻击，实际官方 1=力量，会串）。
- 测试 **166/166**（新增 `test/formulas.test.js` 12 条：命中钳位、抵抗钳位、伤害抖动、
  暴击 1.5/1.7、韧性、魔法穿透、上限夹紧、词条映射、吸收/反射、随机区间）。
- 文档：新增 `FORMULAS.md`（逐条公式 + 证据行号 + 还没拿到的部分）。
- 边界：APK 里**没有技能数值表**（原版在服务端，客户端 JAR 的 t 表只是 UI 文案），
  所以导入的是「结构 + 公式 + 属性」，不是成品技能表。

## 上一版进展（2026-12-10 上午）：玩法闭环 —— 物品 / 装备 / 药品 / 技能 / PvP

- **服务端权威物品模型**：新增 `items.js`。角色持有 `bag`（`{uid,defId,count}`）+ 
  `worn`（槽位→uid），客户端看到的 bu/bx 行全部由它们派生，格式不变。
  首次登录从地图模板迁移一次，并发 5×金创药 / 3×凝神丹。
- **装备数值生效**：`stats.js` 的 maxHp/maxMp/atk/def/crit 全部叠加装备加成；
  `derivedStatsOf()` 成为登录包血量、r=87 属性表、PvP 回合、r=33 校验的唯一口径。
  残血持久化上线（最低 1 血），「残血被当成上限」的老 bug 有回归测试守着。
- **药品**：r=81（面板使用）/ r=22 op=3（背包使用）/ r=30 带 `item=`（战斗中用药）三条路径
  都真正扣背包、回血回蓝、落盘；回复量夹在上限内，用空即删除。
- **技能结算**：新增 `skills.js`（纯函数）。攻击/治疗/多段/暴击/蓝量判定可单测；
  PvP 里由服务端结算，PvE 仍按原版客户端本地模拟（PROTOCOL §9.3），服务端只在 r=33 记账。
- **PvP**：`r=35&tid=<对手pid>` 开局（mode=2），`r=30/r36` 服务端权威回合，
  `r=33` 结算时双方血线一起落库；胜负经验/金币按对手等级给。
- 单测 **154/154**（新增 `test/items.test.js` 7 条、`test/pvp.test.js` 8 条），
  并把 `--test-concurrency=1` 写进 npm test：多进程共享同一 data 目录会抢 rename。
- 端到端实测（HTTP 层）：r22 穿/卸装备 → r40 行数变化、r33 存残血 20 → r81 吃药回到 80、
  r35 起 PvP → 4 回合判负 → 双方 hp 落库。

## 上一版进展（2026-12-07）

- **内容模型升级为 V2（实体引用）**：怪物/物品/技能/NPC/商店/传送门是全局定义，
  地图只保存 placements 引用；背包/仓库/技能从地图移出，改为「新角色初始模板」。
  游戏服务端自动把 V2 展开为运行时结构，运行期不再回写内容文件。
- **传送门 + real_gate 动画**：`real_gate.png` 派生 4 帧脉冲（r13 bit19），
  踩门后下一次 r13 切图并使用目标落点；已用服务端链路实测（map1→map2）。
- **APK 资源导入管线**：创作台可导入任意 APK，按类型浏览；可一键复用为装饰
  （`server/.data/props.json`）或地面贴图（地图 resources / bit20）。
  已核实 `base.apk.1` 是 VMOS Pro，不含游戏资源；官方 DGWZGLGW APK 的素材此前已复用。
- **创作工作台（独立前后端）已落地**：`studio/` 使用 React 18 + TypeScript + Ant Design
  （设计令牌 / 类型化 API / Zustand 草稿 / TanStack Query），后端 Fastify + TS 独立运行，
  不再挂在游戏服务端里。功能覆盖地图绘制、实体摆放、战斗组/定义、物品商店、技能、资源浏览、
  校验/备份/导入导出/测试/重启/r13-r90 预览。详见 `studio/README.md`。
- **战斗后怪物消失已按原作修复**：不再给客户端打 NPC 可见性补丁；NPC 的 `ba.b=0` 避免
  交互后 `ba.e()` 隐藏，怪物保持 `b=3`，战斗结束/攻击后消失约 50 秒再重生。
- **PvE 战斗分工已按客户端原逻辑落地**：碰撞/进场/回合全在客户端，服务端只发世界数据、
  应答 ce type50（i>0→e=2，i=-5→e=0）、结算 r=33（`bs=2` 为胜）。详见 `PROTOCOL.md` §9。
- **怪物移动**：bit13 ba + `w/x/y` 本地游走；修复服务端每 ~18s 地图同步重发 bit13
  导致 `ai.ag()` 反复冻结怪物（现在只在进图第一次下发）。`PROTOCOL.md` §9.6。
- **多地图**：`world.json` 可配多图（每图独立 NPC/怪物组/定义），r=90 世界地图选图，
  下一次 r13 响应头换图。`PROTOCOL.md` §9.7。
- **内容填充手册**：`CONTENT.md`（地图/NPC/怪物/物品/技能/任务字段速查）。
- 服务端已实现 68 个 `r=NN`，单测 **139/139**；创作台 shared/server 单测 **18/18**。

## 已完成（有代码/测试支撑）

### 1. 静态逆向
- JAR 反编译：100 个 class → 75114 行 Java（`decompiled/`）
- APK 全量解压 + DEX 字符串/类/方法提取（`analysis/`）
- 两包同源验证：`ani/0` 头字节一致
- 完整协议命令表：65 个 `r=NN` 命令（`analysis/protocol-commands.md`）
- 完整字符串表：从 `/t4`(993) + `/t5`(381) 提取 1374 条（`tools/extract-strings.mjs`）

### 2. 协议解析（源码证据）
| 项 | 证据 | 状态 |
|---|---|---|
| 请求格式 | `a.java:620-660` | `r=NN&...&s=校验`，POST |
| 响应信封 | `bi.b()` @ bi.java:6811 | `[u8 type][i16 status][payload]` |
| 响应类型映射 | bi.b() case 列表 | type 通常 == r，登录例外 |
| r60 登录响应 | `ai.f()` @ ai.java:4210 | 全字段还原 + `loginFullResponse()` |
| r65 登录响应 | `ai.j()` @ ai.java:4395 | 极简 status |
| r56 字符串表 | `ai.e()` @ ai.java:4129 | i16 count + u8 index |
| r59 网络配置/区服表 | `ai.o()` @ ai.java:5611 | `[59][u8 count>0][(UTF,UTF,UTF)×n]`，count>0 才算连接成功 |
| r13 地图响应 | `ai.n()` @ ai.java:5068 | 头部 + flags 位含义 + 玩家实体 + NPC 实体（flags=10） |
| r25/26 p 列表 | `ai.q()` @ ai.java:3869 | 全字段还原 |

### 3. 服务端（`server/`，16 项单测全绿）
- 环境变量配置（`EMPIRE_SERVER_PORT`/`EMPIRE_BIND_HOST`/`EMPIRE_SERVER_HOST`/`EMPIRE_CAPTURE_DIR`/`EMPIRE_UNKNOWN_POLICY`）
- 请求抓包落盘（hex + 文本）
- 协议编解码 `protocol.js`：大端序、modified UTF、各响应构造器（登录/地图/玩家/NPC/字符串表/心跳）
- 命令路由 `router.js`：已实现 handler + 协议信封 fallback
- 已实现命令：r12/r13/r25/r26/r56/r59/r60/r65/r76/r108

**踩坑记录**：客户端用 **GET**（`ay.java:134`），而早期校验脚本用 POST，
导致 GET 的 `?r=59` query 解析 bug（key 变成 `?r`）长期没暴露，真机一直卡在 Initializing。
现已修复 `parseParams` 并让校验脚本改用 GET。

**关键验证**：`tools/verify-response.mjs` 用 Java 客户端同样的解析逻辑（模拟 DataInputStream）
反向校验服务端响应，要求「字节恰好消费完」。5/5 全绿：

| 命令 | 响应 | 结果 |
|---|---|---|
| r=60 | 39B | ✓ uid="1", key="localkey", servers=[] roles=[] |
| r=65 | 3B | ✓ type=65 status=1 |
| r=12 | 9B | ✓ tick + 空实体 + 空命令，ai.u 无数据直接返回 |
| r=56 | 3375B | ✓ count=256，每条 idx+UTF 正确 |
| r=13 | 233B | ✓ flags=10(bits 2,8)，玩家 skins=0，NPC "商人" |

这比单测更强：它复现客户端 `ai.f`/`ai.j`/`ai.k`/`ai.e`/`ai.n` 的读取顺序，
任何字段错位都会立即暴露成「越界」。

**全覆盖信封检查**：对 `ai.java` 里提取出的全部 65 个 `r=NN` 命令逐个 POST，
响应首字节全部等于命令号（65/65），保证客户端不会收到畸形包。
特别处理：r76/r108 走 `ai.d(byte[])`，结构是 `[u8 type][u8 status][raw bytes]`（无长度前缀）。

### 3b. Patch 后字节码校验（两级）
| 级别 | 工具 | 结果 |
|---|---|---|
| 结构解析 | `javap -p`（JDK 官方） | 101/101 通过 |
| **JVM verifier**（数据流 + 栈类型分析） | ASM `CheckClassAdapter.verify` | **101/101 通过** |
| 源码还原 | CFR 反编译 | 101 个 .java 全部产出 |

`tools/verify-class.sh` 固化第二项。原始 JAR 同样 101/101，说明 patch 没有破坏任何 class。
常量池变化符合预期：959 → 963（+2 Utf8 "+2 String"），av.class 28996 → 29088 字节。

### 4. JAR patch（`tools/patch-jar.mjs`）
- 6 处服务器 URL → `host.docker.internal:8090`
- 支持变长常量池重写（class 内引用用 cp_index，安全）
- 输出 JAR 通过 `unzip -t` 和 CFR 反编译验证

**三层地址全部确认可控**（这是 patch 有效性的关键论证）：
| 变量 | 来源 | 证据 | 状态 |
|---|---|---|---|
| `bi.a` | 硬编码默认值 `http://59.42.254.60:9090/m/h?` | bi.java:46 | ✅ 已 patch |
| `av.g[]` | 硬编码备用数组（5 个 IP） | av.java:30 | ✅ 已 patch |
| `av.e[]` | 本地 RMS「mmo2」缓存 | `av.g()` @ av.java:887 读 RecordStore，非网络下发 | ✅ 已 patch（见下） |

**区服表补丁（`tools/patch-av-static.mjs`）**——这是能登录的前提：
- `av.d[]`/`av.e[]` 是「区服名 / 区服地址」对，只在 `av.g()` 里从 RMS 读
- 首次启动 RMS 为空 → 两者都是 null
- 登录时 `bi.java:3678` 检查 `av.a(av.d, av.aX)` 返回 -1 → 弹「Choose the wrong area」，**永远进不去**
- 解法：改 `av.class` 的 `<clinit>`，把 `aconst_null; putstatic d/e` 替换成 `new String[]{...}`
- 实测反汇编验证：
  ```
  20: iconst_1 / anewarray String / dup / iconst_0 / ldc_w "Local" / aastore / putstatic d
  33: iconst_1 / anewarray String / dup / iconst_0 / ldc_w "host.docker.internal:8090/m/h?" / aastore / putstatic e
  ```
- `av.e` 元素**不带 `http://`**，因为客户端会执行 `a = "http://" + av.e[idx]`

**链路闭环验证**（逐环节都有源码依据）：
1. `av.d = ["Local"]`、`av.e = ["host.docker.internal:8090/m/h?"]`（各 1 元素，下标对齐）
2. `aX`（当前区服名）初值是空字符串（`av.class` `<clinit>` 5184 `ldc ""` → `putstatic aX`）
3. 登录时 `by2 = av.a(av.d, aX)`；`av.a` @ av.java:599 在「string 非 null 但没匹配上」时**兜底 return 0**
4. `by2 = 0 < av.e.length(1)` → 通过检查
5. `a = "http://" + av.e[0]` = `http://host.docker.internal:8090/m/h?`，与 `bi.a` 的 patch 值完全一致
6. `ai.e()` 用 `bi.a` 发请求 → 打到本地服务端

`av.i()` @ av.java:994 在登录成功后才把 `av.e` 写进 RMS；`av.e` 为 null 时写 `n=0`，下次读回空数组。不会回滚到原服务器。

### 5. 端到端验证（部分）
- 站点 `http://127.0.0.1:8080/#/library/j2me` 索引并加载 patched JAR ✅
- 游戏启动：HandlerUI 配置页 → 标题画面「Empire Online - Blade Art Magic」✅
- 输入控制器 `__XIAOCHAO_INPUT_CONTROLLER__.press/release` 有效 ✅
- 标题画面后进登录流程：未跑通（见下）

## 未完成 / 阻塞

### A. 浏览器自动化断连
- ultrago 桌面客户端 bridge 报 `fetch failed`，无法继续自动按键
- 已重启 agentchrome backend（8787/8788/8789 正常），无效
- osascript 被沙箱拒绝辅助功能权限
- **需要人在浏览器手动按键**，或恢复 WorkBuddy 桌面客户端 bridge

### B. 服务端响应未真机验证
- `loginFullResponse()` / `handleMap()` 的字节结构有源码证据 + 单测，但**未经客户端实际消费验证**
- 需要客户端发 r60/r13 请求后，观察是否进游戏/报错

### C. 游戏世界数据缺失
- 地图 tile、刷怪点、NPC 分布不在任何包里（原作在已关停服务器）
- 即使协议全通，也只能做出空地图 + 站桩角色
- 可从 APK 的图鉴数据补：怪物属性、技能、装备、任务文本（走 `api.fooapp.com`，需破解加密）

### D. 未还原的协议细节
- 地图 flags bit 3/7/8/9 的实体数据（NPC/物品）结构已定位但未实现
- `az.a(DataInputStream, boolean)` NPC 结构庞大，需真实数据才有意义
- 战斗/任务响应格式未还原

## 下一步优先级

1. **恢复浏览器操作** → 让客户端发第一个登录请求 → 抓包验证 `loginFullResponse`
2. 根据抓包修正响应字节（如果有解析错位）
3. 实现地图 flags bit 3（NPC 列表）→ 地图里能看到站桩 NPC
4. 从 `api.fooapp.com` dump 图鉴数据 → 填进怪物/NPC/技能表
5. （可选）反编译 `ag`/`ai`/`co` 完整还原剩余命令

## 一句话现状

**协议骨架和工具链已经做完，服务端能回有源码证据的字节，JAR 能在浏览器里跑到标题画面。卡在"客户端实际消费响应"这一步——需要浏览器工具恢复或人工按键。**
