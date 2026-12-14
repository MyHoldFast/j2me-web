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

- ★ **文本有两种，别混**：`readUTF()` 段 = Java modified-UTF8（`[u16 len][bytes]`，用 `utf()`）；
  而**长度字节前缀的裸文本段**（聊天内容、`ai.d` 的公告）是 `av.c` 打包流——
  每字符 2 字节大端（≈UTF-16BE），客户端读回后走 `new String(av.b(bytes), "UTF-8")`。
  发 UTF-8 会变成乱码（`'A','b'` → U+4162）。服务端用 `protocol.packText()`。
  证据：av.java:722（b）/av.java:753（c）/ai.java:4824。详见 §11.1。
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
  **r=33 不带 `map` 参数**：服务端必须按「permit 签发地图 > 会话地图」回填，
  否则非 1 号地图（副本/野外）会因 `reason=map` 被 strict 拒绝（真机已复现）。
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

## 十、12-11 P0：怪物三件套与战斗凭证

### 10.1 r13 bit13/16/17 必须同时下发

| bit | 值 | 客户端 | 服务端载荷 |
|---|---|---|---|
| 13 | 8192 | `ba.a(dis,1)` @ ba.java:137 | NPC + 怪物 ba；怪物 `bj=1`、`p[0]=怪物组 id`、`b=3` |
| 16 | 65536 | `ai.i(dis)` @ ai.java:3202 | `u8 组数`，每组 `i16 id,u8 bC,u8 成员数`，成员 `i16 定义 id,u8` |
| 17 | 131072 | `ai.h(dis)` + `ai.a(dis,false)` @ ai.java:3140 | 怪物定义（名称/模型/等级/HP/15 short/4 组动作）+ 空外观表 |

缺 bit17 → `bF` 为空 → `ai.A(groupId)`（ai.java:6212）返回 null → 状态 27
直接退出（撞怪没战斗）。上一版把 bit16/17 清空、bit13 只发 NPC，正是
“能进图但没怪/不能打”的根因。

`BASE` 现为：`2|8|16|256|2048|8192|0x10000|0x20000|0x100000|524288`。
bit4 背包仍用地图模板（玩家真实背包由 r20/r40 同步），不要和怪物段一起改。

### 10.2 一次性战斗凭证（battle permit）

PvE 由客户端本地模拟，服务端只在 r33 记账。为了挡住“直接 POST r33 刷奖励”：

1. 客户端 `ce type50`（`i=组id` / `i=-5`）进场握手时，服务端签发 permit：
   `id + pid + mapId + groupId + seed(=r13 的 ai.aF)`，同一场战斗复用 id。
2. `r=33` 必须带同一 permit：group/seed/地图匹配、未过期、一次性。
3. `permit.id` 作为 PvE 结算幂等键（PvE 的 r33 没有 bid）。
4. 无效/缺失 permit → `[33][i16 -112][UTF]`，不发经验/金币/掉落；
   同一 permit 的重发 → 空结算成功包（客户端不卡）。

Seed 不符会写 `battleLogOf(pid).reason='seed'` / `seedMismatch=true`，默认只记录。

### 10.3 pid → 登录会话

原始客户端后续请求只带 pid，不带 key。服务端用 r60/r54 的登录 IP + r63/r65 的
key/IP 绑定 pid；带 pid 的写操作要求 key 匹配或同 IP。`EMPIRE_AUTH_MODE`
可设为 `strict|warn|off`。这是内部演示级保护，不是完整的 token 鉴权。

### 10.4 ce 动作命令（12-12 按反编译修正）

| 命令 | 真实语义 | 证据 |
|---|---|---|
| `ce type4` | 活动窗「Enter event map」：`e=行.f`、`f=行.g`、`m=行.e`（目标 id） | ce.java:600 / cq.java:78 / bi.java:16714 |
| `ce type14` | 背包镜像：`e`=动作、`f`=数量、`g`=槽位、`m`=物品 id | ce.java:1484-1640 |
| `ce type15 e=3` | 学/升级技能：`j`=技能 id、`f`=等级 | ce.java:1290+ |
| `ce type15 e=6` | 商店购买：`j`=物品 id、`f`=数量 | ce.java:1395+ |
| `ce type15 e=4` | 宠物技能菜单（不是活动入口） | bi.java:16657 |

> 旧实现把 `type15 e=4` 当活动入口、把 `type4` 当自造动作码，两者都不可达/会误分发。
> 现在服务端只按 `type4.m` 在活动/任务 id 命名空间分发。

`&cmd=` / `&msg=`（r12/r15）：客户端按钮的主要入口，见 `server/src/xcommands.js`。
命令名来自 t4 字符串表（357-374、747、750、762）与客户端字面量
（`xachievereward` / `xapplymatch` / `xread_mail` / `xsettitle` / `xenter` 等）。
未知命令返回 `{ok:false,reason:'unknown_command'}`，不再静默丢弃。

r91 补充：详情请求是 `r=91&aid=..&op=1/2/3`；活动 id 必须 `>=10000`
（`ai.n()` 阈值），否则客户端把它当普通条目。r91 只放活动，任务走 NPC/r107。
r47 是比武/竞技场对手列表，邮件列表走 `r20 type=100`。
r94：`op=1` 买、`op=2` 卖、`op=3` 拍卖购买（`mid`/`pos`）、`op=4` 撤单、
`op=5` 服务端扩展上架。

## 十一、12-13 回归调研：逐条字节码复核

> ⚠ 本节全部行号均为**本轮用 sed/grep 直接读 `decompiled/` 核对过**的。
> 本轮曾并行派子代理做同类审计，其中一份报告的行号与实际文件不符
> （如把 `bx.b` 说成 `ba.b`、给出不存在的 `bi.java:19799`），其结论已弃用；
> 引用请以本文实测为准。

### 11.1 聊天/文本段的编码 [定]（旧实现是错的）

本轮不做「模拟器点一点」（站点内置 j2me.js 跑这个 MIDlet 必卡死主线程，见
`tools/microemu.sh` 头部说明），改为把每个 P0 假设直接对到客户端字节码上，
能在本地跑的先固化成断言（`server/test/regression-audit.test.js`）。
标记：**[定]** = 本轮已亲验并落到代码/测试；**[证]** = 证据确凿但服务端暂未涉；
**[待]** = 仍缺证据，别当结论用。

### 11.1 聊天/文本段的编码 [定]（旧实现是错的）

| 位置 | 事实 |
|---|---|
| av.java:722 `b(byte[])` | 每 **2 字节**一对 `(n3,n4)` 还原 UTF-8：`(0xFE,0xFF)` 当填充跳过；`n3==0&&n4<=127` → ASCII；`n3<7` → 2 字节（cp=`((n3&7)<<8)\|n4`）；否则 3 字节（cp=`(n3<<8)\|n4`）；奇数长度丢尾字节 |
| av.java:753 `c(byte[])` | 逆变换，BMP 内等价于 UTF-16BE；遇 4 字节 UTF-8 引导直接 break |
| ai.java:4812-4830 `ai.u` | 聊天泡泡：`[u8 条数]` + `u8 频道 + i32 pid + readUTF 名字 + u8 长度 + 打包文本` |
| ai.java:5336 `ai.n` `case 1024` | r13 的 bit1024 就是走 `ai.u` —— 布局我们本来就对，**只有编码错** |

旧实现发的是裸 UTF-8，客户端 `av.b` 会把 `'A','b'` 解成 U+4162 → 中文全废。
现在 `protocol.packText()` 产出打包流，`unpackText()` 是 av.b 的复刻（仅供测试对拍）。
注意别和 ai.java:4528 的循环混用：那条会 `substring(1)` 丢首字符且丢弃名字，是公告通道。

### 11.2 心跳不能夹 head=35 [定]

`ai.k(byte[])` @ ai.java:4432 第一行 `if (readByte() != 12) return 255;`（ai.java:4438-4440）
→ r=12 响应里推 `head=35` 整包被丢。上一版「配对成功后下一次心跳推 head=35 mode=2」是死代码，
已删除；改为：`pvpPending` 保留给 r=35 覆盖 tid + 通过 11.1 的聊天通道通知玩家对手 id。

客户端开局是**主动**的：`ai.b(int tid, String d)` @ ai.java:2013-2022 构造
`r=35&pid=&tid=<目标>&map=&t=&b=[&d=][&msg=]`，触发点 bi.java:16196（选菜单项后立即把 UI
切到状态 35）。所以排队匹配的 PvP 必须「通知玩家发出 r=35」，服务端无法注入。

### 11.3 `ce` 命令记录是 12 字节定长 [定]

ai.java:4510-4518：`[i16 条数]` + 每条 `av.a(dis, buf, 0, 12)` → `ce.b(byte[12])`；
压缩流形态见 ai.java:4416-4424（`[4B 共享 l][type][7B 载荷]`）。
`ce` 字段（ce.java:311-356 构造器）：`e/f/g` = u8、`i/j/k` = i16、`l` = i32、`o` = type。
服务端 `heartbeatBattleResponse()` 写的 12 字节与此一致。

### 11.4 `ce type4` 执行的是坐标赋值，不是攻击 [定]

ce.java:1137-1147 `case 4`：`ai.g(this.l)`（返回 **bx**，见 ai.java:462）非空时调
`bx.b((byte)e, f)` @ bx.java:583-589 —— 只做 `bp/bq = 入参; br/bs = bp*24/bq*24; x()`，
**不发任何请求、不开战**。因此：
- 服务端下发窗口时 `l` 填 0/不存在的实体 id 即安全（`ai.g` 返回 null 直接跳过）；
- 「点了没反应」不是因为会误发攻击，而是 11.2（head 被丢）与 11.5（入口是客户端主动）。
- 活动 id 走 `m` 分发这条保持不变（activities.js `dispatchCommands`）。

### 11.5 NPC 菜单 / 任务接取入口 [定，见 §12]

窗口条目的字段顺序、`q/r` 的语义已在 §12 逐字段核对完成（旧结论「q=1/2/3 是动作语义」是错的）。
接任务仍未接到 NPC 菜单上：`options` 的 `p` 被客户端当作**怪物组 id**（§12.2），
放任务 id 会变成「点一下就开战」，所以任务承接仍走 r91/r107 + `chat:pm` 引导。

### 11.6 背包窗数据源 [待]

`r=20` 的非 `type=100` 分支仍返回地图静态 `cfItems`。背包窗解析函数的确切偏移与字段宽度
未逐字节核对，改之前先把「条目结构 + 尾部字段」对齐到真实 read 序列，否则会造成整窗错位。
r13 bit4（`ai.c(dis)` → `g.bN`）同理。

### 11.7 技能/商店的本地扣费 [证]

ce.java:1280-1299（type15 分支）在本地对背包对象的伪槽位做增量：
`(byte)15/16/17/109` 各扣 `cost * 数量`，学技能用 109，另一分支用 17 —— 即客户端
**先斩后奏**地扣了它的三种货币。ai.java:1564-1566 又在请求里上传 `15:J / 16:K / 17:L`。
服务端只扣 `gold` → 客户端本地扣的银/铜与服务端账本不同源，下次全量同步必然回跳。

**唯一可靠的治法是重新下发对应窗口**（r20 背包 / r87 属性 / r94 商店），
~~用 `xalterplayer` 做数值纠偏~~ —— 11.8 复核后作废，见下。

### 11.8 r13 聊天段同时是「服务端命令推送」通道 [定]

ai.java:4824 解出文本后先问 `bi.a(String)`（bi.java:19212）：以 `xalter` / `xreset` /
`xfullupdate` / `xenter` / `xnewtopic` 开头的不显示，直接进 `bi.b(String)`（bi.java:19231+）
按空格分词执行。已确认可用的命令：

| 命令 | 参数 | 效果（行号） |
|---|---|---|
| `xalterpet` | pid attr value | `bx.a((byte)attr, value)`（19249） |
| `xalterplayer` | pid attr value | 同上，作用于任意在线实体（19256-19268） |
| `xalter_playername` | pid name | 改名（19280-19300） |
| `xalteropenmail` | mailId | 客户端**回头发请求** `r=88&df=0&m1=5&m2=<mailId>`（19270-19279 → ai.java:1648-1652） |
| `xalter_weather` | n | `af.a = n` 重绘天气（19302-19308） |
| `xalternextmap` | a b | 预加载下一张图（19310-19316） |
| `xalter_store_id` | id | 集市窗（j==219）挂上该商店（19318-19330） |
| `xalter_guide_missionid` | a b | 新手引导任务指针（19243-19247） |
| `xalter_wedding_ready/state` | n | 婚礼流程弹窗（19332+） |

★ **`xalterplayer/xalterpet` 改不了数值**：`bx.a(byte,int)` @ bx.java:980-998 是个
三键 switch，只认 `attr=30 → bx.bn`（状态位，见 bx.java:50 判 1/2/5）、
`attr=32 → bx.bB`（换装外观位图，`bx.j(n)` 按位取，默认 4524361）、
`attr=113 → bx.bC`，**其它一律 `return false` 什么都不做**。
金币/经验/属性都不在其中，别拿它做纠偏（服务端已按此拒绝：`push.setAttr` 白名单 30/32/113）。

★ **`xalteropenmail` 依赖邮件 id 是 i32**：`bi.b` 用 `av.a(object[1], 0)` 按整数解析
（bi.java:19276），而 `mailListResponse` 的 `a` 字段也是 i32。历史上 `mail.js`
用 `mail_<base36时间>_<seq>` 字符串 id，协议侧再 `replace(/\D/g,'')` 剥数字 →
base36 时间戳自带数字，会撞号（点 A 读到 B）。现在 id 改为持久化单调整数。

★ **r=88 是弹窗通道，且用 readUTF 而不是打包流**：
应答解析器 `ai.b(byte[], StringBuffer)` @ ai.java:4155-4168 是
`[u8 head][i16 status][readUTF 文本]`，`bi.b` case 88（bi.java:7785）把文本
塞进标题为 `av.d(7)` 的弹窗。所以「打包流=聊天内容段、readUTF=名字与 r88 正文」
两套编码在同一条链上并存，别混用。

结论：公会科技 / 国家战争 / 拍卖竞价这类「后端已做、客户端没入口」的系统，
`xalteropenmail`（弹窗）+ `chat:pm`（定向通知）是现成通道；
`xalter_store_id` 要求集市窗已打开，单独用不上。

## 十二、NPC 菜单文法（12-13 B 线，全部亲验）

### 12.1 `ba` 实体线上格式（r13 bit13 → `ba.a(dis, mask=1)` @ ba.java:137-240）

```
i16 条数
每条：
  i16 bk                      实体 id（客户端 h 表全局注册，别跨图复用）
  ── mask & 1（bit13 走这条）──
  utf  bl                     名字
  i8   bj                     类别：0=NPC、1=怪物（bp.a(ba) 据此决定是否进战节点 31）
  i8   bp / i8 bq             格子坐标
  i8   打包：低 4 位 = bo(朝向)、高 4 位 = C
  i16  bz                     造型/模型 id
  i8   b                      3 = 可交互/自动贴近
  i8   J(bool)  ,  i8 (读掉)
  bool F  ,  bool B
  i8 w , i8 x , i8 y
  utf  d                      标题（ba.c 组条目的窗标题，空则回落 av.d(29)）
  i8 nA → nA×[i16 j][utf i][i16 k][i16 l][i16 m][i8 n]   ← actions 组（type-9 节点）
  i8 nB → nB×[i16 p][utf o][i16 q][i8 r]                 ← options 组（type-31 节点）
  i8 nC → nC×[i16 t][utf s][i16 u][i8 v]                 ← extra 组（type-40 节点）
  utf  e , utf f , utf g      对话三段（e=条目文本、f=正文、g=名牌，B=true 才画）
  i8 nH → nH×[i16 H][i8][i8][i32][i16][i8][i8][i32][i16][i8][i8][i32][i16][i32][i32]  ← az 掉落/条件
  ── mask & 2（bit14）──
  i8 n → n×az（ai.a(dis) 轻量条目，填 ba.c 向量）
```
服务端 `protocol.baSegment()` 与此**逐字节吻合**，对拍见 `test/npc-menu.test.js`
（要求 `consumed === total`）。所以历史上「NPC 菜单是死的」不是格式错。

