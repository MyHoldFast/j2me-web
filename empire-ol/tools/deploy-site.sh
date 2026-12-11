#!/usr/bin/env bash
# 幂等部署到「小潮霸王」站点。容器重建、镜像更新、或别人 reset 过 public/ 之后，
# 跑这一条就能把前端改动全部恢复。
#
# 用法:
#   bash tools/deploy-site.sh            部署 JAR + sw.js
#   bash tools/deploy-site.sh --jar-only 只部署 JAR
#   bash tools/deploy-site.sh --sw-only  只部署 sw.js
#   bash tools/deploy-site.sh --verify   只检查当前状态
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
SITE="/Users/huangqinchao/work/project/xiaochao-bawang"
CONTAINER="xiaochao-bawang-web-1"
JAR_DIR="$SITE/games/jar"
SW_SRC="$ROOT/frontend/sw.js"
MODE="${1:-all}"

need_server() {
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1
}
PORT="${EMPIRE_SERVER_PORT:-18790}"

verify() {
  echo "── 状态检查 ──"
  printf "%-22s " "站点容器:"
  docker inspect -f '{{.State.Status}}' "$CONTAINER" 2>/dev/null || echo "未运行"

  printf "%-22s " "容器内 sw.js:"
  local v
  v=$(docker exec "$CONTAINER" sh -c "head -1 /app/public/sw.js" 2>/dev/null | grep -oE "v[0-9]+" || echo "?")
  local n
  n=$(docker exec "$CONTAINER" sh -c "grep -c __jars /app/public/sw.js" 2>/dev/null || echo 0)
  if [ "$v" = "v3" ] && [ "$n" -ge 1 ]; then echo "v3 + network-first ✓"; else echo "v=$v (旧版，需重放) ✗"; fi

  printf "%-22s " "HTTP sw.js:"
  local hv
  hv=$(curl -sS -m 5 'http://127.0.0.1:8080/sw.js' 2>/dev/null | head -1 | grep -oE "v[0-9]+" || echo "?")
  echo "$hv"

  printf "%-22s " "站点 JAR:"
  ls "$JAR_DIR"/emberwild-local*.jar 2>/dev/null | xargs -n1 basename 2>/dev/null | tr '\n' ' ' || echo "无"
  echo

  printf "%-22s " "后端 :$PORT:"
  if need_server; then
    local code
    code=$(curl -sS -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/m/h?r=59" 2>/dev/null || echo "000")
    echo "在线 (HTTP $code)"
  else
    echo "未运行 ✗（bash tools/server.sh start）"
  fi
}

if [ "$MODE" = "--verify" ]; then
  verify
  exit 0
fi

# ---- sw.js：源码 + 容器内 ----
if [ "$MODE" = "all" ] || [ "$MODE" = "--sw-only" ]; then
  echo "=== 部署 sw.js ==="
  if [ ! -f "$SW_SRC" ]; then
    echo "缺少 $SW_SRC" >&2; exit 1
  fi
  cp "$SW_SRC" "$SITE/public/sw.js"
  docker cp "$SITE/public/sw.js" "$CONTAINER:/app/public/sw.js" >/dev/null
  echo "  源码 + 容器内均已更新"
  echo "  ⚠ 注意：public/ 在 .gitignore 里，且位于镜像层。容器重建需要重跑本脚本。"
fi

# ---- JAR：patch 后按内容哈希命名，绕过 Service Worker 缓存 ----
if [ "$MODE" = "all" ] || [ "$MODE" = "--jar-only" ]; then
  echo "=== 部署 JAR ==="
  # 站点在容器里，必须用 host.docker.internal（宿主机解析不了这个域名）
  bash tools/e2e.sh host.docker.internal 2>&1 | tail -20
fi

echo
verify
