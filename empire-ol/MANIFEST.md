# 项目清单：前后端归属与改动管理

一句话：**后端是我写的 mock server（`server/`）；前端是我对游戏 JAR 打的两个字节码补丁 + 对站点 Service Worker 的缓存策略修改。**

---

## 一、边界总览

```
empire-ol/                     ← 本项目（游戏逆向 + 后端）
├── server/                    ★ 后端：Node.js mock server（我写的）
├── tools/                     ★ 全部脚本
│   ├── patch-jar.mjs          · 前端改动①：URL 常量
│   ├── patch-av-static.mjs    · 前端改动②：av.d/av.e 静态初始化
│   ├── deploy-site.sh         · 幂等部署到站点（sw.js + JAR）
│   ├── e2e.sh                 · patch + 校验 + 部署
│   ├── server.sh              · 后端启停
│   ├── microemu.sh            · 桌面模拟器（可 --clean 卸载）
│   ├── verify-response.mjs    · 响应用客户端逻辑反向校验
│   └── verify-class.sh        · 字节码 JVM verifier 级校验
├── analysis/                  逆向文档（协议表、客户端流程、NPC 结构）
├── decompiled/ jar/ apk/      原始产物（反编译源码、解包内容）
└── MANIFEST.md                本文件

xiaochao-bawang/               ← 另一个项目（站点），我只碰了两个位置
├── games/jar/帝国OL-local-<hash>.jar   ← 新增（被 gitignore）
└── public/sw.js                        ← 修改（被 gitignore，见风险）
```

---

## 二、后端 `server/`

| 文件 | 职责 |
|---|---|
| `src/index.js` | HTTP 入口；**Content-Type 按命令区分**（r59→`audio/midi`，其它→octet-stream）；把 Host 头传给路由 |
| `src/router.js` | 命令路由（`r=NN` → handler）；未实现命令走 fallback 协议信封 |
| `src/handlers.js` | 10 个命令的实现，每条都注明 `ai.java` 行号出处 |
| `src/protocol.js` | 编解码：大端序、modified UTF、登录/地图/玩家/NPC/心跳/字符串表构造器 |
| `src/codec.js` | 参数解析（**已处理 GET 前导 `?`**） |
| `src/capture.js` | 请求原样落盘到 `EMPIRE_CAPTURE_DIR/requests.jsonl` |
| `src/config.js` | 环境变量（端口/绑定地址/抓包目录/未知命令策略） |
| `src/game-strings.json` | 从 JAR `/t4` `/t5` 提取的 1374 条字符串 |
| `test/*.js` | 19 项单测 |

**已实现命令**：`r59 r60 r65 r12 r13 r25 r26 r56 r76 r108`
**其余 55 个**：fallback（`[type][i16 0]`），客户端可能因此卡住或报错。

**校验**：
```bash
cd server && npm test                 # 19/19
node tools/verify-response.mjs        # 6 类响应字节级对齐（GET）
bash tools/verify-class.sh            # 101/101 字节码（JVM verifier）
```

---

## 三、前端改动

### ⓪ 免部署方案：服务端直接提供 JAR（推荐，零侵入站点）

站点 `runtime/j2me/config/urlparams.js` 原生支持 `?jar=` 参数，
`main-all.js:14077` 对非 `local:` 前缀的 JAR 直接 `load(url)` 走 XHR。
所以后端提供了三个下载端点，**不需要往 `xiaochao-bawang/games/jar` 放任何文件**：

| 端点 | 内嵌服务器地址 | 适用 |
|---|---|---|
| `/empire.jar` | 按请求 Host 决定 | 通用 |
| `/empire-docker.jar` | `host.docker.internal:<port>` | 站点在容器里（游戏 socket 经容器 `/__proxy`） |
| `/empire-local.jar` | `127.0.0.1:<port>` | 本地模拟器 / 宿主机直连 |

浏览器打开：

```
http://127.0.0.1:8080/?jar=http://127.0.0.1:8090/empire-docker.jar
```

**为什么不用 query 参数区分**：站点 `load()` 里是
`encodeURI(jar).replace(/[#?]/g, encodeURIComponent)`，`?` 会被编码成 `%3F`，带参数的 URL 会被破坏。所以用路径区分。

**为什么 JAR 下载地址和 JAR 内嵌地址可以不同**：
JAR 由浏览器 XHR 拉取（宿主机 → `127.0.0.1:8090` 可达）；
但游戏 socket 跑在站点的 `/__proxy` 代理里（容器内 → `host.docker.internal:8090` 可达）。

**实现**：`server/src/jar-service.js`，按 hostAddr 生成并缓存到 `server/.cache/`，
首次请求 spawn 两个 patch 工具，之后直接读缓存（约 0.2s）。

---

### ① 游戏 JAR 字节码（两个补丁，串联使用）

| 补丁 | 改什么 | 为什么 |
|---|---|---|
| `patch-jar.mjs` | 6 处 URL 常量 → 本地地址 | `bi.a` 默认值 + `av.g[5]` 备用数组，不换就连原服务器 |
| `patch-av-static.mjs` | `av.class` `<clinit>`：`aconst_null` → `new String[]{...}` | `av.d`/`av.e` 首次启动为空，登录时 `av.a(av.d,aX)` 返回 -1 弹「Choose the wrong area」 |
| `patch-login-state.mjs` | `bi.class`：`bipush 8` → `bipush 15`（一个字节） | r=60 成功后走 `return 8` 进「选择服务器」，而该状态没有按键处理分支（无 case 24），界面死住。改成 `return 15` 直接进游戏 |

**地址分两套**（重要）：

| 场景 | 地址 | 原因 |
|---|---|---|
| 站点（Docker 容器内） | `host.docker.internal:8090` | 容器内 `127.0.0.1` 指容器自己 |
| MicroEmulator（宿主机） | `127.0.0.1:8090` | 宿主机解析不了 `host.docker.internal`（实测 ENOTFOUND） |

生成命令：
```bash
# 站点版
bash tools/e2e.sh host.docker.internal
# 模拟器版
bash tools/microemu.sh
```

**验证**：ASM verifier 101/101、CFR 反编译 101 个 .java、`unzip -t`、常量池 959→963 符合预期。

### ② 站点 Service Worker（`sw.js`）—— 已回滚

曾把它从 cache-first 改为 network-first（让 `.jar` / `/__jars` 实时），
后来改用「服务端提供 `/empire-docker.jar` + 站点 `?jar=` 参数」方案，
**已把 `sw.js` 恢复原状**（`CACHE='xiaochao-bawang-v2'`，无 network-first 改动）。
现已对 `xiaochao-bawang` 零侵入。


---

## 四、⚠️ 三个风险

1. **站点 `public/` 在 `.gitignore` 里** —— sw.js 改动无版本记录。源码副本存在 `frontend/sw.js`，靠 `deploy-site.sh` 重放。容器重建必须重跑。
2. **JAR 也用 hash 命名绕过缓存** —— 每次部署文件名变，旧文件会自动删，但 `/__jars` 列表需要 network-first 才看得到新名字（依赖上面的 sw.js 修复）。
3. **`xiaochao-bawang` 里有两个 `M` 不是我改的**：
   - `runtime/j2me/bld/j2me.js`
   - `runtime/j2me/config/default.js`（删掉了 `console.log = function(){}`，是开调试日志的改动）
   
   这两个属于你自己的调试修改，我没动，也没还原。

---

## 五、常用命令

```bash
# 后端
bash tools/server.sh start|stop|status|logs

# 站点加载（推荐）：不用部署，直接 URL
#   浏览器打开 http://127.0.0.1:8080/?jar=http://127.0.0.1:8090/empire-docker.jar

# 可选：仅在需要「从列表启动」时才部署到站点
bash tools/deploy-site.sh            # JAR + sw.js + 状态检查
bash tools/deploy-site.sh --verify   # 只看状态

# 桌面模拟器（不依赖站点 runtime）
bash tools/microemu.sh               # 启动
bash tools/microemu.sh --clean       # 卸载（删 1.6MB jar 缓存）

# 校验
cd server && npm test
node tools/verify-response.mjs
bash tools/verify-class.sh
```

---

## 六、回滚

| 想撤销 | 做法 |
|---|---|
| JAR 补丁 | 用原始 JAR `/Users/huangqinchao/Downloads/empireonli_fzakjph5.jar` 覆盖站点文件 |
| sw.js | `git -C xiaochao-bawang checkout public/sw.js`（若曾被提交），否则从 `frontend/sw.js` 反向改回 `CACHE='xiaochao-bawang-v2'` 并去掉 network-first 两项 |
| 站点 JAR | 删除 `games/jar/帝国OL-local*.jar`，站点列表自动消失 |
| 后端 | `bash tools/server.sh stop` |
| 模拟器 | `bash tools/microemu.sh --clean` |

---

## 七、当前进度与卡点

**已打通**：启动 → `r=59` 网络配置 → 登录界面 → `r=60` 登录成功 → 选服界面（显示 `+Local`）

**卡在**：选服界面需手动选中 `+Local` 确认，之后客户端会连服务器发新请求。

**未实现**：`r=65` 真实字段、`r=13` 地图数据内容、其余 55 个命令、游戏世界数据（原作服务器已关停，地图地形/刷怪点无从获取）。

详见 `PROGRESS.md`。

---

## 八、多语言（中文文案包）

### 文案在哪

| 位置 | 内容 | 处理方式 |
|---|---|---|
| JAR 内 `t4` / `t5` | 游戏本体 **1374 条** | 重打包（`tools/localize.mjs`） |
| `cu.class` 常量池 | HandlerUI 配置页约 20 条 | 未翻译（要改常量池） |
| class 内字面量 | `"Save Changes"`、`"gzip"` 等 | **不能动**，是逻辑 |

### 为什么翻译安全（已核对）

- 208 处 `equals(av.d(n))` 都是**同源比较**（两边都从 t4/t5 取值）
- **0 处**「字面量 vs av.d」的危险比较
- 例：`Object obj = as[ar];`（`as` = `av.K`，元素就是 `av.d(15)` 构建的）
  → `obj.equals(av.d(15))` 两边同表，翻译不会失配

### t4/t5 格式与重打包

`bs.b(String)` @ `bs.java:62-82` 的实际读取逻辑：

```java
int n = readShort();                    // dataStart，只用于算跳过量
int n2 = n - 2 >> 1;
for (n = 1; n < n2; ++n) readShort();   // ← offsets 表读完就丢，不参与解析
n = readShort();                        // count
for (i < count) readUTF();              // 真正的字符串
```

