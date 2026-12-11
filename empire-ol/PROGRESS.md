# 烬野 / Emberwild 逆向复活进度

## 最新进展（2026-12-10 RNG）：Java Random 精确移植 + 战斗种子契约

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
