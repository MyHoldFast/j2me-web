# 动态逆向工作流

## 原则

1. 原始 JAR 只读；每次分析记录 SHA-256。
2. 静态证据、运行证据和推断分开记录。
3. `UNKNOWN` 不得被实现为事实；只有重复证据才能升级为 `CONFIRMED`。
4. 每个阶段有明确的停止条件和回退路径。
5. 只研究本地授权样本，不连接未知第三方服务，不使用真实账号。

## 阶段状态

| 阶段 | 输入 | 输出 | 通过条件 | 状态 |
|---|---|---|---|---|
| S0 样本固定 | JAR | SHA-256、Manifest | 复算一致 | DONE |
| S1 类文件索引 | JAR | `class-index.json` | 56 类全部可解析 | DONE |
| S2 网络定位 | class index | `class-index.json`、`protocol-evidence.md` | URL、Connector、调用类成对出现 | DONE (static) |
| S3 资源建模 | 资源目录 | `resource-catalog.json` | `.dat/.tij/.img/.spt` 分类可复现 | DONE (catalog) |
| S4 协议建模 | 静态线索/脱敏帧 | `protocol-evidence.md`、legacy codecs | 请求帧和响应标记子集有证据 | PARTIAL (wire subset) |
| S5 服务端兼容 | 协议模型 | server modules/tests | 本地最小闭环通过 | PARTIAL |
| S6 回放验收 | 固定样本 | replay report | 重放结果稳定 | TODO |
| S7 交付 | 全部产物 | release bundle/report | 可复现启动、无模拟器文件 | TODO |

## 每轮循环

```text
读取状态 → 选一个最小未知项 → 先写失败检查
→ 采集/解析证据 → 更新模型 → 运行全套检查
→ 记录结论与风险 → 推进下一个未知项
```

## 当前优先级

1. 解析 Java classfile 常量池和方法表，定位网络调用点。
2. 关联 URL、`Connector.open`、输入输出流和 HTTP 属性设置。
3. 解析 `t/`、`csys/`、`d/` 资源中的编码和字段。
4. 建立请求状态机；未知协议字段保持 UNKNOWN。
5. 将已确认状态映射到本地服务端并增加回放测试。

## 已确认 wire subset

- 请求：`0x00 0x00` + UTF-8 行 + `0x0A`，批次判断使用 `0x200`。
- 响应：扫描 `0xFFFF/0xFFFE/0xFFFD` 控制值；普通片段按双零终止候选分段。
- 文本/图片/业务控制的具体语义仍分别标为 `UNKNOWN`，由 `legacy-response.ts` 保留原始 bytes。