**offsets 表纯占位**，所以重打包只需 4 字节头（`dataStart=4` → `offsetCount=1` → 循环不执行）。
实测：993 条重打包后字节全对齐，与原文一致。

### 用法

```bash
# 导出骨架（含英文原文，供校对）
node tools/localize.mjs --extract analysis/i18n-zh.json

# 看进度
node tools/localize.mjs --stats analysis/i18n-zh.json

# 应用译文重打包
node tools/localize.mjs --apply analysis/i18n-zh.json build/zh.jar
```

**翻译结果**（`analysis/i18n-zh.json`，1374 条）：

| 表 | 总数 | 已翻译 | 说明 |
|---|---|---|---|
| t4 | 993 | 430 | 其余 563 条原本中文/内部标识 |
| t5 | 381 | 334 | 其余 47 条原本中文 |

**剩余英文 0 条。**

### 故意跳过的（不翻译）

- 内部标识符：`xalter_coupleid`、`xcountrycreate`、`xpetname`…
- 纯符号：`GX`/`GY`/`PX`/`PY`/`(I)`/`(20%)`/`I GG`
- 格式串：`Article%Upage`（含 `%` 占位符）

### 保留格式标记

长帮助文本含 `/c/i` `/cffb4a0/i` `/c7fff00/i` `/c00ffff/i` `/cadff2f/i` 等
颜色/样式标记，以及 `%U` 占位符，翻译时**原样保留**。

### 端点自动套用

`server/src/jar-service.js` 生成 JAR 时默认应用中文（`EMPIRE_LANG=zh`），
所以 `/empire.jar` `/empire-docker.jar` `/empire-local.jar` 三个端点产出的都是中文版。
设 `EMPIRE_LANG=en` 可关掉。

---

## 九、账号 / 角色数据表

### 之前是假的

最初 `handleLogin` 只看 `un` 非空就返回成功，`uid='1'`、`key='localkey'` 全硬编码，
任何账号密码都能登。现已改为真校验。

### 存储

`server/src/accounts.js`，零依赖，JSON 落盘到 `server/.data/accounts.json`
（`EMPIRE_DATA_DIR` 可改目录）。文件结构：

```json
{
  "nextUid": 2,
  "nextPlayerId": 1,
  "accounts": {
    "alice": {
      "uid": "1",
      "salt": "<8 字节 hex>",
      "pwdHash": "<sha256(salt:password)>",
      "key": "<每次登录轮换的 session key>",
      "createdAt": 0, "lastLoginAt": 0
    }
  },
  "players": [
    { "id": "1", "uid": "1", "name": "角色名", "level": 1, "createdAt": 0 }
  ]
}
```

### 策略

| 场景 | 行为 |
|---|---|
| 账号不存在 | **首次登录即注册**，分配 uid、生成 salt/hash/session key |
| 账号存在 + 密码正确 | 登录成功，uid 不变，**key 轮换**（每次登录新 session） |
| 账号存在 + 密码错误 | `status=-104` + `"Password error"`，客户端弹框 |

### 与协议的对应

- `r=60` 请求带 `un`/`pwd`（`ai.v()` @ ai.java:1661）
- 成功时响应里的 `av.bm`(uid) / `av.bn`(key) 从表里取，不再硬编码
- 失败时 `status<0`，`ai.f()` 只读 UTF 错误消息就返回，客户端弹框
- 有角色时把角色列表填进 `ai.d(dis)` 段（bx 实体列表，状态 15 用它准备精灵）

### r=63 创建角色（已实现）

请求 `ai.x()` @ ai.java:1985：`uid,un,cn(角色名),cp,d`
调用点 `bi.java:3383`（某状态 case 2 每帧：`if (!ai.O()) { ai.e(ai.x()); }`）

响应 `ai.E(byte[], Vector)` @ ai.java:5688：

```
[u8 63][i16 status>0][i32 角色id][UTF 角色名][i32 x][i32 y][u8 朝向][u8 ?]
```

成功后客户端执行 `K = 角色id` 并 **`return 19`** → 状态 19（主登录，发 `r=65`）。
失败：`[u8 63][i16 <0][UTF 错误消息]`（重名用 -107）。

实测：`r=63&un=alice&cn=勇士` → id=2、名字「勇士」；重名 → `-107 Role name has been used`。

### r=65 状态谜题已解（status 必须 = 0）

`ai.j(byte[])` @ ai.java:4395：`status<0 → return 8`（错误）、
`status==0 → return 11`、`status>0 → return 0`（bi.k(2) 里 break → 卡死重发）。
返回 11 → bi.k(2)：`n3 != 10 && n3 != 0 → bi.g(); return 11` → 进状态 11。
**状态 11 = 构造并发送 r=13 地图请求**（bi.h(1) @ bi.java:2166：`ai.aM = ai.a(...)`，
bi.h(2) 里 `bi.e(true)` 发送并等响应）。
→ `handleMainLogin` 已改为返回 status=0。

### r=13 地图响应格式（ai.n(byte[]) @ ai.java:5068，已实现）

```
[u8 13]
[i32 n2]   版本号（ai.F(n2)：变大时清 ce.b 缓存，任意值安全）
[i32 n3]   mapId → aJ（aJ==0 或 != n3 时 cc=true → ai.ae() 清场）
[i32 bi]  [i32 bk]
[i32 n4]  [i32 n5]  [i32 n6]   → 覆盖 ai.g.J/K/L（玩家坐标分量）
[i32 flags]                    32 位 bitmask
```

之后按 bit 顺序（j=0..31）解析各段：

| bit | 值 | 段 |
|---|---|---|
| 1 | 2 | 玩家 bv 实体：`ai.n(dis)` @ ai.java:3366（playerEntity 逐字段对齐） |
| 3 | 8 | NPC az 列表：`[u8 count][az.a(dis,true) × count]` |
| 8 | 256 | bx 实体列表：`ai.a(dis,1)` @ ai.java:3615，`[i16 count]`，count<0 → 空数组 |

**关键**：解析末尾 `if ((bn & 0x100) == 256) return 10;` —— **flags 必须含 256**
客户端才会从状态 11 进入状态 10（游戏内）；缺 256 返回 0 → 卡死重发。
任何解析异常 → `catch → return 6`。

→ `handleMap` flags 已改为 `2|8|256=266`，末尾补 `[i16 -1]`（空 bx 列表）。
→ 实测 22:39 模拟器流量 `r=59→60→65→12→56→13` 后停止，正是卡在这两处。

### 待做
- **游戏内注册协议**：`av.d(149)="Register account"` 指向「菜单-系统-注册账号」，
  底层可能走 `r=68` 的 `op` 分支（`op,pid,key,asno,un,oun,pwd,opwd,cn,acode`），未验证
- **`r=64` 会话校验**：`lan,pid,key,un,pwd`，已有 `verifySession()` 但未接 handler
- 角色属性（等级/装备/技能）尚无字段，现在只有 id/name/level

### 测试

`server/test/accounts.test.js` 7 项：自动注册、重复登录、错密码、空值、uid 递增、
角色重名、会话校验。

---

## 十、t1/t2 资源汉化（创建人物界面长文案）

### 为什么之前是英文

汉化管线 `tools/localize.mjs` 原本只处理 t4/t5（`bs.b` 格式）。
种族/职业描述和新手提示放在 JAR 内**独立资源文件** t1/t2（`bs.a` 格式，
`bs.a(String)` @ bs.java:13，`[i32 count][UTF × count]`），管线没覆盖。

### 改动

- `tools/localize.mjs`：新增 `parseArray`/`buildArray`（bs.a 格式），
  `RES` 表统一管理 t4/t5(bs.b) + t1/t2(bs.a)，extract/stats/apply 全部支持。
- `analysis/i18n-tips-zh.json`：t1 全部 54 条 + t2 19 条中文译文
  （保留 `\n` 换行与 `%U` 运行时占位符）。
- 以 `build/empire-zh-local.jar` 为源就地重打包（保留网络 patch 与 t4/t5 汉化），
  旧版备份为 `build/empire-zh-local.pre-t1.jar`。

### 安全性

t1/t2 只作展示文案（bi.java:221/497/1725 读取），无 equals 逻辑比较，
翻译不影响判断逻辑（t4/t5 的 208 处 `equals(av.d(n))` 均为同源比较，同样安全）。

---

## 十一、t5 补译 + game/gd 小游戏汉化

### t5 剩余 47 条英文

`analysis/i18n-tips-zh.json` 增加 t5 译键（网络配置/镶嵌/宣战/交易/农场/属性
说明等 46 条，[133]="0" 无需译），`--apply` 后 t5 仅剩 1 条数字。

### game/gd 小游戏文案（tools/patch-gd.mjs）

gd 是小游戏数据（ai.d(int) @ ai.java:235 两分支：n==28 → bc 打怪游戏，
其他 → cd），混合 UTF 字符串与二进制数组：

```
[u16 n2=611]                      bc 段长度边界（cd 分支 skip(n2) 用）
bc 段(2..611):  [UTF a][u8][UTF b×4][u8][UTF e×12][二进制]
cd 段(643..EOF): [UTF a][u8][UTF c×14 招式][二进制][u8][UTF b×15 UI]
```

**外科手术式替换**：只改 `[u16 len][text]` 条目（前缀必须等于文本字节数，
防止 `Round ` ⊂ `Round no:  ` 假匹配），二进制区原样保留，最后
`n2 += bc 段长度增量`。替换 46 条（操作说明/界面文字/buff 提示/招式名/
Game Over 等），bc 段增量 -39，n2 → 572，边界自洽。

### 安全性

- 所有二进制字段都是长度前缀自描述结构，整体平移安全；
- cd 段在 bc 段之后，相对布局不变（cd 分支 skip 定位本就差 30 字节，
  此文件为 bc 游戏（n==28）服务，无回归）；
- localize.mjs 导出 readEntries/writeJar 并加 invokedDirectly CLI 守卫
  （否则被 import 时会 exit(2)）。

### 多语言配置统一（十一的修正）

所有译文收敛到 **`analysis/i18n-zh.json` 唯一配置**：

```
{
  "t1": {"<索引>": "<译文>"},      // 种族/提示（bs.a 格式）
  "t2": {"<索引>": "<译文>"},      // 属性说明（bs.a 格式）
  "t4": {"<索引>": "<译文>"},      // 菜单文字（bs.b 格式）
  "t5": {"<索引>": "<译文>"},      // 系统提示（bs.b 格式）
  "gd": {"<原文>": "<译文>"}       // 小游戏文案（映射式，外科手术替换）
}
```

