# 王者帝国 / King's Empire 逆向工程与重制工作目录

> **品牌**：交付产物统一使用 **王者帝国 / King's Empire**（王者帝国OL / King's Empire Online），制作商 xiaochao，
> 配置与原创 Logo 资源在 [`branding/`](branding/README.md)。
> 下文出现的 `Empire Online`、`lakoo`、`帝国OL` 等名称只用于标识被研究的原作，
> 已通过 `tools/apply-branding.mjs` 在客户端 / 服务端 / 创作台出口处替换。
> 本项目与任何原作权利方无关联。

两个源包：
- `empireonli_fzakjph5.jar` — 2011 年 J2ME 游戏本体（lakoo.cn, Empire Online 6.56.63, CLDC-1.0/MIDP-1.0, 目标机 N73）
- `帝国OL助手_v3.2.0.apk.1.1` — 2023 年第三方助手（com.fooapp.empire.helper）

## 目录结构

```
empire-ol/
├── jar/           J2ME JAR 解压内容（185 文件）
│   ├── META-INF/MANIFEST.MF    配置：CLDC-1.0/MIDP-1.0, MIDlet-Data-Size: 20000
│   ├── *.class                 100 个混淆 class（Java 1.4, major 45）
│   ├── ani/                    43 个私有格式动画文件
│   └── t1,t2,t4,t5,game/gd     明文文本表/帮助
├── apk/           Android APK 解压内容（3408 文件）
│   ├── classes.dex             3.5MB，3351 类 / 29644 方法
│   ├── assets/ani/             48 个动画文件（含 18MB 加密的 ani/100）
│   └── res/                    UI 资源
├── decompiled/    CFR 0.152 反编译产物（100 个 .java，75114 行）
│   ├── ai.java                 协议核心：296 方法 / 1189 次 DataInputStream.read / 38 switch
│   ├── bi.class → bi.java      网络层+UI：310 方法 / 104 switch
│   ├── ag.java                 HTTP 层：4 方法，POST + 裸二进制 body
│   ├── co.java                 地图数据解析：a(DataInputStream)
│   └── cfr.jar                 反编译器（可重复反编译）
├── analysis/      静态分析产物
│   ├── all_strings_v2.txt      DEX 全部字符串（修正 MUTF-8 解码后 3289 条中文）
│   ├── classes_list.txt        DEX 类清单
│   ├── methods_list.txt        DEX 方法清单
│   ├── jar-urls.json           JAR 常量池 URL 位置（patch 依据）
│   ├── AndroidManifest.xml     APK 二进制 Manifest
│   └── update.txt              助手 48 个版本的更新日志
├── server/        Node.js 本地兼容服务端（见 RUNBOOK.md）
├── studio/        独立创作台（React+TS 前端 / Fastify+TS 后端，见 studio/README.md）
├── tools/         scan-urls.mjs / patch-jar.mjs
└── tests/         patch 结果校验
```

## 已确认结论

1. **两包同源**：`ani/0` 前 8 字节一致（`090303f00207d401`），同一套私有动画格式。
2. **APK 无数据文件**：零 `.db`/`.json`/数据表；`litepal.xml` 只映射 `GameMonsterManual`/`GamePlayer`；16 张表全是 `select * from ...` 查询模板，无 insert 数据。游戏数据走 `api.fooapp.com` 网络下发。
3. **JAR 协议可逆向**：请求是明文 URL 参数（`&cmd= &map= &npc= &un= &pwd=`…），28 组模板 / 246 个参数已从 `ai.class` 导出。响应是裸二进制，按 `DataInputStream.read()` 固定顺序解析。
4. **JAR 服务器全关**：`221.130.*:9090` 等 IP 超时，`acc1.lakoo.net:8081` 空响应。APK 的 `www.fooapp.com/empire/api/version.json` 仍返回 200。
5. **反编译可行**：CFR 实测全量输出 7.5 万行 Java；但缺 `javax.microedition.*` 依赖，不能直接 javac 编译，需 MicroEmulator/J2ME Loader 提供 API。

## 运行时技术栈（客户端）

这不是“自研现代引擎”，而是 **J2ME / MIDP-1.0 / CLDC-1.0** 的老式客户端：

| 层 | 技术 | 证据 |
|---|---|---|
| 运行环境 | CLDC-1.0 / MIDP-1.0，Java 1.4 class | `jar/META-INF/MANIFEST.MF`、class major 45 |
| UI / 画布 | `javax.microedition.lcdui.Image` + `Graphics` | `decompiled/ar.java`、`bi.java` |
| 资源包 | JAR 内 `getResourceAsStream("/ani/...")` | `ar.java:586-620` |
| 精灵格式 | 私有格式：索引色 PNG（PLTE/tRNS）+ 5 字节帧记录 + 动画描述 | `/ani/99`、`1k`、`2k`、`0-17`；`ar.java:625-645` |
| 角色拼装 | 客户端本地 `ar.a(model, partCode, gender)` 按 7000/8000/3000 段替换 sprite | `ar.java:177-222` |
| 网络 | HTTP `GET /m/h?r=...` + 裸二进制 `DataInputStream` | `ag.java`、`ai.java` |
| 本地存储 | RMS `RecordStore`（区服地址等） | `av.java:887`；`MANIFEST.md` RMS 章节 |

