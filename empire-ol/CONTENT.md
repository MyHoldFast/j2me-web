# 内容填充手册（world.json 字段速查）

> 目标：不写代码，只改内容 JSON 就能加地图 / NPC / 怪物 / 物品 / 技能 / 任务 / 活动 / 商店 / 掉落。
> 所有字段都来自客户端反编译证据；格式细节见 `PROTOCOL.md` / `analysis/bu-schema.md`。
>
> **改完必须重启服务端**（world 在启动时加载）：
> `cd empire-ol && bash tools/server.sh stop && bash tools/server.sh start`

---

## V2 内容包（推荐；所有新内容都按这个填）

V2 = 全局定义（catalogs）+ 地图摆放（placements），地图只引用 id，不再复制实体。
一份完整的起点在 `server/content/world.v2.json`（12-13 扩充后：8 图 / 23 怪 /
10 技能 / 18 任务 / 2 活动 / 8 商店 / 23 物品）。填内容只改这个文件或创作台导出的同结构 JSON。
世界顺序、等级段与数值曲线见 [`CONTENT-CURVE.md`](CONTENT-CURVE.md)。

```jsonc
{
  "version": 2,
  "catalogs": {
    "tiles":     [{ "id": 399, "cols": 7, "rows": 2 }],
    "props":     [{ "id": 9004, "files": ["real_gate_1.png", "..."], "w": 104, "h": 80 }],
    "npcs":      [{ "id": 8002, "name": "荒村长者", "sprite": 212,
                    "dialogue": { "g": "开场白", "f": "正文" },
                    "shopId": 1001, "questIds": [1001], "activityIds": [2001] }],
    "objects":   [{ "id": 8100, "name": "宝箱", "kind": 2, "b": 3, "sprite": 401 }],
    "monsters":  [{ "id": 5101, "name": "山贼", "bz": 212, "level": 4, "hp": 60,
                    "shorts": [3,7,0,12,0,3,3,3,0,7,0,0,0,0,0],
                    "drops": [{ "defId": 10090, "chance": 800, "min": 1, "max": 1 }] }],
    "monsterGroups": [{ "id": 2, "members": [{ "id": 5101, "flag": 0 }] }],
    "items":     [{ "id": 20001, "name": "金创药", "type": 27, "heal": 60, "price": 20 }],
    "equipment": [{ "id": 10090, "name": "短剑", "type": 12, "slot": 0, "reqLevel": 1 }],
    "skills":    [{ "id": 2, "name": "烈火斩", "kind": "attack", "attackType": 1,
                    "useMP": 12, "round": 1, "maxLevel": 9,
                    "power1": 60, "powerValue1": 26, "power2": 61, "powerValue2": 8,
                    "reqLevel": 1, "icon": 0, "slotIndex": 1 }],
    "shops":     [{ "id": 1001, "name": "荒村商店", "mapId": 1, "npcId": 8002,
                    "currency": "gold", "sellRate": 0.5,
                    "items": [{ "itemId": 20001, "price": 20, "count": 1,
                                "stock": 100, "restockSec": 3600 }] }],
    "quests":    [{ "id": 1001, "name": "初次狩猎", "type": "kill",
                    "targetDefIds": [5001, 5002], "count": 3,
                    "reward": { "exp": 100, "gold": 50,
                                "items": [{ "defId": 20001, "count": 2 }],
                                "skills": [1] },
                    "prerequisites": [], "minLevel": 1,
                    "giverNpcId": 8002, "autoAccept": false,
                    "repeatable": false, "chainNextId": 1002 }],
    "activities":[{ "id": 2001, "name": "荒野试炼", "title": "荒野试炼", "date": "常驻",
                    "minLevel": 1, "repeatable": true,
                    "action": { "command": 4, "arg": 2001 },
                    "reward": { "exp": 120, "gold": 100,
                                "items": [{ "defId": 20001, "count": 2 }] } }],
    "portals":   [{ "id": 1, "name": "领土之门", "gatePropId": 9004, "animation": "pulse" }]
  },
  "maps": [{
    "id": 1, "name": "荒村", "width": 16, "height": 12,
    "tiles": [...], "grid": [[...]],
    "entry": { "x": 48, "y": 48, "dir": 0 },
    "world": { "x": 70, "y": 120, "levelMin": 1, "levelMax": 10 },
    "placements": {
      "npcs":   [{ "npcId": 8002, "x": 168, "y": 144 }],
      "objects":[{ "kind": "npc", "refId": 8002, "x": 7, "y": 6 }],
      "mobs":   [{ "instanceId": 1001, "groupId": 1, "x": 5, "y": 4, "range": 1 }],
      "props":  [{ "propId": 9004, "gx": 14, "gy": 2, "frame": 1, "anim": true }],
      "portals":[{ "portalId": 1, "x": 14, "y": 2,
                   "targetMapId": 2, "targetX": 48, "targetY": 48 }]
    }
  }],
  "playerDefaults": {
    "inventory": [{ "id": 20001, "slot": 0, "n": 5 }],
    "equipment": [], "warehouse": [],
    "skills": [{ "id": 1, "name": "基础剑术", "value": 1 }],
    "quests": [1001]
  }
}
```