- t1/t2/t4/t5 的值与 build/empire-zh-local.jar 当前内容**完全同步**（从 jar 反向导出）；
- gd 从 patch-gd.mjs 内置表迁出，patch-gd.mjs 变为读统一配置的 thin wrapper；
- `node tools/localize.mjs --apply analysis/i18n-zh.json build/empire-zh-local.jar`
  **一条命令处理全部资源**，且幂等（重跑替换 0 条，gd 未命中自动跳过）；
- RES 表新增 `game/gd`（fmt='gd'，cfg='gd' 键名映射），核心替换逻辑
  `replaceGdStrings()` 在 localize.mjs，patch-gd 只是薄壳；
- `i18n-tips-zh.json` 已删除（避免双 t5 键漂移）。

---

## 十二、进游戏黑屏修复（r=13 段位补全）

### 现象

创建角色进游戏后黑屏 + 开场剧情，客户端每秒重发 `r=13&...&b=100894208`。

### 根因

`b=100894208 = 0x06038600` 是客户端请求的段位图：bit 9,10,15,16,17,25,26。
服务端响应只给 2|8|256|0x100000，`ai.bn` 永远凑不齐 → 状态机无限重发 r=13，
且无地图数据 → 黑屏。

### 修复（handleMap）

补全 7 个段的**安全空载荷**（ai.n 解析不会异常）：

| bit | 解析器 | 空载荷 |
|---|---|---|
| 9 (512) | ai.a(dis,2) | [i16 -1] 空 bx[] |
| 10 (1024) | ai.u(dis) | [u8 0] |
| 15 (32768) | ai.f(dis) | [u8 0] → null → bi.a 有 D==null 保护 |
| 16 (65536) | ai.i(dis) | [u8 0] |
| 17 (131072) | ai.h(dis)+ai.a(dis,false) | [u8 0][u8 0] |
| 25 (0x2000000) | ai.g(dis) | [u8 0] |
| 26 (0x4000000) | 直接读 | [i32 0] |

flags = 0x0613870A。验证：模拟 ai.n 逐字节消费 248/248 精确，
客户端请求位图 0x06038600 缺口 = 0。测试 29/29。

### 真实地图渲染（已上线：服务端下发贴图 + 装饰）

城堡/荒村等主题贴图**不在 JAR 里**。JAR 的 `/m/6k`（45 张）只是基础/回退瓦片；
主题瓦片由服务端经 r=13 的两个资源段下发。数据落在 `server/src/world.js`
（持久化 `.data/world.json`）+ `server/assets/*.png`，`protocol.js` 只负责编码。

| bit | 解析器 | 写入 | 载荷格式 |
|---|---|---|---|
| 20 (0x100000) | `ai.j(dis)` @ ai.java:3224 | `co.y[id]` / `co.x[co.g(id,j)]` | `[u8 count]` **count = 资源数×3**（循环里每条读 3 个 short 且 n3+=3，写成资源数会错读）；每条 `[i16 id][i16 mask1(j0..11)][i16 mask2(j12..23)]`，按 j 升序对置位项写：j=0 → `[i16 长度][PNG]`，j>=1 → `[u8 长度][PNG]` |
| 19 (524288) | `ai.k(dis)` @ ai.java:3266 | `co.w[id][帧1..10]` | `[u8 count]` **count = 记录数×2**（`if (n2<2) return 0`）；每条 `[i16 id][i16 帧掩码]` + 每置位帧 `[i16 长度][PNG]`；末尾 `[u8 0]` 表示 co.v/co.u 空 |

- `coScene()` 的 ap 段（co.a(dis) @ co.java:563）：`[u8 count]` + 每条
  `[i16 资源id][u8 flag][u8 格x][u8 格y]`；flag 低6位 = ap.c-1（客户端 +1 后取 min(c,10) 帧），
  高2位==1 → ap.d。格坐标越界会被 `co.a(ap)` @ co.java:418 丢弃。
  ap.b 必须用 9000+ 系列（co.java:234 `ap.b-9000` 用于请求缺失贴图）。
- bit19 必须**服务端主动带**：`ai.z(bn)` @ ai.java:6178 的递进表
  `bA=[256,0x100000,0x6008600,262144,524288]` 只检查前 4 项，客户端不会请求
  524288，含它也不会触发下一轮请求。故首次 flags 加 524288：
  `BASE = 2|8|256|2048|8192|0x100000|524288 = 0x18290A`。
- PNG 必须是带 **PLTE** 的调色板格式：`v.a(byte[],byte[],int)` @ v.java:1313
  在叠加层标记非 0 时扫描 PLTE 块做替换；统一输出 P 模式兼容两条解码路径。

### 玩家权威坐标与 d 命令队列（逆向结论）

- `ai.n(byte[]) case 256` @ ai.java:5109 把 r=13 响应头 `n4/n5/n6` 直接赋给
  `ai.g.J/K/L`。**服务端权威坐标 = world.spawn → r=13 头偏移 17/21/25**，
  改 `.data/world.json` 的 spawn 重启即生效；playerEntity 也取同一份数据。
- r=15 的 `d` = `ce.a(ce.c,true)`（ai.java:1956）：`ce.a(Enum,true)` 拼 12 字节/条
  → `ce.c()` @ ce.java:196 压缩 → `av.d()` hex。服务端逆变换在 `server/src/commands.js`
  （`ce.d()` @ ce.java:226 解压 + `ce.b(byte[12])` @ ce.java:2184 字段还原）。
- ★ 纠正上一轮待办：「从 d 反解坐标并调 world.move()」前提不成立。队列内 `l`
  是共享的玩家 pid，其余字段是物品/数量/参数，**没有 x/y**；type 1/2 是高频交易类
  命令（压成 1 字节 `0xE0|e` / `0xF0|e`），不是移动。`handleMove` 只做结构化记录，
  不臆断坐标；`world.move()` 是服务端写入口，坐标下发走 r=13 响应头。

### 开场剧情英文（待做）

ai.java:8074 硬编码 class 字符串常量（不在资源文件），
需要 class 常量池 UTF8 重写（可参考 patch-av-static.mjs 机制）。

### 角色种族/性别/职业显示修复

r=63 的 `d` 参数（ai.x() @ ai.java:1973）= 创建界面选择 hex 编码，
字节序 [j1,j0,j3,j2]：j0=种族 j1=性别 j2=造型 j3=职业
（bi.e case1 @ bi.java:1723：aO.bv=j0 bt=j1 h(j2) bu=j3）。

- handleCreatePlayer 解析 d → createPlayer 存 race/gender/klass/face/cp
- handleLogin 的 bx 段末尾 3 字节回传 race/gender/klass
  （ai.d(dis) @ ai.java:2952：by2→i()种族 by3→bw性别 by4→bf职业）
- 修复前创建的角色无属性字节 → 显示为 0 值；重新创建即正常

### 名字纯数字说明

创建界面确认后打开 TextBox（bi.java case 53）输入名字。
MicroEmulator 的 TextBox 没有手机输入法，按数字键即数字——
用电脑键盘直接敲字母即可输入正常名字。

### 黑屏下一步：合成 co 场景对象（已定位完整路线）

状态机已全通（r=13 每次登录仅 2 条：map=-1/b=2304 与 map=1/b=0x06038600，
不再刷屏）。黑屏 = 没有 bit 11（2048）的 co 场景对象 → D==null → 无 tile 可画。

渲染管线（co.java:652-666）：
  tile 图片 = co.y[0x100000 资源段] → 回退 co.r（= ai.a("/m/",6) JAR 内置贴图集）
  /m/5k(92B) = tile 索引表（co.q = ai.b("/m/",5) @ bi.java:3179）
  /m/6k(81KB) = 内置贴图数据

任务：
  1. 读完 co.a(DataInputStream) @ co.java:510（已读前 60 行：UTF name×2、
     u8 层数F、u8 宽f 高e、long[]、M[F][e][f] 网格、k/H/I/J/l tile索引数组、
     N[][3]、ap 物件列表…共 1364 行类）
  2. handleMap 的 bit 11 段喂合成的最小 co（小网格 + 引用内置贴图的 tile id）
  3. D != null → bo 线程走加载分支 → 内置贴图渲染 → 画面出现

### 黑屏修复实施：bit 11 co 场景对象（已上线）

`protocol.js` 新增 `coScene()`：合成最小合法场景（ai.n case 2048 + co.a @ co.java:510）：
- 16×12 tile 网格（单层），M 全填 L 索引 0
- k[0]: H=0x11(1x1 格) I=24 l/J=0 **k=12**（/m/6k 里唯一的 24×24 整砖）
- N/ap 空、Q 空

渲染链路：D=co → bo 线程加载 co.r=/m/6k 45 张 PNG → K[0]=av.a(q,12) 命中
→ V 画满 24×24 砖 → U 底图 → a(Graphics) 绘制 → 画面出现。
flags = 0x06138F0A（+2048）。模拟 ai.n+co.a 逐字节消费 476/476 精确。测试 29/29。

可用 tile id（/m/5k 索引 /m/6k 45 张 PNG）：
  3(96x24) 12(24x24) 357 358 359(24x24) 361 362(24x24) 364 365 ... 517
多格图集 H 编码：(cols<<4)|rows，I=单元高（≤24 才会画）。

---

## 十三、创建角色/角色列表修复（11-28）

### cn 是 hex 编码（ai.x() @ ai.java:1973）

`cn = av.d(av.a(bi.i, true))` = hex([u16 长度][名字字节])。
实测 `cn=00083132333231337364` → `[0x0008]"123213sd"`。
**显示纯数字 = 服务端把 hex 原文当名字存了**，不是键盘问题。
`handleCreatePlayer` 已加 hex 解码（兼容明文 fallback）。

### bx 角色列表首字节是位域（bx.i(byte) @ bx.java:73）

```
bit7     = 性别（创建参数 j1）
bit4-6   = 种族（j0）
bit0-3   = 职业（j3）
```

之前传三个独立字节 → 客户端只拆第一个 → 显示 "All 男 All"。
`protocol.js` 现打包：`((gender&1)<<7) | ((race&7)<<4) | (klass&0xF)`。
实测 `d=00030602` → 面板显示「海神 男 工匠」，对齐 ✓。

### 假角色 bug

`handleLogin` 无角色时传 `undefined` → `loginFullResponse` 兜底生成
`[{id:1,name:'Local'}]` 假角色。已改为显式 `[]` 优先。实测角色数 = 0 ✓。

### 测试污染

`protocol.test.js` 直写生产 `accounts.json`（混入 13 条测试角色）。
`package.json` 的 test 改 `EMPIRE_DATA_DIR="$(mktemp -d)"` 隔离；
注意 glob 模式 `node --test test/*.test.js`（目录模式 node22 下会失败）。

