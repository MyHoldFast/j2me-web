# 帝国 OL 创作台完善计划 v3（550W / 2026-13）

> 美术创作体系单独成文：`ART-SYSTEM.md`（本文件的 A1/D/P2 为总纲，细节以那篇为准）。

> v2 我把时装理解错了：拿 skins/bL 的"整身子实体"去推断只能整体换模型。
> 钦超纠正后重查客户端，**真正的部件替换机制是 `bz` 的高字节**，不是 bL。
> v3 修正 A2 / D / 阶段顺序。A1（美术在 JAR 里）依然成立。

> **当前交付状态（2026-13，本次开发）**
>
> | 阶段 | 状态 | 说明 |
> |---|---|---|
> | P0 发布闭环 + 安全 | 完成（文件型） | `STUDIO_TOKEN` 写鉴权；revision / diff / 回滚 / `/__admin/reload` / r90+r13 冒烟 / 严格门禁已落地。PG 版 revision 未做 |
> | P1 角色创作 | 完成（文件型） | `catalogs.actors` 统一 ActorDef + 「角色目录」页；descId/face/partCode 外观、NPC/怪物载荷、旧目录双向同步与投影；地图/战斗引用不变 |
> | P2 美术发布 | 完成 | ART-SYSTEM A0–A4 + JAR 注入器：重建 ani 容器与 /ani/99、读回校验、一键启用 `/empire.jar` |
> | P3 部件换装 | 服务端完成 | 装备模板 `partCode` → `bz` bit8-15；r13/r60/r40/41 回包已覆盖；游戏内真机视觉仍需回归 |
> | P4 地图增强 | 完成（编辑器骨架） | 场景视口（fit/缩放/平移/图层）+ 真实瓦片 + 装饰/角色立绘 + 传送门光圈 + 草地/沙地 autotile（id 400 烘焙进 grid）+ 碰撞笔刷 + PG 反向导入 |
> | P5 运营后台 | 未做 | GM/看板/审计未做 |
> | P6 任务/等级内容 | 完成 | 新增任务页（catalogs.quests CRUD/目标/奖励/前置/链/NPC 绑定）与等级页（catalogs.levelCurve 覆盖 exp-table） |
>
本次交付的可用形态：创作台导航增加「角色目录」「任务 / 关卡」「等级 / 经验」，美术页增加
> 「人物合成」「JAR 发布」；地图页按编辑器架构重做为场景视口（fit/缩放/平移/图层/撤销），
> 支持真实瓦片、装饰与角色立绘、传送门光圈、草地/沙地 autotile；发布页增加 revision/diff/回滚/门禁。

---

## A. 我自己补出来的、你没提但必须先定的事实

### A1. 美术分两路：角色帧图在 JAR 里，地图/装饰已走 HTTP（v3 修正口径）

我说"所有美术都在 JAR"说大了。准确分裂如下：

| 资源 | 在哪 | 证据 | 改它要不要重出 JAR |
|---|---|---|---|
| 角色/怪物帧图 `/ani/<1..43>` | **J2ME JAR 内** | `jar/ani/*` 43 个索引色 PNG；`bi.java:3176-3180` 读 `/ani/` | **要** |
| 地面图集 `/m/5k`、`/m/6k`（6k=45 张 24×24 瓦片） | **JAR 内二进制** | `jar/m/5k`、`jar/m/6k`；`bi.java:3179` | 要（但我们已用 HTTP 覆盖，见下行） |
| 地图地面 / 装饰 PNG | **服务端 HTTP 下发** | `server/assets/real_*.png` 59 张；`protocol.js:749 resourceSegment` / `:950 propSegment` 写进 r13 bit19/bit20 | **不要**，已可动态 |
| 手游 APK 的部件图 `/ani/spr/*` | **APK 内**（J2ME JAR 没有 spr 目录） | `bi.java:3855/6840` 读 `/ani/spr/`；`world.js:44-45` 说明手游才有；studio 资源包 3347 项里 sprite 17 / ui 2950 | 要看用哪条路：作装饰注入走 HTTP，作角色帧段要重出 JAR |
| 文本表 / i18n / class | JAR 内 | `jar/t1,t2,t4,t5`、`*.class` | 不是美术 |

