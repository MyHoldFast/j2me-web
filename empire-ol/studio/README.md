# Empire OL 创作工作台

独立的创作台前后端，用来编辑游戏内容（地图 / NPC / 怪物 / 战斗 / 物品 / 技能），
产出一份 `world.json` 供**游戏服务端消费**。游戏服务端不包含任何创作台代码。

> **v2 信息架构（当前）**：导航已收敛为 7 个工作区
> `总览 → 资源库 → 场景 → 精灵 → 角色 → 内容 → 构建发布`。
> 设计原型在 `studio/design/index.html`，迁移说明、精灵真实使用方式与开源项目
> 调研见 [STUDIO-V2.md](./STUDIO-V2.md)。旧的 `ArtPage` / `AssetPage` 已被
> `SpritePage` / `AssetsPage` 取代并删除。

编辑器架构与调研结论见 [EDITOR-ARCHITECTURE.md](../EDITOR-ARCHITECTURE.md)。

```
studio/
├── shared/     # TS 共享层：类型、zod schema、校验规则、素材目录、默认模板
├── server/     # 创作台后端：Fastify + TS，读写 world.json / 备份 / 预览 / 运维
└── web/        # 创作台前端：React 18 + TypeScript + Ant Design + TanStack Query + Zustand
```

## 运行

```bash
cd studio
npm install
npm run build          # 构建前端到 web/dist
./studio.sh start      # 后台启动（等价 npm run start）→ http://127.0.0.1:8920/studio/
./studio.sh logs       # 查看日志；stop / status 同理
```

开发模式（前后端热更新）：

```bash
npm run dev            # 后端 8920 + Vite 5173；Vite 代理 /studio/api
# 打开 http://127.0.0.1:5173/studio/
```

前端构建产物也可以单独部署，只要保持 `/studio/api` 与 `/studio/assets` 同源。

### 生产使用

1. **写操作鉴权**：服务端设置 `STUDIO_TOKEN` 后，保存/发布/导入等写接口必须带令牌。
   打开创作台右上角「设置」，填入同一个值；令牌只存在浏览器 localStorage。
   如果先点了保存，401 会自动弹出令牌窗口，保存后自动重试。
2. **并发保护**：`GET /studio/api/state` 返回文件指纹 `stamp.etag`，保存/发布带上基线。
   如果另一个会话先改了 `world.json`，会返回 409，不会静默覆盖；顶栏会提示冲突，
   可选择「先刷新」或确认「覆盖服务端」。
3. **本地草稿**：编辑后 800ms 自动写 localStorage。刷新/崩溃后如果草稿比服务端新，
   会询问「恢复草稿 / 丢弃草稿」；保存成功自动清理。
4. **发布**：必须填写发布备注并二次确认；默认严格门禁（reload 或 r13/r90 冒烟失败会回滚
   world.json）。发布记录 author / note / sha256，可在「构建发布」查看与回滚。
   r13 冒烟需要一个真实角色 id：用 `EMPIRE_SMOKE_PID=<角色id>` 启动创作台；
   未配置时 r13 标记 SKIP，r90 仍是阻塞项。严格鉴权下 r13 需要会话，本地验证可临时用
   `EMPIRE_AUTH_MODE=off` 启动游戏端。
5. **状态与审计**：`GET /studio/api/status` 聚合校验、内容计数、revision、游戏端探活和写权限；
   `GET /studio/api/activity` 提供 revision 审计流。总览页所有数字来自这两条接口。

### 快捷键

| 键 | 作用 |
|---|---|
| `⌘K` | 命令面板：页面、场景、Actor、内容表、动作 |
| `⌘S` | 保存（带并发保护） |
| `⌘Z` / `⇧⌘Z` | 撤销 / 重做 |
| `1`–`7` | 切换工作区 |
| `?` | 帮助 |
| `V` / `M` / `B` / `C` | 场景：选择 / 框选 / 地形 / 碰撞 |
| `⌘A` `⌘C` `⌘V` `⌘D` | 场景：全选 / 复制 / 粘贴 / 原位复制 |
| 方向键 / Shift+方向键 | 场景：微调 1 格 / 5 格 |

