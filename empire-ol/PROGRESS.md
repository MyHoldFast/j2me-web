# Empire OL 逆向复活进度

## 最新进展（2026-12-07）

- **内容模型升级为 V2（实体引用）**：怪物/物品/技能/NPC/商店/传送门是全局定义，
  地图只保存 placements 引用；背包/仓库/技能从地图移出，改为「新角色初始模板」。
  游戏服务端自动把 V2 展开为运行时结构，运行期不再回写内容文件。
- **传送门 + real_gate 动画**：`real_gate.png` 派生 4 帧脉冲（r13 bit19），
  踩门后下一次 r13 切图并使用目标落点；已用服务端链路实测（map1→map2）。
- **APK 资源导入管线**：创作台可导入任意 APK，按类型浏览；可一键复用为装饰
  （`server/.data/props.json`）或地面贴图（地图 resources / bit20）。
  已核实 `base.apk.1` 是 VMOS Pro，不含游戏资源；官方 DGWZGLGW APK 的素材此前已复用。
- **创作工作台（独立前后端）已落地**：`studio/` 使用 React 18 + TypeScript + Ant Design
  （设计令牌 / 类型化 API / Zustand 草稿 / TanStack Query），后端 Fastify + TS 独立运行，
  不再挂在游戏服务端里。功能覆盖地图绘制、实体摆放、战斗组/定义、物品商店、技能、资源浏览、
  校验/备份/导入导出/测试/重启/r13-r90 预览。详见 `studio/README.md`。
- **战斗后怪物消失已按原作修复**：不再给客户端打 NPC 可见性补丁；NPC 的 `ba.b=0` 避免
  交互后 `ba.e()` 隐藏，怪物保持 `b=3`，战斗结束/攻击后消失约 50 秒再重生。
- **PvE 战斗分工已按客户端原逻辑落地**：碰撞/进场/回合全在客户端，服务端只发世界数据、
  应答 ce type50（i>0→e=2，i=-5→e=0）、结算 r=33（`bs=2` 为胜）。详见 `PROTOCOL.md` §9。
- **怪物移动**：bit13 ba + `w/x/y` 本地游走；修复服务端每 ~18s 地图同步重发 bit13
  导致 `ai.ag()` 反复冻结怪物（现在只在进图第一次下发）。`PROTOCOL.md` §9.6。
- **多地图**：`world.json` 可配多图（每图独立 NPC/怪物组/定义），r=90 世界地图选图，
  下一次 r13 响应头换图。`PROTOCOL.md` §9.7。
- **内容填充手册**：`CONTENT.md`（地图/NPC/怪物/物品/技能/任务字段速查）。
- 服务端已实现 68 个 `r=NN`，单测 **139/139**；创作台 shared/server 单测 **18/18**。

## 已完成（有代码/测试支撑）

### 1. 静态逆向
- JAR 反编译：100 个 class → 75114 行 Java（`decompiled/`）
- APK 全量解压 + DEX 字符串/类/方法提取（`analysis/`）
- 两包同源验证：`ani/0` 头字节一致
- 完整协议命令表：65 个 `r=NN` 命令（`analysis/protocol-commands.md`）
- 完整字符串表：从 `/t4`(993) + `/t5`(381) 提取 1374 条（`tools/extract-strings.mjs`）

### 2. 协议解析（源码证据）
| 项 | 证据 | 状态 |
|---|---|---|
| 请求格式 | `a.java:620-660` | `r=NN&...&s=校验`，POST |
| 响应信封 | `bi.b()` @ bi.java:6811 | `[u8 type][i16 status][payload]` |
| 响应类型映射 | bi.b() case 列表 | type 通常 == r，登录例外 |
| r60 登录响应 | `ai.f()` @ ai.java:4210 | 全字段还原 + `loginFullResponse()` |
| r65 登录响应 | `ai.j()` @ ai.java:4395 | 极简 status |
| r56 字符串表 | `ai.e()` @ ai.java:4129 | i16 count + u8 index |
| r59 网络配置/区服表 | `ai.o()` @ ai.java:5611 | `[59][u8 count>0][(UTF,UTF,UTF)×n]`，count>0 才算连接成功 |
| r13 地图响应 | `ai.n()` @ ai.java:5068 | 头部 + flags 位含义 + 玩家实体 + NPC 实体（flags=10） |
| r25/26 p 列表 | `ai.q()` @ ai.java:3869 | 全字段还原 |

