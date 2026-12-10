# 战斗公式与属性体系：从 APK 移植

> 源头：**帝国OL助手 APK**（包名 `com.fooapp.empire.helper`，2023 版）里的
> `GameBattle` / `GameSkill` / `GamePowerType` / `GameAttributeType`。
> 反编译工具 jadx 1.5.7，产物在 `/tmp/emp_src`（不入库，可重生：见文末）。

## 0. 先说清楚一件事：新包是加固的

你发的 `Downloads/base.apk (1).1`（46 MB，EMPIRE.SF 签名）**已被 360 加固**：

- `assets/libjiagu*.so` + 入口 `com.stub.StubApp`
- `classes.dex` 只有 1.2 MB，中文串 **2 条**（`屋尋`、`禃汹`）—— 真实代码被抽走了
- `assets/litepal.xml` 只剩两张表：`GameMonsterManual`、`GamePlayer`

所以**静态读不出技能和公式**。可行的路径是仓库里早先那份**未加固的旧版助手**
（`empire-ol/apk/classes.dex`，3.5 MB，743 个 helper 类），同一套模型与引擎都在里面。
本目录所有公式证据均指向它。

另外确认：**APK 里没有技能数值表**。客户端 JAR 的 t1/t2/t4/t5 也只是界面文案
（`仓库`/`好友列表`/`技能攻击力`…），技能数据当年在服务端。所以能导入的是
**数据结构 + 公式 + 属性体系**，不是「每个技能打多少」的成品表。

## 1. 两套 id 空间（最容易混的地方）

| 空间 | 来源 | 例子 | 用在哪 |
|---|---|---|---|
| `POWER`（GamePowerType） | `b/c/w.java`，103 条有名字 | 1=力量、7=生命值、31=武器伤害百分比、**60=技能攻击力**、**61=技能命中**、117=暴击伤害率、255=反射伤害 | 装备/技能的词条，写在 bu 的 `attr1Id/attr2Id` |
| `ATTR`（GameAttributeType） | `b/c/d.java`，68 条有名字 | 55=闪避、56=物理攻击命中、57=暴击、116=暴击伤害率、123=韧性、124=破甲能力、125=魔法穿透力 | 战斗公式的输入（`getAttribute(d.fXXX)`） |

`server/src/powers.js` 由 `tools/gen-powers.py` 自动生成，**别手改**：

```bash
python3 tools/gen-powers.py <jadx输出目录>          # 或
python3 tools/gen-powers.py w.java d.java
```

## 2. 公式逐条（`server/src/formulas.js`）

证据全部指向 `GameBattle.java`（jadx 产物 `com/fooapp/empire/helper/b/a/a.java`）。

| 项 | 原码位置 | 公式 |
|---|---|---|
| 命中率 | a.java:1131/1137 | `clamp(物理攻击命中 + 技能命中 − 闪避, 30)`；`rand(100) > 命中率` → 未命中 |
| 元素命中 | a.java:1145 | `clamp(元素命中 + 技能 − 元素抗性, 10)` |
| 诅咒命中 | a.java:1152 | `clamp(诅咒命中 + 技能 − 诅咒抗性, 10)` |
| 近战抵抗 | a.java:1099 | `clamp(((护甲+近战防御) − 破甲) × 150 / 100 / (等级+12), 0, 75)` |
| 远程抵抗 | a.java:1113 | 同上，用远战防御 |
| 近战 AP | a.java:1127 | `近战攻击力 + rand(最低武器伤害..最高武器伤害) + 技能伤害` |
| 近战伤害 | a.java:1075 | `(100 − 抵抗) × AP × rand(95..105) / 10000` |
| 远程伤害 | a.java:1084 | 同结构，用远程 AP / 远程抵抗 |
| 魔法伤害 | a.java:1093 | `(魔法攻击力 + 技能伤害 + NPC武器rand) × 元素命中 × rand(95..105) / 10000` |
| 魔法穿透 | a.java:1540-1548 | `rand(100) ≤ 魔法穿透力/10` 时改用 `(魔攻 − 魔防) × (穿透/10 + 50) / 100` |
| 暴击率 | a.java:1073 | `攻方暴击 + 技能暴击`；`rand(100) < 暴击率` 即暴 |
| 暴击倍率 | a.java:1563-1572 | 默认 **1.5**；暴击率超出 100 的部分再掷骰命中则 **1.7** |
| 韧性减伤 | a.java:1602 | `伤害 × (1000 − 韧性) / 1000` |
| 死亡目标 | a.java:1076/1085 | 带「死亡」状态时伤害 `>> 1` |
| 伤害上下限 | a.java:1576-1580 | `clamp(1, 32767)` |
| 随机区间 | a.java:1026 | `min + rand(max−min+1)`，`min==max` 不加随机 |
| 生命吸收 | q.java:475 | `伤害 × 物理生命吸收% / 100`（u.jf170）|
| 反射伤害 | q.java:480 | `伤害 × 反射伤害% / 100`（u.jf144）|
| 技能伤害词条 | r.java:2559 | `power1==60 ? powerValue1 : 0 + power2==60 ? powerValue2 : 0` |
| 技能命中词条 | r.java:2564 | 同上，换成 61 |

