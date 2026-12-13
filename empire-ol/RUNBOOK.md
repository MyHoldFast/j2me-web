# 烬野 / Emberwild 本地服务端运行手册

## 已完成的交付

1. **本地服务端**（`server/`）：Node.js HTTP 服务，接收 patch 后客户端的请求，原样抓包落盘。
2. **JAR patch 工具**（`tools/patch-jar.mjs`）：把 JAR 里的 6 个服务器 URL 常量改成本地地址，支持环境变量。
3. **URL 扫描工具**（`tools/scan-urls.mjs`）：列出 JAR 常量池里所有 URL 及其偏移。
4. **单元测试**：`server/test/*.test.js` **53/53 全绿**（`cd server && npm test`）。
5. **世界数据层**（`server/src/world.js`）：瓦片/装饰目录、地图网格、spawn 权威坐标、真实素材清单，落盘 `.data/world.json` 可直接编辑。
6. **命令队列解码**（`server/src/commands.js`）：r=15 的 `d` 参数 hex → 12 字节命令 → 字段（28 种 type 布局）。
7. **APK 真实素材**（`server/assets/real_*.png`，14 张）：地面从 `world1-4` 实抽，装饰从 spr 精灵实抽，全带 PLTE。

> 逆向结论与字节级证据在 `MANIFEST.md`（bit19/bit20 资源段、权威坐标、命令队列），
> 请求/响应字段表在 `PROTOCOL.md`。

## 启动步骤

### 1. 起服务端

推荐用管理脚本（在你自己的终端里跑，进程会留在后台）：

```bash
cd empire-ol
bash tools/server.sh start    # 启动，写 .server.pid，日志在 server/.server.log
bash tools/server.sh status   # 状态 + 健康检查 + 抓包条数
bash tools/server.sh logs     # tail 日志
bash tools/server.sh stop     # 停止并清理端口占用
```

或者前台直接跑（调试时更方便看输出）：

```bash
cd empire-ol/server
EMPIRE_SERVER_PORT=8090 \
EMPIRE_CAPTURE_DIR=/tmp/empire-capture \
EMPIRE_UNKNOWN_POLICY=empty \
npm run dev
```

> 注意：`tools/server.sh start` 用 `&` 拉起进程，如果从自动化/受限 shell 里执行，
> 子进程会随父 shell 退出被清理——这种场景请改用前台方式，或让 agent 用后台任务启动。

环境变量（全部有默认值，见 `server/src/config.js`）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `EMPIRE_BIND_HOST` | `127.0.0.1` | 监听地址 |
| `EMPIRE_SERVER_PORT` | `8090` | 监听端口 |
| `EMPIRE_SERVER_HOST` | 同 BIND_HOST | patch 进 JAR 的主机 |
| `EMPIRE_SERVER_HOST_ADDR` | 无 | 直接指定完整 host:port（优先于上面两个） |
| `EMPIRE_CAPTURE_DIR` | `server/captures/` | 抓包落盘目录 |
| `EMPIRE_CAPTURE_REQUESTS` | **`false`** | 是否记录请求；需逆向时显式开 `1`（URL/body 已脱敏） |
| `EMPIRE_DEBUG_STATE` | `false` | `/debug/state`；开启后仍要求 admin token |
| `EMPIRE_UNKNOWN_POLICY` | `empty` | 未实现命令响应：`empty`/`error`/`echo` |
| `EMPIRE_LOG_LEVEL` | `info` | `silent` 关闭日志 |
| `EMPIRE_AUTH_MODE` | `strict` | pid 会话绑定：`strict`/`warn`/`off` |
| `EMPIRE_BATTLE_PERMIT` | `strict` | r33 战斗凭证：`strict`/`warn`/`off` |
| `EMPIRE_TRUST_PROXY` | `0` | 只有可信反代后才开，启用 `X-Forwarded-For` |
| `EMPIRE_ALLOW_TEST_LOGIN` | `0` | 仅联调：空账号/空密码登录 test1234 |
| `EMPIRE_WS_PATH` | `/ws` | WebSocket 路径（与 HTTP 共用端口） |
| `EMPIRE_WS_ORIGIN` | 开发 `*` / 生产空（同源） | WS Origin 白名单 |
| `EMPIRE_WS_MAX_MESSAGE_BYTES` | `262144` | WS 单条消息上限 |
| `EMPIRE_WS_RATE_PER_SEC` | `30` | WS 每连接每秒消息数 |
| `EMPIRE_AUTH_RATE_PER_MIN` | `10` | 登录接口每 IP 每分钟上限 |
| `EMPIRE_TOKEN_TTL_MS` | `86400000` | 会话 token 有效期（24h，滑动续期） |
| `EMPIRE_CORS_ORIGIN` | 开发 `*` / 生产空（同源） | HTTP JSON API 的 CORS |
| `EMPIRE_ADMIN_USERS` | 空 | 临时管理员白名单（逗号分隔，生产建议写 accounts.role） |
| `EMPIRE_PWD_*` | scrypt 固定参数 | 新密码为 scrypt(N=16384,r=8,p=1)，旧 sha256 登录时自动升级 |