### 校验 / 导出

```bash
cd server
npm run content:check            # 校验 .data/world.json（引用/数值/重复 id）
npm run content:check -- content/world.v2.json
npm run content:export           # 把当前运行时内容导出成 content/world.v2.json
```

校验覆盖：怪物组→怪物、任务→怪物/物品/技能、掉落→物品、商店→物品/NPC、
NPC→任务/活动/商店、地图摆放→目录、玩家初始物品槽位。

### 用内容包启动

```bash
# 推荐：把内容包放到数据目录，服务端启动时读取
cp server/content/world.v2.json server/.data/world.json
# 或者（后续版本）EMPIRE_CONTENT_FILE=content/world.v2.json
```

---

## V1 内容（兼容旧 world.json；新内容请用 V2）

## 0. 文件在哪

| 文件 | 作用 |
|---|---|
| `server/.data/world.json` | **运行时内容库**（服务端启动后读写这份） |
| `server/src/world.js` | 首次启动时的默认内容（`.data/world.json` 不存在才用） |

`world.json` 顶层：`{ "maps": [ 地图对象, ... ] }`。两张图 id 必须不同。

---

## 1. 地图（maps[]）

```json
{
  "id": 1,                     // 1..10：r=90 世界地图里可选；>10 表示收费传送
  "name": "荒村",
  "width": 16, "height": 12,   // 格数（1 格 = 24px）
  "layers": 1,
  "tiles": [ { "id": 399, "cols": 7, "rows": 2 }, ... ],
  "grid": [ [0,1,2,...], ... ],// [y][x] → tiles 下标
  "entry": { "x": 48, "y": 48, "dir": 0 },  // 登录/换图落点（像素）
  "spawn": { "x": 48, "y": 48, "dir": 0 },  // 兼容旧逻辑，建议和 entry 一致
  "mapX": 70, "mapY": 120,     // 世界地图上的标记坐标（背景约 240x320）
  "levelMin": 1, "levelMax": 10,
  "props":    [ { "id": 9001, "frame": 1, "gx": 2, "gy": 2 }, ... ],
  "resources":[ { "id": 500, "file": "real_ground_sand.png" }, ... ]
}
```

- `tiles[].id` 是瓦片集 id（`world.js` 顶部 `TILE_CATALOG`）；`walk:false` 表示不可走（水面）。
- `props` 是装饰/建筑（`PROP_CATALOG`，id 9000+），`gx/gy` 是格坐标。
- `resources` 是服务端下发的 PNG 贴图（bit20），文件名在 `server/assets`。
- **换图落点**：服务端在换图时会把玩家位置重置为目标图的 `entry`。

---

## 2. NPC / 地图物件（bas[]）

`bas` 是 r13 **bit13** 下发的 ba 物件（NPC 和怪物都走这里；怪物见第 3 节的 `mobs`，会被自动转成 ba）。

NPC 用 `kind: 0`：

```json
{
  "id": 8002,              // 全图唯一（客户端实体表按 bk 全局注册）
  "name": "荒村长者",
  "kind": 0,               // 0=普通 NPC；1=怪物（mobToBaObject 自动生成）
  "type": 1,               // bo 低 4 位的 C：1 时头顶画感叹号（任务提示）
  "x": 7, "y": 6,          // 格坐标（不是像素）
  "b": 3,                  // 3=可交互（靠近/踩到会打开菜单）
  "J": true, "F": true,    // J=可见；F=允许自动触发
  "w": 0,                  // NPC 不游走
  "sprite": 212,           // 地图模型 id（/ani 表内；212/216/300/312/401 可加载）
  "d": "荒村长者",          // 对话窗口标题
  "e": "与荒村长者对话",     // 对话正文标题
  "f": "最近荒野狼成群出没…",// 对话正文
  "g": "年轻的旅人，欢迎来到荒村。", // 开场白
  "options": [], "actions": [], "extra": []
}
```