### 12.2 三组条目在客户端各自做什么（bp.java:835-935）

| 组 | 可见性闸门 | 条目可用条件 | 选中后执行 |
|---|---|---|---|
| actions（i/j/k/l/m/n） | `bp.a(m[j], n[j])` | `ba.a(ba,j)` | 建 **type-9** 节点，携带 `(j,k,l)` 三个 short |
| **options（o/p/q/r）** | `bp.a(q[j], r[j])` | `ba.b(ba,j)`：**p>0 且 o 非空**（ba.java:403-418） | **type-31** → `ai.C(p)`（bp.java:285-296），p 被当作**怪物组 id**，经 ce type50 进场握手开战；返回 0 时把状态切到 27 |
| extra（s/t/u/v） | `bp.a(u[j], v[j])` | `ba.c(ba,j)`：t>0 且 s 非空 | **type-40** → `bi.a(t)` 内置窗口分发表（见 12.3） |

闸门实现 `bp.a(short s2, byte by2)` @ bp.java:1394-1399：
`s2 == 0 → 恒可见`，否则 `az.h(s2) == by2`；而 `az.h(n)` @ az.java:426 读的是
**客户端任务状态位图** `ak[n>>2] >> ((n&3)<<1) & 3`（越界返回 -1）。
→ 旧实现把 `q` 当「语义标记」填 1/2/3、把商店/任务 id 塞进 `p`：
要么整条被闸门吞掉（菜单空白），要么点下去拿商店 id 去 `ai.C()` 开战。
**现在 `q` 一律 0，`p` 只放本图存在的怪物组 id**（`world.npcMenuRows()`）。

### 12.3 `bi.a(short)` 内置窗口代号（bi.java:5605+，已核实部分）

| 代号 | 行为 |
|---|---|
| 20 | 开 `w` 窗口（win **19**） |
| 32 | 开 `s` 窗口（win **128**，条目来自字符串表 `av.ar`） |
| 33 | 开 `w` 窗口（win **133**） |
| 34 | 开 `cc` 窗口（win **134**） |
| 35 | 弹提示文本（`av.d(512)+av.d(958)`） |
| 38 / 39 | `this.u(0,0)` / `this.u(1,0)` |
| 40 / 41 / 43 | 发请求 `ai.D()`(r46) / `ai.B()`(r45) / `ai.A()`(r47)，本地状态切到 46/45/47 |
| 44 | 婚礼列表窗（win **209**） |
| 45 / 52 | 婚礼竞价/日记窗（win **211**） |
| 46 | `ai.a((byte)16,0,0,20,0)` 请求 → 状态 40 |
| 47 / 48 / 51 | 客户端自发 `xwedding_ready` / `xwedding_candy` / `xwedding_restart` |
| 49 | **家园仓库窗**（win 221，菜单：Browse/Upgrade home warehouse） |
| 50 | **温泉窗**（win 223，菜单：Upgrade Home Spa / Get spa items） |
| 23 | 开 **类型 61** 的列表窗，条目 = `av.aq`（7 项拍卖标签：我的寄售/寄售物品/我的订单/已购/代购/补给/最新成交，字符串 816-822） |
| 25 | `bi.a(0, (byte)0)`（某列表请求） |
| 26 | `ai.d(-1,(byte)0)` 请求 → 状态 91 |
| 27 / 28 | `ce.b(30,0,pid,4)` + `ai.c(s2, ce.a(true))` → 状态 97 |
| 33 / 34 | 开 `w`(win 133) / `cc`(win 134) |
| 36 | `this.C()`（内部刷新） |
| 37 | 开 `bd` 窗口 |
| 42 | `this.r(0)` |
| 3999 | `ai.K()` 门禁 + `ai.q(3)` 请求 → 状态 42 |
| 其它 | 兜底 `MainMidlet.c.a(t)`；未核实的代号用前必须自己读一遍 |

★ **代号 23 是「半残」入口**：窗口类型是 **61**，而 `case 61` 的点击处理器
（bi.java:12268 → `bi.a(s,String,int)` @13064）是按**主菜单标签**分派的
（`"Home"` / `av.d(0)` / `av.d(2)` / `av.d(782)` …），`av.aq` 的拍卖标签在里面没有分支。
也就是说：**挂上 23 会打开一个点不动的拍卖列表**。拍卖要走已验证的通道
（`/api/auction`、r=95 列表、`xalteropenmail` 通知），不要指望这个代号。
代号 32 用的是 `av.ar` = [See fighting, Information base]（字符串 916/917），
窗口同理需要确认点击分支，用前先读。

→ 服务端把 NPC 的 `windows: [{name, code}]` 写进 extra 组，就能让老客户端打开这些**内置窗口**，
不用新造 UI。r20 内容里已给守林人配了 `attackGroupIds`，内置图配了 `野猪林·挑战`。

### 12.4 运行内容的来源优先级（本轮踩坑，务必知道）

```
EMPIRE_CONTENT_FILE  >  <EMPIRE_DATA_DIR|server/.data>/world.json  >  world.js 内置默认
                                    ↑ 若 PG 连着，启动时还会被它盖掉
```
- `server/.data/world.json` 只要存在就是权威，**会静默压住** `content/world.v2.json`
  与内置默认 → `WorldStore.driftWarning()` 在包更新更晚时告警。
- 连着 PostgreSQL 时 `index.js` 会 `world.applyDbMaps()`：**PG 有地图就赢**，
  这是创作台的写入路径，但同样会静默压住文件/内容包改动。
  现在启动会打 `[world] 运行内容以 PG 的 N 张图为准…`，
  并支持 `EMPIRE_WORLD_SOURCE=content` 显式忽略库内地图（不删数据）。

实测：默认（PG 生效）时 r13 bit13 里没有新加的菜单条目；
`EMPIRE_WORLD_SOURCE=content` 后内置图的 `野猪林·挑战`、内容包的 `荒野狼群` 都出现在响应字节里。

## 十三、任务系统的客户端侧模型（12-13 B 线续）

客户端把任务状态**存在自己身上**，服务端靠 r13 的两个段位驱动它：

| value | 位 | 客户端行为 | 载荷 |
|---|---|---|---|
| 4 | bit2 | `case 4:` 整块 `read(byte[1000])` → **`az.ak` 状态位图**（ai.java:5195-5200） | 固定 1000 字节，必须整块发（少发会残留上一张图的位） |
| 8 | bit3 | `case 8:` `u8 条数` + N×`az.a(dis, true)` → **`az.aj` 已接列表**（ai.java:5158-5192） | 最多 10 条（`aj = new az[10]`） |

### 13.1 `az.ak` 的 2 bit 语义（az.java:356-372 写 / 411-424 读）

```
index = id >> 2 ; shift = (id & 3) << 1 ; bits = ak[index] >> shift & 3
bit0 = 已接（az.d）      bit1 = 已完成（az.a）
```
菜单分支（bp.java:863-870）：
- `已接 && !已完成` → **交付**条目（type 2）
- `已接` → 进度条目（type 4）
- `未接` → 可接条目（type 3）
- `!T && 已完成` → 直接跳过（不再出现在菜单里）

服务端映射：`available→0`、`active/done→1`、`claimed→3`（`protocol.questFlagSegment`）。

### 13.2 `az` 轻格式（`az.a(dis, bl=true)`，az.java:304-410）

`bl=true` 会跳过 `d..o`、`B..U`、`ap/aq/ah/ai` 三段，实际读取顺序：

```
i16 a, utf b, utf c,
i32 p, utf q, i8 r, i8 s, i32 t, utf u, i8 v, i8 w, i32 x, utf y, i8 z, i8 A,
i16 V, utf W, utf X, i8 Y, i8 Z, i16 aa, utf ab, i8 ac, i8 ad, bool ae,
i32 af, i32 ag, i32 ar, i32 as, i32 at, i32 au
```
`a`=任务 id、`b`=名、`c`=描述（其余字段语义未逐一核实，服务端只写 id/名/描述 + 进度进 `p`，
其它一律 0/空）。实现 `protocol.questListSegment`，对拍见 `test/quest-protocol.test.js`
（要求「字节恰好消费完」）。

### 13.3 修正：value 8 过去被当成 NPC 列表

`MAP_SEGMENTS` 里 `[3,'npc']` 会把 `m.npcs` 用 `npcEntity` 写进 value 8 —— 而客户端在
value 8 上装载的是**已接任务表**，于是这些字节被按 az 轻格式解析成垃圾任务条目塞进 `az.aj`。
NPC 从来不需要单独段位：它就是 bit13 的 `ba` 实体（`kind=0`）。
本轮把 bit3 改为下发任务列表，并把内置图 1 的「商人」补成 bit13 的 ba 实体
（此前它只挂在 bit3，实际在地图上不可交互）。

### 13.4 任务承接还差的一环

`options.p` 被 `ai.C()` 占用（怪物组 id），所以「接任务」不能走 options 组。
剩余可行路径（按性价比）：
1. `ba.c`（bit14 的 `az` 交互表，`az.a(dis,false)` 全量格式）→ 走 13.1 的菜单分支；
   需要先核实 `bp.a(bp,ba,az,byte)`（bp.java:941-960）生成的节点被选中后发哪条请求。
2. r91 活动窗 + `chat:pm` 引导（已可用，但不是原生任务窗）。
3. `xalter_guide_missionid`（bi.java:19243）改的是引导指针 `ai.bi/bk/bj`，不是接取。

## 十四、接任务的原生入口（12-13 收尾，已打通）

任务闭环由**三件套**组成，缺一不可：

### 14.1 定义下发：bit14（value 16384）

`ai.n case 16384` → `ba.a(dis, mask=2)`：`[i16 实体数]` + 每实体 `[i16 bk][u8 n]` + n×**az 全量**。
`ba.java:236-243` 会 `ai.a(az3)` **注册进 `ai.bH`**，并 `ba3.c.addElement(az3)` 当菜单数据源。
不注册就拿不到 def，`az.a(2,id)` 直接 `return -3`。

az 全量字段序（az.java:304-410，`bl=false`）：
```
i16 a, utf b, utf c,
i8 d,e, i32 f, i16 g, i8 h,i, i32 j, i16 k, i8 l,m, i32 n, i16 o,
i32 p, utf q, i8 r,s, i32 t, utf u, i8 v,w, i32 x, utf y, i8 z,A,
i32 B, utf al, i8 C, i32 D, utf am, i8 E, i32 F, utf an, i8 G, i32 H, utf ao, i8 I,
i16 J,K,L, utf M,N,O,P,Q, bool R,S,T,U,
i16 V, utf W,X, i8 Y,Z, i16 aa, utf ab, i8 ac,ad, bool ae,
i16 ap, i8,i8, i16 aq, i16 ah, i16 ai,
i32 af, ag, ar, as, at, au
```

### 14.2 状态迁移：心跳命令块里的 `ce type12 / e=82`

`ce.java:1155-1166`（`case 12`）：`if (e == 82) az.a((byte)m, i)`。
12 字节布局（`ce.b(byte[])` 的 `case 12`，ce.java:2206-2212）：

```
[0]     = 12 (type)
[1..4]  = l   (i32)  目标实体，ai.f(l) 必须非空 → 填玩家自己 pid
[5..8]  = m   (i32)  mask
[9]     = e   (u8)   82
[10..11]= i   (i16)  任务 id
```

mask（az.java:350-400）：`bit0(1)` 清已接、**`bit1(2)` 接任务**、`bit2(4)` 清完成、**`bit3(8)` 完成/交付**。
接任务分支会自己把 def 放进 `aj`（10 槽上限）、置位、`ai.E(1)` 刷新 UI；完成分支 `ai.E(2)`。

★ 命令必须夹在 r=12 响应的命令块里（`[i16 blobLen]` + `[u8 块长度][12B…]`），head 仍是 12。
服务端实现：`protocol.ceMissionCommand()` + `heartbeatCommands()`；`quests.accept/claim` 成功后
`push.mission(pid, id, 2|8)`，下一次心跳下发（一次性、每 pid 上限 16）。

### 14.3 状态回读：bit2（ak）/ bit3（aj）

见 §13。客户端接取后自己置位；服务端仍是权威，两端靠这两段对齐。

### 14.4 进度增量：`ce type12 / e=99`

`ce.java:1160-1164` → `ai.a(entity, i, m)` → `ai.a(bx,int,int)` @ ai.java:785-838：
遍历 `az.aj`，命中 `az2.p == 目标id`（或 `t` / `x`）后 `+= 增量`（上限 99），
并刷新文本 `"x"+任务名+" "+q+"("+当前+"/"+需求+")"`。

12 字节：`[1..4]=l(实体) [5..8]=m(增量 i32) [9]=99 [10..11]=i(目标id)`。
服务端：`push.questProgress()` + `protocol.ceMissionProgress()`，四个进度入口
（onKill/onItemGain/onTalk/onVisit）自动排队，同一目标按心跳周期合并。

### 14.5 任务行的目标与奖励字段（全量格式）

| 字段 | 含义 | 证据 |
|---|---|---|
| `p` / `q` / `r` / `s` | 目标1 id / 文本 / 需求 / 当前 | ai.java:787-800 |
| `t,u,v,w` / `x,y,z,A` | 目标2、目标3 同构 | 同上 |
| `B,al,C` … `H,ao,I` | 4 组物品奖励（id、名称、数量；负数=可选奖励） | bp.java:1112-1180 + 字符串 433/434 |
| `J` | 经验（"增加经验N点"） | bp.java:1112 + 字符串 443/444 |
| `K` / `L` | 银币 / 铜币（"增加 银币N"） | bp.java:1122 + 字符串 398/399/445 |
| `ah` / `ai` | 声望值 / 国家贡献度 | bp.java:1136-1144 + 字符串 410/412 |

★ az **没有金币奖励字段** —— 客户端任务窗只画上面这些；金币仍由服务端 `grantGold` 发放，
并通过 `xalter_money1` 增量在 HUD 上体现（§16）。

`p` 落在 10000..59999（物品 id 段）时客户端会额外画物品图标，数量取 `r`
（bp.java:1100-1110）——所以收集任务把物品 id 写进 `p` 就能显示图标。

### 14.6 任务前置条件：`d..o` 三组门禁的真实语义

`az` 全量里的 `d,e,f,g` / `h,i,j,k` / `l,m,n,o` 是三组**前置条件**，不是随便填的
（`bp.java:981-1013` 把它们装进 `bp` 的 14 参工厂，`bp.java:771-792`）：

```
组 i：code(i8) op(i8) param(i32) expected(i16)
```

- 客户端只把 `code > 0` 的组算进条件数（`s7`），所以**写 0 等于该组不启用**
  （门禁 `bp.java:457`：`if (by2 <= 0) return true;`）。
- `op`（`bp.java:549-577`）：**0 = ≥、1 = ==、2 = ≤**；其它值恒 false。
- `code` 是条件码，**默认分支就是属性 id**（`bp.java:530-543`：`object.c(code)`），
  所以 `10`=等级、`4`=力量、`41`=护甲……与 `bv.c(byte)` 同一个 id 空间。
- 特殊条件码：

| code | 取值 | 证据 |
|---|---|---|
| 82 | `az.h(param)`（任务状态位，见 §13） | bp.java:471 |
| 83 | 背包里 `param` 物品的数量 | bp.java:465（`am.d`） |
| 84/85/86 | 任务状态 1/2/3（`az.a(code−84+1)`） | bp.java:500 |
| 87 | `az.d(param)`：该任务**已接**（`aj` 列表） | bp.java:475 |
| 88 | `az.a(param)`：该任务**已完成**（`ak` 位图） | bp.java:481 |
| 89 | `am.c()`：背包**已用格数** | bp.java:508 |
| 108 | `ai.T()` | bp.java:515 |
| 110 | `ai.K()`（是否在城里/安全区） | bp.java:519 |
| 111 | `ai.G()` | bp.java:525 |

- 另有特例（`bp.java:534-537`）：`code == 13 || code == 14` 且 `expected == 0` → 直接通过。
- `code == 94` 且 `ai.V() && !ai.W()` 时**强制不通过**（`bp.java:579-581`）。