## 数据流

```
创作台 web ──HTTP──> 创作台 server ──读写──> server/.data/world.json
                                              │
                                    游戏服务端启动时加载
                                              ▼
                                    J2ME 客户端 r13/r90 等协议
```

- 创作台后端**不依赖游戏服务端代码**；协议预览通过 HTTP 调用真实游戏服务端
  （`EMPIRE_GAME_SERVER`，默认 `http://127.0.0.1:8910`）。
- 保存采用「校验 → 备份 → 临时文件 + rename 原子写入」。
- 修改 `world.json` 后，游戏服务端需要重启（或在「校验 / 发布」页一键重启）。

## 数据模型（V2，实体引用）

V1 把怪物、背包、商店全部内嵌在每张地图里，导致重复定义、没法跨图复用。V2 改为：

```jsonc
{
  "version": 2,
  "catalogs": {
    "actors": [...],          // P1 唯一作者源：npc/monster/pet + appearance.descId
    "npcs": [...],            // 由 actors 投影生成（旧页面/协议仍读这里）
    "objects": [...],         // 可复用交互物定义
    "monsters": [...],        // 由 actors 投影生成
    "monsterGroups": [...],   // 组 → 成员引用 monsters[].id
    "items": [...],           // 物品模板（不含槽位/数量）
    "equipment": [...],       // 装备模板
    "skills": [...],          // 技能定义
    "shops": [...],           // 商店 → items[].id + 价格
    "portals": [...],         // 传送门定义 → gate 装饰
    "props": [...]            // 装饰/地面资源目录
  },
  "maps": [{
    "id": 1, "name": "荒村", "width": 16, "height": 12,
    "tiles": [...], "grid": [[...]],
    "entry": { "x": 48, "y": 48, "dir": 0 },
    "world": { "x": 70, "y": 120, "levelMin": 1, "levelMax": 10 },
    "placements": {
      "npcs":    [{ "npcId": 8001, "x": 120, "y": 100 }],       // bit3，像素坐标
      "objects": [{ "kind": "npc", "refId": 8002, "x": 7, "y": 6 }],
      "mobs":    [{ "instanceId": 1001, "groupId": 1, "x": 5, "y": 4, "range": 1, "model": 401 }],
      "props":   [{ "propId": 9004, "gx": 14, "gy": 2, "anim": true }],
      "portals": [{ "portalId": 1, "x": 14, "y": 2, "targetMapId": 2, "targetX": 48, "targetY": 48 }]
    }
  }],
  "playerDefaults": {          // 新角色创建时复制的初始配置
    "inventory": [...], "equipment": [...], "warehouse": [...], "skills": [...]
  }
}
```

要点：

- **地图只放摆放与引用**，改 NPC/怪物/物品定义会同步影响所有引用它的地图。
- **角色定义只有一个作者源**：`catalogs.actors`。外观只维护 `appearance.descId`（客户端 /ani 描述）
  与 `face/partCode`，保存时投影回 `catalogs.npcs[].sprite` / `catalogs.monsters[].bz`；
  实体库和战斗页仍可直接改，改动会立即同步回 actors。
- **背包不在地图里**：`playerDefaults` 只是新角色的初始模板；运行时背包/仓库/装备/技能
  按账号（角色）隔离，登录时从模板复制，之后互不影响（`accounts` 模块按角色持久化）。
  创作台不编辑在线玩家数据。
- 「本图摆放」页用下拉框引用全局实体，不再手写裸 id。
- `legacy` 保存尚未建模的协议运行时字段，游戏端适配器原样展开，避免丢数据。

游戏服务端 `server/src/world.js` 检测 `version === 2` 后把 V2 展开为现有 v1 运行时结构；
运行期的坐标/游走不写回内容文件（避免覆盖创作台数据）。