### 2. patch JAR

```bash
cd empire-ol
EMPIRE_SERVER_HOST=127.0.0.1 EMPIRE_SERVER_PORT=8090 \
node tools/patch-jar.mjs \
  /Users/huangqinchao/Downloads/empireonli_fzakjph5.jar \
  /tmp/empire-patched.jar
```

实测输出：`patched av.class: 5 处, bi.class: 1 处`，`unzip -t` 通过。

### 3. 加载客户端（推荐 MicroEmulator 桌面版）

```bash
cd empire-ol
bash tools/microemu.sh build/empire-zh-local.jar
```

脚本自动准备依赖（首次下载到 `$TMPDIR/empire-microemu`）并启动中文版模拟器。
中文 JAR 已 patch 到 `127.0.0.1:8090`（宿主机解析不了 `host.docker.internal`）。
键位：方向键=移动 Enter=确认 F1=左软键 F2=右软键 数字键=输入。

**完整登录已实测跑通**：r=60 → r=65 → r=13(map=-1/b=2304) → r=13(map=1/b=100894208) → r=12 心跳。
首次响应 15791 字节，含 14 张服务端下发的真实 PNG（bit19 装饰 + bit20 地面）。

站点路线（备选）：`http://127.0.0.1:8080/#/library/j2me` → Empire656HandlerUI。
站点 JAR 须 patch 到 `host.docker.internal:8090`（容器网络），见下方「站点路线」章节。

### 3.5 HTTP 层自检（不用开模拟器）

```bash
# 服务端在跑的前提下
node tools/verify-http-flow.mjs http://127.0.0.1:8910
```

覆盖：r60 登录 → r63 建角 → r65 进图 → r13 首包含 bit13/16/17 →
r12 ce type50 握手 → r33 凭 permit 发奖；另一个角色不握手直接 r33 必须 -112。

```bash
# WebSocket 网关自检（与 HTTP 共用端口）
node tools/verify-ws-flow.mjs ws://127.0.0.1:8910/ws
```

覆盖：hello → login → welcome(token) → r63 → r65 → r13 → 订阅 chat:global → 聊天广播。
协议细节见 `WEBSOCKET.md`。

## 3.6 上线前硬化自检

```bash
cd server
npm run verify:hardening   # 抓包/日志脱敏/debug/CORS/WS Origin
npm run verify:reconnect   # 真重启：permit/绑定/幂等恢复
node ../tools/loadtest.mjs --base http://127.0.0.1:18790 --seconds 5 --concurrency 20
```

Web 伴侣页：`http://127.0.0.1:18790/companion`（求婚 / 公会科技 / 宠物融合；
老客户端没有这些入口，页面直接用游戏账号登录）。

生产部署（Docker Compose / systemd / 备份 / 恢复 / 反代）见 [`deploy/README.md`](deploy/README.md)。

**安全默认值（12-13 起）**：