服务端实现：`protocol.missionRow()` 按上面的字节序写三组；
`handlers.questWireRow()` 只从内容里**确实存在**的字段生成条件，避免凭空造限制：

| 内容字段 | 生成条件 |
|---|---|
| `minLevel`（>1，或 `level`） | `{code:10, op:0, expected:lv}` 等级 ≥ lv |
| `requiresItems[0]` | `{code:83, op:0, param:defId, expected:count}` 持有道具 |
| `requiresQuest`（或 `chainPrevId`） | `{code:87, op:1, param:id, expected:1}` 前置任务已接 |

没有这三类字段时三组全写 0（= 不设限制），因此不会把老内容意外锁死。

**结论**：`options.p` 不需要放任务 id——任务走 bit14 定义 + type12 命令，`options` 只服务进战。

## 十五、r20 背包窗（12-13 收尾）

`bi.b case 20`（bi.java:7229）：`ai.bg == 100` → 邮件（be 列表，`ai.x`）；
否则 → `ai.w(byte[],Vector)` @ ai.java:4568 → `[u8 head][i16 status][cf 行]` → `bi.d(vector)` 开窗。

cf 行（ai.java:2631-2662）：
```
i32 a, i32 b, utf c, utf e, utf f,
i32 l, m, n, o, p, q, i32 h, i16 k, u8 s,
i64（读掉）, i64 r,
u8 有物品? → 非 0 再跟一个 bu（ai.b(dis)）
```
服务端数据源已从「地图静态 `cfItems`」改为**玩家真实背包**：
`a`=背包行 uid、`b`=defId、`c`=名字、`e`=描述、`h`=数量，其余 0。
渲染层（`bi.d` @9929 / `bi.z()`）对 `l..q/k/s` 的用法未逐一核实，所以不给猜测值。


### 15.1 背包窗字段渲染（bi.z() @9832 + cf.java）

| 字段 | 渲染/判定 |
|---|---|
| `c` | 名字（等于 `av.d(26)`="System" 或 "GM" 时红色高亮） |
| `r` | **获得时间（ms）** → `月/日 时:分`（左列） |
| `s` | 状态位：**0=Unread**、2=已接收、3=已删除、4=已拒收（字符串 572-574）→ 普通物品必须 **1** |
| `a()` | `k>0 || l..q 任一>0` → 追加标记 |
| `b()` | `h>0 && k>0` → 追加 `(Items)`（字符串 11） |
| `c()` | `o/p/q 任一>0` → 追加 `(收费)`（字符串 262）；`l/m/n>0` → `(金钱)`（字符串 380） |

★ 旧实现 `s` 恒为 0 → 背包里**每件物品都显示 "(Unread)"**；`r` 恒为 0 → 时间列显示 1970。
现在 `items.addItem` 记录 `at`，`cfListResponse` 用 `big64(r)` 写时间，`s` 固定 1。

### 15.2 背包新增的增量通道：`ce type14 / e=1`

`ce.java:1484-1560` `case 14` 的子命令：

| e | 行为 |
|---|---|
| 1 / 12 | `f>0` → `am.a(itemDef, count)` **加物品**；`f<0` → `am.a(defId, -f)` 扣 |
| 2 | 移除槽 `g`（带装备校验） |
| 3 | 清槽 `g` |
| 9 | 改数量（槽 `g`，`f` 增减，上限 99，并推任务进度） |
| 15 | 用模板补全装备行显示字段 |

12 字节（`ce.b(byte[]) case 14` @ ce.java:2219-2224）：
`[0]=14 [1..4]=l(i32) [5..8]=m(i32 defId) [9]=e(u8) [10]=f(i8 数量) [11]=g(u8 槽位)`

★ `f` 是 **i8**（±127），所以 `handlers` 按 127 拆条；加物品不需要槽位（`g` 被忽略）。
服务端 `items.addItem()` 自动 `push.bagAdd()`，与只接受负增量的 `xalter_bag_change`（§16.5）互补。


### 15.3 邮件列表行（be）与 id 宽度 ★ 踩过

`bi.b case 20` + `ai.bg == 100` → `ai.x(byte[], Vector)` @ ai.java:4613-4632：

```
[u8 head=20][i16 status][u8 条数] + 每行 [u8 a][utf c][i32 b]
```
- `a` 是**有符号字节**（`readByte()`）：**255 → -1**，客户端把 -1 当特殊分隔项；
- `c` = 标题；`b > 0` → 列表显示 `"(N Unread)"`（bi.java:7246-7250）；
- 回读 id 走 `xread_mail <id>` / `xalteropenmail <id>`，都是**整数**解析。

所以邮件 id 必须**同时**是整数且落在 **1..254**。早先改用 epoch 级整数（~1.7e9）会被 `u8` 截断成垃圾，
历史 `mail_xxx` 字符串则被剥数字后撞号。现在 `mail.nextId(player)` 取「本角色内 1..254 的最小未占用序号」
（客户端只带自己的 pid 回读，不需要全局唯一），`toProtocolRow.b` 改为未读标记（已读 0 / 未读 1）。


### 15.4 `bu` 物品行的两个 16 位陷阱

`ai.b(DataInputStream)` @ ai.java:2667-2700 的公共头：
```
i16 l  → 客户端用 av.c(short) 读（av.java:1192-1197：负数 +65536 = **u16**）
i16 i, utf m(名), utf q(描述), i8 s, i8 r(=类型), i8 p, i32 B, i8 j, i8 A,
i16 k  → 过期时间：**-1 = 永久**；否则 r==27 用「天」，其余用「分钟」换算成时间戳
随后按 bu.w()（由 r 推导：27→3、28→5、12..25|36→1、29..31|35→4、其余→2）分支读取
```
- **物品 id 是 u16**：`i16()` 必须按 `& 0xffff` 截断再转有符号，否则 32768..65535 的 id
  在 Node 里直接 `RangeError`（或写出错误值）。
- **`k` 默认必须 -1**：写 0 会被客户端算成 `now + 0` = **立即过期**。


## 十六、三币种：账本 / 兑换 / 增量回推（已实现）

### 16.1 客户端模型

- 三币种就是 `bv` 的 attr **15/16/17**（`bv.J/K/L`），attr **109 → `bv.M`**
  （`bv.a(byte attr, int delta)` @ bv.java:1168-1200）。**增量语义**，且值按
  `(byte)` 截断后用回绕保护（`n>0 && by<0 → MAX_VALUE`），所以单次增量别超过 127。
- HUD/钱包显示读 `bv.c(15/16/17)`（bv.java:305-320）。
- 客户端会先在本地扣（type15 分支，ce.java:1280-1299），所以服务端每次变动都必须回推增量，
  否则显示与账本分叉。

### 16.2 服务端 → 客户端：`xalter_money1/2/3`（走 r13 bit1024 控制段）

字符串表 349/350/351 → `xalter_money1` / `xalter_money2` / `xalter_money3`
（`analysis/i18n-zh.json`）。执行点 bi.java:19506-19525：

```java
if (av.d(349).equals(object[0])) { n = av.a(object[1], 0); ai.g.a((byte)15, n); }
if (av.d(350).equals(object[0])) { n = av.a(object[1], 0); ai.g.a((byte)16, n); }
if (av.d(351).equals(object[0])) { n = av.a(object[1], 0); ai.g.a((byte)17, n); }
```

即**一条命令一个币种、载荷是增量**。服务端实现 `push.moneyDelta()/drainMoney()`
（同周期合并成一条），`economy.recordGold()` 里直接挂了金币增量回推。

### 16.3 兑换：`xexchangemoney1to2 / 1to3 / 2to3 <金额>`

bi.java:18908-18912（窗口 id 66/67/68）：

```java
if (av.d(54).equals(button)) {
  if (s2.j == 66) bi.e(av.d(360) + " " + bI);   // xexchangemoney1to2 <amount>
  if (s2.j == 67) bi.e(av.d(361) + " " + bI);   // xexchangemoney1to3
  if (s2.j == 68) bi.e(av.d(362) + " " + bI);   // xexchangemoney2to3
  bI = 0;
}
```

**客户端只发金额、不参与汇率计算**——它等待 `xalter_money*` 把结果画出来。
所以汇率是纯服务端策略：`economy.EXCHANGE_RATES = { '1to2':100, '1to3':10000, '2to3':100 }`
（1 金 = 100 银 = 10000 铜）。

### 16.4 登录同步

客户端 `bv.J/K/L` 初始为 0，登录（r=65）时服务端把权威余额当**增量**推一遍；
之后只推变动量。注意 r65 会 `baSyncedMap.delete(pid)`，下一次 r13 走 BASE（不含 bit1024），
所以货币命令会在再下一次带 b=1024 的请求里下发（不丢，只是晚一拍）。

### 16.5 `xalter_bag_change <defId> <delta>`（已接）

bi.java:19526-19530：`if (delta < 0) ai.g.bN.a(defId, -delta)` → `am.a(int defId,int count)`
@ am.java:262-287：按 **defId** 从槽 20 起逐槽扣减，扣完再回退该 defId 的收集任务进度。

- **只接受负增量**（客户端条件写死 `delta < 0`），所以只能镜像「回收/消耗」；
  新增物品仍走 bit4 整段（`ai.c(dis)` 会整体替换背包模型）。
- 服务端：`items.removeItem()` 自动 `push.bagDelta(pid, defId, -count)`，
  同一 defId 按心跳周期合并成一条。


## 十七、谁是权威：客户端本地事务 vs 服务端回推

### 17.1 客户端会先做完本地事务再上报

`ce type15 e=6`（商店购买）在 `ce.java:1418-1471` 是**完整本地事务**：

```java
if (c((byte)15) < 金) 失败;  if (c((byte)16) < 银) 失败;  if (c((byte)17) < 铜) 失败;
if (金 > 0) player.a((byte)15, -金);
if (银 > 0) player.a((byte)16, -银);
if (铜 > 0) player.a((byte)17, -铜);
... 材料模板 aj/am/ap 也按 al/ao/ar 扣 ...
bN.a(bu, (short)1);          // 本地加物品
```
type14 同理（本地改背包 → 事后上报）。

### 17.2 因此这两类命令必须「静默」

服务端处理 type14/15 时只落账本、**不回推** `xalter_money*` / `ce type14`，
否则客户端会**双扣三币 + 双加一件物品**（服务端回推会被再次应用）。

实现：`push.inSilence(pid, fn)`（可嵌套、异常安全），`moneyDelta/bagAdd/bagDelta/questProgress`
在静默期直接丢弃；`activities.dispatchCommands` 里 type14/15 整体包在里面。
服务端/HTTP 发起的变更（`shop.buy`、GM 补发、拍卖结算…）照常回推——客户端那时没有本地扣。

### 17.3 商店计价：三段价就是 `cb.as/at/au`（已对齐）

商店条目 `cb`（ai.java:4027-4062）尾部就是**三个独立价格**：

```
bu + (i16 aj, utf ak, i8 al) ×3（三种材料） + i32 as, i32 at, i32 au（金 / 银 / 铜）
```
购买时客户端直接 `player.a((byte)15, -as)`、`(byte)16, -at`、`(byte)17, -au`
（ce.java:1419-1445），**不自己拆价**。

旧实现 r76/108 发的是 `m.merchants`（`as/at/au` 全 0）→ 客户端认为商品 0 价，
而服务端 `shop.buy` 扣 `v1` → 显示价与实扣价分裂。
现在 `handleMerchant` 统一从 `shopItems` 生成：`as = 单价`、`at = au = 0`，
与 `shop.buy` 逐字一致（`test/shop-merchant.test.js` 钉住）。
若内容要混用银/铜，把单价拆进 `shopItems` 的 `v1/v2/v3` 并在 `handleMerchant` 里映射即可。


## 十七·农场（12-15）

- **进入**：`ce type4 e=10 f=10 m=0x20000000|owner`（bi.java:19201
  `co.d(pid)`）；服务端把 pendingMaps 记成该 id，r13 头 n3 原样返回。
  `world.getMap` 对高 bit id 会回落 1 号图，**不能**用 dest.id 覆盖。
- **r13 bit25（0x2000000）农场段**（ai.g(dis) @ ai.java:3046）：
  ```
  u8 4            // >0 才解析
  i32 owner
  UTF name
  i16 points
  u8 aY / u8 aZ / u8 ba
  u8 n
  每栋: u8 kind, u8 level, u8 slot, u8 objId, u8 layer, u8 flag
  ```
  客户端用 `co.a(objId, layer)` 找场景 r 对象并把 `ap` 挂上去。
  农场图实测对象：(13,1)、(14,2)、(9,8)、(7,9) → slot 0..3。
  非农场图收到 bit25 必须回 `u8(0)`（空段），否则后续段错位退回登录。
- **农场场景（bit11/2048）**：id 必须是 `0x20000000|owner`
  （`co.c(id)==2` 才走 `bi.java:18918` 农场建筑分支）。地形复用
  1 号图，props 追加 4 个 `id=9700+kind` 的 ap 对象，位置与
  bit25 建筑一一对应；建筑格写入碰撞位图（不可走，可隔格点）。
- **建筑点击（bit13/8192）**：4 个 `bz=0`（无精灵，`ba.d()` 不改
  状态 → `co.c()` 返回真实 ba）的 ba，`bk=slot+1`，`bj=0`，
  `b=-1`（不自动触发）。`co.e(bk)` 用 `bk-1 == ap.i` 反查建筑。
- **静态段只发首包**：场景 2048 / 贴图 524288 / ba 8192 只在进图
  第一个 r13 下发；重复下发会让客户端反复重建地图。
- **农场建筑贴图**：bit25 每栋第 2 字节（ap.c/level）写 0，客户端
  `ar.a(ap.b, 0, null)` 才会去 JAR 找 `/building/<id>.spr`
  （写 1 会打包成 `/building/75237.spr`）。JAR 侧由
  `tools/inject-art.mjs` 注入 `.spr/.fr/.png` 三件套；`.spr` 必须带
  动作段与状态段（`r.a()` 依赖 `ar.e` 计算绘制边界）。
- **r105**：
  - type=1 生产总览：`[105][i16 1][u8 n] + n×[u8 a,c,g + i32 剩余秒]
    + UTF label + u8 b + i32 总秒`；
  - type=2 建设管理：`[105][i16 2][u8 n] + n×cs(a,c,b,p,s,...)`；
  - type=3 建筑详情：`[105][i16 3]` + ai.p case 3 布局
    （c,b,a,g,h,i/UTF k,j/UTF l,o,秒,f,d,bi.e,bi.h）。
  - type3 的请求 `tid` = 农场主人（`ai.aW`），`pos` = 建筑 slot。
- **命令**：`xfarmcreate <1..5>`、`xfarmdelete`、
  `xfarmproduce <slot> <workers> <item1> <item2>`、
  `xfarmharvest <slot>`、`xfarmupgrade|guarder|steal`（暂回 unsupported）。

## 十七·家园（12-15）

- 客户端 `Home → Into the home` 固定 `ce type4 e=10 f=10 m=121`
  （bi.java:13667 `ce.b(10,10,pid,121)`）。服务端按普通地图处理：
  pendingMaps=121 → r13 头 n3=121 → 客户端 `ai.aJ=121`。
- 121 号图是室内图：12×12、边界 walk=false、落点 (10,10)；
  (10,9) 放传送门回 1 号图（移动后 `world.portalAt` 写入 pendingMaps）。
- PG 权威模式启动时 `applyDbMaps(...,{mergeContentOnly:true})`：
  只合并 PG 缺失的 content-only 地图（121），不覆盖库里已有的图。

## 十七·家园/温泉（r=51/52）

- `r=51&type=1|2&pid`：仓库/温泉信息，响应是 `bt` 布局
  （`ai.m @ ai.java:2976`）：`[51][i16 0][i16 k][u8 a][u8 b]`
  `[i32 c][i32 d][UTF j][i32 e][i32 f][i32 g][i32 h][i32 i]`。
  `b` 是「当前等级+1」（`bt.a()` 显示 `b-1`），`i>0` 表示升级中。