## 十四、闪退诊断工具（11-29）

游戏 `bi.run()` 主循环 `catch (Exception) {}` 静默吞异常 → 循环退出 →
`notifyDestroyed`（无任何日志）。诊断手段：

- `tools/PatchBiCatch.java`（ASM Tree API）：把 run() 两个 catch 处理器
  `pop` → `DUP; Throwable.printStackTrace; POP`，已注入 `build/empire-zh-local.jar`。
  依赖 `asm3.jar` + `asm-tree-3.3.1.jar`（`$TMPDIR/empire-microemu/`）。
- `tools/PatchAutoStart.java`：把 microemu `Main.initMIDlet(false)` 改 `true`
  意图自动启动（未生效：Launcher 无选中条目时仍弹启动器）。

恢复干净 JAR：重新下载 `empireonli_fzakjph5.jar` 后跑
`tools/patch-jar.mjs` + `patch-av-static.mjs` + `localize.mjs --apply`。

---

## 十五、r=13 完整段位协议（ai.n(byte[]) @ ai.java:5068-5380）

**一次性摸清全部 22 个 flag 段**，不再逐崩点补丁。客户端 `ai.z(bn)` 用
`bA = [256, 0x100000, 0x6008600, 262144, 524288]` 递进请求阶段；
`ai.a(int,...)` 构造 `r=13&pid=&pwd=&b=&map=&t=&i=&spx=&fra=`。

段解析格式（flag → 解析器 → 最小安全载荷）：

| flag | 位 | 解析器 | 服务端最小载荷 |
|---|---|---|---|
| 2 | 1 | `ai.n(dis)` bv 玩家 | playerEntity() |
| 8 | 3 | `az.a(dis,true)` 列表 | `[u8 count][az×n]` |
| 256 | 8 | `ai.a(dis,1)` bx[] | `[i16 -1]` 空 ★return10 必需 |
| 512 | 9 | `ai.a(dis,2)` bx[] | `[i16 -1]` 空 |
| 1024 | 10 | `ai.u(dis)` 聊天 | `[u8 0]` |
| 2048/4096 | 11/12 | `co.a(dis)` 场景 | coScene()（16×12 网格） |
| 8192 | 13 | `ba.a(dis,1,false)` → `D.a(ba[])` | `[i16 0]` 空 ★初始化 co.m，防 bo.a(4) NPE |
| 16384 | 14 | `ba.a(dis,2,false)` → `ai.a(ba[],D)` | `[i16 0]` 空 |
| 32768 | 15 | `ai.f(dis)` 贴图 | `[u8 0]` 空 |
| 65536 | 16 | `ai.i(dis)` | `[u8 0]` |
| 131072 | 17 | `ai.h(dis)`+`ai.a(dis,false)` | `[u8 0][u8 0]` |
| 262144 | 18 | `ai.l(dis)` + `bo.a(4)` | `[u8 0]`（依赖 bit13 已初始化 co.m） |
| 524288 | 19 | `ai.k(dis)` + `bo.a(8)` | `[u8 0]` |
| 0x100000 | 20 | `ai.j(dis)` 资源 + `bo.a(2)` | `[u8 0]` ★状态37必需 |
| 0x200000 | 21 | `ai.v(dis)` 公告 | `[u8 0]` 空字符串数组 |
| 0x400000 | 22 | `ai.i(dis)`（同 65536？） | `[u8 0]` |
| 0x800000 | 23 | 倒计时 | `[i32 0]`（≤0 跳过） |
| 0x1000000 | 24 | `bl=true` | 无载荷 |
| 0x2000000 | 25 | `ai.g(dis)` | `[u8 0]` |
| 0x4000000 | 26 | 时间戳 | `[i32 0]`（≤0 跳过） |

**已知闪退根因链**（11-29 堆栈实证）：

```
ai.z(bn) 含 0x40000 → bo.a(4) → co3.m.length
→ co.m 为 null（ba[] 未初始化）→ NPE → bi.run catch 吞掉 → notifyDestroyed
```

修复：flags 含 bit13（8192）→ ai.n case 8192 → `D.a(empty ba[])` → `co.m = new ba[0]`。

当前 flags = `0x613AF0A`（101953290），含 bit13。测试 29/29。

### APK 真实美术资源替换（12-01）

用户提供参考 APK `DGWZGLGW_version_gh_WLhK6R_20260316094729 (1).apk`（lakoo.cn/rpg/empire 官方手游）。
关键发现：
- **`/m/6k` 与 J2ME JAR 的 MD5 完全相同**（`268513ec957a0212b7a32173374a79f8`, 81760B/45 张）
  → 内置瓦片集没有更多，主题贴图必然走服务端下发（印证 bit20/bit19 逆向方向）。
- `ani/1k` 索引：JAR 182 条 vs APK 372 条；APK 多出 `assets/ani/spr/`（34 PNG + 29 .fr）
  和 `res/drawable-mdpi/`（2707 PNG，UI 图标为主）。
- 从 APK 实抽 14 张资源到 `server/assets/real_*.png`（全转 P 模式带 PLTE）：
  - 地面 4 张：从 `world1-4.png` 世界地图按最小方差扫描裁出纯地形区（无海岸线/图标）
  - 装饰 10 张：spr 11163(建筑群) 11164(宝箱) 11176(传送门) 18755(巨龙) 513-516(宝石4色) 6000(NPC) + icon_castle(城堡)
- `world.js` 的 `PROP_CATALOG` / 默认地图 `resources` `props` 改为指向真实资源，协议编码层零改动。
- r=13 响应从 1761B 增到 15791B，内嵌 14 PNG / 14 PLTE，测试 53/53。

### 角色形象与原生地形逆向（12-01 23:15）

**角色形象（JAR 本地资源，服务端不下发）**：
- `ai.c(int modelId, byte type)` @ ai.java:1333 有完整映射表：
  `modelId → ani 文件号`，按 1000/2000/3000... 分段映射到 `/ani/20-37`。
- `/ani/1k` = `[u16 count=182][(i16 modelId, i16 offset)×182]` 稀疏索引（bM/bN @ ai.java:1296）。
- JAR 的 `ani/20-37` 是**裸 PNG 图集**（横排多帧），客户端 `ar.a()` + `v.a()` 本地解码。
  角色图集：`ani/20`(50x27 蓝衣男) `ani/21`(41x44 白衣女) `ani/34`(49x59 棕衣战士)；
  其余 22-37 是装备图标（盾/头盔/剑/弓/法杖/铠甲）。
- APK 版 `ani/33/34/21/37` 是 JAR 的 10-30 倍大（335KB vs 25KB）——手游版角色更精细，
  但被封装成伪装 OLE2 的损坏 ZIP，无法直接提取，J2ME 用 JAR 版即可。
- 18 张角色/装备图集导出到 `server/assets/characters/`。

**原生地形（替换糊的 world 缩略图裁切版）**：
- `/m/6k` 实际有 **45 张**瓦片（格式 `[u16 count][u16 len][PNG]×n`，每张 24px 单元），
  之前 TILE_CATALOG 只登记 9 种，漏了大量可用地形。
- 图鉴 `/tmp/m6k-indexed.png` 确认：#41 鹅卵石、#44 米色斜砖、#42 石砖、#2 沙地、#8 密草。
- 4 张地面资源 `real_ground_*.png` 改为从原生瓦片提取平铺（96x48），
  清晰度远超之前从 world 缩略图裁切的版本。11 张精选瓦片另存 `server/assets/tiles/`。
- 测试 53/53；r=13 18418 字节，14 PNG。文件名不变，world.json 无需改。

### ap 装饰未显示：根因与搁置决定（12-01 23:35）

已验证正确的部分：co 场景 8 个 ap（id 9001-9007 / frame / gx,gy）按 `co.a(dis)` @ co.java:563
逐字节解析正确；bit19 `ai.k` 段的 count/mask/PNG 载荷按源码格式编码正确；PNG 带 PLTE + tRNS 结构正常；
客户端未发额外资源请求（说明它认为 co.w 已填充）。

未修根因：`ar.a(n, "/building/", byArray, ...)` @ ar.java:960 传入的 `byArray`（= co.w[id][frame]）
并非当裸 PNG 使用——`ar.a(DataInputStream,...)` @ ar.java:711 会先读 `[u8 帧数]`、
每帧 `[u8 k][i16 id]`，再读动画段/脚本段；缺少这套头会解析失败，`ap.j` 保持 null，
`r.a()` @ r.java:36 直接 return，装饰不绘制。真正修复需补完整 ar 动画描述协议，
并在 `ai.h` 准备可复用的 ar 对象——非字节级小修。

**决定：用户 12-01 明确 ap 装饰先搁置。** 地形（原生瓦片）与角色形象（ani/20-37）已修好并固化。

## 十六、四大架构逆向（12-03）

用户要求跳出移动问题，系统性逆向其他框架。产出四份架构文档：

| 文档 | 内容 |
|---|---|
| `analysis/character-architecture.md` | 实体层次(bx/bv/am)、外观→形象链路、装备槽、**角色白板根因** |
| `analysis/render-architecture.md` | 渲染管线(co/v/bo/ar)、L 展开表、viewport、静态资源表 |
| `analysis/map-switch-architecture.md` | aJ/mapId、r=13 请求构造、递进表 ai.z、换图触发链 |
| `analysis/quest-architecture.md` | **无独立任务系统**，任务=NPC 对话脚本；r=45/46/47 实为雇佣兵/竞技场 |

### ★ 角色白板根因（12-03）

外观字段 `bt`(性别)/`bu`(职业)/`bv`(种族) **不在 bit1 player 段**（`ai.n` @ ai.java:3366 不读），
而在 **bit256 的 bx[] 列表**（`ai.a(dis,Vector)` @ ai.java:2278-2296）。
服务端 `handlers.js:143` 的 bit256 回空 `i16(-1)` → 外观全 0 → `bx.a(0,0,0,...)` 构造不出 ar → 白板。
修 `playerEntity` 无效，必须在 bit256 返回带外观的 bx[]（数据已在 accounts.json 的 race/gender/klass/face）。

### 移动问题：暂缓

`ce.c(dir,bk)` @ ce.java:636 生成 type2 移动命令（抓包 `F0/F1/F2/F3` 已证实发出），
`ai.a(w,h,bp,bq,dir)` @ ai.java:1570 是边界检查。试过把 spawn 从(100,100)移到(192,144)——
但 (8,6) 恰是水塘中心，改错；现为 (48,48)=格子(2,2) 纯草地。能否移动仍待用户实测，不再深挖。

## 十七、P0/P1/P2 落地（12-03 11:10）

用户要求把角色白板、背包、多地图三项全部实现。

