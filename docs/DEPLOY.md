# Triển khai lên VPS (Docker Compose)

Một VPS chạy tất cả: **Postgres 17 + backend + web + Caddy (HTTPS tự động) + sao lưu Postgres hằng ngày**. Cấu hình ở thư mục [`deploy/`](../deploy), ảnh Docker build từ [`Dockerfile`](../Dockerfile) ở gốc repo.

| Tên miền | Dịch vụ | Dùng cho |
|---|---|---|
| `WEB_DOMAIN` (vd `pos.ten-mien.vn`) | web :3000 | trang chủ bảng giá, Web Admin `/admin`, cổng chủ shop `/portal` |
| `API_DOMAIN` (vd `api.pos.ten-mien.vn`) | backend :4000 | máy POS (`/pos`, WebSocket `/pos/stream`, `/sync`, `/updates`), webhook SePay `/webhooks` |

> ⚠️ **Trước khi mở bán trên VPS: làm Đợt 1 của [ANTI_ABUSE_PLAN.md](ANTI_ABUSE_PLAN.md)** — DNS qua Cloudflare (proxy), tường lửa VPS
> chỉ nhận cổng 80/443 từ IP Cloudflare, `trusted_proxies` cho Caddy, giới hạn body / timeout. Các bước "mở cổng" và "bản ghi A"
> bên dưới sẽ đổi theo kế hoạch đó (chưa làm — hỏi lại khi bắt đầu cài VPS).

## 1. Chuẩn bị

- VPS Ubuntu 22.04+/Debian 12, tối thiểu 1 vCPU · 2 GB RAM · 20 GB SSD (build ảnh web cần ~1,5 GB RAM; máy 1 GB thì thêm swap).
- Cài Docker: `curl -fsSL https://get.docker.com | sh`
- Mở cổng 80, 443 (TCP + UDP) trên tường lửa.
- DNS: hai bản ghi **A** `WEB_DOMAIN` và `API_DOMAIN` trỏ về IP VPS (Caddy chỉ xin được chứng chỉ khi DNS đã trỏ đúng).

## 2. Lần đầu

```bash
git clone <repo> pos-system && cd pos-system/deploy   # hoặc chép thư mục repo lên VPS (scp/rsync), không cần node_modules
cp .env.example .env && nano .env                      # điền tên miền, mật khẩu, khoá
docker compose up -d --build
docker compose logs -f backend                         # thấy "POS backend chạy tại …" là xong
```

- `LICENSE_PRIVATE_KEY`: chép **nguyên** giá trị từ `apps/backend/.env` đang dùng. Đổi khoá = mọi máy POS phải kích hoạt lại; public key trong app desktop phải khớp.
- Mật khẩu (`PG_SUPERUSER_PASSWORD`, `APP_DB_PASSWORD`, `JWT_SECRET`): sinh ngẫu nhiên, vd `openssl rand -hex 32`.
- Backend mỗi lần khởi động tự tạo role/database nếu thiếu, chạy migration mới, seed gói + Admin còn thiếu — không cần chạy tay `db:setup`.

## 3. Sau khi chạy

1. Mở `https://WEB_DOMAIN/admin`, đăng nhập `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. Gọi món QR tại bàn (gói F&B): mã QR in từ app trỏ về `https://WEB_DOMAIN/order/<mã>` — docker-compose đã đặt `PUBLIC_WEB_URL` cho backend theo `WEB_DOMAIN`, không cần cấu hình thêm.
3. SePay (my.sepay.vn → Webhook): URL `https://API_DOMAIN/webhooks/sepay`, xác thực API Key = `SEPAY_API_KEY`. Webhook của từng shop: `https://API_DOMAIN/webhooks/sepay/shop` (lấy key ở trang cửa hàng).
4. Build bản cài desktop trỏ sẵn về máy chủ:
   ```bash
   MAIN_VITE_DEFAULT_SERVER=https://API_DOMAIN pnpm dist:desktop
   pnpm --filter @pos/desktop release:publish ./updates    # trên máy build, rồi chép thư mục updates lên VPS: deploy/updates/
   ```
   Máy POS đã cài tự nhận bản mới qua `https://API_DOMAIN/updates` (xem [INSTALL_WINDOWS.md](INSTALL_WINDOWS.md)).

## 4. Cập nhật phiên bản máy chủ

```bash
cd pos-system && git pull          # hoặc chép mã mới lên
cd deploy && docker compose up -d --build
docker image prune -f
```

Migration mới tự chạy khi backend khởi động lại. Nên có bản sao lưu mới trước khi cập nhật (`docker compose restart backup` sẽ sao lưu ngay).

## 5. Sao lưu & khôi phục

- Dịch vụ `backup`: `pg_dump -Fc` ngay khi khởi động rồi mỗi 24 giờ vào `deploy/backups/`, giữ `BACKUP_KEEP` (mặc định 30) bản mới nhất.
- **Chép ra ngoài VPS** (bắt buộc — mất VPS là mất cả bản sao lưu): dùng cron của VPS, vd với [rclone](https://rclone.org) đã cấu hình remote `gdrive`:
  ```cron
  30 3 * * * rclone copy /root/pos-system/deploy/backups gdrive:pos-backups --max-age 48h
  45 3 * * * rclone copy /root/pos-system/deploy/uploads gdrive:pos-uploads
  ```
- Ảnh thiết bị nằm ở `deploy/uploads/` (không nằm trong database) — sao lưu riêng như dòng cron thứ hai ở trên.
- Khôi phục:
  ```bash
  docker compose stop backend
  docker compose exec -T postgres pg_restore -U postgres -d pos_system --clean --if-exists < backups/pos_system-YYYYMMDD-HHMMSS.dump
  docker compose start backend
  ```

## 6. Vận hành

- Xem log: `docker compose logs -f backend` (hoặc `web`, `caddy`, `backup`).
- Trạng thái: `docker compose ps`; kiểm nhanh `curl https://API_DOMAIN/health`.
- Dữ liệu nằm trong volume `pos_pgdata`; chứng chỉ HTTPS trong `pos_caddy_data`. `docker compose down` giữ volume; **`down -v` xoá sạch dữ liệu**.
- Backend đứng sau Caddy với `TRUST_PROXY=1` để giới hạn chống dò mã kích hoạt tính theo IP thật của máy POS.
- Chạy thử trên máy cá nhân (Docker Desktop): đặt `WEB_DOMAIN=localhost`, `API_DOMAIN=api.localhost` — Caddy dùng chứng chỉ nội bộ tự ký.
