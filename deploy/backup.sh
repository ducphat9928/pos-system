#!/bin/sh
# Sao lưu Postgres: chạy ngay khi khởi động rồi mỗi 24 giờ; giữ BACKUP_KEEP bản mới nhất trong /backups (= deploy/backups).
# Chép ra ngoài máy chủ: xem docs/DEPLOY.md (rclone / rsync thư mục deploy/backups bằng cron của VPS).
set -u
KEEP="${BACKUP_KEEP:-30}"

backup() {
  f="/backups/${PGDATABASE}-$(date +%Y%m%d-%H%M%S).dump"
  if pg_dump -Fc -f "$f.part"; then
    mv "$f.part" "$f"
    echo "[backup] $(date '+%F %T') ✓ $f ($(du -h "$f" | cut -f1))"
  else
    rm -f "$f.part"
    echo "[backup] $(date '+%F %T') ✗ pg_dump lỗi" >&2
  fi
  # Xoá bản cũ, chỉ giữ KEEP bản mới nhất
  ls -1t /backups/*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
}

# Đợi backend tạo xong database (lần chạy đầu tiên trên VPS mới)
until psql -Atqc 'SELECT 1' >/dev/null 2>&1; do sleep 5; done
while true; do
  backup
  sleep 86400
done
