# 烬野 / Emberwild 逆向工程与重制工作目录

> **品牌**：交付产物统一使用 **烬野 / Emberwild**（烬野纪元 / Emberwild Chronicles），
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

## 已落地的基础设施

- **本地服务端**：`server/`，Node.js，环境变量配置，请求原样抓包落盘
- **创作工作台**：`studio/`，独立前后端；编辑地图/NPC/怪物/战斗/物品/技能，
  产出 `server/.data/world.json` 供游戏服务端消费（`studio/README.md`）
- **JAR patch**：`tools/patch-jar.mjs`（URL 常量）+ `tools/patch-av-static.mjs`（区服表静态初始化）
- **协议校验**：`tools/verify-response.mjs` 用客户端解析逻辑反向验证响应字节
- **一键脚本**：`tools/e2e.sh`（patch → 部署 → 校验 → 打印操作指引）
- **文档**：
  - `CONTENT.md` **内容填充手册**（world.json 字段速查：地图/NPC/怪物/物品/技能/任务）
  - `RUNBOOK.md` 运行手册、环境变量、风险
  - `PROGRESS.md` 进度总览（已完成 / 未做 / 阻塞）
  - `analysis/protocol-commands.md` 65 个命令表
  - `analysis/client-flow.md` 客户端启动与登录时序
  - `analysis/npc-structure.md` NPC 二进制结构

## 下一步（未做）

详见 `RUNBOOK.md`。关键阻塞：
- J2ME 模拟器未装，尾随 NUL 填充是否可行未验证
- 协议响应格式尚未还原，服务端目前 fail-closed
- 游戏世界数据不在 APK/JAR 里，无法完整还原
