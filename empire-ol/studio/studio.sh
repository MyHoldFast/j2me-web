#!/usr/bin/env bash
# 创作台进程管理：start | stop | status | logs
# 与游戏服务端（tools/server.sh）完全独立。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
PIDFILE="$ROOT/.studio.pid"
LOGFILE="$ROOT/.studio.log"
PORT="${STUDIO_PORT:-8920}"

# 与 tools/server.sh 一致：读取仓库根目录 .env.local / .env（已有环境变量优先）。
# EMPIRE_ADMIN_TOKEN / EMPIRE_GAME_SERVER 等发布与反向导入配置都从这里来。
for _f in "$ROOT/../.env.local" "$ROOT/../.env"; do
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

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

case "${1:-status}" in
  start)
    if running; then echo "已在运行 (pid $(cat "$PIDFILE"), port $PORT)"; exit 0; fi
    cd "$ROOT"
    STUDIO_PORT="$PORT" npm run start >>"$LOGFILE" 2>&1 &
    echo $! >"$PIDFILE"
    sleep 2
    if running; then
      echo "已启动: pid $(cat "$PIDFILE") → http://127.0.0.1:$PORT/studio/"
      echo "日志: $LOGFILE"
    else
      echo "启动失败，日志：" >&2; tail -30 "$LOGFILE" >&2; exit 1
    fi
    ;;
  stop)
    if running; then kill "$(cat "$PIDFILE")" 2>/dev/null || true; sleep 1; fi
    rm -f "$PIDFILE"
    echo "已停止"
    ;;
  status)
    if running; then echo "运行中 (pid $(cat "$PIDFILE"), port $PORT)"; else echo "未运行"; fi
    ;;
  logs)
    tail -n 100 "$LOGFILE"
    ;;
  *)
    echo "用法: $0 {start|stop|status|logs}" >&2
    exit 1
    ;;
esac