## 角色目录（Actor Core）

导航「角色目录」是 NPC / 怪物 / 宠物的统一作者源：

- `catalogs.actors[]`：`kind` 为 `npc | monster | pet`，外观统一为
  `appearance.descId/face/partCode`；NPC 的对白/商店/任务、怪物的战斗属性/掉落放
  `actor.npc` / `actor.monster` 载荷里；宠物暂存 `actor.pet`。
- 保存/加载时 `compileActors()` 投影成旧的 `catalogs.npcs[]` / `catalogs.monsters[]`：
  `appearance.descId → npc.sprite / monster.bz`。地图摆放、r13、r107、怪物组全部不变。
- 旧页面仍可编辑：`updateCatalog()` 会先 `syncActorsFromLegacy()` 再投影，
  改实体库/战斗页不会丢；Actor 页直接改作者源并立即投影。
- `actors` 存在时以它为准；删除 actor 会同时删除旧投影，不会在下次加载时“复活”。
- 页面右侧预览直接走 `/studio/api/art/desc.png`，和游戏内 /ani 外观同源；
  200/300/500/600 是玩家基础体，212 常见 NPC，401 荒野狼。
- 宠物：`pet actor` 不会投影到 npcs/monsters，等宠物运行时接入后再消费。

## 传送门与 real_gate 动画

- 传送门定义在「实体库 → 传送门定义」：`gatePropId` 默认 `9004`（real_gate）。
- 地图摆放在「地图编辑 → 传送门」；放置时会自动补 gate 装饰。
- `real_gate.png` 被派生为 4 帧脉冲动画（`real_gate_1..4.png`），通过 r13 bit19 下发，
  客户端 `ap.anim` 播放。
- 玩家走到门格后，游戏端在下一次 r13 切换地图并使用 `targetX/targetY` 落点。

## APK 资源导入 / 复用

「静态资源 → APK 资源包」支持按路径或上传导入任意 APK：

- 默认只抽取图片/音频；打开「全部文件」会连同 dex/so/xml/配置一起导入
  （只保存不执行），并分类为 text/code/lib/archive/binary；
- 文本/XML 可在线预览，二进制可下载或复制 APK 内路径；
- 输出到 `studio/resources/<packId>/`（可删除、可再生）；
- **设为装饰**：复制到 `server/assets`，登记到 `server/.data/props.json`，游戏端启动时合并进装饰目录；
- **设为地面贴图**：复制到 `server/assets`，写入当前地图 `resources`（r13 bit20）覆盖指定 tile 资源；
- **动画帧/音频**：官方 APK 的 `apk/frames` 有 196 帧 + 42 条 OGG；资源库「动画帧/音频」
  可直接预览/试听，目前作为动作对照与素材参考。
- **按用途组织**：资源库首屏是「地面/装饰/角色/动画帧/音频/界面」，点用途才进入对应来源；
  检查器固定给出「怎么用」和目标位置，不再把 3,000 多个文件平铺成 CRUD 表格。

> 已核实：
> - `base.apk`（带尾部空格）是**帝国 OL 助手 3.1.0**：已用「全部文件」导入 **3347 个文件**
>   （2950 UI 图、17 个 `assets/ani` 裸 PNG 精灵、326 个 XML/文本、13 个 .so、dex 等）；仍
>   **没有技能表**（dex 被 Jiagu 加固，数据库不随包）。
> - `base.apk.1` 是 **VMOS Pro 2.3.4**（`com.vmos.pro`），670 张 Android UI 图，不是游戏包。
> - 真正可复用的游戏素材来自官方 DGWZGLGW APK（`ani/spr`、`m/6k`、435 帧），此前已接到
>   `server/assets` 与 `apk/frames`。

## 美术创作台（ART-SYSTEM A0–A4）

导航「美术创作」是独立的索引色美术链路，和 world.json 内容编辑解耦：