- 结论修正：**角色/怪物的帧图、以及帧内 sprite 索引段，仍在 JAR 里 → 新角色美术必须重出 JAR。**
  但地图地面和装饰**已经是服务端动态下发的**，不需要重出 JAR。
- `jar-service.js` 现在只会 patch 服务器地址，没有"注入新 ani"的流程，这条要补。
- 现有 `jar/ani/*` 尺寸各异（`/ani/20`=50×27，`/ani/32`=39×19，带 PLTE），
  新图必须匹配目标 ani 的画布与调色板，否则客户端按帧高切图会错位。

### A2. 真正的部件替换：`bz` 的高字节（v2 这里错了，已纠正）

钦超指出原版能**只换部件**。重查后确认我 v2 的判断错了：

```java
// bx.java:76-83
public final byte j() { return (byte)this.bz; }        // 低字节 = 基础模型 id (1..19)
public final byte k() { return (byte)(this.bz >> 8); } // 高字节 = 部件/变体编码 n

// bx.java:743-746
public final ar c(boolean bl) { return ar.a(this.j(), this.k(), bl); }
```

`ar.a(byte model, int n, boolean gender)`（`ar.java:177-222`）做的事正是**部件级替换**：

- 按性别取 `/ani/<400+model>` 或 `/ani/<700+model>` 的**整张帧图**
- 遍历帧里的 sprite 索引 `s2`：
  - `s2` 落在 **7000 段** → `s3 = s2 + (n & 3)`（同部位换色/换款 4 选 1）
  - `s2` 落在 **8000 段** → 由 `(n >> 2) & 3` 控制显隐/偏移（8044 恒显，其余按档切换）
  - `s2` 落在 **3000 段**且 `model==6/7` → `s3 = 8400 + (model<<2) + ((n>>2&3)-1)`
- 即：**基础模型不变，只替换帧内引用的 sprite**，这就是原版的部件换装。
- `bz` 是我们已经在下发的字段（`protocol.js bxListResponse` / `bxDetailEntity` 里的
  `i32(p.bz ?? 0)`），**当前高字节恒为 0** —— 所以客户端一直在画默认部件。

**结论**：时装 = 计算 `partCode` 写入 `bz` 高 8 位；不需要 skins/bL，
不需要整身 modelId 替换。skins/bL 是另一套机制（坐骑/宠物等），不该拿来做时装。

**位数预算**：高字节 8 bit 被 `ar.a` 拆成 `(n&3)` 4 档 + `((n>>2)&3)` 4 档 = **16 种组合**。
再多的部件款式只能在**新 ani 帧图里加新的 sprite 索引段**（走 A1 的重出 JAR），
或者靠 `bv.c(byte)` 那组部件属性（`bx.java:704-732` 的 14 个字段）扩展。这一点必须先定清楚。

### A3. 现有校验已经不弱，别重复造

`studio/shared/src/validateV2.ts:186-389` 已经做了：目录 id 唯一、怪物 id 不能落
9000-9999（客户端当玩家）、`shorts[0]<=shorts[1]`（否则除零）、怪物组成员/商店物品/
任务/传送门引用、技能蓝耗与等级 u8 上限、掉落概率等。
**新增校验应该只加三类**：ActorDef/fashion/asset 规格、跨目录命名空间冲突、
发布前后的字节级 golden 对比。

### A4. 热发布要照顾模块级状态

`skills.js:89 DEFS`、`items.js:484 CATALOG` 是模块级 Map，已有 `setSkillDefs()` /
`setCatalog()` 入口；`world.applyDbMaps()`（`world.js`）可替换地图。
发布必须**按依赖顺序**一次性切换：资产 → catalogs（skills/items）→ maps → fashion 配置，
并且用**不可变快照**：进行中的战斗持有旧快照引用，不能边打边改。

