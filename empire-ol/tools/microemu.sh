#!/usr/bin/env bash
# 用 MicroEmulator（真正的桌面 J2ME 模拟器）跑 patch 后的游戏。
#
# 为什么用它：站点内置的 j2me.js 运行时在跑这个游戏时会卡死主线程
# （Console 里 up 之后 setTimeout 不再执行、eval 180s 超时），
# MicroEmulator 是原生 Java，没有这个问题。
#
# 注意：模拟器跑在宿主机，所以 JAR 必须 patch 成 127.0.0.1，
# 不是容器用的 host.docker.internal（宿主机解析不了这个域名）。
#
# 用法: bash tools/microemu.sh [jar路径]
#       bash tools/microemu.sh --clean    卸载（删除下载的 jar）
#       bash tools/microemu.sh --help     看说明
#   不带参数则自动 patch 原版 JAR 到 127.0.0.1:18790 再启动
set -euo pipefail

# ── 从 .env / .env.local 加载配置（用绝对路径，避免 cd 之后 dirname 失效）──
_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
_EMPIRE_ROOT="$(cd "$_SCRIPT_DIR/.." && pwd)"
for _f in "$_EMPIRE_ROOT/.env.local" "$_EMPIRE_ROOT/.env"; do
  [ -f "$_f" ] || continue
  while IFS= read -r _line || [ -n "$_line" ]; do
    case "$_line" in ''|'#'*) continue;; esac
    _k="${_line%%=*}"; _v="${_line#*=}"
    _k="$(echo "$_k" | tr -d '[:space:]')"
    [ -z "$_k" ] && continue
    eval "_cur=\${$_k:-}"
    [ -n "$_cur" ] && continue
    export "$_k=$_v"
  done < "$_f"
done
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

CACHE="${TMPDIR:-/tmp}/empire-microemu"
PORT="${EMPIRE_SERVER_PORT:-18790}"
SRC_JAR="/Users/huangqinchao/Downloads/empireonli_fzakjph5.jar"

case "${1:-}" in
  --help|-h)
    cat <<'EOF'
MicroEmulator —— 桌面 J2ME 模拟器，用来跑本项目的游戏，不依赖站点 runtime。

为什么需要它：
  站点用的 j2me.js 运行时跑这个游戏会卡死主线程（Console 里操作后 setTimeout 不再执行），
  MicroEmulator 是原生 Java 实现，没有这个问题。

用法：
  bash tools/microemu.sh                      自动 patch 原版 JAR 后启动（英文版）
  bash tools/microemu.sh build/empire-zh-local.jar   直接启动指定 JAR（如中文版，不再 patch）
  bash tools/microemu.sh --clean              卸载（删除临时目录里的 1.6MB jar）
  bash tools/microemu.sh --help               本说明

先决条件：
  服务端要在跑：bash tools/server.sh start

键位：
  方向键=移动  Enter=确认  F1=左软键(Save)  F2=右软键(Exit)  数字键=输入

下载内容（仅放在临时目录，不安装任何东西）：
  microemu-cldc/midp/javase/javase-swing + jsr-120(WMA) + jsr-135(MMAPI) + jsr-75 + asm3
  目录：$TMPDIR/empire-microemu
EOF
    exit 0
    ;;
esac

# 卸载：全部产物只是这个临时目录里的 jar，删掉即干净，不涉及任何系统安装
if [ "${1:-}" = "--clean" ]; then
  echo "删除 $CACHE"
  rm -rf "$CACHE"
  echo "已清理。MicroEmulator 只是几个 Java 库，未安装任何 app / 服务 / 配置。"
  exit 0
fi

mkdir -p "$CACHE"

HOST_JAVA="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null || echo /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home)}"