- `r=52&pid`：温泉可领物品，`[52][i16 0][i32 n] + n×[i32 id][UTF 名称]`。
- 命令：`xhome_upgrade1`（仓库）、`xhome_upgrade2`（温泉）、
  `xhome_get_item <id>`（每日一次，进背包）。
- 注意：`r=51/52` 在客户端**只**用于家园/温泉；此前的
  「竞技场详情/排行」标注是误标。

## 十八、r=33 结算声明的校验（12-13 反作弊）

### 18.1 客户端上报的字段（ai.a(cr,int) @ ai.java:2037-2097）

```
r=33 &pid= &mgid=<组id> &bs=<1 我方全灭 | 2 敌方全灭> &p=<TEA 日志>
     &hp=<cr.j> &mp=<cr.k> &ehp=<ai.g.U> &emp=<ai.g.V> &seed=<cr.a>
```
- `p` = `ce.b(Vector)`（整场动作序列，每条 4 字节 `[type][e][f][g]`）
  → `an` 混淆（TEA，key = `"0"+seed+bZ`）→ hex。服务端 `tea.unsealBytes` 可解。
- `ehp` 是客户端自报的结束血量；`seed` 必须等于 permit 里记录的种子。

### 18.2 动作类命令（cr.java:500-535 的 kind 映射）

| type | kind | 含义 |
|---|---|---|
| 51 | 1 | 普通攻击（20 帧） |
| 53 | 2 | 动作 |
| 54 | 5 / 6 | 动作 |
| 56 | 4 | 动作（4 帧） |
| 55 | 3 | 技能（`i`=技能 id、`j/k` 参数） |
| 58 | 7 | 动作（`i/j`） |

**胜利的日志里必然出现其中之一**。

### 18.3 校验规则（`clientReplay.verifyBattleClaim`）

默认开启、只拒「可证明不可能」，因此不会误伤正常玩家：

| 规则 | 说明 |
|---|---|
| `hp_negative` / `hp_out_of_range` | `ehp` < 0 或 > 32767（16 位属性上界） |
| `victory_without_action` | 报胜、日志可解且非空、但**没有任何动作类命令** |
| `victory_without_log` | **仅 `EMPIRE_VERIFY_BATTLE=1`**：报胜却完全不带日志（自动战斗路径未验证，默认不判） |

拒绝时回 `-113 结算声明无效(...)`，且**在发奖/掉落之前**返回——不会产生任何副作用。
permit 层面的图/组/种子不符仍是 `-112`（§10.2，默认就是 strict）。

### 18.4 公式一致性（为什么可以继续收紧）

把客户端引擎（`cr.java`）与 `FORMULAS.md`（助手 APK 的 GameBattle）逐条对比：

| 公式 | 客户端 | 助手/FORMULAS | 一致 |
|---|---|---|---|
| 近战抵抗 | `((c41+c52−c62)*150/100)/(c10+12)`，夹 0..75（case 66） | 同 | ✅ |
| 远程抵抗 | 同上用 `c53`（case 67） | 同 | ✅ |
| 命中率 | `max(30, c56+技能−c55)`（case 70） | 同 | ✅ |
| 元素命中 | `max(10, c72+技能−c58)`（case 72） | 同 | ✅ |
| 近战伤害 | `(100−抵抗)*AP*rand(95..105)/10000`，死亡半伤、下限 1（case 63） | 同 | ✅ |
| 魔法伤害 | `(c51+技能+rnd)*元素命中*rand(95..105)/10000`，下限 1（case 65） | 同 | ✅ |

★ 唯一的口径差：抵抗公式里减的「破甲」在客户端是 **`c(62)`**（cr.java:1297/1312，
由装备武器 power 39/40 推导，bv.java `case 62`），而 helper 侧写的是 `124`（另一套 id 空间）。
`powers.ID` 现补 `ARMOR_PEN_CLIENT = 62`，`clientReplay.resistOf()` 用 62 并保留 124 兜底；
我们的 `fighterOf` 目前不填 62（等于 0 破甲），所以预测伤害**偏保守**——重放仍只记录、不硬判。

所以**公式本体不需要重写**，`clientReplay` 已按 cr.java 的掷骰顺序复刻。
继续收紧（用重放结果硬判）的前提是「属性输入」（等级/装备→c41/c52/c10…）与客户端完全一致——
这一项仍未验证，所以重放目前只记录，不作为拒绝依据。


### 18.5 真实样本验证与客户端属性口径（12-13）

**真实样本**：`/tmp/empire-capture/requests.jsonl`（12-10 真机抓包）里共 53 条 r=33，
其中 49 条带 `p`；用 `bZ="0"` 解出 **48 条**，用 `verifyBattleClaim` 全量跑一遍 →
**48/48 通过，零误判**。样本已内嵌成回归夹具 `test/real-battle-samples.test.js`
（反作弊规则只要误伤一条真实日志就是事故，这组断言是上线硬门槛）。

另外 53 条样本里 **`ehp > hp` 一次都没出现**——但治疗技能理论上可以突破，
所以只作为观察记录，**不当作硬规则**。

**客户端属性口径**（`clientReplay.clientFighter`，仅重放用）：

| 属性 | 客户端公式（bv.java） |
|---|---|
| `c(52)` 近战防御 | `(2*c(5) + c(9)) * 5 + k(58)` → `×(k(28)+100)/100` → `+ 字段 p` |
| `c(53)` 远程防御 | `(2*c(9) + c(7)) * 5 + k(59)` → `×(k(29)+100)/100` → `+ 字段 q` |
| `c(41)` 护甲 | `bN.b(41) + c(40)`（`am.b(41)` = 装备槽 0..19 的 attr41 之和） |
| `c(10)` 等级 | 直取 `bw` |
| 非出战（`!D()`） | 直接用缓存字段 `p` / `q`，不重算 |

其中 `c(5)=体质`、`c(7)=意志`、`c(9)=敏捷`；`k(id)` 是装备 power 合计。

★ 这套口径**只给重放/校验用**，服务端 PvP 平衡仍走 `stats.fighterOf`——
一次「对齐」如果同时改掉 PvP 伤害曲线，需要真机样本回归，目前没有。

**为什么重放还没升级为硬判**：重放要做等价判定，除了公式与属性，还依赖
① 装备词条 power→attr 的完整聚合（`am.b/am.c` 的槽位与百分比语义）、
② 技能数值表（原作在服务端，客户端只有界面文案）、
③ 一份**带属性快照**的真实样本（抓包里只有 `p`/`hp`/`ehp`，没有当时的攻防数值，
    无法反推预测 HP 是否全等）。这三项齐了才把 `EMPIRE_VERIFY_BATTLE` 从「记录」
换成「拒绝」，否则会造成误伤。


### 18.6 响应抓包（为等价证明补数据源）

`server/src/capture.js` 以前只落 `requests.jsonl`。重放要做「预测 HP == `ehp`」的等价证明，
**光有请求不够**：r=33 的 `p/hp/ehp` 里没有当时攻防数值，必须把同一场战斗前后的
`r13 bit1`（玩家实体）/ `r87`（属性表）响应一起留下来，才能反推客户端用的属性输入。

现在 `makeCapture()` 额外提供 `capture.response(url, status, buf)`，与请求同一个开关
（`EMPIRE_CAPTURE_DIR` 存在即开），写入 **`responses.jsonl`**：

```json
{"seq":1,"ts":"...","url":"/m/h?r=65&pid=1","status":200,"bodyHex":"41ff8f00...","bodyLength":1234}
```

⚠ 响应里含会话 key（r=60）等敏感字段，捕获目录只应放在本机开发环境。

**拿到样本后就能做等价验证**：挑一场带 `p` 的 r=33，找它前后同 pid 的 `r13&b=2`（玩家实体）
与 `r87`（属性），用 `clientFighter()` 还原输入 → 跑 `replayBattle` → 对比 `ehp`。
全等再谈把 `EMPIRE_VERIFY_BATTLE` 从「记录」升级为「拒绝」。


## 十九、Top 菜单：r=56 分类表 + r=55 排行榜（12-13 语义修正）

### 19.1 触发链（bi.java）

"Top" 菜单项是 `av.d(780)`（字符串 780 = `"Top"`）：

```
点击 Top（bi.java:13220）
  → 本地有 ai.br/ai.bs 就直接用，否则发 r=56（ai.z() @ ai.java:2135）
  → 响应做成窗口 29 的分类菜单（bi.b(String[],int[]) @ bi.java:19677）
  → 点分类（bi.D(s,int) @ bi.java:12590）→ r=55&type=<code>&page=0&psize=20
  → 列表点某行（bi.f(ae,int) @ bi.java:14620）→ 窗口 31 再换分类（ai.g(name) → code）
```

### 19.2 两个载荷（客户端解析器）

**r=56 分类表** —— `ai.e(byte[]) @ ai.java:4129`：

```
[u8 56][i16 count][(u8 code, UTF name) × count]
```
- 填入 `ai.bs`（code[]）/ `ai.br`（name[]）——这是它们**唯一**的数据源。
- `ai.b(byte)` 用 code 查分类名，r=55 列表的标题就是它（后接 ` (起-止)`）。
- `ai.g(String)` 做 name→code 反查（窗口 31 换分类用）。
- code 是 **u8**；落成 i8 时必须 >0，否则 `ai.g` 返回 ≤0 被当作无效。

**r=55 排行榜一页** —— `ai.C(byte[],Vector) @ ai.java:5561`：

```
[u8 55][i16 status][i16 count][(i32 id, UTF name, i32 value) × count]
```
- 渲染（`bi.b(byte,Vector) @ bi.java:9798`）：两列 `name | value`，
  标题 = `ai.b(type) + " (" + (page*20+1) + "-" + (page*20+count) + ")"`。
- 分页固定 20/页；`sort`/`f` 客户端恒发 0。

### 19.3 更正：以前这两个命令都接错了

| 命令 | 以前的实现 | 实际语义 | 后果 |
|---|---|---|---|
| r=56 | 256 条 UI 文案（`game-strings.json`） | Top 分类表 (code,name) | 点 Top 弹出 256 条乱分类 |
| r=55 | 玩家**已学技能**（id/name/level） | 排行榜一行 (角色/分数) | 点分类看到自己的技能 |

★ UI 文案不来自 r=56：它们在 JAR 资源 `/t4`、`/t5` 里
（`bi.java:6177` → `bs.a/bs.b`，`av.d(n)` 查这两个数组）。
★ 技能列表/详情走 **r=91**（`ai.d(int,byte)` @ ai.java:1696，op=0/1/2/3），
不是 r=55。另：客户端**从不发送 r=79**（全量字节码无 `"r=79"` 字面量），
服务端的 `r79` 注册只是一条永远走不到的路由。

### 19.4 服务端实现

- `server/src/rankings.js`：`CATEGORIES` + `rowsOf(code, players, {page,size})`。
  客户端不内置分类，code 表完全由服务端定义，所以四个分类（等级/战力/金币/竞技场）
  是**内容选择**，不是字节码事实；口径写在模块注释里。
- `handlers.handleStringTable()` → `stringTableResponse(rankings.categoryEntries(), 56)`
  （与 `ai.e` 的字段序完全同构）。
- `handlers.handleRankList()` → `rankRowsResponse(...)`，固定 20/页，未知 code 回退等级榜。
- 测试：`test/rankings.test.js`（7 项，逐字节对拍 `consumed === total`）。


## 二十、游戏内寄售/拍卖闭环：r=93 搜索 → r=92 确认（12-13 语义修正）

### 20.1 触发链（bi.java）

```
寄存菜单 av.d(816)="Consignment items" → cg(14) 对话框（选物品+数量+三币种价格）
  → 确认（bi.java:2771）→ r=92&sl=<19B hex>&type=1      （上架）
"My consignment items" av.d(820) → r=93&type=1            （我的挂单）
搜索框确定（bi.java:2823）        → r=93&type=2&name=..   （按名搜索）
结果框翻页（bi.java:15778）       → r=93&type=2/3&page=..
点结果行 → cg(46) 购买对话框 → 确认（bi.java:2870）→ r=92&type=2（购买）
撤单：bi.java:1198 → r=94&op=4&mid=<au.a>
```

### 20.2 r=92 的 `sl` 是 19 字节命令的 hex

`ai.a(byte,short,int,int,int,int) @ ai.java:1264`（`av.d(byte[]) @ av.java:819` 转大写 hex）：

```
[0]      byte  物品 i（客户端内部字段；byte 截断，服务端不用）
[1..2]   u16   数量        （bu.aa）
[3..6]   i32   金          （bu.ab）
[7..10]  i32   银          （bu.ac）
[11..14] i32   铜          （bu.ad）
[15..18] i32   物品定义 id （bu.l = 行首 u16，av.c(short)）
```

价格由 `bu.a(g,s,c,count) @ bu.java:611` 写入（ab/ac/ad=三币种、aa=数量），
确认前客户端用 `av.b(g,s,c)` 归一化并校验 `ai.g.J/K/L`（金/银/铜，attr 15/16/17）。
服务端按 `1 金 = 100 银 = 10000 铜`（`economy.EXCHANGE_RATES`）折成金币价。

### 20.3 r=92 响应（ai.k @ ai.java:6333）

```
[u8 92][i16 status][UTF msg][u8 result][i16 n][12B × n]
```
- **UTF msg 在 status 判断之前读取**：即使 `status<0` 也必须有 UTF（客户端据此弹框并关窗）。
- `result`：客户端在 `<0 或 ==2` 时关窗；成功给 0。
- `n` 是附带命令（类型 14 的背包变更等），可给 0。

### 20.4 r=93 搜索（ai.a(Vector,byte[]) @ ai.java:6377）

```
[u8 93][i16 status][u8 标记][u8 n]
  n × ( bu, i32 ae, UTF, u8 aa, i32 ab, i32 ac, i32 ad )
```
- **status 必须为 1**：客户端只有 `status==1` 才打开结果框（bi.java:8188）；
  空结果由客户端自己提示（av.d(1238)）。
- `ae` 只展示、不回传（r=92 的 19 字节里没有挂单 id），服务端给稳定序号即可；
  真正成交按 **(物品, 数量, 总价)** 精确匹配挂单——客户端也没有更多信息可用。
- `type`：1=我的寄售、2=按名搜索、3=翻页/过滤（客户端 psize 恒 30）。

### 20.5 更正：r=92 以前被当成「技能学习」

| 命令 | 以前的实现 | 实际语义 |
|---|---|---|
| r=92 | 解析 `sl` 当技能 id 列表，type=1 学会 / type=2 升级 | **寄售上架 / 购买确认** |
| r=93 | 回商店商品列表（itemDetails） | **寄售/拍卖搜索**（我的挂单/按名搜索） |

★ 技能学习根本不走 r=92：它是 `ce.b(f,g,pid,e)` 排进心跳命令块（bi.java:16714）。
这条错误的另一个副作用是**给了外部一个无鉴权的写技能通道**（`sl=1,2,3` + type=0），
现在已删除；`middleware.GUARDS` 也补上了 55/91/92/93/94 ——
改名时曾有 3 个键算成 `undefined` 合并，等于静默丢鉴权，测试已锁死。


### 20.6 再校正：type=2 是「求购」，买挂单走 r=94

菜单与对话框把三条路径分得很清楚（`bi.java:13840-13890`）：

| 菜单项 | 动作 | 请求 |
|---|---|---|
| `av.d(816)` Consignment items | 上架寄售 | `r=92&type=1`（`cg(14)` 确认） |
| `av.d(818)` Acquisition Agent | **发布求购** | `r=92&type=2`（`cg(47)` 确认） |
| `av.d(820)` My consignment items | 我的寄售 | `r=93&type=1` |
| `av.d(821)` My purchase order | 我的求购 | `r=95&type=1` |
| `av.d(822)` Newly acquired information | 最新成交 | `r=95&type=3` |

- 买「已有挂单」不是 r=92，而是 **r=94 op=1/3**：
  · `op=1`：`Z(s,int)` @bi.java:15854（窗口 203 的确认）→ **买 r=93 搜索到的挂单**（`bu.ae` 只在 r=93 行赋值，ai.java:6393）；
  · `op=3`：`ao(88)` 详情对话框确认（bi.java:2806）→ **买拍卖挂单**，`mid=au.a`、`&pos=序号`。