### P0 角色白板（bit256）
- 新增 `protocol.js:bxListResponse()`：按 `bx.a(dis,1)` @ bx.java:836 + `ai.a(dis,1)` @ ai.java:3615 字段序列编码。
  ★ 外观位域在 `bx.i(by2)` @ bx.java:577：`bt=by2>>7&1, bv=by2>>4&7, bu=by2&0xF`，
  **不是** bx.java:73 那个只解 `a&3` 的重载（之前文档写错，已修正）。
- `accounts.js` 加 `findPlayer(id)`；`handlers.js` 的 bit256 从空 `i16(-1)` 改为按请求 pid 查外观。
- 字节验证：41B 完全消费，race=3/klass=6 位域正确。

### P1 背包/物品（bit16 + r=20）
- 新增 `protocol.js:inventorySegment()`：按 `ai.c(dis)` @ ai.java:2806 + `ai.b(dis)` @ ai.java:2667
  编码 `[u8 count][bu×n]`，bu 公共头 + `w()`==2（r=0 普通物品）完整字段。
- `world.js` 默认地图加 `inventory[]`（3 件测试物品：红宝石/绿宝石/大树种子）。
- bit16 从 `u8(0)` 改为 inventorySegment；r=20 返回物品列表。字节验证 83/83 完全消费。

### P2 多地图
- `world.js` 新增 `secondMap()`（mapId=2「荒村外域」，独立 grid/spawn/npc/props），
  `defaultState()` 返回两张地图，`#load()` 两处 fallback 都改用它。
- handleMap 已按请求 `map=` 分流（原有逻辑），响应头 n3 与请求一致。
- 端到端：map1 n3=1 含商人，map2 n3=2 含荒村长者；map2 装饰少 → 按下发 6 PNG（按需，正确）。

**测试 58/58**（新增 P0/P1/P2 各若干断言）。服务端 8090 在线。

### P1 补充：bit16 必须主动加入 BASE（12-03 11:12）

发现并修复：`BASE` 原本不含 bit16(65536)，客户端基础段位 `b=2304` 也不含它 →
**背包段从未下发**，`world.inventory` 白做了。

- bit16 不在 `ai.z` 递进表 bA 前 4 项（256/0x100000/0x6008600/262144）→ 主动带不会触发额外请求。
- 修复：`BASE = 2|8|256|2048|8192|0x10000|0x100000|524288` = `0x19290A`。
- 逐段消费验证：响应 18743B，bit16 段 286B（3 物品），**18743/18743 完全消费，无错位**。

段顺序（ai.n 按 bit 升序）：player(124) → npc(76) → bx[](41) → co(294) → ba1(2) → **背包(286)** → fra(8380) → res(9507)。

## 十八、端口/地址统一走环境变量（12-03 12:30）

**起因**：`chaoerp-web-1` 容器映射了 `127.0.0.1:8090->8080`，
MicroEmulator 连 8090 打到 nginx（Content-Length 1816）→ "网络无响应"。
我们的 node 绑 `*:8090` 但 `127.0.0.1:8090` 被 Docker 抢走。

**改动**：默认端口 8090 → **18790**（生僻，避开常见占用），全部地址读环境变量：

| 变量 | 默认 | 作用 |
|---|---|---|
| `EMPIRE_BIND_HOST` | `127.0.0.1` | 服务端监听地址 |
| `EMPIRE_SERVER_PORT` | `18790` | 监听端口 + 客户端连接端口 |
| `EMPIRE_SERVER_HOST` | 同 BIND_HOST | patch 进 JAR 的主机 |
| `EMPIRE_SERVER_HOST_ADDR` | 自动拼 host:port | 直接指定完整地址（优先级最高） |

涉及文件：`config.js`(新增 `publicAddr`)、`handlers.js`(r59/r60 地址)、
`protocol.js`(zoneAddr)、`jar-service.js`(动态 patch)、`patch-jar.mjs`、
`patch-av-static.mjs`、`microemu.sh`、`server.sh`、`e2e.sh`、`deploy-site.sh`、
`verify-response.mjs`。新增 `.env.example` 作为统一配置入口。

**验证**：不设任何环境变量时 patch 自动生成 `http://127.0.0.1:18790/m/h?`；
`r=59` 下发地址也是 `127.0.0.1:18790/m/h?`；r=13 18743B、flags=0x19290a、背包含物品。测试 59/59。

### 补充：配置改走 .env 文件（12-03 12:40）

用户要求的是 **`.env` 文件**，不是系统环境变量（不用 export）。

- 新增 `.env`（生效配置）+ 保留 `.env.example`（模板），两者已加入 `.gitignore`。
- `tools/microemu.sh` / `server.sh` / `e2e.sh` / `deploy-site.sh` 开头统一插入加载片段：
  逐行解析 `KEY=VALUE`，跳过注释空行，**已有系统环境变量则不覆盖**。
- 优先级实测三档：只读 `.env` → 18790；`.env.local=19999` → 19999；`EMPIRE_SERVER_PORT=28888` → 28888。
- 实测启动：`bash tools/microemu.sh /tmp/empire-zh-18790.jar` →
  「服务端 :18790 在线 ✓」+ `openJar` 成功，模拟器正常拉起。

## 十九、客户端「网络无响应」三层根因（12-05）

现象：点登录就报「网络无响应.重试0」，但服务端 curl 一直 200。
真正原因是**三个独立问题叠在一起**，逐层排除：

### 第一层：服务端根本没在跑
12-03 的后台进程已结束；`server.sh start` 用 `nohup` 脱离终端，在当前环境会被立即杀掉
（日志正常但进程秒退）。判断方法：`lsof -iTCP:<port>` 无监听，但 `.server.pid` 有旧 pid。
→ 改用受支持的后台方式启动。

### 第二层：Java 系统代理劫持
```
Java TCP 连 18790: OK          ← 底层通
http.proxyHost=127.0.0.1
http.proxyPort=7897            ← macOS 系统代理(Clash)，Java 自动读取
socksProxyHost=127.0.0.1
```
MicroEmulator 是 Java 程序，`HttpConnection` 把 `http://127.0.0.1:8910` 也送去 Clash，
代理不回 J2ME 要的字节流 → 报网络无响应。curl 不走 Java 代理，所以一直"看起来正常"——
这是前面长期误判的根本原因。
→ `tools/microemu.sh` 的 java 启动加：`-Djava.net.useSystemProxies=false`
+ 清空 `http/https/socksProxyHost` + `nonProxyHosts`。

### 第三层：RMS 缓存旧区服地址（决定性）
`~/.microemulator/suite-Empire656HandlerUI/mmo2.rs`（RMS 记录 "mmo2"）里存着：
```
Local / 127.0.0.1:8090/m/h?    ← 旧地址，优先级高于 JAR 里的 patch 默认值
```
`av.g()` @ av.java:887 从 RMS 读 `av.d/av.e/aX`；**RMS 为空则直接 return，aX 保持 null**
→ `bi.java:3675` 的 `av.a(av.d, av.aX)` 返回 -1 → 报错 return，**请求根本不构造**。
所以删 RMS 反而更进不去（这点走了一次弯路）。

正确修法：**等长替换**。原地址 `127.0.0.1:8090/m/h?` 是 19 字节，
选 4 位空闲端口 **8910** → `127.0.0.1:8910/m/h?` 同样 19 字节，
总长 132 字节不变，RMS 的长度字段全部不用动，零风险。

### 根治：服务端多端口监听
客户端 RMS 里可能长期残留某个端口，单一端口对不上就"连错服务"。
`config.js` 加 `extraPorts`（`EMPIRE_SERVER_PORTS=18790`），`index.js` 用同一 handler
同时监听 -> 8910 主端口 + 18790 额外端口都通，RMS/JAR 用哪个都能连。

**验证**：抓包 15 条 Java 请求，r=12 心跳每 10 秒稳定；截图确认角色有形象（P0 生效）、
地形有纹理。测试 60/60。当前：`.env`/JAR/RMS 三方对齐 8910，服务端双监听 8910+18790。

## 二十、人物属性激活（12-05 17:40）

现象：进游戏后 HUD 显示 Lv0、HP/MP/EXP 三条 bar 全空。用户判断「人物对象激活不完整」——正确。

### HUD 数据源（证据 v.java:1453-1478）
```
等级 = "Lv" + bv.bw                                    @ v.java:1453
HP 条 = bv.c(0) 当前 / bv.c(2) 最大                    @ v.java:1462
MP 条 = bv.c(1) 当前 / bv.c(3) 最大                    @ v.java:1468
EXP条 = bv.c(11) 当前 / bv.c(80) 最大                  @ v.java:1476
```

### bv.c(byte) 字段映射（bv.java:210）
| 参数 | 返回 | 含义 |
|---|---|---|
| 0 | `U` | 当前 HP |
| 1 | `V` | 当前 MP |
| 10 | `bw` | 等级 |
| 11 / 80 | `W` / `X` | EXP 当前 / 最大 |
| 4 | `N` + `k(1)` + `c(,73)` + **`bN.c(1)`** | 力量 |
| 5 | `O` + `k(2)` + `c(,74)` + **`bN.c(2)`** | 体质 |

### ★ 关键：属性计算依赖 bN（am 对象）
`bv.c(2)/c(3)/c(4)/c(5)` 全部有 `if (this.bN != null) by += this.bN.c(n)`。
`bN` 由 **bit16** 填充（`ai.n` case 16 → `ai.g.bN = am2`）。
我们此前 bit16 未进 BASE → `bN = null` → 基础属性全算成 0 → 血量/等级激活不了。

**结论：P1（背包）不是可选功能，是人物属性激活的前提。**

### 修复
1. `playerEntity` 填值：`U=hp(100)` `V=mp(50)` `bw=level(1)` `W=exp(0)` `X=expMax(100)`，
   N/O/R/S/Q 基础属性 = 10（可由 `world.json` 的 `maps[].player` 覆盖）。
2. `BASE` 加 bit16 → `flags = 0x19290A`。
3. 验证：r=13 18743B，`HP=100 MP=50 Lv=1 EXP=0/100 力量=10 体质=10`，背包含物品。
4. 测试 60/60。

## 二十一、进游戏退回登录 + 选人页 0 级（12-05 17:58）

### 问题1：一进游戏退回登录页（循环 r=60→r=65→r=13→r=60）
日志实证（09:56:43 起每 2 秒一轮）。对比 09:39 那次（旧服务端，不含 bit16）心跳正常，
定位为 **bit16 真实物品段导致 `ai.n` 解析错位**：
`inventorySegment()` 的 `bu` 字节虽经单条 83B 自验，但与客户端 `ai.b(dis)` 未逐字节对齐，
错位后后续 bit19/bit20 段全乱 → `ai.n` 异常 → 客户端退回登录。