### A5. Studio API 现在完全无鉴权

`studio/server/src/routes.ts:83-88` 只有 `Access-Control-Allow-Origin: *`。
一旦加上"发布/回滚/JAR 重出"，这是能被任何人调用的。P0 就必须带 token + 操作审计。

---

## B. 角色创作（人 / NPC / 怪物 / 宠物）

### B1. 统一 `catalogs.actors`，但保留运行时投影

```ts
interface ActorDef {
  id: number;
  kind: 'player' | 'npc' | 'monster' | 'pet';
  name: string;
  appearance: {
    look: number;   // by2: ((gender&1)<<7)|((race&7)<<4)|(klass&0xf)
    face: number;   // by4 & 3，只有 2 bit —— 最多 4 个造型变体
    bz: number; bA: number; by: number;
    partCode?: number;     // 时装部件编码：高字节写进 bz，低字节是基础 model
  };
  animation: { idle: [number,number]; walk: [number,number];
               attack: [number,number]; hit: [number,number]; die: [number,number];
               fps: number };
  stats?: Record<string, number>;   // 怪物映射到现有 15 个 short
  skills?: number[]; drops?: DropEntry[];
  ai?: { wander: number; aggro: number; groupId?: number };
  growth?: { expCurve: string; evolveAt?: number[] };  // 宠物
}
```

- 发布器把 ActorDef 投影成现有 `NpcDef` / `Mob` / `MonsterDef` / `petDefs`，
  handler 一行不改（`world.js` 已有 V2→运行时投影层）。
- **渲染能力上限要写进 UI 提示**：gender 1bit、race 3bit、klass 4bit、face 2bit；
  外观组合用满后，下一步是扩展 ani 帧图里的 sprite 段（走 A1 重出 JAR），不是继续加字段。

### B2. 页面

- 左列表按 kind 分组；中**1:1 像素预览画布**（沿用 `image-rendering: pixelated`）；
  右表单：外观位域可视化（勾选 gender/race/klass 自动算 look）、帧 scrubber、
  15 个战斗属性、技能/掉落、AI/成长。
- "从原版 ani 派生"按钮：选 43 个已有 ani 之一，自动带出尺寸/帧数/PLTE 校验结果。
- 新增页面不改 `theme/tokens.ts` 的常量，避免污染现有 7 页（feature isolation）。

---

## C. 地图创作（补齐现有画布缺的闭环）

现有 `MapCanvas` / `MapOverview` / `MapPage.tsx` 够用，缺的是：

1. **碰撞笔刷**：直接编辑 `grid` 的 walk 位，与 `TILE_CATALOG` 的 `walk` 语义一致；
   发布时生成 co 场景字节，避免"看着能走、服务端撞墙"。
2. **placement 目录绑定**：NPC/怪/传送门改成从 `catalogs.actors[]` 下拉选 id，
   不再手填 sprite；发布器自动同步 `monsterGroups` / `monsterDefs` / `bas`。
3. **bit19/bit20 真实资源预览**：`server/assets/real_*.png` 与 `jar/ani/*` 在编辑器里
   就能看到客户端实际出图，而不是色块。
4. **反向导入**：从线上 PG `world_maps` 拉回 V2 草稿，以线上为基础改。
5. **地图 ID 规划**：id 跨图不能复用（客户端 `h` 表按 bk 全局注册），加校验。

---

## D. 时装部件（v3：按 `bz` 高字节做真正的部件替换）

```ts
interface FashionPart {
  id: number;
  name: string;
  slot: 'hair'|'head'|'body'|'weapon'|'shield'|'back'|'effect';
  // 客户端 ar.a() 只认 8 bit，拆成两段 2bit
  variant: number;     // n & 3        → 7000 段 sprite +variant（4 档）
  group: number;       // (n >> 2) & 3 → 8000/3000 段切换（4 档）
  // 创作台语义（不直接进协议）
  equipSlot?: string;                    // 绑定 equipment.slot
  allow: { kinds: ActorDef['kind'][]; genders?: number[]; klass?: number[] };
  setId?: number;
  preview?: { aniId: number; spriteRanges: Array<[number,number]> };
}
```