### 3. 服务端（`server/`，16 项单测全绿）
- 环境变量配置（`EMPIRE_SERVER_PORT`/`EMPIRE_BIND_HOST`/`EMPIRE_SERVER_HOST`/`EMPIRE_CAPTURE_DIR`/`EMPIRE_UNKNOWN_POLICY`）
- 请求抓包落盘（hex + 文本）
- 协议编解码 `protocol.js`：大端序、modified UTF、各响应构造器（登录/地图/玩家/NPC/字符串表/心跳）
- 命令路由 `router.js`：已实现 handler + 协议信封 fallback
- 已实现命令：r12/r13/r25/r26/r56/r59/r60/r65/r76/r108

**踩坑记录**：客户端用 **GET**（`ay.java:134`），而早期校验脚本用 POST，
导致 GET 的 `?r=59` query 解析 bug（key 变成 `?r`）长期没暴露，真机一直卡在 Initializing。
现已修复 `parseParams` 并让校验脚本改用 GET。

**关键验证**：`tools/verify-response.mjs` 用 Java 客户端同样的解析逻辑（模拟 DataInputStream）
反向校验服务端响应，要求「字节恰好消费完」。5/5 全绿：

| 命令 | 响应 | 结果 |
|---|---|---|
| r=60 | 39B | ✓ uid="1", key="localkey", servers=[] roles=[] |
| r=65 | 3B | ✓ type=65 status=1 |
| r=12 | 9B | ✓ tick + 空实体 + 空命令，ai.u 无数据直接返回 |
| r=56 | 3375B | ✓ count=256，每条 idx+UTF 正确 |
| r=13 | 233B | ✓ flags=10(bits 2,8)，玩家 skins=0，NPC "商人" |

这比单测更强：它复现客户端 `ai.f`/`ai.j`/`ai.k`/`ai.e`/`ai.n` 的读取顺序，
任何字段错位都会立即暴露成「越界」。

**全覆盖信封检查**：对 `ai.java` 里提取出的全部 65 个 `r=NN` 命令逐个 POST，
响应首字节全部等于命令号（65/65），保证客户端不会收到畸形包。
特别处理：r76/r108 走 `ai.d(byte[])`，结构是 `[u8 type][u8 status][raw bytes]`（无长度前缀）。

### 3b. Patch 后字节码校验（两级）
| 级别 | 工具 | 结果 |
|---|---|---|
| 结构解析 | `javap -p`（JDK 官方） | 101/101 通过 |
| **JVM verifier**（数据流 + 栈类型分析） | ASM `CheckClassAdapter.verify` | **101/101 通过** |
| 源码还原 | CFR 反编译 | 101 个 .java 全部产出 |

`tools/verify-class.sh` 固化第二项。原始 JAR 同样 101/101，说明 patch 没有破坏任何 class。
常量池变化符合预期：959 → 963（+2 Utf8 "+2 String"），av.class 28996 → 29088 字节。

### 4. JAR patch（`tools/patch-jar.mjs`）
- 6 处服务器 URL → `host.docker.internal:8090`
- 支持变长常量池重写（class 内引用用 cp_index，安全）
- 输出 JAR 通过 `unzip -t` 和 CFR 反编译验证

**三层地址全部确认可控**（这是 patch 有效性的关键论证）：
| 变量 | 来源 | 证据 | 状态 |
|---|---|---|---|
| `bi.a` | 硬编码默认值 `http://59.42.254.60:9090/m/h?` | bi.java:46 | ✅ 已 patch |
| `av.g[]` | 硬编码备用数组（5 个 IP） | av.java:30 | ✅ 已 patch |
| `av.e[]` | 本地 RMS「mmo2」缓存 | `av.g()` @ av.java:887 读 RecordStore，非网络下发 | ✅ 已 patch（见下） |

