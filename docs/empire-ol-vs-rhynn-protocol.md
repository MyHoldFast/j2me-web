# 帝国 OL ↔ Fantasy Worlds: Rhynn 协议对照

对照对象：
- **帝国 OL**（2011, lakoo, J2ME MIDP-1.0）：本仓库 `empire-ol/` 逆向结论，证据 `decompiled/*.java` + `PROTOCOL.md`
- **Rhynn**（2011, macrolutions, J2ME）：`marlowe-fw/rhynn` 官方开源源码

结论先行：**两者不是同一代架构。** 帝国 OL 是「HTTP 请求-响应 + 位图快照下发」的网页式同步；Rhynn 是「TCP 长连 + 3 字节消息号 + 服务端主动推送 diff」的 MMO 权威服。帝国 OL 服务端本质是数据仓库，Rhynn 服务端是模拟器。

---

## 一、总览

| 维度 | 帝国 OL | Rhynn |
|---|---|---|
| 传输 | HTTP（`Connector.open`，GET 带 query / POST 带 body）`ag.java:104` | 裸 TCP `SocketConnection`（可切半双工双 socket）`GameBitsNetManager.java:24-28` |
| 端点 | 5 个 IP 轮询 `http://221.130.196.x:9090/m/h?` `av.java:30` | 1 个 host + 3 个端口（duplex / read / write）`GameBitsNetManager.java:93` |
| 请求形式 | URL 编码键值：`r=12&pid=&map=&d=&t=&msg=&b=` `ai.java:5966` | 二进制 |
| 请求编号 | `r=NN` 字符串，65 个 `PROTOCOL.md §1` | 3 字节无符号 id，4 位数命名段 2050–2820 `FWSMessageIDs.h:12-80` |
| 响应形式 | 二进制 `[u8 r][i16 status]<字段…>` `PROTOCOL.md §2` | 二进制 `[u8 len][3B id]<payload>` `FWServer.cpp:141,146` |
| 服务端语言 | 原版 J2EE；本项目 Node.js 重写 `server/package.json` | C++（MinServer + mysqlpp）`FWServer.cpp:180` |
| 连接生命周期 | 无长连，请求即生命 | 长连 + 60 秒无活动踢线 `FWServer.cpp:125` |

## 二、帧与编码

| 项 | 帝国 OL | Rhynn |
|---|---|---|
| 帧头 | 请求：纯文本 query；响应：`[u8 r][i16 status]` | `[u8 总长][3B 消息号]`，`len<4` 判非法 `FWServer.cpp:141` |
| 长帧 | 无（HTTP 自带） | 客户端侧 `[0][hi7][lo8]` 长消息形式，用于 >255 字节 `GameBitsNetListener.java:174-205`；`netChunkSize=512` 分块传图/地图 `config.txt` |
| 整数编码 | 标准 Java `DataInputStream`：大端补码 `readShort/readInt` | **自定义**：首字节最高位当符号位，其余 7 位入值（2/3/4 字节）`NetTools.java:13-58` |
| 字符串 | `readUTF`（2 字节长度 + modified UTF-8） | 项目内约定（`FWMessageGenerator` 生成读写代码） |
| 字节序 | 大端 | 大端（但符号位打包方式不同，两边不能直接复用 codec） |
| Nagle | 无控制 | 显式 `disallowTCPDelay()` `FWClient.cpp:14` |

## 三、会话与鉴权

| 项 | 帝国 OL | Rhynn |
|---|---|---|
| 注册 | `r=66` | `MSGID_GAME_USER_REGISTER_REQUEST 2050 / RESULT 2051` |
| 登录 | `r=60`（`un/pwd/cp/rop/v/lan/scc/hs`）`PROTOCOL.md §1` | 账号由 2050 建立，角色维度走 `2160 GET_CHARACTERS / 2200 SELECT` |
| 会话凭据 | `av.bn` session key + `av.bm` uid + `pid` 角色 id，随每个请求重复携带 | 连接即会话，`FWClient` 持有 user/character，服务端用 `conditionApplies()` 校验 `character_selected / active / alive` `FWClient.cpp:38-56` |
| 角色列表 | `r=60` 响应带 `bx` 列表（首字节位域：bit7 性别 / bit4-6 种族 / bit0-3 职业）`PROTOCOL.md §5` | `2162 CHARACTER_FOR_LIST` 每条角色一帧 |
| 心跳 | `r=12`（携带 `d=` 待执行命令队列、`t=tick`） | `MSGID_GAME_PING 1024 / PONG 1025` + 60s idle `FWServer.cpp:125` |
| 版本校验 | `r=57`（`v/lan`）、`r=60` 带 `v` | `MSGID_GAME_VERSION_REQUEST 1030 / VERSION 1031` |
| 包校验 | 无签名 | `FWPacketValidator::isPacketValid(msg,len,useSignature)` 可插拔，默认放行 `FWPacketValidator.h:12` |

## 四、世界数据下发（最大分歧点）