- **线上编码**：`bz = (partCode << 8) | baseModel`，其中
  `partCode = (group << 2) | variant`。服务端在 `bxListResponse` /
  `bxDetailEntity` 下发前按装备合成（`protocol.js:901/1229/1762` 当前经
  `packFaceCoords` 把 face 塞在 **bit30-31**，与 partCode 的 **bit8-15** 不冲突）；
  脱下 = `partCode 0`。
- **多部件叠加**：客户端只给 8 bit，所以**同一时刻最多表达 4×4 组合**。
  套装设计必须落在这个预算内；超出的款式需要扩展 ani 的 sprite 段（P2 重出 JAR），
  不能用"多加几个 bL 层"糊弄。
- **创作台预览**：直接按 `ar.a()` 的规则在画布里替换 sprite 索引渲染，
  显示"当前 partCode=0x??、占用哪几段 sprite"，所见即协议。
- **装备联动**：`equipment[].fashionPartId` → 服务端算 partCode → r=40/r=22
  回包带新 bz；客户端重画时只换部件，模型和帧不变。

---

## E. 发布架构（P0，先做这个）

```
studio 编辑 → validateV2（扩展） → publish
   ├─ 纯数据（catalogs/maps/fashion）→ PG content_revisions(jsonb) → /__admin/reload → 原子换快照
   └─ 含美术（新增 ani/PNG）→ 生成新 JAR 工件 → 版本化 URL → 客户端下次加载生效
                                      ↓
                          失败 → 切回上一 revision / 上一 JAR
```

- PG 新表：`content_revisions(id, version, data jsonb, author, note, created_at, jar_url)`、
  `asset_registry(path, sha256, width, height, palette, frame_count, jar_version)`。
- `/__admin/reload` 必须鉴权（A5），按 A4 顺序切换，返回切换后的 revision 号。
- **发布门禁**：`validateV2` 全绿 + `/studio/api/preview/r13` 字节级 golden 对比 +
  3 条冒烟（登录/进图/撞怪）通过，才允许发布。
- `PublishPage` 增加：diff、校验报告、JAR 版本、发布历史、回滚按钮。

---

## F. 一个"完整后台"还差什么（我补充的）

| 域 | 我额外发现的缺口 | 补法 |
|---|---|---|
| 数据兼容 | 删除物品/技能/时装后，**已有玩家存档仍引用旧 id** | 发布前跑引用扫描；不允许硬删，只允许 deprecated + 迁移规则 |
| ID 命名空间 | 怪物 9000-9999 已校验，但 actor/pet/fashion 没有全局约束 | 统一 id 分配表 + 发布时冲突检测 |
| 资源传输 | 新美术必须进 JAR（`ai.java:3176`） | jar-service 支持注入新 ani 并按版本出包 |
| 发布原子性 | skills/items 是模块级 Map（`skills.js:89`） | 不可变快照 + 顺序切换，战斗持旧引用 |
| 安全 | Studio API 无鉴权（`routes.ts:83`） | token + RBAC + 审计日志，发布需二次确认 |
| 回滚 | 只有文件 backup | revision 指针回切 + JAR 版本回切，30 秒内 |
| 质量 | 280 单测只覆盖服务端 | 加协议 golden capture、MicroEmulator 冒烟、发布前自动跑 |
| 运营 | 无 | GM（查角色/发物/封禁）、掉率调参、在线/战斗日志、异常告警 |

---

## G. 阶段与验收（我调整了顺序和口径）

