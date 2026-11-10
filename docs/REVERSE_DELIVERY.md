# 逆向复活交付说明

## 目录边界

`trygame` 只保留 JAR 逆向与本地服务端研究内容。J2ME 模拟器、网页 UI、MRP 和部署工程已由 `xiaochao-bawang` 承接，不属于本项目交付物。

## 交付物

- `大宋豪侠2之武魂醒觉.jar`：原始样本
- `analysis/dasong/manifest.json`：Manifest 与 SHA-256
- `analysis/dasong/inventory.json`：资源/类清单
- `analysis/dasong/class-index.json`：56 个 class 的常量池、字段、方法和网络引用
- `analysis/dasong/protocol-candidates.json`：17 个请求候选、42 个出站队列写入候选、4 个响应消费者
- `dasong-server/src/protocol/legacy-commands.ts`：已确认命令词汇的安全分类器
- `dasong-server/src/protocol/legacy-battle.ts`：已确认战斗响应字段分类器
- `analysis/dasong/login-state-machine.md`：登录请求/响应状态机静态证据
- `analysis/dasong/cfr-method-evidence.md`：CFR 交叉验证的 wire 算法证据
- `analysis/dasong/resource-findings.md`：解密线路表、默认首包和资源发现
- `analysis/dasong/map-catalog.json`：解密 `.tij` 地图块的头部、4-byte cell 网格和阻挡位统计
- `analysis/dasong/resource-catalog.json`：443 个资源的大小、摘要、格式和编码候选
- `analysis/dasong/resources/`：已解密的 `t/list.dat`、`csys/ver.dat` 和提取 manifest
- `analysis/dasong/protocol-evidence.md`：网络调用与协议证据等级
- `analysis/dasong/rea-artifact.json`：REA 6.8.0 对 JAR 容器的独立证据包
- `tools/dasong/class-index.py`：无 JVM 依赖的 classfile 索引器
- `tools/dasong/class-disasm.py`：选定方法的带偏移 bytecode 列表
- `tools/dasong/resource-catalog.py`：资源目录工具
- `tools/dasong/frame-replay.mjs`、`hex-dump.mjs`：脱敏帧研究工具
- `tools/dasong/legacy-capture.mjs`：仅监听 loopback 的 HTTP 请求捕获器
- `tools/dasong/encode-bootstrap.mjs`：生成已恢复格式的本地首包（默认只生成无账号 slot 包）
- `dasong-server/`：仅监听 loopback 的本地研究服务器
- `dasong-server/src/protocol/legacy-codec.ts`：已确认的旧请求帧编码子集
- `dasong-server/src/protocol/legacy-response.ts`：已确认标记/片段扫描子集
- `dasong-server/src/protocol/legacy-socket-codec.ts`：已确认 socket 握手和出站帧编码子集

## 验收命令

```bash
cd /Users/huangqinchao/work/project/trygame
npm install --prefix dasong-server
npm rebuild better-sqlite3 --prefix dasong-server
npm test --prefix dasong-server
npm run typecheck --prefix dasong-server
python3 -m unittest tools/dasong/test_class_index.py tools/dasong/test_resource_catalog.py
node --test tools/dasong/analyze-jar.test.mjs
```

## 当前能力

本地服务器已覆盖测试世界的注册、登录、角色、移动、NPC、基础战斗和 SQLite 存档流程。它使用 JSON/HTTP 研究协议，不冒充原始二进制协议。

静态分析已经确认 HTTP 调用、旧 WAP 代理头、`.jsp` 路径、UTF-8 文本 POST、`application/octet-stream` 二进制 POST、响应标签和 StreamConnection 分支；原始二进制协议的字段、校验、压缩/加密和真实服务器状态仍未确认。

资源层的 `OO000OO` 解密算法也已恢复：从尾部向前做前一字节 XOR，最后将首字节 XOR `length & 0xff`。使用 `tools/dasong/resource-decrypt.py` 可重建 `d/`、`t/`、`csys/` 加密资源；`c/*.spt/.img` 是独立的未加密精灵格式，由 `sprite-catalog.py` 直接读取。

目前已将确认的请求帧子集编码为可测试 codec：`0x00 0x00` 前缀、UTF-8 行、`0x0A` 分隔和 `0x200` 批次检查。它尚未接管原客户端连接，因为响应帧和业务命令仍不完整。

进一步通过 CFR 交叉验证了 HTTP body 的小端 checksum 和链式 XOR 变换；codec 需要运行时 `OO00 + 1` seed，不能在没有会话证据时固定。响应扫描器也已按 `127/126/125` 分支和 typed-frame 结构实现。

可用本地捕获器接收后续授权测试样本：

```bash
node tools/dasong/legacy-capture.mjs --port 8092 --out analysis/dasong/captures --record-body
```

它只绑定 `127.0.0.1`，不访问外部地址；默认返回空 `204`，并记录请求路径、旧代理头、长度、摘要和可选 Base64 原始体。

本地服务端也支持 `POST /legacy/<path>`。设置 `DASONG_LEGACY_REPLAY` 指向 JSONL 回放文件后，只有请求体 SHA-256 精确命中授权样本才返回样本响应；未知请求返回 `204`，并带 `x-legacy-replay: miss`。

## REA 加速结果

已通过官方 `morluto/rea` 的 `rea-agents@6.8.0` 对 JAR 做独立容器审计。REA 确认样本为 ZIP/JAR、SHA-256 一致、容器条目覆盖完整；它本身没有把该 J2ME classfile 自动还原成 Java 源码，也没有产生网络协议字段，因此继续保留本项目的 classfile 解析器和证据链。REA 最适合后续处理授权的 HAR/pcap、进程捕获和真实响应样本。

## 诚实的完成标准

只有在获得可重复的授权网络样本并完成 codec 回放后，才能把“本地研究服务器”升级为“原客户端协议兼容服务器”。在此之前，任何声称原 JAR 已完整联网复活的说法都不成立。