- 抓包默认关闭；开启后 URL/参数 body/Authorization 也会脱敏；
- 控制台日志不再打印 `pwd=` 明文；
- `/debug/state` 默认 404，开启后需要 admin token；
- `NODE_ENV=production` 时 CORS/WS Origin 默认只允许同源；
- 新密码使用 scrypt，旧 sha256 账号登录成功时自动升级；改密不再破坏二级密码；
- 密码变更/二级密码现在会真正写入 PostgreSQL（旧实现 upsert 漏了这些列）。

## 4. 看抓包

```bash
cat /tmp/empire-capture/requests.jsonl
```

每条记录含 `bodyHex` 和 `bodyText`，是逆向协议字段的原始证据。

## 端口冲突（重要）

默认端口 **18790**，有意避开 8090/8080/3000 等常见占用。
实测踩过：`chaoerp-web-1` 容器把 `127.0.0.1:8090` 映射走了，
MicroEmulator 连 8090 打到的是 nginx → "网络无响应"。

所有地址统一由 **`.env` 文件**决定（不是系统环境变量，也不用 export）：

```bash
# .env（已创建，直接改这个文件即可）
EMPIRE_BIND_HOST=0.0.0.0          # 监听地址
EMPIRE_SERVER_PORT=18790          # 监听 + 客户端连接端口
EMPIRE_SERVER_HOST=127.0.0.1      # patch 进 JAR 的主机
EMPIRE_CAPTURE_DIR=/tmp/empire-capture
```

`tools/microemu.sh`、`server.sh`、`e2e.sh`、`deploy-site.sh` 启动时自动读取。

**优先级**：系统环境变量 > `.env.local` > `.env` > 脚本内默认值。
实测三档：只读 .env → 18790；加 .env.local(19999) → 19999；`EMPIRE_SERVER_PORT=28888` 覆盖 → 28888。

模板见 `.env.example`；`.env` 与 `.env.local` 已加入 `.gitignore`。

## 用「小潮霸王」站点运行（当前推荐路线）

站点 `http://127.0.0.1:8080/#/library/j2me` 内置 J2ME 运行时，无需单独装模拟器。

关键环境变量：**patch 目标必须是 `host.docker.internal`**，因为站点跑在 Docker 容器里，
`127.0.0.1` 在容器内指容器自身，连不到宿主机服务端。

```bash
# 1. 服务端（宿主机，0.0.0.0:8090）
cd empire-ol/server
EMPIRE_BIND_HOST=0.0.0.0 EMPIRE_SERVER_PORT=8090 \
EMPIRE_CAPTURE_DIR=/tmp/empire-capture npm run dev

# 2. patch JAR -> 站点游戏目录
cd empire-ol
EMPIRE_SERVER_HOST=host.docker.internal EMPIRE_SERVER_PORT=8090 \
node tools/patch-jar.mjs \
  /Users/huangqinchao/Downloads/empireonli_fzakjph5.jar \
  /Users/huangqinchao/work/project/xiaochao-bawang/games/jar/帝国OL-local.jar

# 3. 浏览器打开 http://127.0.0.1:8080/#/library/j2me
#    找到 Empire656HandlerUI（file=帝国OL-local.jar），点击运行
# 4. 看抓包: cat /tmp/empire-capture/requests.jsonl
```

已验证：
- 容器 -> `host.docker.internal:8090` HTTP 200（`/__proxy` 是通用 TCP 转发，J2ME HttpConnection 经它出网）
- 站点 `/__jars` 已索引 patched JAR（30 个游戏之一）
- 站点 `/jar/帝国OL-local.jar` 下载内容与 patched 文件 SHA 一致
- patch 工具支持变长常量池（新 URL 37 字节 > 原 29/31/32），改写后 CFR 能完整反编译 101 个 class

## 浏览器实测结果（2026-11-27，用 ultrago 自动化）

**已验证成功：**
- 站点 `http://127.0.0.1:8080/#/library/j2me` 索引到 patched JAR：`Empire656HandlerUI`（`帝国OL-local.jar`）
- 点击「启动」后，J2ME 运行时成功加载 JAR：**游戏跑起来了**
- 先进入 HandlerUI mod 的配置页（`Network Settings`：Config Name / FrontQuery / MiddleQuery / BackQuery / Proxy 等）
- 输入控制器的 `press/release` API 有效，能操作游戏界面
- 从配置页进入到了游戏标题画面：**「Empire Online - Blade Art Magic」**