| 阶段 | 交付 | 验收 |
|---|---|---|
| **P0 发布闭环 + 安全** | PG revisions、鉴权、reload、diff/回滚、golden 门禁 | 改 NPC 名字不重启生效；回滚恢复；无 token 调用被拒 |
| **P1 角色创作** | actors catalog、Actor 页、运行时投影、扩展校验 | 新建人/怪/宠各一，进图可见可战；look/face 超限被拦 |
| **P2 美术发布** | jar-service 注入 ani、asset_registry、尺寸/PLTE linter | 新画一张 ani 能打包进 JAR、客户端显示正确、不花屏 |
| **P3 部件换装** | fashionParts、partCode→bz 合成、装备绑定、sprite 替换预览 | 人/怪/宠各换一套；脱下恢复；模型/帧不变，只换部件；显示 partCode 与占用的 sprite 段 |
| **P4 地图增强** | 碰撞笔刷、目录绑定、资源预览、反向导入 | 新图能进/走/撞/出图；id 冲突被拦 |
| **P5 运营后台** | GM、经济看板、审计/RBAC、告警、回归脚本 | 可查角色、发物有审计；发布出错 30 秒内回滚 |
| **P6 任务/等级内容** | 任务 CRUD + 等级经验曲线 + 地图碰撞/资源预览 | 新建任务能接/能完成；改经验曲线后 reload 生效；碰撞与服务端一致 |

**P0 必须先做**。顺带说一句：P2 在 P3 之前，是因为没有"新 ani 能进 JAR"的能力，
没有新 sprite 段时，部件换装只能在现有 43 张 ani 已有的 7000/8000/3000 段里挑，那不叫真正的创作。

## H. 风格约定（贯穿所有页面）

沿用现有 `theme/tokens.ts`：深色底 `#0f1116`、面板 `#161a22`、强调色 `#f0703a`、
等宽字体显示 id/字节；画布像素化不插值；表格用 antd，数字输入继续用
`NumCell`；每个可发布字段都标注对应的协议字段/段位（例如 by2 / bit13 / ani20）。
新增页面不改布局 token，避免污染现有页面（feature isolation）。

## I. 为什么地图 / 关卡 / 任务之前“完全没法创作”

| 域 | 根因（不是懒，是链没接上） | 本次补法 |
|---|---|---|
| 地图 | 网格/投放编辑器其实存在，但①碰撞只靠图块组 `walk` 间接推导，没有逐格编辑；②画布是色块，策划看不到客户端实际出图；③摆放已经引用目录，但地图 id 只在保存时校验 | 加 `map.walk` 逐格碰撞 + 红色 X 覆盖；服务端 `isWalkable` 与 r13 `co` 场景位图同源；右侧渲染真实 prop PNG；保存前 validate 已含地图 id 唯一性 |
| 任务 | 数据模型（`QuestDef`）、校验、服务端 `quests.js`、NPC `questIds` 全都存在，**唯独没有创作台页面**；内容里 `catalogs.quests` 默认是空数组，所以打开只有空表 | 新增「任务 / 关卡」页；支持 kill/collect/talk/visit、目标 id、数量、前置、奖励、自动接、可重复、任务链、NPC 绑定；一键导入 4 条内置任务 |
| 等级 | 经验表写死在 `server/src/data/exp-table.json`，`level.js` 只读它；没有内容覆盖入口，也没有 UI | 新增 `catalogs.levelCurve` + `level.setExpTable()`；「等级 / 经验」页编辑 1..255 级、节奏条、总经验；reload 后 `applyExp` 立即使用 |

### 验收口径

- 地图：碰撞笔刷画出的红格在服务端 `isWalkable` 与 r13 `co` 位图里一致；装饰预览显示真实 PNG。
- 任务：新建/导入任务后，NPC 绑定 `questIds`，服务端 `quests.setQuestDefs` 以内容为准；接/交/进度/奖励走现有 r107/ce 链路。
- 等级：改 `levelCurve` → 发布 reload → `expToNext`/`applyExp` 使用新值；未覆盖等级继续用内置表。
- 发布：validate → revision → world.json → `/__admin/reload` → r90 冒烟 → diff；严格模式下失败自动回滚 world.json。
