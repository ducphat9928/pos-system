#!/usr/bin/env bash
# Chạy TRÊN VPS — do scripts/deploy-vps.sh (máy dev) gửi bản mới rồi gọi. Không chạy tay trừ khi cần triển khai lại.
# Lấy bản mới nhất trong $REL (tên trong file `latest`), thay mã nguồn ở $APP nhưng giữ trạng thái của deploy/
# (.env, backups, uploads, updates), sao lưu DB, build + khởi động lại, kiểm /health. Lỗi build → trả mã cũ về chỗ.
set -euo pipefail

REL="${POS_RELEASES_DIR:-/root/pos-releases}"
APP="${POS_APP_DIR:-/root/pos-system}"
KEEP_RELEASES=5
STATE=(.env backups uploads updates)

# Hai lần merge sát nhau → chạy lần lượt; lần sau thấy đã triển khai bản mới nhất thì bỏ qua.
exec 9>"$REL/.lock"
flock 9

sha=$(cat "$REL/latest")
if [ "$(cat "$REL/deployed" 2>/dev/null || true)" = "$sha" ]; then
  echo "· $(date '+%F %T') $sha đã chạy — bỏ qua"
  exit 0
fi
echo "== $(date '+%F %T') triển khai $sha"

move_state() { # $1 → $2 (thư mục deploy/)
  for f in "${STATE[@]}"; do
    if [ -e "$1/$f" ]; then rm -rf "${2:?}/$f"; mv "$1/$f" "$2/"; fi
  done
}

rm -rf "$APP.new" && mkdir -p "$APP.new"
tar -xzf "$REL/$sha.tar.gz" -C "$APP.new"

if [ -f "$APP/deploy/.env" ] && (cd "$APP/deploy" && docker compose ps --status running -q backup | grep -q .); then
  echo "· sao lưu trước khi cập nhật"
  (cd "$APP/deploy" && docker compose exec -T backup \
    sh -c 'pg_dump -Fc -f "/backups/${PGDATABASE}-$(date +%Y%m%d-%H%M%S)-predeploy.dump"')
fi

# Caddyfile bind-mount theo inode: container caddy vẫn đọc file cũ sau khi thay mã → đổi thì tạo lại container ở dưới.
caddy_changed=
cmp -s "$APP/deploy/Caddyfile" "$APP.new/deploy/Caddyfile" 2>/dev/null || caddy_changed=1

# Thư mục được bind-mount (backups, uploads…) giữ nguyên inode khi mv → container đang chạy không bị ảnh hưởng.
move_state "$APP/deploy" "$APP.new/deploy"
rm -rf "$APP.old"
if [ -d "$APP" ]; then mv "$APP" "$APP.old"; fi
mv "$APP.new" "$APP"

cd "$APP/deploy"
if ! docker compose up -d --build --remove-orphans; then
  echo "✗ build/khởi động lỗi — trả mã cũ về chỗ (container cũ vẫn chạy nếu build hỏng)"
  if [ -d "$APP.old" ]; then
    cd /
    move_state "$APP/deploy" "$APP.old/deploy"
    rm -rf "$APP.failed" && mv "$APP" "$APP.failed" && mv "$APP.old" "$APP"
  fi
  exit 1
fi

if [ -n "$caddy_changed" ]; then
  if docker compose run --rm --no-deps --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null; then
    echo "· Caddyfile đổi — tạo lại caddy"
    docker compose up -d --no-deps --force-recreate caddy
  else
    echo "✗ Caddyfile mới không hợp lệ — caddy vẫn chạy cấu hình cũ, sửa rồi triển khai lại"
    exit 1
  fi
fi

api=$(grep -E '^API_DOMAIN=' .env | cut -d= -f2-)
ok=
for _ in $(seq 1 30); do
  if curl -fsS --max-time 5 "https://$api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 5
done
if [ -z "$ok" ]; then
  echo "✗ https://$api/health không trả lời sau 150 giây — xem: docker compose logs --tail 50 backend caddy"
  exit 1
fi

echo "$sha" > "$REL/deployed"
docker image prune -f >/dev/null
docker builder prune -f --filter until=72h >/dev/null
ls -1t "$REL"/*.tar.gz "$REL"/remote-deploy.*.sh 2>/dev/null | tail -n +"$((KEEP_RELEASES * 2 + 1))" | xargs -r rm -f || true
echo "✓ $(date '+%F %T') xong $sha — $(df -h / | awk 'NR==2 {print "ổ còn trống " $4}')"