**已验证 / 仍需谨慎的边界**：

- 已验证：JAR 资源路径、5 字节帧记录、part 段替换、r13 位段顺序、`bz` 高低字节、RMS。
- 已验证：NPC/地图怪的 `ba` 只发 **i16 sprite**，没有 partCode 高字节（`protocol.js:baSegment`）。
- 已验证：玩家 `bz` 高字节的 partCode 来自**装备**，不是 Actor 外观（`items.applyPartCode`）。
- 仍属推断/未完全验证：战斗怪物定义的 `bz` 高字节是否被客户端当作 partCode 使用；目前未接入，
  所以编辑器把 NPC/怪物的 `partCode` 标成“仅预览”，不当作运行时字段。
- 双数据源：游戏端优先读 `server/.data/world.json`；`server/content/world.v2.json` 只有
  显式 `EMPIRE_CONTENT_FILE` 才优先。两边不一致时以运行时的 `.data` 为准，创作台会给出提示。

## 已落地的基础设施

- **本地服务端**：`server/`，Node.js，环境变量配置，请求原样抓包落盘
- **创作工作台**：`studio/`，独立前后端；编辑地图/NPC/怪物/战斗/物品/技能/任务/等级，
  产出 `server/.data/world.json` 供游戏服务端消费；「美术创作」页做索引色精灵
  编辑、动画/部件预览、P2 JAR 注入与资产包导出；发布页做 revision/diff/回滚/门禁
  （`studio/README.md`、`ART-SYSTEM.md`）
- **JAR patch**：`tools/patch-jar.mjs`（URL 常量）+ `tools/patch-av-static.mjs`（区服表静态初始化）
- **协议校验**：`tools/verify-response.mjs` 用客户端解析逻辑反向验证响应字节
- **一键脚本**：`tools/e2e.sh`（patch → 部署 → 校验 → 打印操作指引）
- **文档**：
  - `CONTENT.md` **内容填充手册**（world.json 字段速查：地图/NPC/怪物/物品/技能/任务）
  - `RUNBOOK.md` 运行手册、环境变量、风险
  - `LIVEOPS.md` 运营系统 API（商店/任务/邮件/社交/竞技/拍卖/账号/GM）
  - `PROGRESS.md` 进度总览（已完成 / 未做 / 阻塞）
  - `analysis/protocol-commands.md` 65 个命令表
  - `analysis/client-flow.md` 客户端启动与登录时序
  - `analysis/npc-structure.md` NPC 二进制结构

## 当前状态（2026-12-11）

- **已打通**：登录 → 选角 → 进图 → 移动 → 撞怪/状态 27 → 客户端本地战斗 →
  r=33 结算发奖；NPC/装饰/贴图/多地图/传送门也走通。
- **PvE 数据链**：r13 bit13（NPC+怪物 ba）+ bit16（怪物组）+ bit17（怪物定义）
  三件套已按客户端源码恢复，并有逐字节回归测试。
- **r=33 防刷**：ce type50 进场时签发一次性 battle permit（pid/组/seed/地图绑定，
  只能用一次）；没有 permit 的结算回 -112。
- **会话绑定**：pid 绑定 r60/r63/r65 的登录会话（key 或同 IP），
  `EMPIRE_AUTH_MODE` / `EMPIRE_BATTLE_PERMIT` 可灰度。
- **WebSocket 双栈**：HTTP `/m/h` 保持兼容；新增 `/ws` 网关、token 登录、
  `/api/auth/login`、`/api/me`、`/healthz`、`/api/admin/*` 最小管理 API、
  chat/presence 频道。详见 `WEBSOCKET.md`。
- **运营系统**：金币账本、商店买卖、任务、邮件、好友/公会/国家、宠物、竞技场
  匹配、拍卖、宝石、账号改密/改名/删角/找回、GM 封禁/补发/回滚/工单/审计。
  J2ME 侧对应 r80/r94/r107/r47/r43/r45/r48/r52/r55/r64/r68/r79/r91/r92/r95/r96。
  详见 `LIVEOPS.md`。
- **内容流水线（V2）**：技能/任务/活动/掉落/商店/NPC 全字段目录 + 引用校验 +
  导出工具；`server/content/world.v2.json` 是可直接编辑的起点，
  `npm run content:check` / `content:export`。详见 `CONTENT.md`。
- **客户端动作链路**：r91 活动窗口 + 心跳 `ce type15/4` 分发，任务/活动/邮件/
  拍卖/公会/国家动作不再只依赖 `/api`。
- **运营后台**：`/gm` 控制台、高额补发双人复核、工单 WS 通知、聊天审核/禁言、
  设备 token 管理、PvP 赛季/防互刷、邮件过期/一键领取、技能栏/冷却、金币风控。
- **仍未完成**：原服完整数值表/全部地图未恢复（V2 设计已就绪，内容可持续填）；
  国家战争/外交、公会科技、交易行竞价等深度玩法未实现；多实例仍需 Redis。

详见 `PROGRESS.md` 与 `RUNBOOK.md`。