字段与客户端动作的对应（`bp.a(ba)` @ bp.java:806）：

| 数组 | 客户端节点 | 点击后行为 |
|---|---|---|
| `actions[]`（j/k/l/m/n） | bp 节点 9 | 发一条 `ce type4` 命令给服务端（`bi.c=11`） |
| `options[]`（p/q/r） | bp 节点 31 | **进入战斗**：`ai.C(p[0])`，`p[0]` = 怪物组 id |
| `extra[]`（t/u/v） | bp 节点 40 | 发一条特殊命令（客户端 `bp` case 40） |

> ★ NPC 的 `options[0].id` 不是"选项文字"，而是**怪物组 id**。想给 NPC 加战斗就填这里。
> ★ `actions[]` 的条目格式 `{ id, name, x, y, m, n }`，具体语义还没完全逆向，暂时别用。

---

## 3. 怪物（mobs[] + monsterGroups[] + monsterDefs[]）

怪物不进 `bas`，而是放 `mobs`；服务端会把它转成 `kind=1`、`b=3`、`p[0]=groupId` 的 ba。

### 3.1 mobs[]

```json
{
  "id": 1001,
  "name": "荒野狼",
  "sprite": 401,     // 地图模型 id（401 是骑乘/飞行大模型）
  "x": 8, "y": 2,    // 家坐标（格）
  "range": 1,        // 本地游走半径（±格）
  "w": 1,            // 1=每 2~5 秒本地游走；0=站桩
  "groupId": 1,      // ★ 必须出现在 monsterGroups[].id
  "level": 3
}
```

### 3.2 monsterGroups[]（r13 bit16）

```json
{ "id": 1, "bC": 0,
  "members": [
    { "id": 9001, "flag": 0 },   // id = monsterDefs[].id
    { "id": 9002, "flag": 1 }    // flag = 敌方战斗槽位 0..9，组内必须唯一
  ] }
```

- 客户端 `ai.A(组id)` 直接拿 `flag` 当战斗槽位；玩家占 10..19。
- 一组成员 1~10 个；同图可有多组，怪物用 `groupId` 选组。

### 3.3 monsterDefs[]（r13 bit17）

```json
{
  "id": 9001,              // 被 group.members[].id 引用
  "name": "荒野狼",
  "bz": 21,                // 战斗模型 id（/ani/<bz>，0..37 可用）
  "level": 2, "hp": 30, "mp": 0,
  "bt": 0, "bv": 3, "ax": 0,
  "shorts": [2,5,0,10,0,2,2,2,0,5,0,0,0,0,0],
  "acts": [], "ay": 0, "az": 0, "C": 0
}
```

- **`shorts` 前两位是伤害下限/上限**：`k=shorts[0]`、`l=shorts[1]`，客户端会算
  `k + rand(l-k+1)`；**必须 `k <= l`**，写反会除零崩溃。
- 其余 13 个 short 依次对应客户端 `bv.c(77..)` 的战斗属性（防御/命中/速度等，尚未全部命名）。
- `acts` 是 4 组 `{ au, av, aw }`，对应客户端 `au[]/av[]/aw[]`（技能/动作表）；留空就是普通攻击。

---

## 4. 物品 / 装备 / 商店 / 仓库

字段全表见 **`analysis/bu-schema.md`**（5 种 type 分支 + 槽位规则）。速记：

| 槽位 | 区域 |
|---|---|
| `0–19` | 装备区 |
| `20–49` | 背包区（3 页 ×10） |
| `50+` | 仓库区 |

```json
"inventory": [
  { "id": 513, "slot": 20, "name": "止血草", "type": 2, "count": 5, "b": 1 }
],
"equipment": [ { "id": 10090, "name": "短剑", "level": 1 } ],
"warehouse": [ { "id": 516, "slot": 50, "name": "蓝宝石", "type": 0 } ],
"shopItems": [ ... ], "shopFarm": [ ... ]
```

> 背包段是 r13 **bit4（值 16）**，不是 bit16。别改段位图。
> 数量字段、type 分支以 `bu-schema.md` 为准；`type` 写错会显示成另一类物品（甚至看不见）。

### 4.1 服务端权威物品模型（12-10 起）