| 标签页 | 能力 | 对应文档 |
|---|---|---|
| 模板库 | JAR 的 43 个 ani 文件、495 个可编辑精灵、222 个可解析动画描述、125 张服务端素材（含 34 张注入精灵、18 张 UI 参考）、45 个原生瓦片；每个模板显示尺寸/位深/PLTE/tRNS/帧记录/段位 | A0 |
| 精灵编辑 | 1:1 像素画布 + `image-rendering: pixelated`；只能选模板 PLTE；铅笔/橡皮/填充/取色；撤销/重做；网格、帧记录框、原图对照；保存草稿、运行 lint、导出资产包 | A2/A3 |
| 部件换装 | 按 `ar.a(byte model, int partCode, boolean gender)` 实时渲染；4×4 partCode 矩阵；帧播放；图层替换明细；导出部件清单 | A1/A3 |

服务端按引擎规则复刻了三条数据链：

- `/ani/99` 三张 `(spriteId, offset)` 索引表 + `/ani/1k` 精灵 id 表 + `/ani/2k` 帧记录；
- `/ani/20-37` 角色帧图集、`/ani/0-17` 动画描述、`/ani/60-63` 调色板覆盖；
- `ai.c()` 的容器映射与 +1/+2 修正、`ar.a()` 的 7000/8000/3000 段替换规则。

硬门禁（`studio/server/src/art/lint.ts`）：

- 画布尺寸、位深、PLTE、tRNS 必须与模板一致；
- 像素索引必须在模板调色板内；帧记录不得越界；
- 草稿保存允许未完成状态（返回 lint 报告），但**导出必须 lint 全绿**，否则返回 400 并列出错误。

导出的是美术资产包（不含发布逻辑）：

```
ani/<spriteId>        索引色 PNG（无扩展名，尺寸/位深/PLTE/tRNS 与模板一致）
anim/<descId>.bin     引用该精灵的动画描述（原样带出）
manifest.json         id、规格、调色板、帧记录、段位、sha256
README.txt            约束与安装说明
```

### 美术 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/studio/api/art/registry` | 模板库摘要 + 模型列表 |
| GET | `/studio/api/art/template?template=sprite:7012` | 模板详情（调色板 + 像素索引 base64） |
| GET | `/studio/api/art/preview?template=sprite:7012&scale=4` | 模板预览 PNG |
| GET | `/studio/api/art/actor.png?model=6&gender=0&partCode=4&frame=0&scale=3` | 按 ar.a() 渲染角色帧 |
| GET | `/studio/api/art/actor/meta?...` | 当前帧的图层替换/段位/画布元数据 |
| GET | `/studio/api/art/parts?model=6&gender=0` | 16 种 partCode 组合与预览 URL |
| GET/POST/DELETE | `/studio/api/art/drafts[/:id]` | 美术草稿（默认 `studio/.art/drafts`） |
| POST | `/studio/api/art/lint` | 硬 linter |
| POST | `/studio/api/art/export` | 导出 zip 资产包（`ids`） |

## 地图 / 关卡 / 任务（内容创作）

这三块之前“看起来不能创作”的原因分别是：

| 域 | 之前为什么卡住 | 现在 |
|---|---|---|
| 地图 | 有网格/摆放编辑器，但碰撞只能靠图块组 `walk` 间接推导，没有逐格碰撞笔刷；装饰在画布里是色块 | 新增「碰撞笔刷」写 `map.walk`（服务端 `isWalkable` 与 r13 `co` 场景位图同源）；画布叠红 X；右侧显示本图装饰的真实 PNG |
| 任务 | `catalogs.quests` 的 schema、校验、服务端 `quests.js` 都在，但创作台没有任务页，内容里 `quests` 是空的 | 新增「任务 / 关卡」页：类型/目标/数量/前置/奖励/自动接/可重复/任务链，NPC `questIds` 绑定；可一键导入 4 条内置示例任务 |
| 等级 | 经验表硬编码在 `server/src/data/exp-table.json`，没有内容覆盖入口 | 新增「等级 / 经验」页：编辑 1..255 级经验、节奏条、总经验；写入 `catalogs.levelCurve`，发布 reload 后服务端 `level.js` 立即使用 |