**关键发现（不用塞物品也能激活属性）**：`ai.n` case 16：
```java
Vector vector = ai.c(dis);   // count==0 时返回「空 vector」，不是 null
am am2 = new am(g); am2.a(vector); ai.g.bN = am2;   // ← bN 仍被创建
```
所以 bit16 只发 `u8(0)` 就能让 `bN != null`，属性加成链路（`bv.c(2)/(4)/(5)` 里的 `bN.c(n)`）能跑，
且完全不触碰 `bu` 解析。已改为 count=0，真实物品留 TODO。

### 问题2：选人页显示 0 级
r=60 的角色列表解析器是 `ai.d(DataInputStream)` @ ai.java:2856：
```
每角色: bk(i32) bl(UTF) bz(i32) bA(i32) by(i32) 外观位域(u8) ★bw=等级(u8) bf(u8)
```
我们的字段数一直是对的，但倒数第二个 `u8` 写死 0 —— 那正好是 `bw`（等级）。
选人页显示走 `br.java:121: av.d(586) + ": " + l2.k`，以及 `v.java:1453: "Lv" + bv.bw`，都读这个值。

修复：`handlers` 的 bxList 带 `level/bz/bA/by/bf`，`protocol` 的 bxBuf 下发 `u8(level)`。
验证：r=60 → 角色19 等级=1、角色20 等级=1。

（另：r=63 是单角色进图协议 `ai.E(byte[],Vector)` @ ai.java:5688，字段同样有 bw 等级，
`bz.bg = bz.b(true)` 会构造形象，`K = id` 标记当前角色 —— 这条链路后续接入。）

## 二十二、装备页紫方块 / ani/spr 资源缺失（12-05 18:10）

现象：装备页面（角色立绘 + 周围装备槽）所有槽位显示紫色方块，下方物品列表区大片空白。

### 根因：JAR 完全缺 `/ani/spr/` 目录
```
build/empire-zh-local.jar  ani/spr/* → 0 files
APK                        assets/ani/spr/* → 82 files
```
装备/精灵图标走 `bi.java:3855`：
```java
bx.bh = bt == 0 ? ar.a("/ani/spr/", bi.l[bv-1], bx) : ar.a("/ani/spr/", bi.m[bv-1], bx);
```
`ar.a(path,id,bx)` 会 `getResourceAsStream("/ani/spr/<id>.fr")` + `.png`；
目录不存在 → 加载失败 → 画默认紫方块。

### 修复：把 APK 的 ani/spr 全量注入 JAR
82 个文件 = 29 `.fr`（帧数据）+ 34 `.png`（图）+ 19 `.spr`（npc_5481/9011…/eff_jump）。
```
cd /tmp/spx-work && zip -q -r <jar> ani/spr
```
验证：JAR 内 `ani/spr/*` 共 82 条、逐个比对零缺失、`unzip -t` 无错、
URL 仍为 `127.0.0.1:8910/m/h?`、总条目 260 files。

关键图标均就位：`513.png/514.png`（world.json 里红宝石/绿宝石用的 id）、`10090.png`（274B 小图标）。

### 待观察
- 装备槽若**仍**是紫方块 → 不是资源问题，而是 `bx.bO = new bz[28]` 装备槽数组未填充（bi.java:3705/6164 初始化），需查槽位数据来源。
- 下方物品列表大片空白：bit16 当前下发 count=0（空背包），列表空属预期；真实物品待 `bu` 字节对齐后开启。

## 二十三、协议全图（12-05 19:45）

用户指出我此前是"打补丁式"分析（现象→猜→试），要求先出全局矩阵。
产出 `analysis/protocol-matrix.md`：65 个 r 命令 → `bi.b(byte[])` @6811 的 77 个 case
→ 对应 `ai.*` 解析器（含行号）→ 填充的数据对象 → 触发的界面 → 服务端现状。

### 核心结论
1. **UI 只读三个对象**：`bv`(玩家) / `am`(背包) / `bx`(实体)。65 个协议只是往这三个里填数据的手段。
2. **渲染链路已通**（地图/形象/HUD/等级/背包框），剩余全是**数据缺失**，不是协议缺失。
3. **`bu` 是唯一单点瓶颈**：补它 → 背包/装备/物品详情/属性加成/商店 5 个界面同时活。
4. 任务(`bm`,`ai.o`@3750)/商店农场(`cs`,`ai.p`@3798)/国家(`bf`)/充值(`cf`) 的**协议结构可逆向，
   但内容（任务文本、商品表、国家规则）必须来自真实服务端样本**——纯逆向拿不到语义。

### 槽位规则（已确认）
`am.a(bu)` @ am.java:39 按 `bu.i` 直接放槽位：
`b[0..19]`=装备区、`b[20..49]`=背包区(3页×10)、`am.h=f*10+20-1`。
物品 `i=0` 会落进装备槽 → 背包列表为空（12-05 曾踩此坑）。

### 对象业务含义（看各自引用的 UI 文本推断）
| 类 | 引用文本 | 含义 |
|---|---|---|
| `bm` | 完成(324)/领取(954) | 任务/成就 |
| `cs` | 需求等级(252)/黄金(397)/升级(559)/农场点(929) | 商店/农场/建筑 |
| `bf` | 查看详细(124)/公告(336)/国家(683) | 国家/公告 |
| `cf` | 充值(0)/系统(26) | 充值/系统 |

## 二十四、bu 结构全开放（12-05 19:50）

按 `analysis/protocol-matrix.md` 的 P0 结论，把 `bu`（物品）的 5 个分支全部开放到 world.json。

### 5 个分支（由 `type`(原名 r) 经 `bu.w()` @ bu.java:942 决定）
| type | 分支 | 独有字段 |
|---|---|---|
| 28 | case5 叠加 | `a` |
| 27 | case3 时效 | +`U` +`L M N O` |
| 12–25 / 36 | case1 装备 | +`L M N O` |
| 29–31 / 35 | case4 材料 | 仅 `D E F G a T U` |
| 其他 | case2 普通 | +`P` |

### 实现
`inventorySegment()` @ protocol.js：语义名优先、原名兜底（`id` 等价 `l`、`slot` 等价 `i`），
逐字段按 `ai.b(dis)` @ ai.java:2667 的读取顺序写。

### ★ 测试抓到的真 bug
```js
const f = i16(pick(it,'f','f'));   // i16() 返回 Buffer！
if (f > 0) ...                     // Buffer 比较恒不可靠
```
服务端没写 `g/h`，客户端按 `f>0` 去读 → 越界。已改为先取数值再写。
**教训**：写字节的函数不要在判断条件里直接用返回值。

### 槽位规则（踩过两次）
`am.a(bu)` @ am.java:39 按 `slot` 直接放：`0-19` 装备区、`20-49` 背包区、`50+` 仓库。
背包物品 `slot` 必须 ≥20，否则看界面是空的。

### 验证
7 个用例逐字节对照全部「完全消费」：case2 / case5 / case4 / case1 / case3 / case1+f>0 / case2+f>0。
整条 r=13 响应 18768/18768 完全对齐（含 3 件物品：2 背包 + 1 装备）。
测试 62/62。字段手册见 `analysis/bu-schema.md`。

## 二十五、批量逆向第一批：5 个协议（12-05 20:00）

用户要求"大规模批量、不要停"。按 protocol-matrix.md 一次性实现并验证 5 个协议：

| r | 解析器 | 响应结构 | 验证 |
|---|---|---|---|
| 107 | `ai.o` @3750 → `bm` | `[107][i16 status][u8 mode][i16 n]` + 每条 `a(i16) b(u8)`，mode=1 追加 `c d e(UTF×3) f g h i m j k l n`，否则只 `n(UTF)` | 203B，含「初次狩猎」 |
| 20 | `ai.x` @4613 → `be` | `[20][i16 status][u8 count]` + 每条 `a(u8) c(UTF) b(i32)` | 49B，含「红宝石」 |
| 27 | `ai.r` @3961 → `bf` | `[27][i16 status][u8 mode][i16 n]`，mode1 每条 `a(i32) b(UTF) c(i16) i(i16)`，mode2/3 每条 `3×UTF` | 38B，含「野狼」 |
| 23 | `ai.s` @4080 → `l.a(dis,by,false)` @31 | `[23][i16 status][u8 by3][u8 nArray][i16 s2][i16 s3][u8 n]` + 每条 `b(i16) d(UTF) k(u8)` | 44B，含「青铜宝箱」 |
| 24 | `ai.t` @4109 | 只有 `[24][i16 status][u8 by3]` | 4B |

### ★ 修正一个早前的错
r=20 之前用 `inventorySegment`（bu 结构）是错的——它的解析器是 `ai.x` → **be** 结构 `{a(u8) c(UTF) b(i32)}`，
不是 bu。已改成 `beListResponse`。

### 数据入口（world.json 每张地图）
```json
"tasks":        [{"a":1,"b":1,"c":"初次狩猎","d":"击败 3 只野狼","e":"村外草原","h":"经验 +100","n":"进行中"}],
"listItems":    [{"a":1,"c":"红宝石","b":1}],
"battleReports":[{"a":1,"b":"野狼","c":12,"i":1}],
"list23":       [{"b":1,"d":"青铜宝箱","k":0}],
"list23Type":   0,
"list23Head":   [0,0,0]
```

测试 63/63。服务端双端口（8910+18790）在线。

## 二十六、批量逆向第二批：邮件（12-05 20:10）

| r | 解析器 | 响应结构 |
|---|---|---|
| 43 | `ai.j(byte[],Vector)` @2468 → `aq` | `[43][i16 status][u8 n]` + 每条 `a(i32) b(u8) c(UTF) e(i16) f(i16) g h i(i32×3)` **`_丢弃(i32)`** `j(UTF) k(i16)` **`_丢弃(i32)`** `l(UTF) m(i16)` **`_丢弃(i32)`** `n(UTF) o(i16) p(u8) d(UTF) q(i32)` |
| 44 | `ai.k(byte[],Vector)` @2515 → `int[12]` | `[44][i16 status]` + `u8, i16×6, i32×3, u8×2` |

**坑点**：`ai.j` 的结构里有 **3 个「读后丢弃」的 i32**（源码 `((DataInputStream)object).readInt();` 没有赋值）。
漏写这 3 处会导致条目边界错位——这是纯看字段赋值列表抓不到的，必须读原始 read 顺序。

数据：`world.json` 的 `mails[]` / `mailDetail[12]`。