注意 Java 的 int 除法是**向零截断**，`formulas.js` 里统一用 `Math.trunc`，不要换成 `Math.floor`。


## 2.5 状态位（GameBattleStatus / GameSkillStatusType）

两套枚举一一对应：技能里的 `statusBit` 是 `GameSkillStatusType` 的下标 n，
落到战斗引擎就是 `1 << n`。

| 位 | 十六进制 | 名称 | 生效规则（证据） |
|---:|---|---|---|
| 1 | 0x0001 | 逃跑 | 行动前剔除（a.java:595/649） |
| 2 | 0x0002 | 防御 | 伤害 `>> 1`（a.java:1076/1085） |
| 4 | 0x0004 | 死亡 | 视为不可行动，技能复活可解（`isIgnoreDie`） |
| 8 | 0x0008 | 中毒 | 回合末掉血（减益组 f223） |
| 16 | 0x0010 | 火烧 | 同上 |
| 32 | 0x0020 | 封魔 | 技能不生效、返回空 Vector（a.java:1263），普攻正常 |
| 64 | 0x0040 | 定身 | 整轮 `BATTLE_NO_ACTION`（a.java:1164） |
| 128 | 0x0080 | 混乱 | 目标随机且避开自己（a.java:1167，`(self+2)%20`） |
| 256 | 0x0100 | 属性减少 | 减益组 |
| 512 | 0x0200 | 属性增加 | 增益组 |
| 1024 | 0x0400 | 无敌 | 近战/远程/魔法/诅咒全部免伤（a.java:1591/1595） |
| 2048 | 0x0800 | 魔法攻击无效 | 只挡魔法/诅咒 |
| 4096 | 0x1000 | 物理攻击无效 | 只挡近战/远程 |
| 8192 | 0x2000 | 持续回魔 | 回合末回蓝 |
| 16384 | 0x4000 | 持续回血 | 回合末回血 |
| 32768 | 0x8000 | 免疫定身/封魔/混乱 | `canResist()` 挡掉所有控制类减益（m.java:1683） |

组合掩码（同枚举里的 f206/f219/f207）：
- `CONTROL` = 32|64|128
- `NEGATIVE` = 8|16|32|64|128|256（`GameCommon.a()` 的 f223 减益组）
- `POSITIVE` = 512|1024|2048|4096|8192|16384|32768（f224 增益组）

攻击类型表（顺带修正）：**1 近战 / 2 远程 / 3 魔法 / 4 诅咒 / 5 辅助**，
辅助类命中率恒 100（a.java:1055 `cVar == f131 ? 100 : 0`）。

实现：`server/src/status.js`（位表 + 施加/免疫/回合末结算），
`formulas.resolveAttack()` 在伤害入口先做免伤判定、末尾做防御减半，
`battle` 每回合检查 `canAct`/`isSilenced`/`isChaotic` 并跑 `tickStatuses`。


## 2.6 回合结构与出手顺序

证据：`GameBattle.b()` @ a.java:112-131、`GameBattle.a(Vector)` @ a.java:213-259、
`e()` @ a.java:769-780、`a(byte)` @ a.java:783。

一轮的流程：

```
g()                        // 回合开始：复活、状态清理
a(ad.f97 主动) / a(round)  // 收玩家指令（ad: 1 被动 / 2 自动 / 3 主动）
a(ad.f98 自动)             // 收 AI 指令
a(vector) ×2               // 两侧各自排序
合并执行 → this.l++        // 回合数 +1
this.m = now + 40000       // 回合超时 40 秒
d = e()                    // 算结果码，!=5 则结束
```