**操作游戏的关键方法**（浏览器自动化时）：
- 站点输入引擎带 `trustedOnly: true`，合成 KeyboardEvent/MouseEvent 全部无效
- 正确方式：在 J2ME iframe 内调用 `window.__XIAOCHAO_INPUT_CONTROLLER__.press(source, action)` + `.release(source, action)`
- action 取值：`up/down/left/right/ok/choice/back/ret/clear/num0..num9`
- `choice` = 左软键（Save Changes & Back），用它从配置页进入游戏
- iframe 必须处于前台（`document.hidden === false`），否则输入被忽略

**标题画面的进入条件（源码证据）：**
`decompiled/bi.java:3260-3285`，状态机 `case 9 / state 2`：
```java
case 2: {
    ++var3_9.am;
    if (var3_9.am == 4) { var3_9.an = 1 - var3_9.an; var3_9.am = 0; }
    switch (var3_9.ap) {
        case 1: {
            if (var5_39 != 0) {   // var5_39 = 传入的按键码
                var3_9.ao = 100;
                var3_9.ap = 2;    // 触发退出标题画面
            }
        }
    }
}
```
**任何非零按键码都能进**。`bi.keyPressed()`（bi.java:5996）把 `ok` 经 `getGameAction` 转成 `n2=53`，非空即可。
所以在标题画面**再按一次任意数字键或 OK** 就应该进登录界面。

**未解问题：**
- 标题画面后没有向本地服务端发请求（`requests.jsonl` 无新增）
- 多次按键后浏览器工具持续超时（eval 180s / waitFor 65s），疑似 J2ME runtime 主线程卡死
- 后续 ultrago 工具完全断连（桌面客户端 bridge "fetch failed"），已重启 agentchrome backend（8787/8788/8789 正常）但无效——问题在 WorkBuddy 桌面客户端侧
- 需要人在浏览器里手动按键继续验证

## 协议逆向成果（2026-11-27 晚，源码侧）

**响应信封**（`bi.b(byte[])` @ bi.java:6811）：
```
[u8 响应类型码][i16 status][payload]
类型码: 12=心跳 13=地图 25=列表 28=登录 100=重连 126=公告 18=忽略
status<0 → payload = UTF 错误消息
```

**登录响应**：
- `r=60`（`ai.v()`）→ 响应 type=60，解析 `ai.f(byte[])` @ ai.java:4210：
  ```
  [u8 60][i16 status>0]
    UTF uid, UTF key, UTF aT, UTF aU, UTF aV
    u8 bp, u8 bo, u8 bq   (bq!=0 时多一个 UTF)
    u8 serverCount        (ai.d: [i32 id, UTF name, i32,i32,i32,u8,u8,u8] × n)
    u8 roleCount          (ai.e: [u8,UTF,UTF,UTF,u8] × n)
    u8 ba, i32 bZ
    u8 n3                 (==1 时多两个 UTF ac/ad)
    UTF au, UTF av
    u8 kvCount            (UTF key, UTF value) × n
    u8 aiTcount           (u8, i32) × n
  ```
  服务端已实现 `loginFullResponse()`，15 项单测验证字节消费完整。
- `r=65`（`ai.w()`）→ 响应 type=65，解析 `ai.j(byte[])` @ ai.java:4395：
  `[u8 65][i16 status]`，status<0 错误 / ==0 返回11 / >0 成功
- `r=66`（手机登录）→ 同 r60 结构（bi.b() case 66 与 case 60 共用 ai.f）

**地图响应**（type=13，`ai.n(byte[])` @ ai.java:5068）：
```
[u8 13][i32 x][i32 mapId][i32 bi][i32 bk][i32 n4][i32 n5][i32 n6][i32 flags]
[flags bit 对应实体]:
  bit 1(2)   = 玩家自身 (ai.n(DataInputStream) @ ai.java:3366)
  bit 3(8)   = NPC/怪物列表 (az)
  bit 7(128) = 物品列表
  bit 8(256) = 地图实体 bx type 1
  bit 9(512) = 地图实体 bx type 2
```