### 本批累计 7 个协议全部验证
```
r=20  49B 红宝石      r=23  44B 宝箱      r=24   4B 头
r=27  38B 野狼        r=43 235B 邮件      r=44  30B 详情
r=107 203B 任务
```
测试 65/65。双端口在线。

## 二十七、批量逆向第三批：实体列表（12-05 20:20）

| r | 解析器 | 结构 |
|---|---|---|
| 45 / 47 | `ai.e` @2262 → `ai.a(dis,Vector)` @2281 | `[r][i16 status][u8 ?][u8 count]` + 每条 **44 字段 bv 实体** + 嵌套 `bz[]`(ai.q) + `aq[]`(int[]) |
| 46 | `ai.d(byte[],Vector)` @2235 | `[46][i16 status][u8 ?][u8 count]` + 每条 `bk(i32) bl(UTF) bu(u8) bw(u8)` |

### bv 实体字段顺序（2281）
`bk ba bj bl(UTF) bv bu bt bw bz by U V aC aD i j k l s t u m n o p q r v w x y z A B aa aj ag ah ai al ak(UTF) _(丢弃 i32) bzN[] aqN[]`

### ★ 两个坑
1. **`bv/bu/bt` 是三个独立 `readByte()`，不解位域**。
   r=60 的角色列表用 `bx.i(by2)` 位域打包（bt=bit7/bv=bit4-6/bu=bit0-3），
   但 bv 实体这里客户端直接读三个字节。两处不能混用——我第一版写成位域，长度对但值错。
2. **列表头是 4 字节**：`r(1) + status(2) + ?(1) + count(1)` → count 在 offset 4，不是 3。
   测试里踩了一次。

### 累计 10 个协议全部验证
```
r=20  49B 红宝石    r=23  44B 宝箱     r=24   4B 头      r=27  38B 野狼
r=43 235B 邮件      r=44  30B 详情     r=45 303B 雇佣兵甲 r=46  45B 简表
r=47 154B 竞技对手  r=107 203B 任务
```
`bvEntity` 单实体 149B（200 有值时），字段值已对拍（种族/职业/性别/等级/HP/MP/maxHP/maxMP）。
测试 67/67。双端口在线。数据入口：`mercenaries[]` / `arena[]`。

## 二十八、批量逆向第四批：玩家搜索（12-05 20:35）

关键修正：r=25/26 的入口**不是** `ai.q(DataInputStream)`（那是内部 bz 解析），而是：

| r | 真实入口 | 结构 |
|---|---|---|
| 25 | `ai.q(byte[],Vector)` @3869 → `p` | `[25][i16 n]` + 每条 `a m(i32×2) i(UTF) n(i32) e d(UTF×2) j k l(i32×3) h(UTF) o(i32) bl(bool)` |
| 26 | `ai.c(byte[])` @3919 → `p` | `[26][i16 n]` + 每条 `a(i32) b(UTF) c(★i64/readLong) d e(UTF×2) f g(u8×2) h i(UTF×2) j k l m n o(i32×6) p q(i16×2)` **+ 尾部 `bc = readInt()`** |

### 三处容易漏的点
1. **`c` 是 `readLong()` = 8 字节**，不是 4。
2. **循环结束后还有 `bc = readInt()`** 4 字节。
3. **r=25 的 count 前没有 `<0` 判错误分支**（r=26 有）。两者不对称。

数据：`playerSearch[]` / `playerDetails[]` / `playerDetailTail`。

### 累计 12 个协议 / 27 个 register（65 中占 41%）
```
r=20  49B   r=23  44B   r=24   4B   r=25 131B 勇士甲/法师乙
r=26  89B   r=27  38B   r=43 235B   r=44  30B
r=45 303B   r=46  45B   r=47 154B   r=107 203B
```
测试 69/69。双端口在线。

## 二十九、r=85 国家成员 + 国家系统评估（12-05 20:50）

### r=85（`ai.A(byte[],Vector)` @ ai.java:5040）
```
[u8 85][i16 n][i32 J] + 每条 bk(i32) bl(UTF) bw(u8) bu(u8) bI(u8) bM(u8)
```
两个关键点：
1. **`J`(i32) 在循环之前**——即使 n=0 也必须发（空列表响应 7 字节）。
2. **条件字段**：`if (av.aQ == 3 || av.aQ == 4) bx2.bz = readInt()`。
   `av.aQ` 默认 0（av.java:1686），只在用户点特定菜单后变 3/4/5（bi.java:11979-11991）。
   默认路径不发 bz；若客户端处于 aQ==3/4 时打开此列表会错位——**已知边界，未解**。

### 国家系统其余 5 个协议：评估后暂缓
| r | 入口 | 复杂度 |
|---|---|---|
| 83 | `ai.a(byte[],Vector)` | 需确认重载 |
| 84 | `ai.a(byte[],Vector,Object)` @5002 | 三参数 |
| 87 | `ai.D(byte[],Vector)` | 待读 |
| 88 | `ai.b(byte[],Vector)` → `cf` | 17 字段 + `readLong`×2 + 条件嵌套 `ai.b(dis)` |
| 89 | `ai.c(byte[],Vector,StringBuffer)` @2824 → `bz` | 嵌套 `ai.q(dis)` + 3×i32 |

**暂缓理由（判断，不是偷懒）**：
- 这 5 个都是国家系统的**操作/详情**接口，没有国家数据时响应必然是空壳；
- `cf`/`bz` 的字段语义（国家规则、税率、建筑）**必须真实样本才能确定**，硬填假值会让 UI 显示错乱；
- 相比之下 r=41/42（好友）、r=28（状态查询）、r=21（战斗）**不依赖建国**，价值更高。

### 累计 13 个协议 / 28 register（43%）
```
20 23 24 25 26 27 43 44 45 46 47 85 107   —— 全部验证通过
```
测试 70/70。双端口在线。

## 三十、r=28 操作确认 + 批量收尾（12-05 21:00）

### r=28（`ai.b(byte[])` @ ai.java:3901）
```java
readByte();                  // 28
s2 = readShort();            // status
av.bi = readUTF();           // ★ 无条件读！在 if (s2<0) 判断之前
if (s2 < 0) return s2;
by2 = readByte();            // code
return by2;
```
结构：`[u8 28][i16 status][UTF msg][u8 code]`

**坑点**：`readUTF()` 在错误判断**之前**无条件执行。若按常规「先判 status 再读消息」写，
成功路径会漏 UTF 导致错位。code 语义（bi.java:6863 switch）：
`1/2/3…` 触发客户端确认框或状态变更，`0` 走 default 不动作。我们返回 `('',0,0)`。

### 批量阶段收尾：14 个协议全部验证
```
r=20  49B   r=23  44B   r=24   4B   r=25 131B   r=26  89B
r=27  38B   r=28   6B   r=43 235B   r=44  30B   r=45 303B
r=46  45B   r=47 154B   r=85   7B   r=107 203B
```
HTTP 200 + 类型匹配 14/14，测试 71/71，双端口（8910+18790）在线。

### 覆盖
28 → 31 个 register（含重复 handler 复用），65 个 r 命令中已实现 14 个独立 + 已有基础链路。
剩余未做：`r=41/42` 好友、`r=21` 战斗、`r=22` 物品操作、`r=33/35/36/30` 商店族、
`r=83/84/87/88/89` 国家族、`r=90-99` 商城/农场、`r=80/79` 系统消息。

**判断**：继续堆协议结构的边际收益在下降——剩下的都需要真实数据才有意义。
真正的瓶颈已从「协议不通」变成「没有内容」。

## 三十一、全命令覆盖 + 分发器纠错（12-05 续）

> 本轮把「已注册 handler」推到 **65/65 个请求命令**，并按 `bi.b(byte[])`
> 主分发器（`decompiled/bi.java:6811-8399`）逐 case 核对了解析器映射。
> 之前有 4 个命令把 case 号看串了，已纠正。

### 31.1 ★ 分发器纠错（影响实际显示）

| r | 之前实现 | 实际分发器 | 纠正 |
|---|---|---|---|
| 15 | 空 payload | `case 15/106 → ai.a(byte[],Vector,StringBuffer)` @4476 | 完整结构：`[i16 命令数][背包][技能][bx实体][u8 额外]` |
| 43 | aq 列表（当邮件） | `case 43 → ai.j(byte[],StringBuffer)` @5757 → `ai.a(dis,true,false)` @3632 | 宠物/角色**详情实体** |
| 44 | int[12]（当邮件详情） | `case 44 → ai.k(byte[],Vector)` @2515 → int[12] | 结构不变，语义=宠物属性详情（bd 窗口） |
| 47 | bv 实体列表 | `case 47 → ai.j(byte[],Vector)` @2468 → aq | 结构不变，语义=**竞技场对手列表** |
| 76/108 | 空公告 `[r][u8 0]` | `case 76/108 → ai.d(byte[])` @4027，status 是 **i32** | 商店/商人列表（cb 条目 + 三段时间字段） |

r=15 的旧空包会让解析器 EOF 异常返回 -1；r=76/108 旧结构连 status 都读不全。
这两处即使不闪退也一定报错，属于本轮修掉的实质问题。

### 31.2 第六/七/八批：新增命令

