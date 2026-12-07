# Empire OL 创作工作台

独立的创作台前后端，用来编辑游戏内容（地图 / NPC / 怪物 / 战斗 / 物品 / 技能），
产出一份 `world.json` 供**游戏服务端消费**。游戏服务端不包含任何创作台代码。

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
    "npcs": [...],            // 全局 NPC 定义（外观/对白/商店引用）
    "objects": [...],         // 可复用交互物定义
    "monsters": [...],        // 全局怪物定义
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
- **背包不在地图里**：`playerDefaults` 只是新角色的初始模板；运行时背包/仓库/装备/技能
  按账号（角色）隔离，登录时从模板复制，之后互不影响（`accounts` 模块按角色持久化）。
  创作台不编辑在线玩家数据。
- 「本图摆放」页用下拉框引用全局实体，不再手写裸 id。
- `legacy` 保存尚未建模的协议运行时字段，游戏端适配器原样展开，避免丢数据。

游戏服务端 `server/src/world.js` 检测 `version === 2` 后把 V2 展开为现有 v1 运行时结构；
运行期的坐标/游走不写回内容文件（避免覆盖创作台数据）。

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
- **动画帧**：官方游戏 APK 的 ani 容器帧仍由 `tools/extract-apk-frames.py` 解包后展示。

> 已核实：
> - `base.apk`（带尾部空格）是**帝国 OL 助手 3.1.0**：已用「全部文件」导入 **3347 个文件**
>   （2950 UI 图、17 个 `assets/ani` 裸 PNG 精灵、326 个 XML/文本、13 个 .so、dex 等）；仍
>   **没有技能表**（dex 被 Jiagu 加固，数据库不随包）。
> - `base.apk.1` 是 **VMOS Pro 2.3.4**（`com.vmos.pro`），670 张 Android UI 图，不是游戏包。
> - 真正可复用的游戏素材来自官方 DGWZGLGW APK（`ani/spr`、`m/6k`、435 帧），此前已接到
>   `server/assets` 与 `apk/frames`。

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `STUDIO_PORT` | `8920` | 创作台端口 |
| `STUDIO_HOST` | `0.0.0.0` | 监听地址 |
| `EMPIRE_WORLD_FILE` | `<repo>/server/.data/world.json` | 数据文件 |
| `EMPIRE_BACKUP_DIR` | `<repo>/server/.data/backups` | 备份目录 |
| `EMPIRE_GAME_SERVER` | `http://127.0.0.1:8910` | 协议预览目标 |
| `EMPIRE_GAME_SERVER_DIR` | `<repo>/server` | 跑 `npm test` 的目录 |
| `STUDIO_DISABLE_OPS` | 未设置 | `1` 时禁用测试/重启等本地操作 |

## 前端结构

- `src/theme/tokens.ts`：设计令牌（颜色/间距/圆角/字号/布局），组件不写魔法值。
- `src/theme/antd.ts`：Ant Design `ThemeConfig` 映射到令牌。
- `src/api/client.ts`：类型化 API 客户端，统一错误（`ApiError`）。
- `src/hooks/queries.ts`：TanStack Query 封装（读取/保存/校验/预览/运维）。
- `src/store/worldStore.ts`：Zustand + Immer 草稿状态，所有编辑动作收敛在这里。
- `src/components/`：通用面板、单元格、地图画布。
- `src/pages/`：地图 / 实体 / 战斗 / 物品 / 技能 / 资源 / 发布 七个页面。

## 校验规则（发布前强制）

- 地图 grid 尺寸与 `width/height` 一致，图块索引在展开范围内；入口不越界。
- 怪物 `sprite` 必须等于所属战斗组某个定义的 `bz`（否则进战斗换形象）。
- 怪物定义 id 避开 `9000–9999`（客户端会按玩家造型加载）。
- 战斗 short 前两位 `k <= l`（否则客户端随机区间为 0，除零崩溃）。
- NPC 的 `b` 必须为 `0`；怪物 ba 的 `b` 为 `3`（`ba.e()` 战斗后隐藏约 50s）。
- 物品槽位分区：背包 `0–19` / 商店与装备 `20–49` / 仓库 `50+`。

后端 `validateWorld` 同时做 zod 结构校验与上述语义校验；见 `shared/src/validate.ts`。

## 地图编辑器说明

- 顶部「编辑 / 全部地图」切换：**全部地图**按 world 坐标画出所有地图和传送门连线，
  下面是每张地图的缩略预览与统计，可直接编辑/复制/删除。
- 编辑模式有三种工具：
  - **选择/移动**：点地图上的实体选中，拖动改坐标；右侧检查器可改引用/属性/删除；
  - **地形笔刷**：按展开索引绘制，支持橡皮与全图填充；
  - **放置**：NPC/物件/怪物组/装饰/传送门，直接引用全局实体，按住 Shift 连续放置。
- 画布按 `grid[y][x]` 的**展开索引**上色，索引对应 `tiles` 数组按 `cols×rows` 展开后的序号。
- 每个图块组可设置 `walk=false`（水/墙），会随 `world.json` 决定 `co` 碰撞位图。
- 装饰走 `props`（r13 bit19/ap 段），资源 id 来自 `PROP_CATALOG`；
  传送门金框 + `real_gate` 脉冲动画。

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

游戏服务端测试仍由 `server/npm test` 负责；发布页的「运行 npm test」会调用它。
