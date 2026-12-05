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

`cd server && npm test` → **111/111**。每个响应都按客户端读取顺序逐字节消费到结尾。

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
