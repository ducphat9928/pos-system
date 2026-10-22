# Triển khai lên VPS (Docker Compose)

Một VPS chạy tất cả: **Postgres 17 + backend + web + Caddy (HTTPS tự động) + sao lưu Postgres hằng ngày**. Cấu hình ở thư mục [`deploy/`](../deploy), ảnh Docker build từ [`Dockerfile`](../Dockerfile) ở gốc repo.

| Tên miền | Dịch vụ | Dùng cho |
|---|---|---|
| `WEB_DOMAIN` (vd `pos.ten-mien.vn`) | web :3000 | trang chủ bảng giá, Web Admin `/admin`, cổng chủ shop `/portal` |
| `API_DOMAIN` (vd `api.pos.ten-mien.vn`) | backend :4000 | máy POS (`/pos`, WebSocket `/pos/stream`, `/sync`, `/updates`), webhook SePay `/webhooks` |

> ⚠️ **Trước khi mở bán: làm mục [1b. Cloudflare & tường lửa](#1b-cloudflare--tường-lửa-chống-ddos)** (Đợt 1 của [ANTI_ABUSE_PLAN.md](ANTI_ABUSE_PLAN.md)).
> Phần trong repo (Caddy tin IP Cloudflare, giới hạn body / timeout, giới hạn theo IP ở backend) đã có sẵn, chỉ còn phần tài khoản Cloudflare và VPS.

## 1. Chuẩn bị

- VPS Ubuntu 22.04+/Debian 12, tối thiểu 1 vCPU · 2 GB RAM · 20 GB SSD (build ảnh web cần ~1,5 GB RAM; máy 1 GB thì thêm swap).
- Cài Docker: `curl -fsSL https://get.docker.com | sh`
- Mở cổng 80, 443 (TCP + UDP) trên tường lửa — mục 1b sẽ siết lại chỉ cho Cloudflare.
- DNS: hai bản ghi **A** `WEB_DOMAIN` và `API_DOMAIN` trỏ về IP VPS (Caddy chỉ xin được chứng chỉ khi DNS đã trỏ đúng) — đặt trên Cloudflare theo mục 1b.

## 1b. Cloudflare & tường lửa (chống DDoS)

Cloudflare (gói Free) đứng trước VPS: giấu IP thật, hấp thụ DDoS, lọc bot. Caddy đã cấu hình sẵn để lấy IP thật của khách
từ `CF-Connecting-IP` (chỉ khi kết nối đến từ dải IP Cloudflare), nên giới hạn theo IP của backend vẫn đúng từng khách.

1. **Đưa tên miền lên Cloudflare**: dash.cloudflare.com → Add a site → gói Free → đổi nameserver ở nơi mua tên miền sang 2 nameserver Cloudflare đưa (vài phút – vài giờ).
2. **DNS**: bản ghi **A** `WEB_DOMAIN` và `API_DOMAIN` → IP VPS, cột Proxy **bật (đám mây cam)**.
3. **SSL/TLS → Overview: Full (strict)**. Caddy vẫn tự xin chứng chỉ Let's Encrypt qua cổng 80 (Cloudflare chuyển tiếp được). Network → WebSockets: On (mặc định) cho `/pos/stream`.
4. **Security → WAF → Rate limiting rules** (Free có 1 quy tắc) — chặn dò mật khẩu / spam form:
   - Biểu thức: `(http.request.method eq "POST" and (http.host eq "WEB_DOMAIN" or http.request.uri.path in {"/pos/login" "/pos/activate"}))` (thay `WEB_DOMAIN` bằng tên thật)
   - 30 request / 10 giây / IP → Block (gói Free chặn 10 giây). Người dùng thật không bấm nhanh tới mức đó; máy POS chỉ gọi 2 đường dẫn này lúc đăng nhập.
5. (Tuỳ chọn) **Security → WAF → Custom rules**: chặn trang quản trị từ nước ngoài —
   `(http.host eq "WEB_DOMAIN" and (starts_with(http.request.uri.path, "/admin") or http.request.uri.path eq "/login" or starts_with(http.request.uri.path, "/tech")) and ip.src.country ne "VN")` → Block.
6. **Không bật Bot Fight Mode**: gói Free không cho miễn theo đường dẫn, sẽ chặn nhầm máy POS, app điện thoại và webhook SePay (không phải trình duyệt).
7. **Tường lửa VPS** — làm SAU bước 2 (Proxy đã bật), nếu không web/API sẽ không vào được:
   ```bash
   sudo bash /root/pos-system/deploy/firewall-cloudflare.sh install   # 80/443 chỉ nhận IP Cloudflare, tự áp lại khi khởi động + mỗi tuần
   sudo bash /root/pos-system/deploy/firewall-cloudflare.sh off       # gỡ (khi cần trỏ thẳng DNS về VPS)
   ```
   Docker mở cổng bằng iptables riêng nên **ufw không chặn được cổng của container** — script đặt luật trong chain `DOCKER-USER`.
   SSH: chỉ đăng nhập bằng khoá (`PasswordAuthentication no` trong `/etc/ssh/sshd_config`), hoặc giới hạn IP trong tường lửa của nhà cung cấp VPS / `ufw allow from <IP của bạn> to any port 22`.
8. **Kiểm tra**: `curl https://API_DOMAIN/health` → `{"ok":true…}`; gọi thẳng IP VPS phải không trả lời:
   `curl -m 5 --resolve API_DOMAIN:443:<IP VPS> https://API_DOMAIN/health` → hết thời gian chờ.

Khi đang bị đánh mạnh: bật **Under Attack Mode** cho `WEB_DOMAIN` (Security → Settings, hoặc Page Rule riêng tên miền web).
**Không bật cho `API_DOMAIN`** — máy POS và webhook ngân hàng không chạy được thử thách JS. IP VPS từng lộ (đã trỏ DNS thẳng trước đây)
thì kẻ phá vẫn biết, nhưng tường lửa ở bước 7 đã chặn kết nối không qua Cloudflare.

Giới hạn trong app (tự có, không cần cấu hình; đổi ngưỡng bằng biến môi trường của backend nếu cần):

| Chỗ | Ngưỡng mặc định | Biến |
|---|---|---|
| Đăng nhập Admin / cổng chủ shop / app bán hàng, kích hoạt máy, đăng nhập Zalo | 20 lượt / phút / IP | `AUTH_RATE_PER_MIN` |
| Mọi `/public/*` (gọi món QR, màn hình khách, form đăng ký…) | 600 lượt / phút / IP (cả quán chung 1 wifi) | `PUBLIC_RATE_PER_MIN` |
| Máy POS `/pos`, `/sync` | 120 lượt / phút / máy | `POS_RATE_PER_MIN` |
| Body: route công khai / đăng nhập / webhook | 64 KB (Caddy + backend) | — |
| Body: còn lại | 12 MB (Caddy), JSON 5 MB (backend) | — |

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

## 7. Tự triển khai khi merge (GitHub Actions)

Merge vào `master` rồi `git push` → workflow [`deploy.yml`](../.github/workflows/deploy.yml) SSH vào VPS, gửi mã của commit đó
và chạy [`deploy/remote-deploy.sh`](../deploy/remote-deploy.sh): sao lưu DB → thay mã nguồn (giữ `deploy/.env`, `backups/`, `uploads/`,
`updates/`) → `docker compose up -d --build` → đợi `https://API_DOMAIN/health`. Build lỗi thì trả mã cũ về chỗ, container cũ vẫn chạy.
Chỉ sửa `docs/`, `*.md` thì không triển khai (sửa `apps/desktop/src` vẫn triển khai vì app mobile `/app/` dùng lại mã đó). Log trên VPS: `/root/pos-releases/deploy.log`.

Làm một lần (sau khi đã chạy được mục 2 — VPS phải có sẵn `/root/pos-system/deploy/.env`):

1. Tạo repo **Private** trên GitHub (không tick README/.gitignore), rồi trên máy dev:
   ```bash
   git remote add origin https://github.com/<tài-khoản>/pos-system.git
   git push -u origin master
   ```
2. Khoá SSH riêng cho Actions (PowerShell trên máy dev, không đặt passphrase):
   ```powershell
   ssh-keygen -t ed25519 -f $HOME\.ssh\pos_deploy -N '""' -C github-actions-deploy
   type $HOME\.ssh\pos_deploy.pub | ssh root@<ip-vps> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys"
   ssh-keygen -F <ip-vps>     # dòng không bắt đầu bằng # = khoá máy chủ đã tin khi SSH lần đầu
   ```
3. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**:

   | Secret | Giá trị |
   |---|---|
   | `VPS_HOST` | IP VPS |
   | `VPS_SSH_KEY` | toàn bộ nội dung file `$HOME\.ssh\pos_deploy` (khoá **riêng**, có dòng `BEGIN`/`END`) |
   | `VPS_KNOWN_HOSTS` | các dòng không có `#` từ lệnh `ssh-keygen -F` ở bước 2 |

4. Thử: tab **Actions → Deploy VPS → Run workflow**. Xanh = đã chạy và `/health` trả lời.

- Triển khai tay không qua GitHub: `DEPLOY_HOST=root@<ip-vps> sh scripts/deploy-vps.sh` (Git Bash).
- Repo private có 2.000 phút Actions miễn phí/tháng; mỗi lần triển khai tốn bằng thời gian VPS build (~10–20 phút trên 1 core).
- Mất máy dev / lộ khoá: xoá dòng `github-actions-deploy` trong `/root/.ssh/authorized_keys` trên VPS, tạo khoá mới.

## 8. APK Android tự phát hành (GitHub Actions)

Cùng workflow `deploy.yml`, sau khi VPS triển khai xong, job `android` so `version` trong `apps/mobile/package.json` với
`deploy/updates/android/latest.json` trên VPS. **Mới hơn** → build APK (ký khoá phát hành, máy chủ điền sẵn `https://API_DOMAIN`) →
chép lên `deploy/updates/android/` (APK trước, `latest.json` sau cùng; giữ 3 bản gần nhất) → app trên máy khách thấy thanh "Tải về"
lúc mở / mỗi 6 giờ. Bằng hoặc cũ hơn → bỏ qua (vài giây). APK cũng tải được ở tab Actions → lần chạy → Artifacts (30 ngày).

**Phát hành bản mới:** tăng `version` trong `apps/mobile/package.json` (vd `0.1.0` → `0.1.1`), merge vào `master`, push. Hết.
Bản bắt buộc (backend đổi API, máy cũ phải chặn): đặt thêm `"apkMinVersion": "<version mới>"` cùng file — máy dưới mốc này
hiện màn "Cần cập nhật app". Sửa giao diện mobile mà không tăng version → bản web `/app/` cập nhật ngay, APK giữ bản cũ.

Làm một lần — đưa khoá ký lên GitHub (**đúng khoá** ở `apps/mobile/keystore/`, không tạo khoá mới: khác khoá thì máy khách không cài đè được).
PowerShell ở thư mục repo trên máy dev, có `gh` đã đăng nhập:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("apps\mobile\keystore\release.jks")) | gh secret set ANDROID_KEYSTORE_B64
Get-Content apps\mobile\keystore\keystore.properties -Raw | gh secret set ANDROID_KEYSTORE_PROPERTIES
# tuỳ chọn — loa báo tiền khi app chạy nền:
# Get-Content apps\mobile\android\app\google-services.json -Raw | gh secret set GOOGLE_SERVICES_JSON
```

Không có `gh`: thay `| gh secret set ...` bằng `| Set-Clipboard`, kiểm `(Get-Clipboard -Raw).Length` (khoá: vài nghìn; properties: ~100–150)
rồi dán **ngay** vào Settings → Secrets and variables → Actions — gõ tay tên secret, copy tên sẽ ghi đè clipboard.
Thiếu secret thì job chỉ báo cảnh báo, không làm hỏng lần triển khai.

## 9. Bản cài Windows tự phát hành (GitHub Actions)

Job `windows` trong `deploy.yml` (máy Windows của GitHub) so `version` trong `apps/desktop/package.json` với
`deploy/updates/latest.yml` trên VPS. **Mới hơn** → build `MoHang-Setup-<version>.exe` (máy chủ điền sẵn `https://API_DOMAIN`)
→ chép lên `deploy/updates/` (bản cài + `.blockmap` trước, `latest.yml` sau cùng; giữ 3 bản gần nhất). Máy đã cài tự cập nhật
(electron-updater đọc `/updates/latest.yml`); trang **Tải app** trong cổng (`/portal/download`, chủ shop và thu ngân đã đăng nhập)
lấy link từ cùng file. Bằng hoặc cũ hơn → bỏ qua. Bản cài cũng tải được ở tab Actions → Artifacts (30 ngày).

**Phát hành bản mới:** tăng `version` trong `apps/desktop/package.json`, merge vào `master`, push. Không cần secret thêm.
Bản cài chưa ký số → SmartScreen cảnh báo lần đầu (docs/INSTALL_WINDOWS.md).
