# 渲染架构（逆向实证 12-03）

> 证据：decompiled/co.java, v.java, bo.java, ar.java, r.java。
> 本文描述客户端如何把服务端下发的地图字节画到屏幕。

## 1. 渲染管线总览

```
服务端 r=13 bit11 → co.a(DataInputStream) @ co.java:510  解析场景到内存
                          ↓
                   co.D (co 场景对象) = ai.D
                          ↓
                   bo 线程 @ bo.java 后台加载资源
                   ├─ bo.a(2) → tile 贴图 K[]（co.y 或 /m/6k）
                   └─ bo.a(8) → ap 装饰动画（co.w → ar）
                          ↓
                   co.b(Graphics, boolean) @ co.java:1072  主绘制入口
                   └─ co.a(Graphics, boolean) @ co.java:700  场景绘制
                          ↓
                   v.a(Graphics, bx) @ v.java:358  画玩家/NPC 精灵
```

## 2. 场景内存结构（co.a @ co.java:510 解析）

| 字段 | 含义 | 来源 |
|---|---|---|
| `F` | 层数 | coScene 的 layers |
| `f` | 宽（格） | width |
| `e` | 高（格） | height |
| `M[F][e][f]` | 网格索引（byte） | 服务端 grid |
| `k[]` | tile id（short） | coScene tiles |
| `H[]` | `(cols<<4)|rows` | 图集规格 |
| `I[]` | 单元像素高（24） | coScene 固定 |
| `J[]` | 翻转标记 | `(n2>>6)&3` |
| `L[G][3]` | tile id + 子图 x/y 偏移 | co.a @ co.java:589 展开 |
| `K[]` | Image[] 解码后的 tile 图 | bo 线程加载 |
| `n[][]` | ap 装饰列表（r 对象） | co.a(ap) @ co.java:411 |
| `w` (static) | ap 资源表 `id → (frame → byte[])` | ai.k 段填充 |
| `y/x` (static) | tile 资源表 `id → PNG byte[]` | ai.j 段填充 |

### 瓦片 L 展开表（co.java:589-616）

每个 tile `{id, cols, rows}` 展开成 `cols*rows` 个 L 项：
```
L[i][0] = tile 索引
L[i][1] = 24 * (子格 % cols)     子图 x 偏移
L[i][2] = I * (子格 / cols)      子图 y 偏移
J==1 → x 翻转；J==2 → y 翻转
```
网格值 M = L 索引，这就解释了为什么 `tileSet()` 要传 cols/rows。

## 3. viewport / 视角

`co.f(int n, int n2)` @ co.java:683 把像素坐标转成格子视角：
```
g = -n/24          （左边界格）
h = (B-n-1)/24     （右边界格）
i = -n2/24         （上边界格）
j = (C-n2-1)/24    （下边界格）
```

`co.a(Graphics,boolean)` @ co.java:700：
- 地图 > 21 格时启用滚动窗口（以玩家 bp/bq 为中心 ±10 格）
- 地图 ≤ 21 格时全图直接绘制（我们的 16×12 走这条）
- 绘制区 `n8 = v.E - 4 - n6`，背景色 `0x612D87`（6376279）
- 加载画面：`if (!ai || M==null)` → 灰底 + "Loading" 文字（co.java:1080）

## 4. 精灵绘制

`v.a(Graphics, bx)` @ v.java:358 画实体：
- `bx.bg/bh/bi` 是 ar 动画对象
- 动画帧从 `ar.m[]`（Image[]）取，帧表在 `ar.a[]`（5 字节/帧）
- 朝向 `bo`（0右 1左 2下 3上）决定翻转

## 5. 静态资源表（服务端下发的关键）

| 段 | 解析器 | 填充 | 我们的实现 |
|---|---|---|---|
| bit20 | `ai.j` @ ai.java:3224 | `co.y[id]` / `co.x[co.g(id,j)]` | ✅ resourceSegment() |
| bit19 | `ai.k` @ ai.java:3266 | `co.w[id][frame]` / `co.v` / `co.u` | ⚠ PNG 有效，ar 动画头缺失 → ap 不显示 |

### bit20 计数陷阱（已修）
`ai.j` 首字节是 short 字段数（每资源 3 个 short），`count = 资源数×3`。

## 6. 服务端现状

| 项 | 状态 |
|---|---|
| co 场景编码（coScene） | ✅ 网格/tile/图集/ap 段全部正确 |
| tile 贴图下发 | ✅ 4 张原生瓦片 + JAR /m/6k 回退 |
| 玩家/NPC 精灵 | ✅ 客户端本地 `/ani/` + `ar` 构造 |
| ap 装饰 | ❌ ar 动画头格式未补（见 MANIFEST §12） |
| 地图 >21 格滚动 | 未测（当前地图 16×12 用全图分支） |