**出手顺序规则（两条）**：

1. 按 `d.f142`（出手速度）**降序**。用的是选择排序，比较是 `<`，相等不交换 → **同速保持原始顺序（稳定）**。
2. 排序后再做一次稳定分组：`ctype == 53`（`BATTLE_DEFEND` 防御）**整体提到最前**，其余按速度顺序跟在后面。

**槽位布局**（这条以前靠猜，现在有代码）：

| 槽位 | 阵营 | 说明 |
|---|---|---|
| 0..9 | 敌方 | `a(byte 1)` 只扫**偶数**槽（a.java:786） |
| 10..19 | 我方 | `a(byte 2)` 只扫**奇数**槽，玩家固定 15 |

也就是说同侧单位之间永远隔一个空槽，1v1 时敌方是 0、我方是 15。

**结果码（e()）**：

```
敌方全灭 && 我方全灭 → 3（同归于尽）
敌方全灭            → 2（胜）
我方全灭            → 1（负，初值就是 1）
都活着              → l >= 30 ? 4（超时） : 5（继续）
```

**速度增益**：技能词条指向 `d.f142` 时按 `(当前速度 × 百分比) / 100` 覆盖（r.java:2748），
是**以当前值为基数**的乘算，不是加算。

实现：`server/src/turn.js`（槽位常量、`orderActions`、`resultOf`、`roundDeadline`、
`applySpeedPercent`）；`battle` 的 PvE/PvP 回合都改成「先按速度排序再逐个出手」，
结果码统一走 `resultOf`。


## 2.7 回合收尾：DoT、复活、g() 的真相

**先纠正一个误判**：`b()` 里第一句 `g()` **不是**「回合开始清理状态」。
它只做一件事——把 4 张「动作类型 → 出手槽位」映射表重置成 -1
（a.java:1767，`this.f/g/h/i` 分别对应近战/远程/魔法/诅咒的槽位表）。
复活、状态递减、DoT 都不在这里。

**状态存储没有任何时间字段**：`GameEntity.status` 只是一个 int 位掩码
（m.java:98），`setStatus` 只做 `|=` / `&= ~`
（m.java:1509-1520 的 f177 / f167），`lastStatus` 存的是上一次的掩码。
所以「第 3 回合中毒到期」这种计时**不在实体模型里**，而是随
`AFFECT_BUFF` 的回合参数下发，由动画层处理。

**DoT 的实际执行者**：没有独立的 tick 函数。中毒/火烧的掉血是每回合由
效果条目里「属性 = 当前生命(d.f151) + 负值」表达的——和普通扣血同一条路径，
走 `m.setAttribute(f151, 负值)`。这也解释了为什么找不到 `ANIME_TYPE_HPDOT` 的使用点。

**复活（f145）的真实实现**（m.java:1536-1549）：

```java
case f145:
  if (this.hp > 0) return true;            // 活着直接跳过
  maxHp = getAttribute(f163);               // 最大生命
  i8 = i * maxHp / 100;                     // i = 百分比
  if (i8 <= maxHp) maxHp = i8;              // 不超过上限
  if (maxHp < 0) maxHp = 0;
  this.hp = maxHp;
  this.status = 0;                          // ★ 全部状态清零
```

**所以顺序上的三条结论**：

1. **复活会清掉所有状态**，包括中毒/火烧/控制/增益——不是只清「死亡」这一位。
2. **DoT 与复活的先后在本回合内不敏感**：先 DoT 后复活，DoT 打完血归零，
   复活按百分比回血并清状态，下一回合不再触发；先复活后 DoT，状态已清，
   DoT 直接不生效。两条路径终值相同（`test/attr.test.js` 有对拍）。
3. **顺序敏感的是「结果码」**：`e()` 判定敌方全灭看的是 `hp > 0`。
   如果把复活放在结果码之后，这一回合会被判负然后才活过来——所以
   **回合收尾必须是：行动 → DoT → 死亡标记 → 复活 → 结果码**。

**顺带修正一处上版的错**：速度不是覆盖式。
技能给的 `(当前速度 × 百分比)/100` 只是**增量**，真正落地是
`m.setAttribute(f142)` 的 `speed += 增量`（m.java:1550）。
加速 50% 是 120 → 180；再加速 150% 是 180 → 450。

