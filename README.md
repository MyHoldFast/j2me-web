# 大宋豪侠逆向复活工程

本目录只负责《大宋豪侠2之武魂醒觉》的授权范围内逆向研究、协议建模和本地服务端重建。

## 目录

- `大宋豪侠2之武魂醒觉.jar`：原始研究样本，保持只读
- `analysis/dasong/`：静态分析、类索引、资源和协议证据
- `tools/dasong/`：JAR 分析、classfile 解析、帧摘要与回放工具
- `dasong-server/`：本地兼容服务端与 SQLite 存档
- `docs/superpowers/`：设计和实施记录

模拟器、网页 UI、MRP 和部署工程由 `xiaochao-bawang` 项目承接，本目录不再包含或修改它们。

## 动态工作流

```text
样本校验 → classfile 索引 → 网络调用定位 → 资源/编码分析
→ 协议证据记录 → 状态机建模 → 本地兼容服务端
→ 脱敏回放 → 最小可玩闭环 → 交付审计
```

当前业务状态机候选见 `analysis/dasong/protocol-candidates.json`，登录链路见 `analysis/dasong/login-state-machine.md`。

当获得授权响应样本时，将 JSONL 回放文件放入 `analysis/dasong/replays/`，并设置 `DASONG_LEGACY_REPLAY` 启动服务端。未命中的旧协议请求会 fail-closed，不返回猜测数据。

每一阶段必须有：输入证据、输出文件、自动化检查、未解决问题和下一阶段入口。没有证据的协议字段标记为 `UNKNOWN`，不猜测。

## 当前运行

```bash
npm install --prefix dasong-server
npm run dev --prefix dasong-server
curl http://127.0.0.1:8091/healthz
npm test --prefix dasong-server
node --test tools/dasong/*.test.mjs
```

服务端默认只监听 `127.0.0.1:8091`。原始 JAR 不会被重打包或覆盖。