- `r=94 op=2` 的客户端唯一来源是 `av.d(839)="Consignment withdrawn"`（bi.java:15735/15743）
  → **撤回自己的寄售**，不是「卖给商店」（旧实现接错了）。
- `r=94 op=4` 来自 `av.d(827)="Revoke the acquisition of"`（bi.java:1198）
  → 撤销求购/收购（本实现与 op=2 共用 cancel 路径）。
- **挂单 id 必须是 i32 数字**：客户端 `au.a` 是 i32，`r=94` 会把它当 `mid` 回传。
  旧的 `auc_<base36>_<n>` 字符串无法还原，购买/撤单只能靠列表序号猜；
  现在 `auction.nextId()` 用 `liveops.state.auctionSeq` 生成数字串（旧数据回退到序号）。

`r=95` 的 kind（`ai.G @ ai.java:6458`，回包原样回传）：

| kind | 窗口/标题 | 行里读的列 |
|---|---|---|
| 1 我的求购 | `ao(87)` / `av.d(821)` | 只有 `UTF c`（物品名） |
| 2 供货列表 | `ao(88)` / `av.d(831)` | 只有 `UTF b`（供货方/卖家名） |
| 3 需求单 | `ao(89)` / `av.d(832)`「Demand order」 | `UTF c` + `UTF b` |
| 其它/0 | 兜底 | `UTF c` + `UTF b` |

**行字段（`ao.f()` @ao.java:136-183 的三列定义）**：

| 字段 | 含义 | 依据 |
|---|---|---|
| `a` (i32) | 挂单/求购 id（`au.a`，r=94 的 `mid`） | 列点击 → `ai.d(op, au.a, …)` |
| `h` (i16) | **剩余数量** | 列标签 `av.d(256)+av.d(388)` |
| `d` (i16) | **需求数量** | 详情面板标签 `av.d(471)+av.d(388)` |
| `e/f/g` (i32) | **单价**（金/银/铜，`av.a(e,f,g)`） | 列标签 `av.d(834)`「单价」 |
| `c` / `b` | 物品名 / 供货方名 | kind 87/89 用 c，88 用 b（`ao.java:165-171`） |

★ kind=3 的菜单文案（t4 822）英文是 "Newly acquired information"，但窗口标题
`av.d(832)` =「Demand order」，列定义也用 `au.c`（物品名）——它是**别人的求购单列表**，
不是成交记录。服务端实现按后者（窗口/列定义优先于菜单文案）。

**尚未实现**：求购单的自动撮合（新挂单与求购价交叉成交）。目前求购只托管金币并登记，
`matchable=false`，由 r=95 kind=1 展示；这一点明确标注，避免误以为「挂了求购就能成交」。


### 20.7 r=93 type=3：四字节过滤器

搜索框旁的「筛选」菜单（`bi.a(s) @ bi.java:1265-1310`）维护 `av.aO`（byte[4]），
确定后 `bi.q()` 发：

```
r=93&type=3&value=<av.e(av.aO)>&page=&psize=30
```

`av.e(byte[]) @ av.java:1144` 把 4 字节大端拼成 i32，四个字节依次是
`av.x`（部位，38 项）/ `av.u`（品质：全部/普通/精制/稀有/史诗）/
`av.v`（等级段：全部/&lt;10/10-20/…/60+）/ `av.w`（货币：全部/黄金/银币/铜币）的下标。

服务端（`handlers.matchesAuctionFilter`）：

| 字节 | 处理 |
|---|---|
| 0 部位 | **暂不实现**（38 个槽位名→slot id 的映射未验证），只记录 |
| 1 品质 | 下标 1..4 → 普通/精制/稀有/史诗，比对 `def.qualityName ?? def.quality` |
| 2 等级段 | `&lt;10,10-19,20-29,30-39,40-49,50-59,60+`，比对 `def.level` |
| 3 货币 | 我们只有金币价：0/黄金 通过，银币/铜币 必然为空 |

★ 空结果必须回 `count=0`（`status=1`）：客户端自己提示「没有寄售请求」。
不要退回静态样例数据，否则搜索/过滤结果会失真（这条已从实现里删掉）。


### 14.7 心跳命令队列的真实 type 分布与 type 4 绝对坐标

用 12-10 的真机抓包（`/tmp/empire-capture/requests.jsonl`）统计所有带 `d` 的请求：

```
by r   : r=12 → 2297 条命令，r=13 → 28，r=15 → 18
by type: 1(移动)·1389  2(转向)·391  4(绝对坐标)·3  12·2  50(进场握手)·558
```

**type 5 不存在**：`ce.i()`（序列化 @ce.java:2474）与 `ce.b(byte[])`（反序列化 @ce.java:2184）
的 switch 都没有 case 5。以前看到的「type 5」其实是
`ce.b(byte e, byte f, byte g, int l, int m)`（@ce.java:570，`o=14`）的**第一个参数 e=5**，
即「使用复活道具」（`av.d(113)`、bi.java:6520/13302）。所以解码器不能给 type 5 编布局。

**type 4 = 绝对格坐标同步**：
```
ce.b(byte e, byte f, int pid, int m)        @ ce.java:570     → o=4
序列化 [0]=4 [1..4]=l [5..8]=m [9]=e [10]=f [11]=g           @ ce.java:2762 同构
客户端执行 ce.java:1137-1147 → bx.b(e,f) @ bx.java:583：bp=e, bq=f, br=bs=*24
```
真机样本：`0400000013 00002329 03 04 00` → l=19、m=9001、e=3、f=4。
服务端处理：把权威位置设为 `(e*24, f*24)` 像素（不判碰撞——这是客户端已完成的落点），
且只在队列 pid 与请求 pid 一致时应用。以前 `moveCommandsOf` 只认 type 1/2，
这条命令被整包丢弃 → 服务端位置落后，下一帧 r=13 会把角色拉回旧格。

**type 12 布局补齐**（真机样本 `0c00450945200000`）：
```
[0]=12 [1..4]=l [5..8]=m [9]=e [10..11]=i       @ ce.java:2391
样本 → l=19, m=4524357, e=32, i=0
```
此前 `LAYOUTS` 没有 12，字段全丢（`mapped=false`）。

服务端实现：`commands.LAYOUTS[12]`、`handlers.isMoveCommand` 接受 type 4、
`applyMovesFor` 在移动批次里应用绝对坐标（心跳与 r=15 共用）。


### 14.8 type 15 的子码（ce.java:1251-1478）

`ce type15` 是「客户端本地已经做完交易，再上报服务端补账」的通用镜像通道：

| e | 客户端本地行为（证据） | 服务端镜像 |
|---|---|---|
| 1 | 按 `ai.c(id)` 物品的 `V/W/X/Y` 成本扣三币+109，加物品（1250-1279） | `shop.buy`，但**仅当当前地图商店确实卖这个 id** |
| 2 | `j` 是**背包槽位**，卖出 `f` 个，按 `B×数量` 加钱（1280-1294） | `shop.sell`（先按槽位取 defId） |
| 3 | 按技能 `bz` 的 `V/W/X/Y` 成本学/升级（1296-1360） | `skills.learnSkill` |
| 4 | **技能点加点/升级**：`bv.e(j)` 取已学技能 → `bz.c(实体)` 按等级三角算花费（1366-1404），调 attr 78（技能点）+ 三币 | `skills.upgradeSkill`（静默） |
| 5 | 使用复活道具：客户端 `am.a((byte)92)` 找 `bu.D/F==92` 的物品（am.java:71-79），本地**什么都不做**（`case 5: GOTO lbl652`，1413-1421） | 服务端复活：`attr.revive(pct)` + 消耗 1 个 |
| 6 | 按商店定义 `ai.d(id)` 的 `as/at/au` 三段价买（1422-1477） | `shop.buy`（与 §17.3 同源） |

★ 全部包在 `push.inSilence` 里：客户端已本地改过，服务端只落账本，
否则会双扣/双加（§17.1）。


### 14.9 type14 e=5：复活道具由服务端生效

- 客户端唯一构造：「使用复活道具」`av.d(113)` → `am.a((byte)92)` 在背包里找
  `bu.D == 92 || bu.F == 92` 的物品（**attr 92 = 复活百分比**，powers.js:93），
  再发 `ce.b(5, 0, 槽位, pid, bu.l)`——`5` 是 e 字段，命令类型固定 14（ce.java:570）。
- 客户端执行分支 `case 5` 直接 `GOTO lbl652`，即**本地不产生任何效果**；
  所以这条必须由服务端补：`attr.revive(player, pct)`（hp<=0 时
  `hp = min(pct×maxHp/100, maxHp)` 且 `status=0`，attr.js:41-52 / m.java:1536-1549），
  成功后扣 1 个道具。
- 活着时使用返回 `not_dead` 且不消耗；没有 attr 92 的物品返回 null（不猜效果）。


### 20.8 再校正：op=1 也是「买挂单」，商店购买根本不走 r=94

- `op=1` 的 `mid` 是 `bu.ae`；`bu.ae` 只在 r=93 搜索行里被赋值（`ai.java:6393`），
  商店 r=80 的行没有 `ae`（`ai.b(DataInputStream) @2667` 不读它）。
  所以 `op=1` = **按挂单 id 购买**（与 op=3 同一类动作），不是 `shop.buy`。
- 真正的商店购买走 `ce type15 e=1/e=6`：客户端先按 `V/W/X` 或 `as/at/au`
  本地扣三币 + 加物品（`ce.java:1250-1477`），再上报服务端补账（§14.8）。
- 服务端 `handleCommandResult` 的 op=1 现与 op=3 共用挂单解析（id → `au.a` → `pos` 序号），
  `op=2` 撤单、`op=4` 撤销收购不变。


### 20.9 r=94 op=4 = 撤销求购单（退还托管）

- 触发：`av.d(827)="Revoke the acquisition of"`（`bi.java:1198`，对象是 r=95 的 `au` 行）。
- r=95 `kind=1` 的行就是「我的求购」：行首 `a` = 求购单 id。
  所以 op=4 先用 `mid` 找 `auction.listOrders({buyerPid})`：
  · 命中 → `auction.cancelOrder`，把 `escrow` 金币退回买家，`action=4`；
  · 未命中才回落到「撤挂单」（旧行为，兼容 `au.a` 是挂单 id 的界面）。


### 20.10 r=95 行字段最终口径：h=剩余数量、d=需求、e/f/g=单价

之前把 `h` 当总价、`e` 当物品 id、`g` 当 pid，全部来自“按猜测复用”；
按 `ao.f() @ao.java:136-183` 的列定义纠正为：

- `h` = 剩余数量（列标签 `av.d(256)+av.d(388)`）；
- `d` = 需求数量（详情面板标签 `av.d(471)+av.d(388)`）；
- `e/f/g` = 单价三币种（列标签 `av.d(834)`，金额由 `av.a(e,f,g)` 格式化）；
- `a` = 挂单/求购 id；`c` = 物品名；`b` = 供货方名。

服务端存的是**总价**（挂单/求购的 `price`），显示时按 `ceil(total/count)` 折成单价。
kind=3 也从「最新成交」纠正为「别人的求购单列表」（标题 `av.d(832)` Demand order）。


### 14.10 type15 e=4/e=5 与「进入活动地图」的落点

`ce type15` 剩余两个子码（`ce.java:1366-1418`）：

| e | 客户端行为 | 结论 |
|---|---|---|
| 4 | `bv.e(j)` 取**已学**技能 `bz`；`f==1` 时目标换成坐骑/宠物（`bL`）；`bz.c(实体)` 按 `(o/b)*(b+1)*b/2` 算花费，调 attr 78（技能点）+ 三币 | **技能点加点/升级**；服务端用 `skills.upgradeSkill` 镜像（倍率待真机样本对齐） |
| 5 | `av.d(1010)`「Close shop」：`entity.bn=0` + `bag.bN.a()` 清理 | **关闭商店的本地清理**；服务端无对应状态，返回 null |

★ 注意区分：`case 4/5` 在 `ce.java:859` 的**顶层** switch 里是 type 4/type 5 的执行；
`case 15` 内部再嵌套一层 e 的 switch（1248-1478）。「关闭商店」命令由
`ce.b(5,0,0,0,0,pid)`（o=15，`bi.java:13270`）构造，`5` 是 e 而不是 type。

**「Enter event map」的落点**（cq.java:151 / bi.java:16714）：

```
ce.b(ah.f, ah.g, pid, ah.e)   // 4 参重载 o=4 → e=ah.f, f=ah.g, m=ah.e
```
- `ah.e` = **目标地图 id**（`ah.e > 0` 才会显示「Enter event map」，cq.java:100-106）；
- `ah.f/ah.g` = **进入格坐标**（type4 执行 `bx.b(e,f)`，br=*24）；
- 服务端 `activities.r91Rows` 从内容读 `enterMap/mapId/targetMap` 与
  `enterX/enterY`，没配就发 0（客户端自动隐藏入口）；
- `dispatchCommands` 先用 `isMap`（真实地图 id 集合，**不能用 world.getMap**——
  它对未知 id 回落到 maps[0]，会把活动 id 当地图）判定，命中则
  `pendingMaps = {map, x=e*24, y=f*24}`，下一次 r=13 生效。


### 14.11 r=91 op=2/3：活动选项（投票/报名）

- **op=2**（`ai.n(aid)` 为真、即 id≥10000）返回 `(i,j)` 选项对：
  `i` = 选项 id，`j` = 标签；客户端把它做成窗口 164 的菜单
  （`bi.java:6774` `a(ah)`：第一项是 `av.d(961)` 取消、id=-1）。
- **op=3**：选中后发 `r=91&aid=&op=3&arg=<选项 id>`
  （`bi.java:1335-1345`）；`arg<=0` = 取消项。
- 响应 mode 3 只读 `a(i16) + d(UTF) + k(UTF)`，`k` 用标题
  `av.d(962)="Vote"` 弹框（`bi.java:8163-8172`）。
- 服务端：`activities.detailOf` 的 `entries` 来自内容 `options:[{id,label}]`；
  `activities.submitOption` 记录 `player.activities[id].vote`（`arg<=0` 清空），
  非法选项/未知活动回 `k="操作失败"` 且不写状态。


### 14.12 type15 e=4：技能点加点（服务端镜像）

- 客户端唯一入口：技能窗 `av.d(57)`（t4 译文 "Skills give"）按钮（`bi.java:16657`），
  构造 `ce.b(4, j==39?1:0, 0, -1, <skillId>, pid)`（`o=15`，`bi.java:357` 六参重载）。
- 执行分支（`ce.java:1366-1404`）：
  1. `bv.e(j)` 从**已学技能表**取 `bz`；`f==1` 时换成坐骑/宠物实体（`bL`）；
  2. `bx.i(j)` / `bx.a(j,false)` 校验可用性；
  3. `bz.c(实体)` 返回花费：`n = o / max(1,b); n = n*(b+1)*b/2`（与当前等级 b 的三角关系）
     ——这是**升级成本**，不是施法消耗；
  4. `entity.a((byte)78, cost)`（attr 78 = 技能点）并走 `bv.a(av.o,true)` 扣三币。
- 服务端镜像：`skills.upgradeSkill(player, skillId)`（校验已学/等级/技能点后升一级），
  在 `push.inSilence` 内执行（客户端已本地扣）。
  ★ 我方技能点模型（`def.upgradeCost`）与原版三角公式的具体倍率**待真机 e=4 样本对齐**；
  抓包目录里没有 type15 记录（r=12/15 只有 1/2/4/12/50），所以暂按「扣技能点升一级」实现。


## 二十一、r=30/36 回合包的相位与回显（12-13 修正）

### 21.1 客户端读取顺序（ai.m(byte[]) @ ai.java:4835-4877）

```
u8  head
u8  round      → bi.z.f（回合号，用于技能冷却/30 回合上限）
i32 bid        → bi.z.l
i16 seconds    → av.c(s) 秒；bi.z.g = now + seconds*1000
u8  phase      → bi.z.c = phase；ai.aA = phase；phase==12 时提前 return 0（不更新 UI）
ai.o：i16 n + n×12B（ce 动作脚本）+ n×UTF（文案）
u8  固定丢弃
ai.u：u8 count + count×(u8 频道,i32 pid,UTF 名字,u8 长度,bytes)
```