发布门禁（P0）：

- `POST /studio/api/publish`：validate → 写 revision → 写 world.json → 游戏端 `/__admin/reload` → r90/r13 冒烟 → diff
- `POST /studio/api/revisions/:id/rollback`：按 revision 重写 world.json + reload
- `GET /studio/api/revisions` / `GET /studio/api/revisions/diff?from=&to=`
- revision 落在 `server/.data/revisions/`；严格模式门禁失败会自动写回发布前内容
- 游戏端连 PG 时，studio 调用 `/__admin/reload?persist=1` 会把新地图写回 PG，避免重启后又被旧库覆盖；未连 PG 时只热换内存

P2 JAR 注入（美术页「JAR 发布」）：

- 导出草稿 → 重建 `ani/20-37` 容器 → 重建 `/ani/99` 第 0 张偏移表 → 输出新 JAR
- 读回 JAR 用 `AniLibrary` 再解析一遍：所有精灵/描述可读、替换后的像素与导出 PNG 一致、CRC 全过
- 「启用」后游戏端 `/empire.jar` 直接返回 `server/.data/art.jar`；停用即回常规 patch 流程

P3 部件换装：

- 装备模板新增 `partCode` 字段（物品/商店页「装备模板」列）
- 服务端按槽位优先级（武器 → 护甲 → 头盔 → 靴 → 戒指 → 项链）取第一个非 0 `partCode`，写进 `bz` 的 bit8-15
- `r=13 bit256` / `r=60` / `r=40/41` 的 `bz` 都会带该值；`r=22` 穿/卸后下次同步生效
- 美术页「人物合成」可以预览玩家基础体 200/300/500/600 + face + partCode

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `STUDIO_PORT` | `8920` | 创作台端口 |
| `STUDIO_HOST` | `0.0.0.0` | 监听地址 |
| `EMPIRE_WORLD_FILE` | `<repo>/server/.data/world.json` | 数据文件 |
| `EMPIRE_BACKUP_DIR` | `<repo>/server/.data/backups` | 备份目录 |
| `EMPIRE_GAME_SERVER` | `http://127.0.0.1:8910` | 协议预览 / 发布 reload / PG 反向导入目标；不可用时回落 `18790` |
| `EMPIRE_GAME_SERVER_DIR` | `<repo>/server` | 跑 `npm test` 的目录 |
| `EMPIRE_ANI_DIR` | `<repo>/jar/ani` | JAR 解包后的 ani 目录（美术模板库） |
| `EMPIRE_TILE_FILE` | `<repo>/jar/m/6k` | 原生 24×24 瓦片图集 |
| `STUDIO_ART_DIR` | `<repo>/studio/.art` | 美术草稿目录 |
| `STUDIO_ART_JAR_DIR` | `<repo>/studio/.art/jars` | P2 构建出的 JAR |
| `EMPIRE_ART_JAR` | `<repo>/server/.data/art.jar` | 游戏端优先生效的注入 JAR（存在即返回） |
| `STUDIO_REVISION_DIR` | `<repo>/server/.data/revisions` | P0 内容 revision |
| `STUDIO_EXP_TABLE` | `<repo>/server/src/data/exp-table.json` | 等级页默认经验表 |
| `EMPIRE_ADMIN_TOKEN` | 未设置 | 游戏端 `/__admin/reload` 与 `/__admin/world-maps` 令牌；未设置时只接受本机/内网。创作台也读同名变量去调用游戏端 |
| `STUDIO_TOKEN` | 未设置 | 设置后所有写接口必须带 `x-studio-token`（浏览器端读 `localStorage.studioToken`） |
| `STUDIO_DISABLE_OPS` | 未设置 | `1` 时禁用测试/重启等本地操作 |