实现在 `server/src/attr.js`：`applyAttrChange()` 按 id 分派加算/百分比复利/位操作，
`revive()` 负责「按百分比回血 + 状态清零」，`percentCompound()` 照抄 f183 的双公式
（注意减益比增益弱：−50% 实际是 ×100/150 ≈ 0.667）。


## 2.8 Buff 队列：round 到底是什么

`skill.round` → `AFFECT_BUFF.byte3`，每回合由 `GameBattle.b(aVar, m, Vector)` 结算
（a.java:627-676）。原码逻辑：

```java
byte b  = aVar.byte1;   // 已经生效了几次
byte b3 = aVar.byte3;   // 总回合数 = skill.round
short s  = aVar.short0; // 数值
short s2 = aVar.short1; // 状态掩码 = 1 << statusBit

if (b3 == 0) { m.changeAttribute(attr, s); return true; }          // 一次性
if (b >= b3) {                                                     // 到期
    if (s2 != 0 && 同状态来源 <= 0) m.changeAttribute(f167 清状态, s2);
    aVar.byte1 = b + 1;
    m.changeAttribute(attr, -s);                                   // ★ 取负撤销
    return true;
}
if (b == 0) {                                                      // 首次
    if (同类 buff >= 3) 顶掉最早一个;
    m.changeAttribute(f177 设状态, s2);
    m.changeAttribute(attr, s);
    aVar.byte1++; 入队; return true;
}
aVar.byte1++; 入队; return false;
```

三条容易搞反的：

1. **round 是「总生效回合数」，不是剩余回合数**。`round=3` 的 +10 暴击：
   第 1 回合 +10 生效，第 2、3 回合保持，**第 4 次结算**才撤销。
2. **到期不是消失，是取负再应用一次**（`-s`），所以增益会被真正抹掉。
3. **round=0 是即时效果**，压根不入队、永不撤销。

另外两条边界：
- 同类 buff 最多 **3 层**，第 4 个进来时顶掉最早的那个（`iA >= 3`）。
- 单位处于**死亡(4)/逃跑(1)** 状态时不施加（a.java:652）。

**顺带一个结论**：客户端这份实现里，**DoT 只扣一次血**——`changeAttribute`
只在 `b == 0` 分支调用，之后每回合只累加计数。所以「中毒每回合掉血」在原版
依赖服务端每回合重新下发效果；我们服务端的 `status.tickStatuses` 是独立实现
（每回合结算），属于自研扩展，已单独标注。

实现：`server/src/buff.js`。技能落地时由 `battle.#applySkillStatuses` 同时挂
「状态位」（`status.js`）和「属性 buff」（`buff.js`），词条→属性映射见
`POWER_TO_ATTR`（暴击 46→57、出手速度 41→48、近战攻击力 54→49…），
映射不到的词条（技能攻击力 60 / 技能命中 61）不建 buff，它们只进伤害公式。


## 2.9 战斗日志（r=33 的 p）：TEA 打包

客户端把整场战斗的动作序列打包上送，服务端可以解出来重放。链路（`ai.java:2050-2095`）：

```
Vector<ce> log = cr.b()                     // 战斗动作序列
bytes  = ce.b(Vector)                       // 每条 4 字节 [type][e][f][g]
an     = new an(("0"+seed+bZ).getBytes())   // key 补 16 字节，小端拆 4 int
words[0] = bytes.length                     // 长度明文
an.a(bytes, words, 1)                       // 大端塞进 words[1..]
an.a(words)                                 // 两两 TEA，delta=0x9E3779B9，32 轮
p = av.d(an.a(words,0,words.length*4))      // → hex
```

**它不是教科书 TEA**：轮函数写成

```java
v0 += ((((v1<<4) + k0) ^ v1) + ((sum ^ (v1>>>5)) + k1));
v1 += ((((v0<<4) + k2) ^ v0) + ((sum ^ (v0>>>5)) + k3));
```

（三段异或被拆成两段相加）。但每步只依赖**已更新的另一半**，所以可逆：
解密严格反序——先 `v1 -= G(v0, sum)`，再 `v0 -= F(v1, sum)`，最后 `sum -= delta`。

`words[0]` 是明文长度，可以直接拿来判「密钥对不对」（不对时长度字段通常是垃圾）。

实现：`server/src/tea.js`（`keyWords / encryptPair / decryptPair / sealBytes / unsealBytes`）。
`sealBytes` 是照原码镜像出来的编码器，只用于自检往返 —— 没有真实客户端样本时，
往返一致是我们能给出的最强证据。