# ---- 依赖 ----
dl() {
  # 有些 jar（jsr-120）只有 5KB，阈值不能设太高，否则会反复重下
  [ -f "$CACHE/$1.jar" ] && [ "$(wc -c <"$CACHE/$1.jar")" -gt 1000 ] && return 0
  echo "  下载 $1 ..."
  curl -sSL -m 90 -o "$CACHE/$1.jar" "$2"
}
echo "=== 1. 准备 MicroEmulator ==="
dl microemu-cldc        "https://repo1.maven.org/maven2/org/microemu/microemu-cldc/2.0.4/microemu-cldc-2.0.4.jar"
dl microemu-midp        "https://repo1.maven.org/maven2/org/microemu/microemu-midp/2.0.4/microemu-midp-2.0.4.jar"
dl microemu-javase      "https://repo1.maven.org/maven2/org/microemu/microemu-javase/2.0.4/microemu-javase-2.0.4.jar"
dl microemu-javase-swing "https://repo1.maven.org/maven2/org/microemu/microemu-javase-swing/2.0.4/microemu-javase-swing-2.0.4.jar"
dl asm3                 "https://repo1.maven.org/maven2/asm/asm/3.3.1/asm-3.3.1.jar"
# HandlerUI mod 引用了 WMA（javax.wireless.messaging，短信支付），不带会 NoClassDefFoundError
dl microemu-jsr-120     "https://repo1.maven.org/maven2/org/microemu/microemu-jsr-120/2.0.4/microemu-jsr-120-2.0.4.jar"
# 游戏音效走 MMAPI
dl microemu-jsr-135     "https://repo1.maven.org/maven2/org/microemu/microemu-jsr-135/2.0.4/microemu-jsr-135-2.0.4.jar"
# FileConnection（JSR-75），部分资源加载会用到
dl microemu-jsr-75      "https://repo1.maven.org/maven2/org/microemu/microemu-jsr-75/2.0.4/microemu-jsr-75-2.0.4.jar"
echo "  依赖就绪"

# ---- JAR ----
if [ $# -ge 1 ]; then
  GAME_JAR="$1"
  echo "=== 2. 使用指定 JAR: $GAME_JAR ==="
else
  echo "=== 2. patch 原版 JAR -> 127.0.0.1:$PORT ==="
  T1="$(mktemp -t emu-s1).jar"
  T2="$(mktemp -t emu-s2).jar"
  EMPIRE_SERVER_HOST=127.0.0.1 EMPIRE_SERVER_PORT="$PORT" \
    node tools/patch-jar.mjs "$SRC_JAR" "$T1" | tail -1
  node tools/patch-av-static.mjs "$T1" "$T2" 127.0.0.1 "$PORT" | head -3
  GAME_JAR="$CACHE/empire-local-$PORT.jar"
  cp "$T2" "$GAME_JAR"
  rm -f "$T1" "$T2"
  echo "  生成 $GAME_JAR"
fi

# ---- 多语言自动应用（幂等：译文没改时替换 0 条，秒完成）----
# 译文统一放 analysis/i18n-zh.json，改完译文直接重跑本脚本即可，无需手动执行 localize
if [ "$GAME_JAR" = "$ROOT/build/empire-zh-local.jar" ] && [ -f "$ROOT/analysis/i18n-zh.json" ]; then
  echo "=== 2.5 应用多语言配置（幂等） ==="
  node "$ROOT/tools/localize.mjs" --apply "$ROOT/analysis/i18n-zh.json" "$GAME_JAR" \
    || echo "  ⚠ 多语言应用失败，继续用现有 JAR"
fi

CP="$CACHE/microemu-cldc.jar:$CACHE/microemu-midp.jar:$CACHE/microemu-javase.jar:$CACHE/microemu-javase-swing.jar:$CACHE/asm3.jar:$CACHE/microemu-jsr-120.jar:$CACHE/microemu-jsr-135.jar:$CACHE/microemu-jsr-75.jar"

echo "=== 3. 启动模拟器 ==="
echo "  服务端需先跑: bash tools/server.sh start"
curl -sS -m 2 -o /dev/null -X POST "http://127.0.0.1:$PORT/m/h?r=65" -d 'r=65' \
  && echo "  服务端 :$PORT 在线 ✓" \
  || echo "  ⚠ 服务端 :$PORT 无响应，先执行 bash tools/server.sh start"

# ★ 必须禁用 Java 代理：macOS 系统代理（Clash 7897）会被 Java 自动读取，
#   导致 MicroEmulator 的 HttpConnection 把 http://127.0.0.1:<port> 也送去代理，
#   代理不回 J2ME 需要的响应 → 客户端报「网络无响应」。
#   证据：不设这些参数时 http.proxyHost=127.0.0.1 http.proxyPort=7897。
#   useSystemProxies=false 是根因开关，其余几项兜底环境变量注入的代理。
exec "$HOST_JAVA/bin/java" \
  -Djava.net.useSystemProxies=false \
  -Dhttp.proxyHost= -Dhttp.proxyPort= \
  -Dhttps.proxyHost= -Dhttps.proxyPort= \
  -DsocksProxyHost= -DsocksProxyPort= \
  -Dhttp.nonProxyHosts='127.0.0.1|localhost|*.local' \
  -cp "$CP" \
  com.barteo.emulator.app.Main \
  --device org/microemu/device/default/device.xml \
  "$GAME_JAR"
