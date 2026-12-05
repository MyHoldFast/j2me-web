# 人物角色架构（逆向实证 12-03）

> 证据：decompiled/bx.java, bv.java, am.java, ai.java, bi.java。行号均为反编译文件行号。
> 本文只写架构与字段来源，不写猜测。服务端实现见 `server/src/protocol.js:playerEntity`。

## 1. 实体类层次

```
bx（基类：所有可见实体，含玩家/NPC/怪物）
 └─ bv（玩家实体：在 bx 之上加 100+ 属性字段）

bN : am  —— 背包容器（bu[190] 物品槽）
bg/bh/bi : ar —— 三个动画形象槽（主体/备用/装备叠加）
```

## 2. 外观 → 形象的完整链路

**关键结论：角色形象不是服务端直接下发的图片，而是外观字段在本地构造 `ar` 动画。**

| 字段 | 含义 | 来源 |
|---|---|---|
| `bt` | 性别 | `bx.i(byte)` 位域 / `ai.a(dis,Vector)` @ ai.java:2293 |
| `bu` | 职业 | 同上 @ ai.java:2292 |
| `bv` | 种族 | 同上 @ ai.java:2291 |
| `a & 3` | 造型变体 | `bx.i()` @ bx.java:71 返回 `a & 3` |
| `bt/bu/bv` → `bx.a(bt,bv,i(),bl)` | 构造 ar 动画 | bi.java:694, 1743, 1828 |

外观字段的**三个来源**：
1. **创建角色时**：`d` 参数 hex，字节序 `[j1,j0,j3,j2]` → `bt=j1性别 bv=j0种族 bu=j3职业`（bi.java:1738-1741）
2. **r=13 bit256 的 bx[] 列表**：`ai.a(dis, Vector)` @ ai.java:2278-2296 读 `bv/bu/bt`
3. **r=60 登录 bx 列表位域**：`bx.i(byte)` @ bx.java:73 `bt=bit7, bv=bit4-6, bu=bit0-3`

### ★ 角色白板的根因（12-03 定位）

服务端 `handleMap` 的 **bit256 段返回空 `i16(-1)`**（`handlers.js:143`），
`ai.a(dis,Vector)` 读不到 bx[] → 玩家外观字段 bt/bu/bv 全 0 →
`bx.a(0,0,0,...)` 构造不出有效 ar → **角色显示为白板**。

注意：外观字段**不在 bit1 的 player 段**（`ai.n(DataInputStream)` @ ai.java:3366 不读 bt/bu/bv）。
所以只修 `playerEntity` 无效，必须在 bit256 返回带外观的 bx[]。

服务端已有外观数据来源：`accounts.json` 的 `players[].race/gender/klass/face`（创建时存）。

## 3. 玩家实体字段（bit1 player 段）

`ai.n(DataInputStream)` @ ai.java:3366-3410 严格顺序：

```
bk(4) N,O,R,S,Q(2×5) P(2=x) U(4) V,as,at(2×3) bw(1)
W,X,J,K,L(4×5) M(4) aq[4](2×4) aF(4) bI(1)
ar,aA,aE,aF(4×4) Y(1) Z,aa(4×4) ac(1) ad,ae(4×4)
an,ao,I(1×3) 3×readByte aB,aG(4×4) aH(UTF) bL
```

`server/src/protocol.js:playerEntity` 与此顺序**完全对齐**（已逐字段核对）。
J/K/L 是像素坐标，由 r=13 响应头 n4/n5/n6 赋值（ai.java:5109）。

## 4. 背包 / 物品

```
am（背包 @ am.java:13）
  bu[190] b    —— 190 个物品槽
  int a = 3    —— 页数/容量
  bv i         —— 所属玩家

bu（物品 @ bu.java）—— 字段见 analysis/npc-structure.md 的实体对照
```

背包由 **bit16 (65536)** 段填充：`ai.c(dis)` → `am2.a(vector)` → `ai.g.bN = am2`（ai.java:5200-5206）。
当前服务端 bit16 回 `u8(0)` → 空背包。这是"背包/物品表未逆向"的具体缺口。

## 5. 装备槽

| 槽 | 字段 | 赋值 |
|---|---|---|
| 主体 | `bg` | `bx.a(bt,bv,i(),bl)` @ bi.java:694 |
| 备用 | `bh` | `ar.a("/ani/spr/", bi.l[bv-1], bx)` @ bi.java:3855 |
| 装备 | `bi` | 同上，按性别选 `bi.l[]` / `bi.m[]` |

装备图标来自 JAR `/ani/spr/`（APK 才有 spr 目录，JAR 用 `ar` 从 `/ani/` 构造）。
已导出 18 张到 `server/assets/characters/`。

## 6. 服务端现状与缺口

| 项 | 状态 |
|---|---|
| bit1 player 段 | ✅ 字段顺序正确 |
| 权威坐标 J/K/L | ✅ 从 world.spawn 下发 |
| bit256 bx[] 外观 | ❌ 空 → 白板根因 |
| bit16 背包 | ❌ 空 → 背包不可用 |
| 角色形象图片 | ✅ JAR 本地 ani/20-37，服务端无需下发 |