`inventory` / `equipment` 只是**新角色的初始模板**，玩家登录后物品存在角色自己的
`bag`（`{uid,defId,count}`）+ `worn`（槽位 → uid）里，客户端看到的行由它们派生。
所以要改「玩家身上有什么」，改这里没用——那是运行时数据，落盘在
`server/.data/accounts.json` 的 `players[]`。

物品数值字段（写在 `inventory`/`shopItems`/`items` 任一处，同 id 会合并）：

```json
{
  "id": 30001, "name": "金创药", "type": 27,
  "heal": 60,            // 回血点数（有它就被判定为药品）
  "healMp": 0,           // 回蓝
  "equipSlot": "weapon", // 装备槽位：weapon/armor/helmet/boots/ring/necklace
  "stats": { "atk": 12, "def": 3, "maxHp": 30, "maxMp": 10, "str": 2, "vit": 2, "crit": 5 }
}
```

- 不写 `stats` 时按 `type` 给确定性默认值（12 武器/13 护甲/14 头盔/15 靴/16 戒指/17 项链）。
- 不写 `equipSlot` 时按 `type` 判；老内容 `equipment` 行没有 `type`，
  服务端会按列表顺序（= 槽位顺序）补提示，所以**不要在 equipment 里插队**。
- 装备加成实时生效：生命/法力上限、攻击、防御、暴击都进 `stats.derivedStatsOf`，
  影响登录包血量、r=87 属性表、PvP 回合结算。

---

### 4.2 掉落（12-10）

挂在怪物定义或怪物组上，`chance` 是**万分比整数**（10000 = 必掉）：

```json
"monsterDefs": [
  { "id": 5001, "name": "荒野狼", "level": 2, "hp": 30,
    "drops": [
      { "defId": 20001, "chance": 3000, "min": 1, "max": 2 },   // 30%
      { "defId": 20010, "chance": 500 }                          // 5%，min/max 默认 1
    ] }
],
"monsterGroups": [
  { "id": 1, "members": [...],
    "drops": [ { "defId": 30001, "chance": 10000 } ] }           // 每场一次（BOSS 必掉）
]
```

- **逐只怪 roll**：胜利时整组都死，所以按 `members` 逐个 roll 各自的 `drops`
- **组级 roll**：`monsterGroups[].drops` 每场只 roll 一次
- 同一 `defId` 会合并数量；单场最多 **12 种**（防爆包）
- 掉落直接进 `bag`，并塞进 **r=33 回包的 inventory 段**（原版就是这么下发的）
- 只有 `bs=2`（敌方全灭）才 roll；失败/超时/同归于尽不掉
- **结算幂等**：同一条 `r=33`（同 pid + 同 bid）重发不会重复发奖（5 分钟窗口）。
  新的一场战斗（新 bid）正常发奖。

## 5. 技能（12-10 起服务端也能结算）

```json
"skills": [
  { "id": 2, "name": "烈火斩", "value": 1,
    "attackType": 1,                       // 1 近战 / 2 远程 / 3 魔法
    "useMP": 12, "round": 1, "hits": 1,
    "power1": 60, "powerValue1": 26,       // 60 = 技能攻击力（GamePowerType）
    "power2": 61, "powerValue2": 8 }       // 61 = 技能命中
]
```

字段名对齐 APK 的 GameSkill（见 `FORMULAS.md` §3）。老写法也认：
`{ "id":2, "power":1.8 }` 会被换算成「技能攻击力 = 18」，`kind`/`hits` 可省。

技能带状态效果时填 `statusBit1` / `statusBit2`（GameSkillStatusType 下标）：

| 下标 | 状态 | 下标 | 状态 |
|---|---|---|---|
| 3 | 中毒（回合末掉血） | 10 | 无敌（免伤） |
| 4 | 火烧（回合末掉血） | 11 | 魔法攻击无效 |
| 5 | 封魔（技能不可用） | 12 | 物理攻击无效 |
| 6 | 定身（整轮不动） | 13 | 持续回魔 |
| 7 | 混乱（随机打人） | 14 | 持续回血 |
| 8/9 | 属性减/增 | 15 | 免疫定身/封魔/混乱 |

持续回合数用 `round`，语义是**总生效回合数**（不是剩余回合）：
`round: 3` = 第 1 回合生效、第 2/3 回合保持、第 4 次结算时取负撤销；
`round: 0` = 即时效果，入队都不入、永不撤销。同类 buff 最多 3 层（顶掉最早的）。
增益类（9/10/13/14 和 1 防御）施加给自己，其余施加给目标。

