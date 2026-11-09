# 逆向工具

## REA

官方仓库已拉取到本机工作区：

```text
tools/vendor/rea
```

当前源码提交：`35f1c3517fa8b71f27a5ee50816482028858611f`

REA 源码和构建产物不纳入 `trygame` Git 提交；`.gitignore` 保留本地工具目录。使用 Node.js 22.23.4+ 时可在该目录重新安装/构建：

```bash
cd tools/vendor/rea
npm ci
npm run build
node scripts/rea.mjs inspect-artifact \
  ../../../大宋豪侠2之武魂醒觉.jar \
  --detail summary \
  --evidence_output ../../../analysis/dasong/rea-local-artifact.json \
  --format json
```

当前机器 Node.js 为 22.22.0，使用 `npm_config_engine_strict=false npm ci --ignore-scripts` 和源码构建完成验证；升级 Node 后应去掉该兼容参数。

REA 已确认 JAR 的 ZIP 容器完整性和 SHA-256，但没有针对 J2ME classfile 的专用反编译器。因此本项目继续使用 `tools/dasong/class-index.py` 和 `class-disasm.py` 做 JVM classfile 级分析；REA 主要用于独立证据包、后续 HAR/pcap/进程捕获和结果审计。

实测将单个 `O0OOOO.class` 交给 REA 会被明确拒绝为 `unsupported binary format`，所以没有把 REA 的 native/managed 结果误当作 Java bytecode 结果。