**命令表**：65 个 `r=NN` 命令已提取，见 `analysis/protocol-commands.md`。
**响应类型映射**：`bi.b(byte[])` case 列表（bi.java:6811+）显示绝大多数命令的响应头 type **等于请求 r 号**，
例外：r60/r66（登录）→ 响应 28。服务端 fallback 依此返回 `[u8 r][i16 0][空]`。

**字符串表**：从 JAR 的 `/t4`（993 条）和 `/t5`（381 条）完整提取，
格式 `[u16 dataStart][u16 offsets...][u16 count][modified UTF × count]`
（`bs.b(String)` @ bs.java:62-82 + bi.java:6177），工具 `tools/extract-strings.mjs`，
结果 `analysis/jar-strings.json` + `server/src/game-strings.json`。
验证：`av.d(694)="Determine"`、`av.d(97)="下一页"` 与 bi.java 命令标签一致。
注意：`av.d(n)` 的 UI 文本来自本地 t4/t5，不需要服务器下发。
**字符串表响应是 r=56**（不是 r25/26），证据 `bi.b()` case 56 @ bi.java:8376 → `ai.e(byte[])`。
r25/r26 是 p 对象列表（`ai.q(byte[],Vector)` @ ai.java:3869），不是字符串表。

**服务端已实现**（`server/src/handlers.js`，14 项单测全绿）：
- `r60`/`r65` 登录 → `loginResponse(0,'OK',1)`
- `r25`/`r26` 字符串表 → 前 256 条 t4
- `r12` 心跳、`r13` 地图（flags=2 + 玩家实体）、`r76`/`r108` 公告
- 协议编解码在 `server/src/protocol.js`，大端序 + modified UTF

## 当前真实边界（已更新 12-01）

1. **已跑通**：MicroEmulator 中文版完整进游戏（登录→选角色→地图→心跳）；站点路线到过标题画面。
2. **地面贴图分辨率有限**：14 张真实素材中，4 张地面从 APK 的 `world1-4` 世界地图缩略图裁切（96×48），
   平铺会偏糊。装饰精灵是原生尺寸，正常。糊的话改 `world.json` 的 `resources` 即可，不用动协议代码。
3. **ap 装饰不显示（已知未修，12-01 主动搁置）**：co 场景的 8 个 ap 与 bit19 资源段字节均已验证正确，
   但 `ar.a()` @ `ar.java:711` 需要的不只是裸 PNG，而是完整 ar 动画描述格式
   （`[u8 帧数][每帧 u8 k + i16 id][u8 动画数]...`，且需 `ai.h` 里有可复用的 ar 对象）。
   当前下发裸 PNG → 解析失败 → `ap.j` 为 null → 不绘制。**不要误判为资源段编码 bug。**
4. **客户端本地缺失资源**：`building/*.fr` 大量 warning，但 `ar.java:607` 有 null 保护，不影响游戏。
5. **进游戏后 NPE**：`bi.n → am.a(short)` 返回 null（背包/物品表还是空响应）。哪个界面触发待定位。
6. **仍未逆向**：背包/物品、技能、怪物、任务表——r=20 等当前返回空列表，无真实字段结构。

## 下一步（按依赖顺序）

1. 在模拟器里跑 patched JAR，抓真实登录请求 → 确认 NUL 填充是否可行
2. 从 `decompiled/ai.java` 还原登录响应字节格式 → 在 `server/src/router.js` 注册 handler
3. 从 APK 的 `api.fooapp.com` dump 角色数据 → 填进登录响应
4. 逆向地图加载命令（`&map=`）→ 造最小地图
5. NPC / 战斗链路

## 已知边界

- 协议逆向目前只做到"请求模板提取"（28 组、246 参数），响应格式尚未还原。
- 游戏世界数据（地图地形、刷怪点）不在 APK/JAR 里，服务端能填的只有图鉴类数据。
