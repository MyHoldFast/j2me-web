#!/usr/bin/env bash
# 从 deploy/backup.sh 的产物恢复数据库。
#
#   bash deploy/restore.sh deploy/backups/empire-20261213-041000.sql.gz
#   bash deploy/restore.sh <file> --yes
#
# 恢复会覆盖当前库（pg_dump --clean --if-exists），默认要求输入 yes。
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
: "${POSTGRES_USER:=empire}"
: "${POSTGRES_DB:=empire}"

FILE="${1:-}"
CONFIRM="${2:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "用法: bash deploy/restore.sh <backup.sql.gz> [--yes]" >&2
  exit 2
fi
if [ "$CONFIRM" != "--yes" ]; then
  echo "即将用 $FILE 覆盖数据库 $POSTGRES_DB，输入 yes 继续："
  read -r answer
  [ "$answer" = "yes" ] || { echo "已取消"; exit 1; }
fi

echo "[restore] $FILE -> $POSTGRES_DB"
gunzip -c "$FILE" | docker compose -f docker-compose.yml exec -T pg \
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"

echo "[restore] 重启游戏服务端..."
docker compose -f docker-compose.yml restart game
echo "[restore] 完成。健康检查："
curl -fsS "http://127.0.0.1:${GAME_PORT:-18790}/healthz" || true
echo