## 前端结构

- `src/theme/tokens.ts`：设计令牌（颜色/间距/圆角/字号/布局），组件不写魔法值。
- `src/theme/antd.ts`：Ant Design `ThemeConfig` 映射到令牌。
- `src/api/client.ts`：类型化 API 客户端，统一错误（`ApiError`）。
- `src/hooks/queries.ts`：TanStack Query 封装（读取/保存/校验/预览/运维）。
- `src/store/worldStore.ts`：Zustand + Immer 草稿状态，所有编辑动作收敛在这里。
- `src/components/`：通用面板、单元格、地图画布。
- `src/pages/`：地图 / 角色目录 / 实体 / 战斗 / 任务 / 等级 / 物品 / 技能 / 资源 / 美术创作 / 发布 十一个页面。

## 校验规则（发布前强制）

- 地图 grid 尺寸与 `width/height` 一致，图块索引在展开范围内；入口不越界。
- 怪物 `sprite` 必须等于所属战斗组某个定义的 `bz`（否则进战斗换形象）。
- `catalogs.actors` id 全局唯一；NPC 必须有外观 descId；怪物 `shorts[0] <= shorts[1]`。
- 怪物定义 id 避开 `9000–9999`（客户端会按玩家造型加载）。
- 战斗 short 前两位 `k <= l`（否则客户端随机区间为 0，除零崩溃）。
- NPC 的 `b` 必须为 `0`；怪物 ba 的 `b` 为 `3`（`ba.e()` 战斗后隐藏约 50s）。
- 物品槽位分区：背包 `0–19` / 商店与装备 `20–49` / 仓库 `50+`。

后端 `validateWorld` 同时做 zod 结构校验与上述语义校验；见 `shared/src/validate.ts`。

## 地图编辑器说明

地图编辑器不是“画个格子就完了”，它负责一张关卡的全部空间信息：

- **地形**：图块组按 `cols×rows` 展开成 `grid`；顶部「真实瓦片」开关用 `/m/5k` 的
  tile id → `/m/6k` 序号（`M6K_TILE_INDEX`，45 张全量）逐格裁 24×24 实图。
  非 `/m/5k` 的 APK 自定义 tile（如 500/510）优先用地图 `resources` 的真实 PNG，仍没有才回落色块。
- **场景视口**：Canvas 填满中间面板，默认 fit 整张图；滚轮以鼠标为中心缩放，空格/中键拖动画布，
  `0` 适应窗口；图层可分别显示地形/装饰/角色/传送门/碰撞/网格。
- **自动拼贴**：草地邻接沙地时用 `/m/6k` id=400 的 4×3 过渡图集，把过渡格烘焙进 `grid`
  （地形工具栏「自动拼贴」；「无缝」开关会在画地形时自动重算）。游戏端和编辑器读同一份 tile id。
- **无缝地面**：399（草地 7×2）/491（石板 4×2）是变化图集，每格自带暗边，客户端 1:1
  drawRegion 不做混合，整片铺会有方格。JAR 里其实已有原生无缝块：**398（/m/6k#18，
  48×48 的 2×2 草地）**、401（沙地）、448（浅色地面）；草地现在直接用 398 铺四格图案，
  不需要 `map.resources`。石板没有原生无缝块，用 601（`seamless_stone.png`，
  走 r13 bit20 下发）。迁移见 `tools/migrate-seamless-ground.py`，生成工具见
  `tools/make-seamless-tile.py`；调色板里会出现「无缝草地（48×48 原生）/ 无缝石板路」。
- **固定 NPC**：`catalogs.npcs` 定义一次，地图 `placements.npcs`（像素坐标）或
  `placements.objects(kind=npc)`（格坐标）摆放；服务端展开成 r13 bit13 的 ba。
  画布直接用该 NPC 的 `sprite` 调 `/studio/api/art/desc.png` 渲染真实立绘；
  选中时右侧显示 sprite/modelId、开场白、菜单标题/正文、questIds、shopId、activityIds。