| 项 | 帝国 OL | Rhynn |
|---|---|---|
| 地图 | **位图段下发**：`r=13` 响应头 8×i32 + 22 个 flag 段，按 bit 升序；客户端 `for j=0..31` 顺序读 `PROTOCOL.md §7, §8.5` | **分块流式**：`2325 PLAYFIELD_LOAD_REQUEST` → `2327 LOAD_CHUNK`，512 字节/包 `config.txt` |
| 场景对象 | 段位：bit11 `co`（地形）、bit13 `ba`（物件/怪物）、bit1 `v.s`（玩家实体）、bit15 贴图、bit17 实体列表 | 实体级消息：`2710 CHARACTER_ADD / 2713 REMOVE / 2700 MOVE / 2705 MOVE_INFO` |
| 图标/美术 | 打进客户端 jar（`ani/`、`t1,t2,t4,t5`） | **运行时下发**：`1060 GRAPHICS_LOAD_REQUEST → 1061 INFO → 1062 CHUNK`，`netChunkSize=512` |
| 增量机制 | `ai.z` 递进表 `bA=[256,0x100000,0x6008600,262144,524288]`，客户端按已有 flags 请求下一段 `PROTOCOL.md §5` | 服务端按视野/事件主动推 diff，客户端无「请求下一段」概念 |
| 周期同步 | 客户端每 ~18 秒重发 `r=13&map=1&b=2304` `PROTOCOL.md §9.6` | 无轮询，事件驱动 |
| 切图 | `r=90` 世界地图 → 挂起 → 下次 `r=13` 响应头 `n3` 换目标图 `PROTOCOL.md §9.7` | `2310 ENTER_WORLD_REQUEST` / `2330 ENTER_REQUEST` / `2332 RESULT` |

## 五、战斗

| 项 | 帝国 OL | Rhynn |
|---|---|---|
| PvE 判定 | **100% 客户端本地**：状态 26 调 `cr.a()` 用本地 `Random(seed)` 模拟整回合 `PROTOCOL.md §9.3` | **服务端权威**：`2800 ATTACK_REQUEST` → 服务端算 → `2803 HIT_INFO / 2804 HIT_MISS` |
| 结算 | 客户端上报 `r=33`（`bs=2` 胜 / 1 败 / 3 同归于尽 / 4 超时）`PROTOCOL.md §9.4` | 服务端直接下发 `2820 CHARACTER_KILLED` 与奖励 |
| PvP | `r=35` 开局 + `r=30/r=36` 回合（服务端权威，仅在 `bn==2` 时启用）`PROTOCOL.md §9.3` | 与 PvE 同一套（无两套协议） |
| 怪物归属 | 无共享怪物，每个客户端本地实例各自打 `PROTOCOL.md §9.5` | 同一世界实体，天然共享 |
| 怪物生命周期 | 全客户端：`ba.e()` 置 1000 帧（≈50s）冷却，客户端无删除代码 `PROTOCOL.md §9.9` | 服务端持有实体，死亡即广播 remove |

## 六、错误与扩展

| 项 | 帝国 OL | Rhynn |
|---|---|---|
| 业务错误 | `status < 0` 时字段变为 UTF 错误消息 `PROTOCOL.md §2` | 每消息独立 RESULT 帧（如 2051/2183/2332） |
| 协议错误 | 无统一处理；格式错→客户端 `UTFDataFormatException` / NPE 崩溃（实测过） | `len<4` → 踢线；未注册 id → 踢线；handler 返回 false → 踢线 `FWServer.cpp:141-165` |
| 未知命令 | 本项目 fallback 返回 `[u8 r][i16 0]` 空成功包 | 未注册直接断开（严格） |
| 权限条件 | 分散在各 `r` 分支里 | 集中在 `ClientCondition`（selected/active/alive）`FWClient.cpp:38` |
| 列表 | 65 命令，`PROTOCOL.md §1` | 约 80 个消息号，按域分段（USER 2050 / PLAYFIELD 2310 / ITEM 2410 / CHARACTER 2700 / SYSTEM 64） |

---

## 七、可借鉴点（针对帝国 OL 服务端重写）

1. **消息号分域**：Rhynn 的 `20xx USER / 21xx CHARACTER / 23xx PLAYFIELD / 24xx ITEM / 27xx–28xx GAME` 分段，比帝国 OL 的裸 `r=NN`（12,13,15,18,20…107 混乱递增）更可维护。帝国 OL 的 `r` 值不可改（客户端写死），但可以在自己的路由层加命名常量与分段文档。
2. **条件校验集中化**：Rhynn 把「必须先选角色」「必须活着」抽成 `ClientCondition`，帝国 OL 目前散落在各 handler 里；把 `pid/session` 校验做成中间件，能避免一批「没进图就收到 r=15」的脏包崩溃。
3. **严格拒绝非法包**：帝国 OL 客户端对异常字节极度脆弱（多段错位 → `UTFDataFormatException` 直接退回登录，`PROTOCOL.md §8.5`）。服务端出包应当做「长度自校验 + 段顺序断言」，Rhynn 的 `handler 返回 false 即踢线` 是可照抄的兜底策略。
4. **不要照搬心跳语义**：帝国 OL 的 `r=12` 同时承担「心跳 + 命令队列回执 + 时间戳」，Rhynn 的心跳是独立 ping/pong。帝国 OL 这边的队列回执（`ce.a`）不能拆 —— 拆了客户端拿不到命令结果。
5. **PvE 服务端无权**：帝国 OL 的 PvE 本质是「客户端算完上报」，服务端能做的只有奖励校验。要做真正的多人共享怪物，必须新开一套 PvP 式会话（`r=35 + r=30/36`），这是协议层的新增能力，不是补丁。