| r | 解析器 | 结构要点 |
|---|---|---|
| 41 | `ai.p(byte[])` @5651 | bx 详情 + aA/bI/ar/aH/aE/aF + 背包 |
| 40 | `ai.B` @5536 | `[i16 n]` + 每条 `bx.a(dis,3)` + bM |
| 42 | `ai.y` @4788 | `[u8 类型][u8 n]` + bu（槽位 i>=50） |
| 55 | `ai.C` @5561 | 每条 bk(i32)/bl(UTF)/bz(i32) |
| 79 | `ai.c(byte[],Vector,StringBuffer)` @2824 | status=i32；每条 bz + u8 + 3×i32 |
| 80 | `ai.g` @4729 | **status=i32**；bu + 3×i32 |
| 105 | `ai.p(byte[],Vector)` @3798 | 模式 1/2/3；cs.a(dis) @cs.java:131 |
| 83/84/87 | `ai.a(bf)` @4918 / `ai.a(Vector,int[])` @5002 / `ai.D` @5587 | 国家文本/成员/属性 |
| 88/89 | 2 参 `ai.b/ai.c` @4155/4170 | `[i16 status][UTF msg]` |
| 93 | `ai.a(Vector,byte[])` @6345 | bu + i32 + 丢弃 UTF + u8 + 3×i32 |
| 94 | `ai.q(byte[])` @6408 | i32 + u8 + i16 + 命令 + 可选 bu |
| 95 | `ai.G` @6458 | 按 u8 模式读 UTF c / UTF b / 两者 |
| 96 | `ai.H` @6495 | 模式 0 列表 / 模式 1 单条 |
| 97/98 | `ai.a(byte[])` @2592 / `ai.a(byte[],StringBuffer)` @2612 | i32 结果码 |
| 77/81/92 | `ai.l(byte[])` @4586 / `ai.u` @4185 / `ai.k(byte[],StringBuffer)` @6333 | 81 的 count 在 status 位置 |
| 48/49/51/52 | `ai.i/m/n/l(...Vector)` | 排行/竞技场 |
| 30/36 | `ai.m(byte[])` @4835 | 头部 + `ai.o(dis)` + `ai.u(dis)` |
| 50 | `ai.f/h/g(...Vector)` @2354/2407/2376 | 按 bi.C 三分支（type 0/1/2+） |
| 35 | `ai.z(byte[],Vector)` @4876 | 头部 + `ai.p(dis)` @3442 内联 bv[] |
| 54 | `ai.g(byte[])` @4280 | UTF au + 角色列表（无 bF） |
| 64 | `ai.F(...Vector)` @5723 | `[i32 角色 id]` |
| 66/67 | `ai.f(byte[])` @4206 | 与 r60 同构，仅响应头不同 |
| 69 | `ai.b(byte[],Vector,StringBuffer)` @6314 | `[i32 n][bytes]` |
| 91 | `ai.a(byte[],Vector)` @1702 | 模式 0/1/2/3 |
| 57/58/68/90 | `ai.i` @4337 / `ai.v` @4370 / `ai.h` @5411 / `ai.b` @1770 | 版本/会话/账号/切图 |

### 31.3 顺手发现的第二处映射陷阱

`case 20` 在分发器里是**双分支**：`ai.bg == 100` 时走 `ai.x`（be 列表），否则走
`ai.w` @4568 → `ai.b(dis, Vector)` @2631（cf 列表）。当前 handler 固定回 `be`，
只在 `ai.bg==100`（邮件/系统消息）路径正确；其它入口若出现需按请求 `type` 分流。

### 31.4 数据入口

`server/.data/world.json` 的每张地图新增（旧文件启动时自动补默认值）：
`profile / equipment / skills / warehouse / shopItems / shopFarm / merchants /
petDetail / skillDetails / itemDetails / auctions / gems / rank48 / arenaItems /
arenaDetail / rank52 / marriageInfo / marriageList / battleNpcs / battleStart`。

### 31.5 验证

- `server/test/protocol.test.js`：**111/111**，每条新响应都按客户端读取顺序逐字节消费到结尾。
- 所有 handler 的响应头 = 请求 r 号，与分发器 case 对齐。
- 剩余未验证的只是「内容语义」（真实商品/任务/国家文本），协议结构已全。

### 31.6 移动闭环（本轮新增的真实玩法）

之前 r=15 只存队列、回空包，移动完全是客户端本地动画。本轮接通服务端权威坐标：

- 命令语义（`ce.java:626/636`）：**type 1** = `ce.b(dir,bk)` 走一步；**type 2** = `ce.c(dir,bk)` 只转向。
- 方向映射（`cd.java:780-790`）：`0→x+1`、`1→x-1`、`2→y+1`、`3→y-1`；1 格 = 24px（`bx.java:583`）。
- `handleMove` 解码 `d` 后调用 `applyMoveCommands()`：type1 平移、type2 转向，
  按地图宽高夹取边界，写回 `world.spawn` 并落盘。
- `playerEntity` 的 **J/K/L** 现在写真实 x/y/dir（之前写死 0），增量 r=13 也带正确坐标；
  首次响应仍以 bit256 头部 n4/n5/n6 为准（解析顺序保证后者覆盖）。
- 实测：r=15 `d=00000013e2`（向南）后，下一次 r=13 头部坐标 `48,48 → 48,72`。

### 31.7 r=20 双分支

请求 `type` 会写进 `ai.bg`（`ai.a(int,byte,int)` @1934）：
- `type==100` → `ai.x`（be 列表，邮件/系统消息）
- 其它 → `ai.w` @4568 → `ai.b(dis,Vector)` @2631（cf 列表）
handler 已按此分流；未带 type 时默认 100 保持旧入口兼容。

### 31.8 验证（最终）

- `cd server && npm test` → **114/114**。
- 管理方式：`bash tools/server.sh {start|stop|status|logs}`（PID 文件，脱离终端）。
- 在线实测：8910/18790，r13 坐标随 r15 命令变化，r20 两分支长度/条目数正确。

### 31.9 追溯审计：又修 3 处早前结构错误

沿分发器逐个复核旧 handler 的解析器，发现并修正：

| r | 错误 | 正确 |
|---|---|---|
| 107 | 多写了一个 `i16 0` status，且 g 前多一个 `i16` | `ai.o` 的 `readShort` **就是条目数**：`[107][i16 count][u8 mode]`；g 是 `i32` |
| 24 | 只回 `[24][i16 status][u8 by3]` | `ai.t` 之后**必读** `l.a(dis,by3,true)` 一条记录（b/d/k/c/e/f/g/l/img 或 b/d/k/c/e/h/i/j） |
| 76/108 | status 固定 0 | 分发器 `if (status==0) 显示无商品`；有商品时必须 >0，才会打开 cc 商店窗口 |

这三处都是「测试按自造结构自洽通过、但和源码读取顺序不一致」的典型，已加回归测试。
另补两处「返回值驱动 UI」的语义：
- **r=93** 的 status 必须是 1/2/3（分发器用它选 `ao(87/88/89)` 列表界面），0 会走 `ao(0)`。
- **r=95** 的 by2 默认 1（同样选 `ao(87)`），0 会让 `var5_77` 未赋值。

**最终测试：115/115。**

## 三十二、实机退登录修复（12-05，堆栈实证）

用户以 `bash tools/microemu.sh build/empire-zh-local.jar` 启动，登录后立刻退回登录页
（抓包：r60→r65→r13→r60 循环）。给客户端 `ai.n` 的 catch 注入 `printStackTrace`
后拿到两段真实堆栈，逐一定位修复：

### 32.1 背包段位错：flag 16 ≠ 65536

```
java.lang.NegativeArraySizeException: -121
  at ai.i(...)
  at ai.n(...)
```

- 客户端 `ai.n` 的 `case 65536` 调用 `ai.i(dis)`（属性表：u8 n + n×(i16,u8,u8,短数组)）。
- 真正的背包是 `case 16`：`ai.c(dis) → am → ai.g.bN`。
- 旧服务端把 `inventorySegment` 写进 bit16(65536)，客户端把物品字节当数组长度读成 -121。
- **修复**：`MAP_SEGMENTS` 背包改为 bit4；bit16 回空属性表 `u8(0)`；BASE 增加 flag 16。

### 32.2 段写出顺序：必须 bit 升序

修完 32.1 后又出现：

```
java.io.UTFDataFormatException: malformed input around byte 189
  at ai.a → ai.a → readUTF
```

- 客户端 `ai.n` 是 `for (j=0;j<32;j++) if (flags & 1<<j)` **逐位顺序读**。
- 背包段插入数组时放到了 bit15 后面，服务端按数组顺序写 → bit8 bx 段被读成
  count=256 的垃圾实体 → skins 里 readUTF 越界。
- **修复**：写段前 `[...MAP_SEGMENTS].sort((a,b)=>a[0]-b[0])`，并加了回归测试
  （解析到 bit4 位置断言背包 count=3）。

### 32.3 验证

- 实机：登录 → r65 → r13(map=-1) → r13(map=1,b=0x6038600) → r12 心跳，**不再回登录**，
  已进入地图（截图确认角色/地形/HUD/小地图正常）。
- 任务面板可打开（显示条目）。
- 测试：**117/117**。
- 诊断 JAR 在 `/tmp/empire-debug.jar`（仅用于打印 ai.n 异常，不参与交付）。

### 32.4 移动队列实际在 r=12 心跳里

实机抓包（进入地图后按方向键）：

```
GET /m/h?r=12&pid=1&map=1&d=00000001E0E0E0&...
```

- 客户端 `ai.Q()` 把移动命令队列放在 **心跳 r=12 的 `d`**，不是 r=15。
- `handleHeartbeat` 现在也调用 `decodeCommandQueue + applyMoveCommands`。
- 实测：向东走 3 格后服务端 `spawn` 48→120，`lastMove.source='r12'`，测试 118/118。

## 三十三、菜单为什么少：客户端按等级限菜单（12-05 实机）

证据 `bi.java:4491`：

```java
if (ai.g.bn != 3) {
    var3_44 = av.O;            // 11 项完整主菜单
    if (bw <= 5) { var3_44 = av.R; ... }       // 3 项：角色/社交/系统
    else if (bw <= 7) { var3_44 = av.P; ... }  // 8 项
}
```

角色子菜单（`bi.java:13088`）：`bw<=5` → `av.af`（财产/装备/背包/任务/成就），
否则 `av.ae`（多出技能/45/859/864/951/952 等）。

所以 1 级只看到很少菜单是**客户端设计**，不是协议缺失。把角色等级模拟到 10 后实测主菜单变为：

```
充值 / 商城 / 角色 / 宠物 / 社交 / 国家 / Home / 地图 / 活动 / Mercenary / 系统
```

### 33.1 本轮又修的真实问题

| 问题 | 根因 | 修复 |
|---|---|---|
| 10 级进图后仍退登录 | `bit9` 的 bx 列表是 **by=2 格式**（名字/等级/称号），之前复用了 by=1 的坐标格式；1 级列表为空所以没暴露 | 新增 `bxNameListResponse`，bit9 独立编码 |
| 等级/属性无法由服务端驱动 | r13 bit1 的 player 实体写死 level=1 | 改为优先读账号角色（level/hp/mp/exp/name），再退回 world.json 覆盖 |

### 33.2 实机菜单协议验证

| 菜单 | 请求 | 结果 |
|---|---|---|
| 商城 → 热门货品 | `r=80&pid=19&shop=1&type=1` | 商店界面正常，显示「红宝石 100」 |
| 国家 → 国家列表 | `r=84&pid=19&cid=0&page=1&type=1` | 国家列表界面打开（空行，待填数据） |
| 宠物 → 宠物属性 | 无请求 | 本地提示「未装备宠物」，需补宠物模型 |
| 任务 | 无请求 | 任务面板可打开（客户端本地/NPC 任务） |
| 移动 | `r=12&d=...E0E0` | 服务端坐标跟随（已多次验证） |

测试 119/119。角色 19 已设为 10 级用于解锁完整菜单（模拟数据）。