### 21.2 合法相位来自客户端引擎（cr.a() @ cr.java:160-181，javap 已核对）

```
b(1) && b(2) → 3      一方无可用单位 → 2 / 1
双方都能动：round>=30 → 4，否则 → 5（继续）
```

`b(side)` = 该方所有单位都不可行动（死亡/AI/已结算）。所以相位只可能是 **1..5**；
**12 不是相位**——它是原版用来表示「本次轮询无更新」的哨兵（ai.m 里
`if (phase == 12) return 0`，不更新 `bi.z.c/aA`）。

### 21.3 修正：兜底包不能把回合/计时清零

旧实现 `battleActionResponse()` 发的是 `round=0, bid=0, seconds=0, phase=12`：

- `round=0` → `bi.z.f=0`，回合数被反复清零（技能冷却、30 回合上限全部错位）；
- `seconds=0` → `bi.z.g = now`，`cr.a(int)` 立刻判定超时；
- `phase=12` 只表示「无更新」，客户端不会进入下一回合 UI。

现在：
- 有会话时 `battles.round()` 照常返回真实回合（相位 1..5、`seconds` 30/1）；
- 无会话兜底 **回显请求的 `rnd`/`bid`**，`seconds=30`，相位 `5`（本轮继续）；
- `r=36` 轮询的响应头回 **36**（`bi.b` 的 `case 30/36` 共用同一个 `ai.m` 解析器），
  便于网关/日志区分。

★ 抓包里 r=36 约 2000 次不是死循环：`bi.p()` 里 `ac = now + 5000`，战斗中每 5 秒
轮询一次；一场 60s 战斗 ~12 次，与 r=35（357 次进场）数量级一致。真正的问题是
上面那三个字段被清零。


### 21.4 收口：type15 e=5 与 r=95 kind=3 为什么不需要服务端动作

**type15 e=5（Close shop）**：
- 客户端 `av.d(1010)` 菜单里 `ai.g.bn != 3` 直接 return；满足时构造
  `ce.b(5,0,0,0,0,pid)`（o=15，`bi.java:13270`），本地 `ce.e()` 先执行，再发
  r=18 状态广播（`ai.a(18, ce.a(true), false)`）。
- 执行分支只做 `entity.bn=0` + `bag.bN.a()`（清理临时行，`ce.java:1406-1418`）。
  服务端**没有商店会话状态**（r=97/98 只是回 `shopEnterResponse/LeaveResponse`），
  所以 e=5 在服务端应为 no-op——`activities.dispatchCommands` 对它返回 null 是正确的，
  不需要再补状态机。

**r=95 kind=3（Demand order）**：
- `ao(89)` 的菜单只有 `av.d(42)` 查看 + `av.d(43)` 返回（`ao.java:63-80`），
  **没有成交/出售按钮**；`av.d(829)`「Sell items」只出现在 `j==88`（供货列表）。
- 所以「卖给出价者」在客户端 UI 上不存在入口；服务端按 kind=3 列出 open 求购单
  （§20.10）即为完整闭环，无需额外卖单接口。


## 二十二、r=28 二级（安全）密码（12-13 补实现）

### 22.1 报文

请求 `ai.a(byte type, String pwd) @ ai.java:1600`：

```
r=28&pid=<角色id>&type=<1 设置/修改 | 2 校验>[&pwd=<明文>]
```

响应 `ai.b(byte[]) @ ai.java:3901`：

```
[u8 28][i16 status][UTF msg][u8 code]
```
- `msg` 在 `status` 判断**之前**读取，所以错误包也必须带 UTF；
- `status<0` → 客户端弹错并中止；否则按 `code` 分支。

### 22.2 客户端对 code 的处理（bi.java:6863-6900）

| code | 行为 |
|---|---|
| 1 | 设置成功：`av.bs=true`、`bo |= 8|16`，弹「保存到手机 / 不保存 / 保护锁说明」菜单 |
| 2 | 校验通过：`av.bs=true`（本次会话解锁） |
| 3 / 4 | 纯本地保护开关位（`bo |= 16` / `bo &= ~16`），服务端不参与 |

### 22.3 服务端实现

- `accounts.setSecondaryPwd(uid, pwd)`：长度 ≥6，存 `secondaryHash = sha256(salt:pwd)`，**不存明文**。
- `accounts.verifySecondaryPwd(uid, pwd)`：未设置 / 不匹配都返回错误；
- `handleQuery28`：type=1 → code 1；type=2 通过 → code 2；错误走 `[28][i16 -1][UTF]`；
  未知 type / 无 pid 保持旧 no-op（code 0），避免旧脚本行为变化。

★ 未核实项：原版是否把二级密码与「保存到手机」短信流程联动（`av.d(337)` 提到短信改码）。
本实现只做服务端校验，不发送短信。


## 二十三、r=27 是国家战争窗口，不是战斗掉落（12-13 修正）

### 23.1 报文（ai.r(byte[],StringBuffer) @ ai.java:3961-4015）

```
[u8 27][i16 status][u8 mode][i16 n]
  mode 1: n × (i32 a, UTF b, i16 c, i16 i)
  mode 2/3: n × 3×UTF
```

客户端的三个窗口（bi.java:6934-6985）：

| mode | 标题 | 列（av.d） | 行字段 |
|---|---|---|---|
| 1 | `av.d(407)+av.d(918)`「War state」 | 382 国家名 / 383 国力 / 920 Military strength | `a`(未参与交互) `b`=国家名 `c`=国力 `i`=兵力 |
| 2 | `av.d(916)`「See fighting」 | 382 国家名 / 921 Share / 920 Military strength | 3×UTF |
| 3 | `av.d(917)`「Information base」 | 923 Stronghold / 382 国家名 / 922 Coordinate | 3×UTF |

请求构造 `ai.a(byte type,int wmap,String warDate) @ ai.java:1620`：
`type=1` 带 `wmap`/`warDate`，`type=2/3` 只带 `pid`。

### 23.2 修正：以前把 r=33 的战利品塞进 mode 1

旧实现把「上一场掉的物品」拼成 `{a:时间,b:"物品名 ×N",c:1,i:defId}` 塞进 mode 1 ——
客户端会在「国家名」列显示物品名。这是读错窗口语义的典型假接通。

现在：

- `mode 1` → `social.warRows()`：遍历未结算战争，攻守双方各一行，
  `b`=国家名、`c`=国库（国力）、`i`=战争储备（兵力）；
- `mode 2/3` → 没有战况/据点内容时回空列表（客户端 `size<=0` 不弹窗，bi.java:6962）；
- 掉落只通过 r=33 的 `inventory` 段与背包下发，不再进入 r=27。


## 二十四、r=45 雇佣兵/角色列表的完整 bv 行（12-13 逐字节复核）

### 24.1 报文（ai.e(byte[],Vector) @ ai.java:2262-2340）

```
[u8 head][i16 status][u8 丢弃][u8 count]
count × bv：
  bk(i32) ba(i32) bj(u8) bl(UTF)        ← id / ba / 类型 / 名字
  bv(u8) bu(u8) bt(u8) bw(u8)           ← 种族/职业/性别/等级（逐字节读，不是位域）
  bz(i32) by(i32) U(i32) V(i16) aC(i32) aD(i16)   ← 外观/坐标/HP/MP/上限
  i(i32) j(u8) k..r(i32×11) v,w(i16×2)
  x..B(i32×5) aa(i32) aj ag ah ai(i32×4) al(u8) ak(UTF)
  丢弃(i32)
  bz[]：u8 n + n × bzRecord（技能，ai.q @ ai.java:3541）
  aq[]：u8 n + n × i32
```

`bzRecord`：`a(i16) b(u8) c(u8) d(UTF) e(UTF) o(i16) f..l(u8×7) n(u8)
p(i16) m(u8) q(u8) r(i16) s(u8) t(u8) u(i16) v(u8)`。

### 24.2 服务端

- `protocol.bvEntity` 的字段顺序与上表逐项一致（含 `aa`、`al/ak`、丢弃 i32）。
- 技能数组、aq 数组固定发 0（服务端尚未给雇佣兵挂技能）；客户端 `u8 n=0` 时
  不进入循环，不会 EOF。
- `protocol.bvListResponse(r, rows)` = `[r][i16 0][u8 0][u8 count]` + bv × count，
  与 `ai.e` 的包装一致；`handleMercenary` 把好友列表渲染成这些行。

### 24.3 测试

`test/r45-mercenary.test.js` 复刻 `ai.e` + `ai.q` 的完整读取（含 bz[]/aq[] 尾部），
用构造行验证 30+ 个字段逐一落位，并要求 `consumed === total`。


## 二十五、r=43 宠物/角色详情的完整字段（12-13 逐字节复核）

### 25.1 报文（ai.a(dis,true,false) @ ai.java:3632-3712）

```
[u8 43][i16 status]
i32 id(<=0 → 客户端返回 null)
UTF name, u8 bzLow, u8 bzHigh, u8 aI, u8 bw(等级), UTF aJ
i32 W X, i16 as aK, u8 j, i32 b k l
i16 N O S R Q P
u8 aL aM aN aO aP aQ
i16 aT aU aV aZ aY aX aW
i32 c e g d f h
UTF al am an          ← 读到 ai 的静态字段（顺序仍要消费）
u8 aR aS, i32 U, i16 V, i16 aq[4]
技能：u8 n + n×(u8 w + bzRecord（ai.q @3541）)
```

注意 `bz = (bzHigh<<8)|bzLow`（先读低字节再读高字节）。

### 25.2 服务端

`protocol.bvDetailEntity` 与上表逐字段一致；`petDetailResponse` = `[43][i16 0]` + 该实体。
服务端暂不挂宠物技能，`u8 n=0`（客户端不入循环）。

`test/r43-pet-detail.test.js` 用构造实体验证全部字段落位与 `consumed===total`，
并覆盖 id<=0 的 null 分支与 `handlePetDetail` 真实链路。


## 二十六、战斗会话与结算幂等表的持久化（重连恢复）

### 26.1 为什么需要

`battles`（PvE/PvP 会话）、`claimSettlement` 幂等键原本都是进程内 Map：

- 服务进程重启 → 正在进行的 PvP 回合状态全丢，客户端重连后 `handleBattleAction`
  只能「补开一场」，血量/回合数从头开始；
- 更危险的是结算幂等表丢失 → 同一 `bid` 的 r=33 在重启后可以**再发一次奖励**。

### 26.2 实现

- `BattleStore` 新增可注入持久化后端：`new BattleStore({ persist, state, save })`；
  默认后端是 `liveops.state` + `liveops.save()`，测试可注入独立对象避免串味。
- 快照字段（均为纯 JSON）：
  - `state.battleSessions = { pid: session }`（30 分钟 TTL）；
  - `state.battleSettled = { "pid:bid": at }`（5 分钟 TTL，与 `settleTtlMs` 一致）。
- 写点：`start` / `startPvp` / `round` / `end` / `claimSettlement` / `resetSettlement`。
- 恢复：构造函数里按 `lastActivityAt ?? createdAt` 过滤过期会话；幂等键同样按 TTL 过滤。
- 生产单例 `battles = new BattleStore({ persist: true })`；测试直接 `new BattleStore()`
  默认不持久化（保持隔离）。

★ 后续（12-13 已补）：`battlePermit` 与 `pvpPending` 也做了同样的快照持久化，见 §27。
多实例仍需要 Redis 级别的共享存储（本实现是单实例重启恢复）。


## 二十七、战斗凭证与竞技场配对结果的持久化（单实例重连）

### 27.1 battlePermit（src/battlePermit.js）

- `BattlePermitStore({ persist, state, save })`：`persist=true` 时把
  `pid → permit` 快照到 `state.battlePermits`。
- 写点：`issue`（新签/刷新）、`consume`、`clear`、`verify` 中判过期删除时。
- 恢复：构造时按 `issuedAt + ttlMs` 过滤；过期项顺手从快照里清掉（避免无限累积）。
- `consumed` 标记一并持久化：重启后已消费的 permit 不会复活（重放 r=33 仍被拒）。
- `verify` 对过期但仍存在的条目返回 `expired`（不是 `missing`），保持排障语义。
- 生产单例 `battlePermits = new BattlePermitStore({persist:true})`；测试默认不持久化。

### 27.2 pvpPending（src/pvpPending.js）

- `PvpPendingStore`：`pid → { opponentPid, at, notified }`，快照到
  `state.pvpPending`，TTL 与心跳/开局判定一致（120s）。
- 心跳推过泡泡后立刻 `set()` 落盘，重启不会重复提示；`delete/clear` 同步快照。
- `handleBattleStart` 重启后仍能用配对结果覆盖客户端 `tid`。


## 二十八、会话绑定（pid ↔ 登录 IP/key）持久化

### 28.1 为什么需要

`middleware.requirePidOwner` 在 strict 模式下查 `sessionBindings`。它原本是进程内
Map：进程重启后所有 `pid → {uid,key,ip}` 与 IP 登录记录消失，正在游戏的客户端
下一次 r=12/r=13/r=33 就会被判 `unbound`（只能等客户端重登）。

### 28.2 实现（src/sessionBinding.js）

- `SessionBindingStore({persist,state,save,saveIntervalMs})`：
  `state.sessionBindings = { byPid, byIp }`。
- 强制落盘：`noteLogin` / `bind` / `clear` / 恢复时清理过期项。
- 滑动续期（`check` 命中后刷新 `at/expiresAt`）在**每个带 pid 的请求**上都会触发；
  JSON 文件后端若每次都写盘会放大 IO，因此按 `saveIntervalMs`（默认 30s）节流。
- 恢复时按 `expiresAt` 过滤 byPid 与 byIp 列表（每 IP 仍限制 `maxLoginsPerIp` 条）。
- 生产单例 `new SessionBindingStore({persist:true})`；测试默认可 `new` 不持久化。

★ 安全说明：快照里含 `key`（账号会话 key），与 `accounts` 数据文件同一信任边界；
多实例部署仍需 Redis 级共享存储，本实现只解决单实例重启恢复。


## 二十九、会话 token 持久化（WS/HTTP 重连）

### 29.1 为什么需要

`sessionTokens` 是进程内 Map：重启后所有 Bearer token 失效，已建连/待重连的
Web 客户端必须重新登录，WS 网关也没法用 token 短路鉴权。

### 29.2 实现（src/sessionTokens.js）

- `SessionTokenStore({persist,state,save,saveIntervalMs})`：
  `state.sessionTokens = { token: record }`；`byUid` 索引在恢复时由 record 重建。
- 强制落盘：`issue` / `bindPid` / `revoke` / `revokeUid` / 过期删除 / 恢复清理。
- `verify()` 的滑动续期（`lastSeenAt/expiresAt`）按 `saveIntervalMs`（默认 30s）节流。
- 恢复时按 `expiresAt` 过滤。
- 生产单例 `new SessionTokenStore({persist:true})`；`new` 默认不持久化。

★ 安全说明：快照含明文 token（鉴权所需），与 accounts 数据文件同一信任边界；
撤销仍然即时生效（revoke/revokeUid 强制落盘）。多实例需 Redis + 撤销广播。


## 三十、持久化子模块的 PG 启动加载顺序（12-13 真机重启自检）

### 30.1 问题（真机自检抓到）

`battlePermits` / `pvpPending` / `sessionBindings` / `sessionTokens` / `battles`
都在 import 时 `state = liveops.state` 并立即 restore。JSON 模式没问题（liveops
构造时就 load 了文件）；**PG 模式**要到 `main()` 里 `liveops.attachRepo(repo)` 才有数据，
而旧实现是 `this.state = { ...emptyState(), ...data }` **直接换对象**：

- 子模块仍指向旧对象 → 没重新 restore，重启后 permit/绑定全丢；
- 子模块的写也进旧对象 → `liveops.save()` 序列化的是新对象，快照静默丢失；
- 现象：重启后 r=33 被判 `-113`（会话未绑定）。