- r=55 列表 + 详情命令（r93~98）的结构已还原，能显示名称/描述/数值。
- **PvE 的战斗表现仍由客户端本地播放**（PROTOCOL §9.3），服务端只在 r=33 校验结算。
- **PvP 走服务端权威**：`r=35&tid=<对手pid>` 开局，`r=30/r36` 回合由
  `skills.resolveSkill` 算伤害/回蓝/暴击，脚本回给客户端播放。
- 字段缺省：`kind` 默认 attack、`power` 默认 1、`mp` 默认 0、`hits` 默认 1。
- `value` 即技能等级，每级 +8% 倍率。

---

## 6. 任务 / 活动 / 副本

- **任务列表**：`r=107`（`bm`：id / 状态 / 标题 / 描述 / 进度% / 奖励文本）。
- **活动窗口**：`r=91`（`cq`：Date / Title 两列）。条目来自服务端，点击
  「Enter event map」后客户端把 `ce type4`（`m=行.e` 目标 id）塞进心跳命令队列；
  服务端按 `m` 执行：任务 `available` → 接取、`done` → 领奖；活动可领 → 领奖，
  否则进入活动。
  - **活动 id 必须 >= 10000**（客户端 `ai.n()` 阈值），否则只会显示 Event Details。
  - r91 只下发活动；任务走 NPC 对话 / `r=107`，不要混进 r91。
- **数据**：`catalogs.quests[]` / `catalogs.activities[]`（V2），字段见本文开头。
  奖励支持经验/金币/物品/技能；任务支持前置、等级、自动接取、任务链、NPC 发布/交付。
- **NPC 菜单**：`catalogs.npcs[].shopId / questIds / activityIds` 会生成
  商店/任务/活动选项；商人要开店，必须把 `shopId` 指向 `catalogs.shops[].id`。
- **副本**：用“一张地图 + 自己的怪物组 + NPC + 活动入口”组合；活动可指向 `mapId`。
- 旧 `tasks[]` / `listItems[]` 只是展示数据，优先级低于 V2 的 quests/activities。

---

## 7. 世界地图 / 换图（r=90）

- 客户端菜单「世界地图」发出 `r=90&map=-1&type=1`；服务端返回地图列表（`id 1..10` 可选）。
- 选图后客户端再发 `r=90&map=<id>&type=1`；服务端把目标图挂起，
  **下一次 r=13 响应头 n3 换成目标图** → 客户端检测到 `aJ != n3` 后清缓存、换图。
- 每张图的 `mapX/mapY/levelMin/levelMax` 决定列表里的位置和等级限制。
- 换图后服务端把落点重置为目标图的 `entry`。
- 实测节奏：关闭世界地图界面后，最迟下一次地图同步（约 18 秒）完成切换。

---

## 8. 改完怎么验证

```bash
cd empire-ol/server
node --check src/world.js
npm test                      # 134/134
cd .. && bash tools/server.sh stop && bash tools/server.sh start
```

看地图段是否带上了新内容（把 pid 换成测试号，避免影响在线角色）：

```bash
curl -s "http://127.0.0.1:8910/m/h?r=13&pid=999&map=-1&b=2304" -o /tmp/r13.bin
node -e "const b=require('fs').readFileSync('/tmp/r13.bin');
console.log('flags=0x'+b.readInt32BE(29).toString(16), 'size=', b.length)"
# bit13=0x2000、bit16=0x10000、bit17=0x20000 都应该在
```

世界地图列表：

```bash
curl -s "http://127.0.0.1:8910/m/h?r=90&pid=999&map=-1&type=1" | xxd | head
```

---

## 9. 已知限制（别踩）

1. **bit13 只在进图第一次下发**：日常 `b=2304` 同步不发，否则 `ai.ag()` 会把玩家附近怪物
   反复冻结 1000 帧（约 50 秒），看起来"怪物不动"。
2. 客户端在换图/重进图时才会重建 ba；改完怪物位置，需要让客户端重进地图。
3. 怪物"刷新"靠客户端 1000 帧冷却，服务端没有重生计时。
4. 客户端 UI 是固定布局：列表最多 10 条/页，名称太长会截断。
5. 技能效果、任务分支、副本规则都不是"填表就能出"的，需要服务端逻辑或进一步的战斗脚本逆向。
