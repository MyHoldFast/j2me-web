# 内容填充手册（world.json 字段速查）

> 目标：不写代码，只改 `server/.data/world.json` 就能加地图 / NPC / 怪物 / 物品 / 技能 / 任务展示。
> 所有字段都来自客户端反编译证据；格式细节见 `PROTOCOL.md` / `analysis/bu-schema.md`。
>
> **改完必须重启服务端**（world 在启动时加载）：
> `cd empire-ol && bash tools/server.sh stop && bash tools/server.sh start`

---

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

---

## 5. 技能（当前只能填"列表/详情"）

```json
"skills": [ { "id": 1, "name": "基础剑术", "value": 1 } ]
```

- r=55 列表 + 详情命令（r93~98）的结构已还原，能显示名称/描述/数值。
- **技能的实际战斗效果不在服务端数据里**：客户端用战斗脚本（ce 70/71 + `bz` 动作表）本地播放。
  想要"烈火斩造成 30 点伤害"，要么填对应的怪物/技能动作表（尚未完全逆向），要么接受当前普攻。

---

## 6. 任务 / 副本（客户端没有独立系统）

- 客户端没有 `Task/Quest` 类；"任务"由 **NPC 对话 + 列表命令** 驱动（见 `analysis/quest-architecture.md`）。
- `tasks[]` / `listItems[]` 只是任务/邮件列表的展示数据。
- 想做出任务玩法：用 NPC 的对话文本 + 服务端 handler 控制状态；副本用"一张地图 + 自己的怪物组 + NPC"组合。
- 任务状态字段在 NPC 实体 `az.af/ag`，对话动作参数 `ar/as/at/au`；bit14 的 NPC 选项表（`ba.c`）目前还没填，
  所以"接任务/交任务"这类对话分支暂时不会出现。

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