### 30.2 修复

- `LiveOpsStore.#replaceState(next)`：**原地**清空并赋值，保持 `state` 对象引用稳定；
  `attachRepo` 与 `reset()` 都走它。
- 新增 `liveops.onStateLoaded(fn)`；`#replaceState` 后依次通知。
- 5 个持久化 store 增加 `reload()`（清 map → 重新 restore），生产单例注册
  `liveops.onStateLoaded(() => store.reload())`。
- 回归测试 `test/liveops-state-hydration.test.js`：伪造 repo 返回 5 类快照，
  断言引用不变、5 个 store 全部重新 hydrate、`reset()` 后再次清空。

### 30.3 真机式重启自检 `tools/verify-reconnect.mjs`

真正 spawn → SIGTERM → 同数据目录重启，验证：

1. 重启后不登录/不进场，r=33 凭持久化 permit 仍结算并发奖；
2. 重启后 r=13 不再被 `unbound` 拒绝；
3. 同一 permit 二次结算回空包（`status=1`、`exp/gold=0`），不重复发奖。

`EMPIRE_RECONNECT_JSON=1` 强制走 JSON 后端（指向不可达 PG），PG 与 JSON 两种
后端都验过。`cd server && npm run verify:reconnect`。


## 三十一、求购单（Acquisition Agent）自动撮合

### 31.1 协议侧事实

- 发布求购仍是 `r=92&type=2&sl=<19B hex>`：`sl` 的三币种字段是**总价**
  （`bi.java:2870` → `ai.a(byte,short,int,int,int,int) @ ai.java:1264`）。
- 求购列表走 r=95 kind=1；行 `a` 是求购单 id，撤销走 r=94 op=4。
- 原版客户端没有「部分成交」的 UI；服务端也不应擅自拆单。

### 31.2 服务端撮合规则（auction.placeOrder / sell）

```
matchOrderWithListing(buyer, seller, listing, order):
  条件：fixed 挂单、status=open、defId/count 相同、escrow >= listing.price、
        不是卖家自己的求购单
  成交：settleProceeds(seller, listing.price)（5% 税）
        addItem(buyer, defId, count)
        refund = escrow - price → grantGold(buyer, refund)
        listing.status=sold / order.status=filled
        双方 persist（买家可能离线）
```

- 上架时：`sell(...)` 查最早的匹配求购单；
- 发布求购时：`placeOrder(...)` 查最早的匹配 fixed 挂单；
- 两个方向都只在**同物品、同数量**时成立，避免没有客户端依据的拆单。

### 31.3 测试

`test/auction-order-match.test.js`（4 项）：先求购→上架成交并退差价、
先挂单→求购成交、价格/数量不匹配不成交、不能撮合自己的挂单；并断言
买卖双方都被 persister 标记落库。


## 三十二、结婚 / 婚礼 / 祝福（r=50 + xwedding_*）

### 32.1 客户端证据

- **配偶推送**：`xalter_coupleid <pid>` / `xalter_couplename <name>`
  = `av.d(49)` / `av.d(50)`（game-strings.json），客户端写入 `bv.aG/aH`
  （bi.java:19520-19560）。没有这两条推送，婚礼誓言界面拿不到配偶。
- **r=50 四模式**（bi.java:7908-7960）：
  | type | 解析器 | 布局 | 窗口 |
  |---|---|---|---|
  | 0 | ai.h @2407 | `[50][i16 n][u8]` + n×(i32 a, UTF b, UTF c, i16 d) | `bk`：新人对 + 祝福数 |
  | 1 | ai.f @2354 | `[50][i16 0][u8][i16 已收祝福][i16 距开始秒]` | 弹窗文案 |
  | 2 | ai.g @2376 | `[50][i16 n][u8][i32]` + n×(i32 b, i32, UTF e, i32, UTF f, u8 d, u8 c, UTF a) | `aa` mode 0 婚礼列表 |
  | 3 | ai.g | 同上 | `aa` mode 1 申请列表 |
- **婚礼按钮**（bi.java:5740-5775 / 9150-9280）：
  `xwedding_invite <pid>` / `xwedding_ready` / `xwedding_start` /
  `xwedding_vows` / `xwedding_candy` / `xwedding_restart` /
  `xwedding_apply <style> <slot>`；祝福 `xhome_bless <cn.a>`（bi.java:9273）。
- `aa.a(bq)` 文案写明主持婚礼扣 **399 金**（aa.java:60-62）；列表中
  `bq.d` 是时段 slot，`bq.c==0` 显示 Idle，否则显示 `e & f`（新人名）。
- 服务端 → 客户端：`xalter_wedding_state <n>`（0 开始、1 宣誓）与
  `xalter_wedding_ready <n>`（准备人数），客户端在 bi.java:19360-19430 处理。

### 32.2 服务端实现（src/wedding.js）

- `marriages[pid] = { spousePid, spouseName, style, at }`（双向）。
  婚姻由管理员/Web 创建（客户端没有「求婚」请求，只有婚礼/祝福入口）。
- `weddings[]`：`{ id, style(1099|2099), slot(0..19), hostPid/spousePid,
  startAt, status(scheduled|active|done), guests, ready, blessings, stage }`。
- `xwedding_apply`：
  - 时段已有婚礼 → 作为宾客加入；
  - 空闲时段 → 已婚玩家扣 399 金主持，10 分钟后开始；
  - 未结婚 → `not_married`。
- `xhome_bless`：同一玩家同一场只计一次；本人不能祝福自己的婚礼。
- `invite/ready/start/vows/candy/restart` 推送对应的
  `xalter_wedding_*` 命令；`handleMainLogin` 每次登录重推配偶。
- r=50：type 0 祝福列表、type 1 本人婚礼摘要、type 2/3 时段列表
  （type 3 固定 20 个时段，type 2 只显示已占用时段）。

### 32.3 边界

- **玩家入口必须在客户端**：婚礼/祝福走客户端 `xwedding_*` / `xhome_bless`
  （bi.java:5751-5769、9169-9224）。
- 求婚/接受/拒绝走**客户端聊天命令**（不新增客户端 UI）：
  `#marry <角色名>` / `#propose <角色名>`、`#accept <角色名>` / `#reject <角色名>`；
  服务端在 `handleChatSend` 记录/广播前拦截，回复用 `push.notify`。
  离婚仍由后台/管理员处理。
- `/companion` 玩家页已移除；`/api/marriages/*` 只保留给创作台/运营后台，
  不再作为玩家功能交付。
- 祝福的「时限增益」效果客户端文案有承诺，但服务端尚无对应的持久 buff
  模型，当前只记录祝福数与推送提示（不虚构属性）。
- 婚礼开始时间固定 10 分钟后，没有做「按时自动开始」的 tick；`start`
  仍由主持人触发（客户端按钮）。

### 32.4 客户端窗口命令与国家身份（12-13 实机）

- **客户端窗口里的命令走 `&msg=`，不是 `&cmd=`**：`bi.e(String)` 把文本塞进
  `ai.aP`，`ai.h()` 编码成 **UTF-8 字节的 hex**，由 r=12/r=15 的 `&msg=` 发出
  （ai.java:1998-2019）。实机抓包：`msg=00780063...` = `xcountrybuild 0 59`。
  服务端现在先 `decodeClientText()` 解码，再按 `x` 命令执行；未命中才当聊天。
  建房/升级/拆除、国家创建/加入等客户端按钮都靠这条链路。
- **国家身份必须两个地方同时给**：
  - `xalter_countryid <numId>` / `xalter_countryname <名>` /
    `xalter_countryrank <4|3|1>`（bi.java:19475-19505）；
  - r13 bit1 玩家实体的 `bI` 官阶字节（ai.java:3390 每次同步都会覆盖
    `bv.bI`；bx.java:89 `l()` 要求 `bG>0 && bI>1`）。
  服务端国家 id 是 `n_xxx` 字符串，客户端 `bv.bG` 是 int，必须用
  `social.nationNumId()` 的稳定数字映射；否则推送会被 `av.a()` 解析成 0。
- **建筑窗实测**：客户端「国家 → 国家管理 → 建筑」发
  `r=83&type=2&cid=<numId>&pid=<pid>`；窗口按 L[] 显示已建建筑
  （如 `9: 2级魔法研究`），按 M[] 显示 15 个槽位的建造目录。
  建造命令 `xcountrybuild <slot> <type> true` 经 `&msg=` 执行并扣国库。
  列表可滚动，13/14/15 槽已逐槽确认。
- **`&cmd=` 同样是 2 字节/字符打包流 hex**：`ai.f(String)` → `ai.a(false,8,...)` →
  `ai.java:6105 &cmd=` + `ai.h()`。宠物融合 `xcombinepet`、拆解
  `xdeletecombinepet`、婚礼 `xwedding_*` / `xhome_bless` 都走这条链；
  服务端与 `&msg=` 一样先 `decodeClientText()` 再执行。
- **宠物窗**：`宠物 → 宠物属性` 打开 `cp(38)`，四个页签
  基本/进阶/数据/融合（`k` 页签用 num1/num3 切换，cp.java:49/51）。
  「融合」页读的是宠物实体的 `c/d`、`e/f`、`g/h`（融合位）和
  `al/am/an`（被融合宠物名，cp.java:1013-1047）。`petBattleEntity` 现在把
  `fusion.slots` 的前 3 位写进 `c/e/g`（取绝对值最大的一项：
  hp→2 最大生命、mp→3 最大法力、atk→4 力量、def→5 体质、speed→8 敏捷），
  `d/f/h` 固定 0（服务端无天赋）。实机融合位 hp20 显示为
  `融合1 最大生命+20`；确认放弃会发 `xdeletecombinepet 9001 1` 并清空。
- **NPC ba 的坐标单位**：`baSegment` 的 `bp/bq` 是 **格坐标**（u8，客户端
  `bx.b(byte,byte)` 里 `br=bp*24`）。内容包 `placements.npcs/objects` 用像素，
  必须 `/24` 再下发；否则 NPC 被放到 (144,24) 这种地图外格，靠近交互永远
  「没有人」。`world.js` 已统一 `tileOf()`。
- **登录后补一次 ce type4 坐标**：客户端自己的 `bp/bq` 只在移动命令里更新，
  登录时是 (0,0)，NPC 交互目标格跟着错。r=12 心跳补一条
  `ce type4`（`ce.java:2401`：e=byte9、f=byte10、l=bytes1..4），
  首次心跳把玩家格坐标写回客户端；实机 tooltip 从 `(0,0)` 变为 `(2,2)`。
- **NPC 菜单真机已打开（12-13）**：先前的「没有人」不是 ba 表问题，而是
  ① 内容包像素坐标当成格坐标（`tileOf` 修好）② 登录后客户端 `ai.g.bp/bq`
  仍是 (0,0)（r=12 首次心跳补 `ce type4`）。两者修好后，站在 (2,2)
  面向右按 OK，`ai.D.c(3,2)` 命中训练师，弹出「对话 / 宠物融合 / 离开」；
  运行时读取 `map.m` 也确认 5 个 ba 的 `bp/bq/J/F` 全部正确。
- **宠物栏 = bit4 背包 20..49 槽的 bu(type=27)**（12-13）：
  `ai.n case16` → `ai.c` → `am` → `ai.g.bN`；bd 融合窗只扫 20..49 且要求
  `bu.c()`（r==27）。服务端 bit4 现在把玩家 `pets` 转成 bu：
  `i=槽位、r=27、m=名字、t=等级、e=defId`，使 `bu.v()`（d<<24|c<<16|e）
  等于 defId，xcombinepet/r=44 都按 defId 命中；槽位会避开地图模板背包
  已占用的槽（`am.a` 遇占用直接丢弃，不会覆盖）。
- **bu case3（type=27）字节序**：`ai.b` @ ai.java:2724-2755 在 `e` 之后
  直接读 L/M/N/O，**没有** f/g/h 与 ag/ah/ai（那是 case1）；多写这 9 字节
  会让背包段错位、后续 bit 段解析异常并退回登录（已用真机复现并修）。
- **r=44 只选主宠**：选完主宠时客户端会立即用 `pet2=-1` 拉预览
  （bi.java:11446）；服务端不能拿 pet1 顶替 pet2，否则误判 same_pet，
  客户端弹出「不能选择同一只宠物」模态框，后续按键全被弹窗吃掉。
- **婚礼客户端入口（12-13 已加 NPC）**：内容包新增 NPC 8201「婚礼司仪」，
  `windows:[{name:'婚礼列表',code:44},{name:'举办婚礼',code:45}]` →
  ba.extra t=44/45 → `bi.a(short)`；44 打开
  「婚礼列表 / 申请举办 / 我的祝福」，45 打开「举办婚礼」。
  r=50 已按 type 0/1/2/3 返回祝福/本场/时段列表（`handleMarriage`）。
  聊天命令 `#marry/#propose/#accept/#reject` 仍保留为备用入口。


- **婚礼窗 44 的请求**：选「Wedding list players」→
  `r=50&type=0&mapid=-1&pid=&page=0`；「I have been blessed」→ type=1。
  服务端 `handleMarriage` 已按 type 0/1/2/3 返回，空数据时客户端显示
  「There are currently no marriage information」。
- **商店入口**：NPC `shopId>0` 必须在 ba.extra 里下发一项
  `{name:商店名,id:shopId}`（`bp.java:920` 的 t 数组）。客户端选中后
  `bp(40)` → `bi.a(short)` 尾部 → `r=80&pid=&shop=<shopId>&type=1`；
  `handleShop` 用 shopId 反查地图的 shopItems（客户端请求不带 map）。
- **邮件入口**：社交 → 邮箱 → `r=20&pid=&page=0&psize=10&id=-1&type=100`
  （`ai.a(int,byte,int) @1935`）。`ai.x @4613` 读 `[u8 20][i16 status]
  [u8 count]` + `[u8 a][utf c][i32 b]`；0 行会被客户端当成
  「E-mail list failed to obtain system」。

- **bit14（16384）任务定义段**：必须放进 r13 首次 BASE，否则客户端
  `ba.a(dis,mask=2)` 永远收不到任务定义，`ba.c` 为空 → NPC 菜单没有任务。
  首次请求（map=-1 / b=0）即下发。
- **az 尾部 af/ag 保持 0**：`ba.a(az,ba)`（ba.java:453）= `!az.d &&
  af==map && ag==npc`，为 true 时 `bp.a(ba)` 会 `continue` 跳过该任务
  （bp.java:861）。把真实 map/npc 写进去反而让可接任务从 NPC 菜单消失。
- **商店**：商人 `shopId` → `ba.extra {id:shopId}` → `bp(40)` →
  `bi.a(short)` → `r=80&shop=<id>&type=1`；`handleShop` 按 shopId 反查地图。
  真机已打开商店窗（商店/背包两格），商品与价格来自 r=80。

- **bit14 的自动弹窗副作用**：客户端 `ai.a(baArray,D)` 合并完会无条件
  `bp.a = ai.a(ba2, ai.g.bo)`（ai.java:5790）打开最后一个任务 NPC 的对话。
  bit14 段末尾必须追加一个空 NPC（当前 8999：无对话/任务/窗口），让
  `bp.a(ba2)` 返回 null，否则进图就被对话挡住。
- **客户端接任务 = ce type12/e=82**：`d` 队列里是
  `[type12][l=pid][m=mask][e=82][i=questId]`；mask bit1=接、bit3=交。
  服务端 `activities.dispatchCommands` 必须处理 type12（以前只处理 4/14/15，
  任务只在客户端本地“已接受”，服务端 quests 是空的）。

- **邮件列表（r=20 type=100）必须带联系人行**：客户端 `o` 用
  `be.a == -1` 的行建 `b[]`，渲染/按键却无条件访问 `b[0..2]`
  （o.java:115-121 / 214-232），没有联系人行会越界把游戏顶掉。
  固定补 8 条联系人行，真邮件放最前；同时保证 `d.length >= 8`，
  避免 `o.a(n)` 的 `n2 > d.length`（> 而非 >=）越界。
- **邮件详情（r=20 type=<mailId>）**：返回单行 cf（ai.w @4568）：
  c=发件人、b=发件人 id、e=标题、f=正文、l/m/n=金/银/铜、
  k=附件数量、t=附件 bu。客户端先开 110 页，再“查看”打开 ak 信件窗。