- **障碍/路障**：「地形笔刷」把图块组设 `walk=false`；「碰撞笔刷」逐格写 `map.walk`。
  服务端 `isWalkable` 与 r13 `co` 碰撞位图同源，客户端和服务端不会各走各的。
- **传送点**：`catalogs.portals` 定义门资源/动画，地图 `placements.portals` 选目标地图
  与落点；放下时自动补 `real_gate` 装饰。视口会绘制门的多帧动画 + 脉冲光圈 + 目标标签，
  即使门资源缺失也有视觉锚点。玩家走到门格后服务端切图。
- **反向导入**：地图列表「从 PG 导入」调用游戏端 `/__admin/world-maps`，把运行时地图
  （bas/mobs/props/npcs）反推回 V2 `placements`；运行时 catalogs 只补创作台缺失的 id。
  引用缺失会逐条提示，不会静默丢。
- **撤销/重做**：`Cmd/Ctrl+Z` / `Shift+Cmd/Ctrl+Z`；笔刷、拖拽在 700ms 内合并成一步。
- **怪物组/装饰**：`placements.mobs` 引用全局 `monsterGroups`，`placements.props` 引用
  `catalogs.props`；装饰只使用**单帧/已切片**资源（门 52×80、宝箱 24×32），
  原始图集不会整张铺进地图。建筑 kit / 巨龙分件这类未合成图集标记为 `unsupported`：
  视口显示“未切片”占位，右侧可一键移除。画布按脚底 y 排序绘制真实 PNG。
- **世界坐标/等级段/出生点**：`world.x/y` 决定 r90 世界地图位置，`levelMin/Max` 决定
  怪物等级段，`entry` 是进入地图的像素落点。
- **多地图**：「全部地图」视图看所有地图和传送门连线，可复制/删除；地图 id 保存时校验唯一。

## 关于技能数据的结论

官方 APK（DGWZGLGW）与助手 APK 都**没有内置技能表**：

- 官方 APK assets 只有精灵图、`m/5k`、`m/6k`、加密的 `zlsioh.dat`、只含 `user` 表的 SQLite；
- 助手 APK 有 `GameSkill*` 模型类与 `PlayerSimulator`，但数据来自它自己的后端
  （LitePal DB 由 sqlcipher 加密，且没有随包数据）；
- 游戏本体的技能列表/详情由服务端下发（`r=55` / `r=79`），技能效果在客户端战斗脚本里。

因此创作台只维护本地服务端 `r=55` 所需的 `id / 名称 / 数值` 参考数据；
技能效果（伤害公式、冷却、状态）仍需继续逆向 `cr`/`ce` 战斗脚本后才能编辑。

## 测试

```bash
cd studio
npm run typecheck
npm test               # 创作台 shared/server 单测（vitest）
```

美术链路的回归（`server/test/art.test.ts`）覆盖：PNG 索引色编解码往返、
RGBA 拒绝、linter 六类硬规则、ani 索引/精灵/动画描述解析、partCode 替换、
角色帧渲染、模板库、草稿保存与 zip 导出、P2 JAR 注入读回校验、HTTP 路由。
P0 的 revision/diff 与地图/任务/等级扩展分别在 `revisions.test.ts`、
`validate.test.ts` 和游戏端 `test/map-collision.test.js`、`test/quest-content.test.js`、
`test/level-curve.test.js`、`test/fashion-partcode.test.js` 覆盖；
P1 Actor Core 的迁移/投影/删除持久化在 `actors.test.ts`、`store.test.ts`；
P4 反向导入与 /m/6k 瓦片映射在 `map-import.test.ts`。

游戏服务端测试仍由 `server/npm test` 负责；发布页的「运行 npm test」会调用它。
