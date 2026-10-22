#!/usr/bin/env bash
# Chạy TRÊN VPS (root): cổng 80/443 chỉ nhận kết nối từ Cloudflare — kẻ phá biết IP VPS cũng không đánh thẳng được.
# Xem docs/DEPLOY.md mục "Cloudflare & tường lửa". CHỈ chạy sau khi DNS đã bật Proxy (đám mây cam) trên Cloudflare,
# nếu không web/API sẽ không vào được.
#
#   sudo bash deploy/firewall-cloudflare.sh            áp dụng ngay (lấy dải IP mới nhất từ cloudflare.com)
#   sudo bash deploy/firewall-cloudflare.sh install    áp dụng + tự áp lại mỗi lần khởi động máy và mỗi tuần (systemd)
#   sudo bash deploy/firewall-cloudflare.sh off        gỡ chặn (mở lại 80/443 cho mọi IP)
#
# Docker mở cổng bằng iptables riêng nên ufw KHÔNG chặn được cổng của container → luật nằm trong chain DOCKER-USER.
# SSH (cổng 22 của máy) không bị script này đụng tới; khoá SSH riêng bằng ufw / tường lửa của nhà cung cấp VPS.
set -euo pipefail

CHAIN=POS-CF
SELF=$(readlink -f "$0")

ext_if() { ip route get 1.1.1.1 | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}'; }

unhook() { # $1 = iptables | ip6tables, $2 = card mạng
  local t=$1 ifc=$2
  while $t -D DOCKER-USER -i "$ifc" -p tcp -m multiport --dports 80,443 -j $CHAIN 2>/dev/null; do :; done
  while $t -D DOCKER-USER -i "$ifc" -p udp --dport 443 -j $CHAIN 2>/dev/null; do :; done
  $t -F $CHAIN 2>/dev/null || true
  $t -X $CHAIN 2>/dev/null || true
}

apply() { # $1 = iptables | ip6tables, $2 = danh sách dải IP, $3 = card mạng
  local t=$1 ranges=$2 ifc=$3
  $t -N DOCKER-USER 2>/dev/null || true
  unhook "$t" "$ifc"
  $t -N $CHAIN
  $t -A $CHAIN -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN
  for r in $ranges; do $t -A $CHAIN -s "$r" -j RETURN; done
  $t -A $CHAIN -j DROP
  $t -I DOCKER-USER -i "$ifc" -p tcp -m multiport --dports 80,443 -j $CHAIN
  $t -I DOCKER-USER -i "$ifc" -p udp --dport 443 -j $CHAIN
}

ifc=$(ext_if)
[ -n "$ifc" ] || { echo "✗ không tìm được card mạng ra Internet"; exit 1; }

case "${1:-apply}" in
  off)
    unhook iptables "$ifc"
    unhook ip6tables "$ifc" 2>/dev/null || true
    systemctl disable --now pos-cf-firewall.timer 2>/dev/null || true
    echo "✓ đã gỡ — cổng 80/443 nhận mọi IP"
    ;;
  apply | install)
    v4=$(curl -fsS --max-time 15 https://www.cloudflare.com/ips-v4)
    v6=$(curl -fsS --max-time 15 https://www.cloudflare.com/ips-v6)
    # Danh sách rỗng / hỏng (mạng lỗi) mà vẫn áp thì chặn sạch cả web → dừng
    [ "$(echo "$v4" | grep -cE '^[0-9.]+/[0-9]+$')" -ge 10 ] || { echo "✗ tải dải IP Cloudflare lỗi — giữ nguyên luật cũ"; exit 1; }
    apply iptables "$v4" "$ifc"
    if ip6tables -L >/dev/null 2>&1; then apply ip6tables "$v6" "$ifc"; fi
    echo "✓ cổng 80/443 trên $ifc chỉ nhận IP Cloudflare ($(echo "$v4" | wc -l) dải IPv4, $(echo "$v6" | wc -l) dải IPv6)"
    if [ "${1:-apply}" = install ]; then
      cat > /etc/systemd/system/pos-cf-firewall.service <<EOF
[Unit]
Description=POS: cổng 80/443 chỉ nhận IP Cloudflare
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $SELF
EOF
      cat > /etc/systemd/system/pos-cf-firewall.timer <<'EOF'
[Unit]
Description=POS: áp lại luật Cloudflare khi khởi động và mỗi tuần (Cloudflare đổi dải IP)

[Timer]
OnBootSec=1min
OnCalendar=weekly
Persistent=true

[Install]
WantedBy=timers.target
EOF
      systemctl daemon-reload
      systemctl enable --now pos-cf-firewall.timer
      echo "✓ đã cài: tự áp lại khi khởi động và mỗi tuần (systemctl status pos-cf-firewall.timer)"
    fi
    ;;
  *)
    echo "Dùng: $0 [apply|install|off]"
    exit 1
    ;;
esac
