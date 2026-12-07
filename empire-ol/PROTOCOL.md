# Empire OL 完整协议规格（穷尽版）

> 自动生成：`decompiled/ai.java` 全部 `"r=NN"` 构造点 + `bi.b(byte[])` 响应分发 + 全部 `ai.X(byte[])` 解析器。
> 证据定位 `ai.java:<行号>`；细节见 `MANIFEST.md`、`analysis/protocol-commands.md`。

## 一、请求命令全表（65 个）

参数来源：`ai.g.bk`=角色pid `av.bm`=uid `av.bn`=session key `aJ`=mapId `bo`=tick `K`=角色id `av.d(x)`=hex编码。

| r | 行号 | 方法 | 请求参数（来源） | 响应解析器 | 服务端 |
|---|---|---|---|---|---|
| 12 | :5966 | ai.Q() | `pid`=K, `map`=aJ, `d`=string2, `t`=n2, `msg`=string | `ai.k()` :6333 | ✅ |
| 13 | :1837 | ai.a | `pid`=K, `pwd`, `b`=n2, `map`=aJ, `t`=bo, `rs`, `d`=string | `ai.n()` :5068 | ✅ |
| 15 | :1958 | ai.b | `pid`=ai.g.bk, `d`=string, `map`=ai.D.b, `t`=bo, `up`=bl, `a`=by2, `b`=ai.a() | — | fallback |
| 18 | :6132 | ai.R | `pid`=K, `d`=ce.a(true), `t`=bo | — | fallback |
| 20 | :1937 | ai.a | `pid`=ai.g.bk, `page`=n2, `psize`, `id`=n3, `type`=by2, `sl`=string | — | fallback |
| 21 | :1928 | ai.Q() | `pid`, `att`, `msg` | — | fallback |
| 22 | :1995 | ai.b | `pid`=ai.g.bk, `op`=by2, `id`=n2 | — | fallback |
| 23 | :1631 | ai.a | `pid`=ai.g.bk, `page`=n2, `psize`, `type`=by2, `stype`=by3, `value`=by4 | `ai.s()` :4080 | fallback |
| 24 | :1637 | ai.a | `pid`=ai.g.bk, `type`=by2, `bookid`=n2 | `ai.t()` :4109 | fallback |
| 25 | :1610 | ai.t | `pid`=ai.g.bk | `ai.q()` :6408 | ✅ |
| 26 | :1616 | ai.u | `pid`=ai.g.bk | `ai.c()` :4170 | ✅ |
| 27 | :1622 | ai.a | `pid`=ai.g.bk, `type`=by2, `wmap`=n2, `warDate`=string | `ai.r()` :3961 | fallback |
| 28 | :1601 | ai.a | `pid`=ai.g.bk, `type`=by2, `pwd`=string | `ai.b()` :6314 | fallback |
| 30 | :2032 | ai.a | `bid`, `pid`=K, `rnd`, `p`, `msg`=ai.h(aP) | — | fallback |
| 35 | :2014 | ai.b | `pid`=K, `tid`=n2, `map`=aJ, `t`=bo, `b`=ai.a(), `d`=string, `msg`=ai.h(aP) | — | fallback |
| 36 | :2025 | ai.a | `bid`, `pid`=K, `rnd`, `msg`=ai.h(aP) | — | fallback |
| 40 | :1883 | ai.a | `pid`=ai.g.bk, `type`=by2, `sort`, `page`=by4, `psize`, `f`=n2 | — | fallback |
| 41 | :2106 | ai.r | `pid`=ai.g.bk, `tid`=n2 | — | fallback |
| 42 | :1952 | ai.q | `pid`=ai.g.bk, `store`=n2 | — | fallback |
| 43 | :2141 | ai.e | `pid`=K, `petid`=n3, `tid`=n2, `match`=n2 | — | fallback |
| 44 | :2511 | ai.b | `pid`=K, `type`=n4 | — | fallback |
| 45 | :2167 | ai.a | `pid`=ai.g.bk, `type`=by4, `sort`=n2, `page`=by2, `psize`, `f`=n3 | — | fallback |
| 46 | :2184 | ai.t | `pid`=ai.g.bk, `sid`=n2, `type` | — | fallback |
| 47 | :2151 | ai.A | `pid`=K | — | fallback |
| 48 | :2146 | ai.s | `pid`=K, `match`=n2 | — | fallback |
| 49 | :2936 | ai.H | `pid`=ai.g.bk | — | fallback |
| 50 | :2161 | ai.c | `type`=by2, `mapid`=n2, `pid`=K, `page`=n3 | — | fallback |
| 51 | :2942 | ai.a | `type`=by2, `pid`=ai.g.bk | — | fallback |
| 52 | :2947 | ai.I | `pid`=ai.g.bk | — | fallback |
| 54 | :1673 | ai.c | `uid`=av.bm, `pwd`=ad, `zone`=string, `cp`=O, `rop`, `s`=bZ, `v`, `lan`, `scc`=Q | — | fallback |
| 55 | :1888 | ai.b | `pid`=ai.g.bk, `type`=by2, `sort`, `page`=by4, `psize`, `f` | — | fallback |
| 56 | :2136 | ai.z | `pid`=K, `petid`=n3, `tid`=n2 | `ai.d()` :4415 | ✅ |
| 57 | :4333 | ai.L | `v`, `lan` | — | fallback |
| 58 | :4366 | ai.M | `lan`, `v`, `uid`=av.bm | — | fallback |
| 59 | :2121 | ai.y | `v`, `lan`, `scc`=Q, `hs`=R, `page`=n3, `cid`=n2, `pid`=K, `rank`=n4, `level`=n5 | `ai.o()` :5611 | ✅ |
| 60 | :1661 | ai.v | `un`=ac, `pwd`=ad, `cp`=O, `rop`, `v`, `lan`, `scc`=Q, `hs`=R | `ai.f()` :4670 | ✅ |
| 63 | :1985 | ai.x | `uid`=av.bm, `un`=ac, `cn`=string, `cp`=O, `d`=av.d(byArray2), `lan`, `pid`=n2, `key`=av.bn, `pwd`=string | `ai.E()` :5688 | ✅ |
| 64 | :1990 | ai.a | `lan`, `pid`=n2, `key`=av.bn, `un`=ac, `pwd`=string, `op`=by2, `id`=n2 | — | fallback |
| 65 | :1679 | ai.w | `uid`=av.bm, `pid`=K, `pwd`, `v`, `hs`=R, `b`=n2, `cp`=O, `lan`, `scc`=Q, `ke`=aN | `ai.b()` :6314 | ✅ |
| 66 | :1667 | ai.a | `un`=string, `pwd`=string2, `cp`=O, `asno`=N, `rop`, `mob`=string3, `v`, `lan`, `scc`=Q, `hs`=R | — | fallback |
| 67 | :1969 | ai.a | `v`, `lan`, `scc`=Q, `hs`=R, `cp`=O, `rop`, `d`=av.d(byArray2) | — | fallback |
| 68 | :1687 | ai.a | `op`=by2, `pid`=n2, `key`=av.bn, `v`, `asno`=N, `un`=string, `oun`=ac, `pwd`=string3, `opwd`=ad, `cn`=string2, `acode`=string4 | `ai.h()` :5411 | fallback |
| 69 | :6309 | ai.S | `pid`=ai.g.bk | `ai.b()` :6314 | fallback |
| 76 | :4016 | ai.w | `pid`=ai.g.bk, `shop`=n2 | `ai.d()` :4415 | ✅ |
| 77 | :1942 | ai.d | `pid`=ai.g.bk, `sl`=string, `shop`=n2, `type` | — | fallback |
| 80 | :1947 | ai.p | `pid`=ai.g.bk, `shop`=n2, `type`, `store`=n2 | — | fallback |
| 81 | :1655 | ai.a | `pid`=ai.g.bk, `item`=av.b(nArray) | — | fallback |
| 83 | :2131 | ai.d | `type`=n2, `cid`=n3, `pid`=K | — | fallback |
| 84 | :2113 | ai.a | `pid`=ai.g.bk, `cid`=ai.g.bG, `page`=n2, `type`=n3, `v`, `lan`, `blg`=n4, `name`=av.d(av.a(string, true) | — | fallback |
| 85 | :2126 | ai.a | `page`=n3, `cid`=n2, `pid`=K, `rank`=n4, `level`=n5, `lan`, `type`=n2 | — | fallback |
| 87 | :2098 | ai.c | `pid`=ai.g.bk, `rmb`=n3, `type`=n2 | — | fallback |
| 88 | :1649 | ai.a | `pid`=ai.g.bk, `df`=n2 | — | fallback |
| 89 | :1643 | ai.m | `pid`=ai.g.bk, `war`=n2 | — | fallback |
| 90 | :1764 | ai.o | `pid`=K, `map`=n2, `type` | — | fallback |
| 91 | :1697 | ai.d | `pid`=K, `aid`=n2, `op`=by2 | — | fallback |
| 92 | :2548 | ai.a | `pid`=ai.g.bk, `sl`=string, `type`=by2, `itemid`=n3, `page`=n4, `psize` | — | fallback |
| 93 | :2558 | ai.a | `pid`=ai.g.bk, `type`=n2, `value`=n3, `page`=n4, `psize`, `name`=av.d(av.a(string, true) | — | fallback |
| 94 | :2566 | ai.d | `pid`=ai.g.bk, `op`=by2, `mid`=n2, `cnt`=n3 | — | fallback |
| 95 | :2553 | ai.b | `pid`=ai.g.bk, `type`=n2, `itemid`=n3, `page`=n4, `psize`, `value`=n3 | — | fallback |
| 96 | :2574 | ai.e | `pid`=ai.g.bk, `hid`=n2, `type`=by2, `map`=aJ, `shop`=n2, `b`=ai.a() | — | fallback |
| 97 | :2579 | ai.c | `pid`=ai.g.bk, `map`=aJ, `shop`=n2, `b`=ai.a(), `d`=string, `t`=bo | — | fallback |
| 98 | :2588 | ai.u | `pid`=ai.g.bk, `map`=aJ, `shop` | — | fallback |
| 105 | :1595 | ai.b | `pid`=ai.g.bk, `type`=by2, `pos`=n3, `tid`=n2 | — | fallback |
| 107 | :1589 | ai.a | `pid`=ai.g.bk, `type`=by2, `page`=n2, `psize` | — | fallback |
| 108 | :4022 | ai.x | `pid`=ai.g.bk, `shop`=n2 | `ai.d()` :4415 | ✅ |

## 二、响应解析器字节格式（逐字段）

格式：`[u8 type][i16 status]<字段序列>`；status<0 时字段为 UTF 错误消息。

| 解析器 | 行号 | 字段序列（读取类型 → 赋值目标） | 裸读取 |
|---|---|---|---|
| ai.r | :3961 | Short:s2 → UTF:av.bi → Byte:s2 → Short:n2 → Int:.a → UTF:bf2.b → Short:bf2.c → Short:bf2.i → UTF:stringArray[0] → UTF:stringArray2[1] → UTF:stringArray2[2] | 12 |
| ai.s | :4080 | Short:by2 → UTF:av.bi → Byte:by3 → Byte:nArray → Short:s2 → Short:s3 → Byte:n2 | 8 |
| ai.t | :4109 | Short:by2 → UTF:av.bi → Byte:by3 | 4 |
| ai.c | :4170 | Short:s2 → UTF:object | 3 |
| ai.u | :4185 | Short:n2 | 3 |
| ai.v | :4370 | Short:bl → UTF:string → Boolean:bl2 → Boolean:bl3 → UTF:string → UTF:object | 7 |
| ai.w | :4568 | Short:s2 → UTF:av.bi | 3 |
| ai.l | :4586 | Short:s2 → UTF:av.bi | 3 |
| ai.x | :4613 | Short:n2 → UTF:av.bi → Byte:n2 → Byte:.a → UTF:be2.c → Int:be2.b | 7 |
| ai.e | :4638 | Short:s2 → UTF:string → Short:n2 | 4 |
| ai.f | :4670 | Short:s2 → UTF:string → Int:q → Byte:by2 → Short:n3 → Byte:by3 | 7 |
| ai.g | :4729 | Int:n2 → Byte:u → Byte:n3 → Int:n4 → Int:n5 → Int:n6 | 8 |
| ai.y | :4788 | Short:s2 → UTF:av.bi → Byte:s2 → Byte:n2 | 5 |
| ai.m | :4835 | Byte:by3 → Int:n3 → Short:s2 → Byte:by2 | 6 |
| ai.z | :4876 | Byte:n2 → Short:s2 → UTF:av.bi → Int:n2 → Byte:by2 → Short:s3 → Short:s4 → Byte:by3 | 8 |
| ai.a | :5002 | Short:n3 → Int:.a → UTF:bf2.b → Int:bf2.i → Int:bf2.e → Int:bf2.f → Int:bf2.g → Byte:n2 → Byte:by2 → Int:B → Int:C → Int:z | 15 |
| ai.A | :5040 | Short:n2 → Int:J → Int:.bk → UTF:bx2.bl → Byte:bx2.bw → Byte:bx2.bu → Byte:bx2.bI → Byte:bx2.bM → Int:av.aQ | 10 |
| ai.n | :5068 | **段位图解析器**（头部8×i32 + 22个flag段，见 MANIFEST §15）| 31 |
| ai.h | :5411 | Short:s2 → UTF:string → Byte:by2 → Short:s3 → Int:n3 → Int:n4 → Short:s4 → Byte:n5 → Short:x → Short:y → Int:bK → Int:n5 | 18 |
| ai.B | :5536 | Short:n2 → Short:n2 → Byte:bx2.bM | 5 |
| ai.C | :5561 | Short:n2 → Short:n2 → Int:.bk → UTF:bx2.bl → Int:bx2.bz | 7 |
| ai.D | :5587 | Short:n2 → UTF:av.bi → Int:nArray[j] → UTF:stringArray[j] | 5 |
| ai.o | :5611 | Byte:n2 → Byte:n2 → UTF:bi.t → UTF:n2 → UTF:stringArray[j] → UTF:stringArray2[j] → UTF:stringArray3[j] | 7 |
| ai.p | :5651 | Short:s2 → UTF:av.bi → Int:bv2.aA → Byte:bv2.bI → Int:bv2.ar → UTF:bv2.aH → Int:bv2.aE → Int:bv2.aF | 9 |
| ai.E | :5688 | Short:n2 → UTF:av.bi → Int:n2 → UTF:string → Int:n3 → Int:n4 → Byte:by2 → Byte:by3 | 9 |
| ai.F | :5723 | Short:s2 → UTF:av.bi → Int:n2 | 4 |
| ai.j | :5757 | Short:s2 | 3 |
| ai.b | :6314 | Short:s2 → Int:n2 | 4 |
| ai.k | :6333 | Short:s2 → UTF:object2 → Byte:by2 → Short:n2 | 5 |
| ai.q | :6408 | Short:n3 → UTF:av.bi → Int:n3 → Byte:by2 → Short:n4 → Byte:by3 | 7 |
| ai.G | :6458 | Short:s2 → UTF:av.bi → Byte:s2 → Byte:n2 → Int:.a → Short:au2.h → Short:au2.d → Int:au2.e → Int:au2.f → Int:au2.g → UTF:s2 → UTF:s2 | 15 |
| ai.H | :6495 | Short:s2 → UTF:av.bi → Byte:by2 → Byte:by2 → Int:.a → UTF:d2.b → Byte:d2.d → Int:.a → UTF:d3.b → UTF:d3.c | 11 |

## 三、类型约定

```
u8=readByte i16/u16=readShort i32=readInt i64=readLong UTF=readUTF(2字节长度+字节) bool=readBoolean
```

## 四、核心链路（已完整逆向）

```
启动: r59(网络) → r60(登录: uid/key/bx角色列表)
创建: r63(cn=hex(u16长度+名字), d=hex(4字节选择)) → status>0 + [i32 id][UTF name][i32 x][i32 y][u8 dir][u8]
进入: r65(status=0 关键) → r13(map=-1) → r13(map=1, b位图22段) → 状态10
游戏: r12 心跳 / r15 移动 / r13 增量段(i/spx/fra=已加载索引)
```

## 五、编码约定（踩过的坑）

- `cn`、`d` = `av.d(byte[])` → hex；cn 解 `[u16 len][名字UTF8]`，d 解 `[性别,种族,职业,造型]`
- `bx` 首字节 = 位域 `bx.i()`：bit7 性别、bit4-6 种族、bit0-3 职业
- `r=65` 必须 status=0（ai.j 返回 11 → 状态机推进），>0 卡死
- `r=13` flags 必须有 bit256(return10)、bit0x100000(状态37)、bit8192(初始化 co.m)、bit2048(co 场景)
- `ai.z` 递进表 bA=[256,0x100000,0x6008600,262144,524288]，按已有 flags 请求下一段

## 六、服务端覆盖与优先级

已实现 11 个（登录链 + 地图 + 心跳 + 公告）：`12,13,25,26,56,59,60,63,65,76,108`。
其余 54 个走 fallback 空包——按游戏流程优先级：

| 优先级 | 命令 | 说明 |
|---|---|---|
| P0（已在用） | 59,60,63,65,13,12 | 登录→地图→心跳链，已实现 |
| P1（进游戏后立刻触发） | 15 移动 / 18 广播 / 20 背包 / 22 物品操作 / 56 字符串表 | 游戏内基础交互 |
| P2（功能系统） | 23,24,25,26,27,28 列表 / 30,35,36 战斗 / 40-52 装备宠物 | 按玩法逐步补 |
| P3（社交/商城） | 54,57,58,66-68,76-108 | 登录变体/商城/排行 |

fallback 返回 `[u8 r][i16 0]`（空成功包），客户端不卡死但无实际效果。

## 七、运行时初始化依赖（补：格式之外的状态层）

> 本节补 `PROTOCOL.md` 前六节的盲区：**字段格式逆向完了 ≠ 运行时依赖理清了**。
> `co.m` 两次 NPE 都是这一层缺失导致的——只能靠堆栈暴露，静态格式扫描抓不到。
> 方法：扫 `ai.n(byte[])` 全部 case 里的 `D.xxx =` / `D.a(...)` 写入点，
> 对照 `bo.a(int)` 各分支对 `ai.D` 字段的读取，列成依赖表。

### 段 → 字段初始化映射（ai.n 全部写入点）

| 段(flag值) | 写入 | 初始化的字段 | 消费者（谁会读） |
|---|---|---|---|
| bit1 (值2) | `v.s = g` @ai.java:5149 | `v.s`（玩家实体） | `co.a(s).br` @co.java:671 ← `v.b()` 每帧 paint |
| bit13 (8192) | `D.a(baArray)` @ai.java:5272 | `co.m`（ba[]） | `bo.a(4)` @bo.java:53 `co3.m.length` |
| bit17 (131072) | `bi.a(vector)` @ai.java:5348 | 实体列表 | `bi.j()` 游戏内逻辑 |
| bit15 (32768) | `bi.a(D, bI, byArray)` @ai.java:5337 | 贴图资源 | `co.a(Graphics)` 渲染 |
| bit25 (0x2000000) | `bi.k = stringBuffer` @ai.java:5341 | 公告文本 | 状态15/10 显示 |

### bo.a(int) 分支读取 ai.D 字段（ai.z 递进请求触发）

| bo.a 参数 | 读取字段 | 依赖哪个段初始化 | 缺段后果 |
|---|---|---|---|
| `2` (0x100000 段) | `co2.k.length` | bit11 co 场景（coScene） | null 保护 ✓ 不崩 |
| `4` (0x40000/0x400000 段) | **`co3.m.length`** | **bit13 空 ba[]** | **NPE → 退出**（两次踩） |
| `8` (0x80000 段) | — | — | — |

### 结论：必须恒定返回的「状态段」

这两个段**不在 `ai.z` 递进表 `bA` 里**，恒定返回不会造成刷屏，但缺失会崩：

```
bit1  (值2)   玩家实体 → v.s → co.a(s).br   （渲染 NPE，每帧）
bit13 (8192)  空 ba[] → co.m → bo.a(4)      （退出 NPE）
```

`handleMap` 已对**所有请求**（首次 map=-1/b=2304、增量 b=0x6038600）恒定带这两段。

## 八、服务端覆盖现状（12-05 续，取代第六节旧结论）

**65/65 个请求命令全部注册 handler**（`server/src/index.js`）。

### 8.1 分发器纠错（必须以此为准）

`bi.b(byte[])` 主分发器（`decompiled/bi.java:6811-8399`）的 case → 解析器：

| r | 解析器 | 语义 |
|---|---|---|
| 15/106 | `ai.a(byte[],Vector,StringBuffer)` @4476 | 移动/场景动作应答（含命令、背包、技能、bx、文本） |
| 43 | `ai.j(byte[],StringBuffer)` @5757 → `ai.a(dis,true,false)` @3632 | 宠物/角色详情实体 |
| 44 | `ai.k(byte[],Vector)` @2515 → int[12] | 宠物属性详情（bd） |
| 47 | `ai.j(byte[],Vector)` @2468 → aq | 竞技场对手列表 |
| 76/108 | `ai.d(byte[])` @4027 | 商店/商人列表（**status=i32**） |

旧实现把 43 当邮件、47 当 bv 列表、76/108 当公告，已按分发器改正。
公告文本走响应头 **126**（`ai.d(byte[],StringBuffer)` @4415：`[126][u8 status][raw UTF-8]`）。

### 8.2 已知双分支

- `case 20`：`ai.bg==100 → ai.x`（be 列表），否则 `ai.w` @4568（cf 列表）。
- `case 50`：按 `bi.C` 选 `ai.h`（0）/ `ai.f`（1）/ `ai.g`（2/3）。
- `case 76/108`：`ai.d(byte[])` 的 status 是 **i32**，不是 i16。
- `case 81`：count 就在 status 位置。
- `case 87`：count 就在 status 位置。

### 8.3 测试

`cd server && npm test` → **134/134**。每个响应都按客户端读取顺序逐字节消费到结尾。

### 8.4 移动（r=15）已接通服务端权威坐标

- `d` 队列 type1=`ce.b(dir,bk)`（移动一步）、type2=`ce.c(dir,bk)`（转向）。
- 方向 0→x+1 / 1→x-1 / 2→y+1 / 3→y-1（cd.java:780-790），1 格=24px。
- 服务端把结果写 `world.spawn`，r=13 头部与 playerEntity 的 J/K/L 都回真实坐标。
- r=20 按 `type`（=ai.bg）分流：100→be 列表，其它→cf 列表。

### 8.5 r=13 段位图的两个致命细节（实机验证）

1. **背包 = flag 16（bit4）**：`ai.n case 16 → ai.c(dis) → am → g.bN`。
   `flag 65536（bit16）` 是 `ai.i(dis)` 属性表，不是背包。写错会
   `NegativeArraySizeException`（客户端退回登录）。
2. **段必须按 bit 升序写**：客户端 `for j=0..31` 顺序读；
   写段顺序错位会让后续段整体错位（典型：bx 列表 count 读成 256，
   随后 `UTFDataFormatException`）。`handleMap` 已强制排序。

## 九、PvE 战斗：从客户端反推出的原版分工

> 这一节纠正此前"服务端检测碰撞、服务端调度回合"的错误假设。
> 原版 **PvE 战斗 100% 在客户端**；服务端只提供世界数据、应答进场申请、结算奖励。

### 9.1 怪物是什么

- 地图怪物 = r13 **bit13 ba 物件**（`ba.a(dis,1)` @ ba.java:137），不是 bit8 实体。
- 怪物 ba 的关键字段：
  - `bj`(kind) = **1**：`bp.a(ba)` @ bp.java:822 只取 `p[0]`，生成 **bp 节点 31**（battle）。
  - `b` = **3**：可交互。玩家移动落点命中（bi.java:4742）/怪物贴近（ba.f() @ ba.java:291）都触发。
  - `p[0]` = **怪物组 id**：节点 31 执行 `ai.C(p[0])` @ bp.java:285。
  - `w` = 1：`ba.f()` 每 2~5 秒在 home±x/±y 内本地游走。
- 战斗所需的组/定义必须由 bit16（`ai.i` 怪物组）+ bit17（`ai.h` 怪物定义）下发，
  由 `ai.A(组id)` @ ai.java:6212 组装；缺 bit17 → `ai.A` 返回 null → 状态 27 直接退出。

### 9.2 进场（客户端自己做）

```
玩家按方向走向怪物格
  → bi.java:4742 co.c(x,y) 找到 ba
  → bp.a = ai.a(ba, 方向) 打开 ba 菜单树
  → bp 节点 31 @ bp.java:285: ai.C(组id) @ ai.java:6909
  → ai.C 把 ce type50 放进 ce.a（r=12 的 d=），并返回 0
  → bp 里 bi.c = 27
  → 状态 27 @ bi.java:10372: 用 ai.A(组id) + ai.aF 种子本地构造 cr，进入战斗
```

- `ai.C` 的两种分支：普通单人（`bJ==null`）发 `ce50 i=-5` 并返回 0（**不等服务端**）；
  骑乘/组队等分支发 `ce50 i=组id` 并返回 1，等服务器应答 `e=2` 后由 bit8 →
  `ai.C(ai.az)` → 状态 27。
- 服务端唯一职责：解析 r=12 `d=` 里的 ce type50，并在响应尾巴回：
  - `i = 组id` → `e=2`（客户端 `ai.az=i`、`bn=5`，返回标志 8）
  - `i = -5`  → `e=0`（客户端 `w.bn=5`，不改变组）
  - 执行点只有 `ce.java:1717 case 50`；head=15 的 `ce.c()` 只查 e==8，不执行命令。

### 9.3 回合（PvE 客户端本地算，服务端不参与）

- 状态 26 → `bi.C(int)` @ bi.java:10750：整理指令后调用 `bi.z.a()`
  → `cr.a()` @ cr.java:99 本地确定性模拟一整回合（用 `cr.m = new Random(seed)`）。
- 状态 24 → `bi.o(int,int)` @ bi.java:10823 播放动画、判定胜负。
- **r=30/r=36 只在 `ai.r()`（`ai.g.bn==2`）时发送**，而 bn=2 只由 r=35 的响应设置
  （`ai.z(byte[],Vector)` @ ai.java:4876）。`bn` 在 PvE 里是 5，所以 PvE **从不发** r30/r36。
  → r=30/r=36 是 **PvP** 的服务端权威回合协议，与打怪无关。

### 9.4 结算（客户端上报，服务端发奖）

- 战斗结束 → 状态 45 → `ai.a(cr,int)` @ ai.java:2037 发 `r=33`：
  `mgid`(组id)、`bs`(cr.c 结果)、`p`(压缩战斗日志)、`hp/mp/ehp/emp`、`seed`。
- `bs` 含义（cr.java:160-175）：**2 = 敌方全灭（胜）**、1 = 我方全灭、3 = 同归于尽、
  4 = 30 回合超时、5 = 继续。服务端按 `bs===2` 发经验/金币。
- 响应 `ai.h(byte[],StringBuffer)` @ ai.java:5411：status、exp、gold、战斗日志 ce[]、
  奖励物品；by2=1 时客户端回地图（状态 11）。

### 9.5 多用户"抢怪"

原版 PvE 没有共享怪物：每个客户端用本地 bit16/bit17 + 本地种子各打一份，
服务端在 r=33 之前不知道结果。因此"两个用户打同一只怪"在协议层就是各自独立的实例。
若要做真正的抢怪，必须改成 PvP 式的服务端权威会话（r=35 开局 + r=30/36 回合），
那是另一套协议，不是原版 PvE 的行为。

### 9.6 bit13 只能"进图首发一次"（怪物不动的根因）

- 客户端每 ~18 秒会重发 `r=13&map=1&b=2304` 做地图同步。
- `ai.ag()` @ ai.java:587：每收到一次 bit13，就把玩家 2 格内 `bj==1 && b==3`
  的 ba 调 `e()` → `F=false`、`K=1000` 帧（主循环 50ms/帧 ≈ 50 秒）内不游走。
- 所以日常 `b=2304` 同步**不能重发 bit13**，否则站在怪旁边会不断重置冷却，
  怪物看起来永远不动、位置也被拽回 home。
- `handleMap` 现在按 pid 记录已下发过 bit13 的地图：只在 `map=-1` / `b=0` /
  pid 首次进该图 / 客户端显式 `b & 8192` 时下发（回归测试已覆盖）。

### 9.7 世界地图 / 多地图（r=90）

- 构造：`ai.o(int) @ ai.java:1763` → `r=90&pid=&map=<目标|-1>&type=1`。
- 解析：`ai.b(byte[],Vector) @ ai.java:1770`
  - `[u8 90][i16 status 1..10]`
  - `ai.r(dis)`：`u8 n` + n×`{i16 c(地图id), UTF g(名称), i16 e/f(世界地图坐标), u8,u8, u8 h(最低等级), u8 i(最高等级)}`
  - `ai.s(dis)`：`i16 n` + n×4×i16（连线）
  - `u8 是否带两张附加图`（0 = 不带）
  - status > 10 时只读一个 UTF 描述，挂到 `aj.c == status` 的条目上。
- 客户端 `bi.b case 90`：status 1..10 → 清 tile 缓存、进入世界地图界面（`cj`）。
- **换图落地**：服务端收到 `map=<目标>` 后挂起；下一次 r=13 响应头 `n3` 改成目标图，
  客户端 `ai.n case 256` 检测 `aJ != n3` → `ai.ae()` 清缓存并按新图重新请求。
- 服务端实现：`handleMapSwitch` + `pendingMaps`（handlers.js），换图时落点重置为目标图 `entry`。

### 9.8 co(bit11) ⇒ ba(bit13)（逃跑/回地图崩溃的根因）

- 客户端 `co.a(dis)` 会**整体替换** `ai.D`；新 co 的 `m = null`，只有 bit13 会填 `co.m`。
- 服务端若回了 bit11 却没回 bit13，客户端下一帧 `ai.z(bn)` 在 `bn=0x6008600` 时
  调 `bo.a(4)` 读 `co.m.length` → **NullPointerException**（实机：逃跑后回到 HandlerUI）。
- 规则（已实现 + 回归测试）：
  1. 日常 `b=2304` 同步**不重建 co**（也顺带不重建 ba，避免 `ai.ag()` 冻结怪物）；
  2. 只要本次响应带 bit11，就必须同包带 bit13；
  3. 进图第一次（`map=-1` / `b=0` / pid 首次进该图）整包下发 co+ba。

### 9.9 战斗闭环：逃跑 / 胜利后怪物去哪了

**逃跑指令**：战斗菜单「逃跑」→ `ce.o = 54`（`ce.a(byte) @ ce.java:472`）。
`cr` 解析成动作码 5/6，生成 `g=5`（逃跑）/`g=6`（逃跑失败）的战斗事件（`ab.java:479`）。

**结算**：逃跑成功会让“我方单位”从战场上消失，`cr.b(2)` 判定我方全灭 → `cr.c = 1`，
客户端照常发 `r=33&bs=1`。实机日志：`bs=1` 且 `hp/ehp=280`（满血）就是逃跑，不是死亡。
所以服务端可以用 `bs===1 && ehp>0` 区分“逃跑”和“战败”（目前都按不胜处理）。

**怪物的生命周期（全在客户端）**：
1. 玩家进入战斗时 `ai.a(ba, 方向)` 调用 `ba.e()`：`J=false`（可见）、`F=false`（停 AI）、
   `K=1000` 帧。
2. 主循环 `bi.run()` 按 50ms/帧（约 20fps）→ K=1000 ≈ **50 秒**。
3. 战斗期间地图不更新，`ba.f()` 不执行，K 不递减；回到地图后才开始倒数。
4. `K<=0` 时 `ba.f()` 执行 `a(true); F=true;` → 怪物恢复可见和游走。
5. 客户端**没有删除 ba 的代码**：`co.m` 只有 bit13 整体替换、bit14 改选项两条写入路径；
   胜利/失败/逃跑都不会移除怪物。所以 50 秒后同一只怪会重新出现并可再次战斗。

**结论**：逃跑后怪物仍然存在，只是进入了 50 秒“脱战冷却”；它不是服务端决定的，
服务端只收到 r=33（`bs=1`），既不删除也不重生怪物。若要做“击杀后长期不刷新”，
必须由服务端在下次 bit13 里下发不含该怪的数组（或另做 bit14/自定义段），
这是原版协议没有的行为。
