#!/usr/bin/env bash
# 本地服务端管理：start | stop | status | logs
# 用 PID 文件 + 脱离终端的方式启动，关掉这个 shell 也不会停。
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
cd "$(dirname "$0")/../server"
ROOT="$(pwd)"

PIDFILE="$ROOT/.server.pid"
LOGFILE="$ROOT/.server.log"
PORT="${EMPIRE_SERVER_PORT:-18790}"
HOST="${EMPIRE_BIND_HOST:-0.0.0.0}"
CAPTURE="${EMPIRE_CAPTURE_DIR:-/tmp/empire-capture}"

running() {
  [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null
}

case "${1:-status}" in
  start)
    if running; then
      echo "已在运行 (pid $(cat "$PIDFILE"), port $PORT)"
      exit 0
    fi
    if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "端口 $PORT 已被占用，先执行: bash tools/server.sh stop" >&2
      exit 1
    fi
    EMPIRE_BIND_HOST="$HOST" EMPIRE_SERVER_PORT="$PORT" \
    EMPIRE_CAPTURE_DIR="$CAPTURE" \
      node src/index.js >"$LOGFILE" 2>&1 &
    echo $! >"$PIDFILE"
    sleep 1
    if running; then
      echo "已启动: pid $(cat "$PIDFILE"), http://$HOST:$PORT"
      echo "日志: $LOGFILE"
      echo "抓包: $CAPTURE"
    else
      echo "启动失败，日志：" >&2
      tail -20 "$LOGFILE" >&2
      exit 1
    fi
    ;;
  stop)
    if running; then
      kill "$(cat "$PIDFILE")" 2>/dev/null || true
      sleep 1
      kill -9 "$(cat "$PIDFILE")" 2>/dev/null || true
      rm -f "$PIDFILE"
      echo "已停止"
    else
      echo "未在运行"
    fi
    # 兜底：清掉还占着端口的进程
    leftover="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
    if [ -n "$leftover" ]; then
      echo "$leftover" | xargs -r kill -9 2>/dev/null || true
      echo "已清理占用 $PORT 的进程: $leftover"
    fi
    ;;
  status)
    if running; then
      echo "运行中: pid $(cat "$PIDFILE"), port $PORT"
      curl -sS -m 2 -o /dev/null -w "健康检查: HTTP %{http_code}\n" \
        -X POST "http://127.0.0.1:$PORT/m/h?r=65" -d 'r=65' || true
      CAPLINES=$(wc -l <"$CAPTURE/requests.jsonl" 2>/dev/null || echo 0)
      echo "抓包条数: $CAPLINES"
    else
      echo "未运行"
      exit 1
    fi
    ;;
  logs)
    tail -f "$LOGFILE"
    ;;
  *)
    echo "用法: bash tools/server.sh {start|stop|status|logs}" >&2
    exit 2
    ;;
esac
