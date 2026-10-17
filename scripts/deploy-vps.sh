#!/bin/sh
# Gửi một commit (mặc định HEAD) lên VPS rồi chạy deploy/remote-deploy.sh ở đó (build + khởi động lại).
# GitHub Actions gọi tự động khi merge vào master (.github/workflows/deploy.yml); chạy tay từ máy dev:
#   DEPLOY_HOST=root@<ip> sh scripts/deploy-vps.sh [<commit>]
# DEPLOY_WAIT=1 → đợi VPS build xong và trả mã lỗi của nó (Actions dùng); bỏ trống → VPS build nền, lệnh về ngay.
# Cần đăng nhập SSH bằng key (không hỏi mật khẩu) — docs/DEPLOY.md mục 7.
set -eu

host="${DEPLOY_HOST:?Đặt DEPLOY_HOST=root@<ip-vps>}"
sha=$(git rev-parse --verify "${1:-HEAD}^{commit}")
rel=/root/pos-releases
run="bash $rel/remote-deploy.$sha.sh 2>&1 | tee -a $rel/deploy.log"
if [ -z "${DEPLOY_WAIT:-}" ]; then run="setsid nohup bash $rel/remote-deploy.$sha.sh >> $rel/deploy.log 2>&1 < /dev/null &"; fi

echo "== $(date '+%F %T') gửi $sha lên $host"
git archive --format=tar.gz "$sha" | ssh -o BatchMode=yes -o ConnectTimeout=15 "$host" "set -eo pipefail
  mkdir -p $rel
  cat > $rel/$sha.tar.gz
  tar -xzOf $rel/$sha.tar.gz deploy/remote-deploy.sh > $rel/remote-deploy.$sha.sh
  echo $sha > $rel/latest
  $run"
if [ -z "${DEPLOY_WAIT:-}" ]; then echo "· Đã gửi — VPS đang build. Theo dõi: ssh $host tail -f $rel/deploy.log"; fi