- **拍卖市场入口**：客户端窗口码 **23**（`bi.java:5873`）打开 `av.aq`
  市场菜单（我的寄售物品/寄售物品/求购/…）。NPC 需要下发
  `ba.extra {id:23}`（当前内容：拍卖师 8202）。「我的寄售物品」发
  `r=93&type=1`；「撤销寄售」发 `r=94&op=2&mid=<listingId>`。

- **竞技/比武入口**：客户端窗口码 **43** → `ai.A()` = `r=47&pid=`
  （bi.java:5790）；r=47 响应 `ai.j` 解析为 `b` 窗（比武场列表）。
  - **原生操作链**（b 窗 = 窗口 198，逐键实测）：
    `53` 打开 4 项菜单（查看详情 / 观战 / 参战 / 返回）→
    `56×2` 选「参战」→ `53` 打开确认框（窗口 200，按钮 取消/确定）→
    `56` 选「确定」→ `53` 发出 `xapplymatch <opponentPid>`。
  - 「参战」确认（窗口 200）→ **`xapplymatch <opponentPid>`**（bi.java:11680）
    → 服务端**不看参数**，把调用者入队 + `arena.tryMatch`，命中写
    `pvpPending`。实测 A(24) 发 `xapplymatch 1000`、B(1000) 发
    `xapplymatch 24`；A 单独报名时 `/api/arena.queue={size:1,pids:[24]}`，
    B 报名后变 `{size:0}`（`tryMatch` 删两条），即配对成功。
  - 「观战」确认（窗口 202）→ **`r=35&tid=<列表序号>`**（实机 tid=2，
    不是 pid）；服务端用 r47 最近一次对手顺序反查真实 pid
    （`resolveArenaTid`，含“返回”占位，试 n-1 / n-2），
    pvpPending 存在时优先用配对结果。
  - 服务端 r=47 = `arena.opponentsOf`（等级差 ≤10）。行格式复用 aq：
    `c`=名字、`b`=单/队、`e`=等级；**`g/h/i` 是报名费（金/银/铜）**，
    当前服务端不收费，必须发 0（发 hp/atk/def 会让确认框显示假费用）。

- **r13 响应头 n4/n5/n6 = 三币种**（`ai.g.J/K/L`，ai.java:5109）：
  客户端购买校验 `ai.g.J >= bu.ab`（bi.java:15891）、主界面金币
  `String.valueOf(ai.g.J)`（bi.java:13317）。发像素坐标会让客户端
  把 48px 当 48 金币而拒绝购买。玩家坐标只走 bit8/bit9 的 bx 实体。
  playerEntity 的 J/K/L 同样是金币/银币/铜币。
- **r=93 结果窗由 status 决定**：type=1（我的寄售）→ status=1 →
  `cg(46)`（只有撤销寄售）；type=2/3（搜索/过滤）→ status=2 →
  `cg(45)`（含 `av.d(1)` 购买）。一律回 1 会让别人的挂单也显示撤销寄售。
- **商店购买 ce type15 e=1**：`i`=商店 id、`j`=货架下标（`ai.c(j)`
  @ai.java:889 取 `ai.t` 向量）、`f`=数量；**不是 defId**。
  e=6 才是按 defId 买。真机样本 `0F01010103E90002`（shop 1001 第 3 件）。
- **寄售资格**：客户端 `ai.e(ai.g)` 检查背包 46581-46584（交易卡）。
  交易卡要放进商店/掉落，否则「寄售物品」只弹「寄售物品需持有交易卡」。
- **任务击杀/交付**：接取 mask=1、交付 mask=8（ce type12/e=82）。
  击杀由客户端本地战斗结算 r=33（bs=2）触发服务端 `quests.onKill`；
  交付在任务 NPC 菜单首项「完成 <任务名>」。

- **寄售上架 r=92 type=1**：`sl` 是 19 字节 hex（无小写）：
  `[0]` 物品 i、`[1..2]` u16 数量、`[3..6]` i32 金、`[7..10]` 银、
  `[11..14]` 铜、`[15..18]` i32 defId。客户端在 cg(14) 的「确定」预览后发送。
- **交易卡必须进 bit4 的 20..49 槽**：`ai.e(ai.g)` 用 `am.d(46581..46584)`
  判定寄售资格，而 am.d 只扫 20..h。只放 <20 槽（普通背包）永远判定失败。
- **上架要落库**：`auction.sell` 只改内存 bag；必须
  `items.syncPlayerRows + persistItems + accounts.updatePlayer`，
  否则重登物品回来 = 复制。
- **J2ME Form 文本输入**：Web 端映射成 `input.lc-input`（按字段顺序），
  改 value + dispatch `input`，再按软键「确定」即可提交。

- **邮件领取**：打开信件后客户端自动发 `xread_mail <mailId>`
  （心跳 `msg=` 的 UTF-16BE 文本）；服务端 `mailbox.claim` 发金币/物品并
  清空附件。真机：+500 金、+1 交易卡、`claimedAt` 置位。
- **队伍协议（12-14 已实现）**：
  - 邀请：ce **type37** `l=自己, m=目标 pid`（`bi.java:16057` → `ce.c(int,int)`）。
  - 下发请求：r=12 命令块里的 ce **type37** `l=邀请者, m=被邀请者`
    （`ai.java:4463` → `ce.b(ce)` 塞进 `ce.d`，客户端请求列表显示）。
  - 接受：ce **type4** `e=0, l=m=邀请者, f=m 的低 8 位`
    （`bi.java:5384` → `ce.b(byte,byte,int,int)`，o=4）。
  - 离队：ce **type36** `l=自己, m=队长`（`bi.java:13736`）。
  - 归属：`player.teamLeader`（队长=自己，队员=队长，未组队 null）；
    bit8 的 `bx.bF` 下发：-1/队长 pid，客户端 `ai.g()` 据此组队。
  - 聊天可见通道：`xteam invite <pid|name>` / `xteam accept [pid]` /
    `xteam leave` / `xteam list`；客户端聊天文本会带 1 个频道前缀字母
    （实机 `txteam accept`），x 命令判定前必须剥掉。

- **宠物技能段**：bvDetailEntity 末尾 = `u8 条数` + 每条
  `u8 槽位 + bzRecord`（ai.a(dis,false) @ ai.java:3511 先读槽位）。
  固定写 0 会让宠物技能窗永远为空；漏槽位字节会让 r13 整段错位。
  模板默认技能由 `pets.skillsOf` 提供。
- **宠物技能字段（客户端自动 AI 实际读的）**：
  - `bz.c`：1 被动 / 2 自动释放 / 3 主动。`cr.b(bv)` 的宠物分支
    （cr.java:904）只收 `c == 3`，其它值直接退回普攻。
  - `bz.n`：释放目标。`cr.e`（cr.java:2170）十位 1 = 敌方、
    2 = 己方；个位 1 = 单体、2/3/4 = 列/组、5 = 全体、6/7 = 相邻。
    敌方单体 = **11**（21 会把技能打到自己/队友）。
  - `bz.q`/`bz.r`：效果类型/数值；`q=60` = 技能攻击力，
    `cr` 的伤害公式用 `bv.c(49) + bz.a()` 叠加。
  - `bz.l`：攻击类型（1 近战 / 2 远程 / 3 魔法），
    由 `bz.c()` 归一化后决定物理/魔法减伤。
  - `bz.p`：MP 消耗；`cr.b(ce)` 在 `bv.V < bz.p` 时拒绝释放。

## 三十三、宠物融合与出战加成（r=44 / xcombinepet / xdeletecombinepet）

### 33.0 r=43 是「查看指定宠物」，不是固定回自己的出战宠

- 请求 `ai.e(int n2,int n3) @ ai.java:2140`：`r=43&pid=&petid=&tid=`。
- 响应 `ai.j(byte[],StringBuffer) @5757`：`[43][i16 status]` + bv 实体。
- `petid` 是宠物 id/模板，`tid` 是所属角色；缺省才用自己的出战宠物。
- 服务端 `handlePetDetail` 现在按 petid/tid 解析（跨角色也可查看），
  找不到才回退到当前出战宠/内容默认。

### 33.1 修正：r=44 不是「宠物属性详情」

- 请求构造 `ai.b(int,int,int) @ ai.java:2510`：
  `r=44&pid=&pet1=&pet2=&type=`。
- 响应解析 `ai.k(byte[],Vector) @ ai.java:2515`：
  `[44][i16 status]` + `1B + 6×i16 + 3×i32 + 2B`，客户端 `bd.a(int[])`
  用它刷新宠物融合结果（bi.java:7838-7840）。
- 以前把 r=44 当「宠物属性详情」返回，字段结构虽同构，但语义错位。

### 33.2 客户端融合流程

- `bd` 窗口按「融合」→ 发 r=44 预览（pet1/pet2 是 `bu.v()` 融合值）。
- 确认弹窗（bi.java:11435-11441）→
  `xcombinepet <主宠槽> <主宠v()> <副宠槽> <副宠v()>`。
- 拆解（bi.java:16901-16927）→ `xdeletecombinepet <petId> <1|2|3>`。
- UI 文案：主宠增强、副宠永久消失；最多 3 个融合位。

### 33.3 服务端实现（src/pets.js）

- `previewCombine(player, pet1, pet2, type)`：只算不改，返回 int[12]。
- `combine(...)`：主宠保留、副宠移除；按副宠 25% HP / 20% MP/攻/防 /
  10% 速度加算，记录 `pet.fusion.slots`（含每点加成，便于拆解扣回）。
- `removeFusion(petId, slot)`：扣回该位加成，slot 1..3。
- **出战宠物是独立战斗单位**：r13 bit2 的玩家实体 `ai.n` 末尾有嵌套
  `bL = ai.a(dis,true,true)`；客户端 `bi.a(bv[]) @9966` 把存活宠物放到战斗槽
  14（有怪物时 10），玩家在下一槽，怪物再 +2。宠物实体必须是完整 bv
  （`petBattleEntity`），`aR`（饱食度）> 0 时 `bv.f()` 才让它进场。
  以前这里发 `i32(0)`，客户端 `ai.g.bL=null`，所以宠物永远不参战。
- 服务端 PvP 仍额外用 `combatBonus` 给 `fighterOf` 加属性（服务端权威战斗的
  pet 助战近似）；客户端本地 PvE 由上面的独立 bL 单位实际出手。
- `xcombinepet` 参数里的 id 可能不是数字（`pet_xxx`），不能先 parseInt。
- 融合结果写回角色时，心跳持久化补上 `pets/activePetId`（以前会丢）。

### 33.4 边界

- 客户端 `bd` 的槽位编号与本服务 `player.pets[].id` 不是同一命名空间；
  `findPetBySlotOrId` 依次按 id / defId / 槽位值匹配，兼容两种来源。
- 融合数值公式是服务端定义（客户端只负责展示预览/提交），不是原服逆向值。
- 融合页展示采用「每槽单属性」：五项加成仍是权威数据，客户端只显示其中
  绝对值最大的一项；属性编号取 `av.c(code)=av.d(576+code)` 的名字表。
- 客户端 `&msg=`/`&cmd=` 的 hex 是 `av.c()` 的 **2 字节/字符打包流**，
  不是 UTF-8 hex；`decodeClientText` 必须按 UTF-16BE 解（ASCII 为 `00 xx`），
  否则真实客户端的命令会被控制字符判断拒绝。

## 三十四、国家邀请 / 踢人 + 心跳尾部聊天通道（12-14 真机闭环）

### 34.1 客户端证据

- **邀请发起**：国家窗口「受邀加入国家」→ `ce.f(inviterPid, targetPid)` 放进 `ce.a`
  （`bi.java:16009-16013`，o=41）。服务端按 ce **type41** 解析：
  `l` = 邀请者（请求方），`m` = 被邀请者（`ce.java:544-550`）。
- **客户端收邀请**：`ai.k` 解析到 o=41 时走 `ce.b(ce)`（`ai.java:4463`），
  要求 `ai.g(l) != null`（邀请者必须是本图实体）且 `m == 自己`；
  随后 `bi.q()` 才把请求列表窗口（j=69/70）打开。
- **★ `bi.q()` 在本包里没有调用点**（`grep -nE "[^a-zA-Z_]q\(\)" bi.java` 只有
  定义），请求列表窗口 69/70 与其中的 `xcountryacceptinvite <l>`
  （`bi.java:5401`）都是**死代码**。真机实测：ce41 已进入 `ce.d`，
  但玩家看不到任何 UI，也不会自动发命令。
- **踢人**：国家成员窗口 → `av.d(356)` → `xcountrykick <targetPid>`
  （`bi.java:17909-17915`）。

### 34.2 服务端实现（social.js / xcommands.js / handlers.js）

- `social.inviteNation/invite`：仅 leader/officer；存 `nationInvites`（TTL 120s，
  每次邀请只下发一次 ce41）。
- `social.acceptNationInvite(target, inviterPid)`：校验邀请者后入国、
  写 `memberRanks`、审计、落库；`nationRankCode` 决定客户端官阶字节。
- `social.kickNationMember`：leader/officer；不能踢国王/自己；同步清被踢者的
  `nationId`。客户端还有下拉菜单 `xcountrykick`（长名）与短别名 `xk <pid>`。
- 因为请求列表 UI 是死代码，接受入口改成**聊天命令**：
  邀请时同时下发 `国家「X」邀请你加入，聊天输入 xi <邀请者pid> 接受`；
  `xi` 是 `xcountryacceptinvite` 的短别名（手机键盘输入长命令不现实）。
- 踢人后除目标 `nationId=null`，还要 `pushNationInfo(target)` → 客户端
  `xreset_country`，否则成员窗仍显示旧国家（真机验证过）。

### 34.3 ★ 心跳尾部也可以带聊天/命令段（本轮最大发现）

- `ai.k(byte[]) @ ai.java:4432` 解析 r=12 响应：`u8 12 + i32 tick +
  bx 列表 + i16 命令长度 + ce 命令流`，**最后还调用 `ai.u(dis)`
  （`ai.java:4463`）解析聊天段**；`ai.u` 在 `available()<=0` 时直接返回。
- 聊天段格式与 r13 bit1024 完全一致：
  `u8 条数` + 每条 `u8 频道 + i32 pid + UTF 名字 + u8 长度 + 打包文本`
  （`ai.java:4812-4833`）；`bi.a(String)` 命中 `xalter/xreset/xfullupdate/
  xenter/xnewtopic` 前缀时直接执行命令，否则进聊天窗。
- 因此 `push.notify/control` 不必再等换图：`handleHeartbeat` 现在把
  `chatSegmentFor(player)` 追加在心跳响应尾部。真机：接受国家邀请后，
  客户端 `bv.bG=1 / bI=1 / bH=测试国` 在下一次心跳（≤10s）就生效，
  不用重登或换图。邀请提示也在同一通道到达（客户端 `bi.w` 里可读到原文）。
- 仍保留 r13 bit1024 路径（登录/换图时批量补发）。

### 34.4 单 token 服务端命令会被客户端丢弃

- `bi.b(String) @ bi.java:19233` 第一行 `av.b(str," ")` 后立刻
  `if (arr.length < 2) return;`（`bi.java:19239`）。
- 所以 `xreset_country`、`xfullupdate` 这类不带参数的命令**必须补一个占位参数**，
  例如 `xreset_country 0`。真机踩坑：踢人后服务端确实下发了
  `xreset_country`，客户端却毫无反应；改成带参数后立刻清零。

### 34.5 验证

- 单测：`server/test/nationInvite.test.js`（ce41 解码、邀请→心跳 ce41 +
  短命令提示、xi 入国、xk 权限/国王保护、pushNationInfo 走心跳尾部）。
- 真机（两个客户端 pid 24 leader / pid 1000）：
  邀请 → 客户端收到 ce41 + 聊天提示 → `xi 24` → 服务端 `nationId` 置位、
  客户端 `bG=1 bI=1 bH=测试国`；leader `xk 1000` → 服务端清空、
  客户端 `bG=0 bI=0 bH=""`。
