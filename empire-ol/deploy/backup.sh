#!/usr/bin/env bash
# 备份游戏数据库（PostgreSQL）+ 内容包，带保留天数。
#
# 用法：
#   bash deploy/backup.sh
#   BACKUP_DIR=/srv/backups RETENTION_DAYS=30 bash deploy/backup.sh
#
# 建议 cron（每天 04:10）：
#   10 4 * * * cd /opt/emberwild/empire-ol && bash deploy/backup.sh >> /var/log/emberwild-backup.log 2>&1
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
cd "$DIR"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

: "${POSTGRES_USER:=empire}"
: "${POSTGRES_DB:=empire}"
BACKUP_DIR="${BACKUP_DIR:-$DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

echo "[backup] pg -> $BACKUP_DIR/empire-$STAMP.sql.gz"
docker compose -f docker-compose.yml exec -T pg \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --clean --if-exists \
  | gzip -9 > "$BACKUP_DIR/empire-$STAMP.sql.gz"

echo "[backup] content -> $BACKUP_DIR/content-$STAMP.tar.gz"
tar czf "$BACKUP_DIR/content-$STAMP.tar.gz" \
  -C "$ROOT" server/content server/.env.example 2>/dev/null || true

# 校验备份不是空文件
[ -s "$BACKUP_DIR/empire-$STAMP.sql.gz" ] || { echo "[backup] 空备份，失败" >&2; exit 1; }

find "$BACKUP_DIR" -type f -name 'empire-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -type f -name 'content-*.tar.gz' -mtime +"$RETENTION_DAYS" -delete
echo "[backup] done, retention=${RETENTION_DAYS}d"
ls -lh "$BACKUP_DIR" | tail -5