解出来的字节就是动作序列，直接喂 `commands.decodeBattleOrders()`：

| type | 含义 |
|---|---|
| 51 | 普攻（e=出手, f=目标） |
| 53 | 防御 |
| 54 | 逃跑 |
| 55 | 技能（g=技能槽） |
| 56 | 道具（g=物品槽） |
| 58 | 跳过 |

**能拿它干什么**：`seed + bZ` 已知 → 服务端可以重放；至少能做「报胜却零动作」这类
粗校验。`EMPIRE_VERIFY_BATTLE=1` 打开后会把可疑结算写进日志。
**还差什么才能算真反作弊**：怪物组强度 + 玩家属性 + seed 三者齐了才谈得上逐回合复现，
目前 seed 能拿到，但怪物 AI 的随机序列还没对齐。


## 2.10 战斗 RNG 与种子（ai.aF）

```
r13 playerEntity.aF  → ai.aF（客户端缓存）
                     → new cr(ai.aF, units) → m.setSeed(aF)   (cr.java:42)
                     → 唯一取数口 cr.b(n) = abs(m.nextInt()) % n (cr.java:1197)
r33 回传 seed=       → 必须等于服务端下发的 aF
```

`java.util.Random` 已经精确移植到 `server/src/rng.js`（48 位 LCG，
`seed=(seed^0x5DEECE66D)&((1<<48)-1)`，`nextInt(bound)` 的非 2 幂走拒绝采样）。
正确性用**真实 JDK 17**生成的序列做 fixture 锁定，不是"看着像"。

**注意两个坑**：
1. JS 不能直接 `Number(seed)`：超过 2^53 的 long 会丢精度（fixture 里专门有
   `9007199254740993` 这一项）。字符串种子要走 `BigInt`。
2. 服务端下发 aF 必须**稳定**（每帧 r13 给同一个值），只在每场结算后轮换。
   原来用 `Date.now()` 每帧变，客户端缓存的是旧值 → r33 回传必然对不上。

**还没做完**：cr 引擎内部的掷骰顺序没搬。我们有 RNG、有整场动作日志、
有服务端下发的 seed，但要逐回合重放仍需把 `cr.java` 的战斗分支整体移植。

## 3. 技能模型（GameSkill = `b/r.java`）

服务端 `skills.js` 的字段直接对齐它，不再自造名字：

```
skillID  skillName/CN/EN  skillLevel  maxLevel  sp  useMP  round
power1 + powerValue1   power2 + powerValue2      ← 两条词条（POWER id）
skillAttackType  1=近战 2=远程 3=魔法 4/5=特殊
skillType  area  statusBit1  statusBit2
reqLevel  reqJob  reqRace  reqSex  icon  color  slot  isUnique  skillAI  anime1..3
```

内容里可以只写一部分，`normalizeSkill()` 会补齐；老写法 `{id,name,value}` 也兼容
（`value` 当技能等级用，每级 +8% 倍率，这条是服务端约定，原版未暴露成长曲线）。

## 4. 接入点

| 模块 | 用途 |
|---|---|
| `stats.fighterOf()` | 把角色转成 `ATTR` id 键的运行时属性表，喂给公式 |
| `skills.resolveSkill()` | 走 `formulas.resolveAttack`，PvP 回合用 |
| `battle.#attackRecords()` | 普攻也走公式，并结算生命吸收/反射 |
| `items.ATTR` | 装备词条改用官方 POWER id（54 近战攻击力 / 58 近战防御力 / 7 生命值 / 9 法力值 / 1 力量 / 2 体质 / 46 暴击）|

## 5. 还没拿到的

- **每个技能的具体数值**：APK 不带数据，原版在服务端。需要人工录或另找数据源。
- **状态位语义**（statusBit1/2 与 `e.fXXX` 32 个状态 flag 的对应）：只拿到 flag 常量，没拿到逐条效果。
- **技能成长曲线 / 学习条件**：`reqJob/reqRace/reqSex` 的枚举值还没和职业表对上。
- **出手速度排序细节**：`d.f142` 存在，但回合内同速的 tie-break 未逐行核对。

## 6. 重生反编译产物

```bash
# 需要 JDK 17 + jadx
jadx -d /tmp/emp_src --no-res empire-ol/apk/classes.dex
python3 tools/gen-powers.py /tmp/emp_src
```