**区服表补丁（`tools/patch-av-static.mjs`）**——这是能登录的前提：
- `av.d[]`/`av.e[]` 是「区服名 / 区服地址」对，只在 `av.g()` 里从 RMS 读
- 首次启动 RMS 为空 → 两者都是 null
- 登录时 `bi.java:3678` 检查 `av.a(av.d, av.aX)` 返回 -1 → 弹「Choose the wrong area」，**永远进不去**
- 解法：改 `av.class` 的 `<clinit>`，把 `aconst_null; putstatic d/e` 替换成 `new String[]{...}`
- 实测反汇编验证：
  ```
  20: iconst_1 / anewarray String / dup / iconst_0 / ldc_w "Local" / aastore / putstatic d
  33: iconst_1 / anewarray String / dup / iconst_0 / ldc_w "host.docker.internal:8090/m/h?" / aastore / putstatic e
  ```
- `av.e` 元素**不带 `http://`**，因为客户端会执行 `a = "http://" + av.e[idx]`

**链路闭环验证**（逐环节都有源码依据）：
1. `av.d = ["Local"]`、`av.e = ["host.docker.internal:8090/m/h?"]`（各 1 元素，下标对齐）
2. `aX`（当前区服名）初值是空字符串（`av.class` `<clinit>` 5184 `ldc ""` → `putstatic aX`）
3. 登录时 `by2 = av.a(av.d, aX)`；`av.a` @ av.java:599 在「string 非 null 但没匹配上」时**兜底 return 0**
4. `by2 = 0 < av.e.length(1)` → 通过检查
5. `a = "http://" + av.e[0]` = `http://host.docker.internal:8090/m/h?`，与 `bi.a` 的 patch 值完全一致
6. `ai.e()` 用 `bi.a` 发请求 → 打到本地服务端

`av.i()` @ av.java:994 在登录成功后才把 `av.e` 写进 RMS；`av.e` 为 null 时写 `n=0`，下次读回空数组。不会回滚到原服务器。

### 5. 端到端验证（部分）
- 站点 `http://127.0.0.1:8080/#/library/j2me` 索引并加载 patched JAR ✅
- 游戏启动：HandlerUI 配置页 → 标题画面「Empire Online - Blade Art Magic」✅
- 输入控制器 `__XIAOCHAO_INPUT_CONTROLLER__.press/release` 有效 ✅
- 标题画面后进登录流程：未跑通（见下）

## 未完成 / 阻塞

### A. 浏览器自动化断连
- ultrago 桌面客户端 bridge 报 `fetch failed`，无法继续自动按键
- 已重启 agentchrome backend（8787/8788/8789 正常），无效
- osascript 被沙箱拒绝辅助功能权限
- **需要人在浏览器手动按键**，或恢复 WorkBuddy 桌面客户端 bridge

### B. 服务端响应未真机验证
- `loginFullResponse()` / `handleMap()` 的字节结构有源码证据 + 单测，但**未经客户端实际消费验证**
- 需要客户端发 r60/r13 请求后，观察是否进游戏/报错

### C. 游戏世界数据缺失
- 地图 tile、刷怪点、NPC 分布不在任何包里（原作在已关停服务器）
- 即使协议全通，也只能做出空地图 + 站桩角色
- 可从 APK 的图鉴数据补：怪物属性、技能、装备、任务文本（走 `api.fooapp.com`，需破解加密）

### D. 未还原的协议细节
- 地图 flags bit 3/7/8/9 的实体数据（NPC/物品）结构已定位但未实现
- `az.a(DataInputStream, boolean)` NPC 结构庞大，需真实数据才有意义
- 战斗/任务响应格式未还原

## 下一步优先级

1. **恢复浏览器操作** → 让客户端发第一个登录请求 → 抓包验证 `loginFullResponse`
2. 根据抓包修正响应字节（如果有解析错位）
3. 实现地图 flags bit 3（NPC 列表）→ 地图里能看到站桩 NPC
4. 从 `api.fooapp.com` dump 图鉴数据 → 填进怪物/NPC/技能表
5. （可选）反编译 `ag`/`ai`/`co` 完整还原剩余命令

## 一句话现状

**协议骨架和工具链已经做完，服务端能回有源码证据的字节，JAR 能在浏览器里跑到标题画面。卡在"客户端实际消费响应"这一步——需要浏览器工具恢复或人工按键。**
