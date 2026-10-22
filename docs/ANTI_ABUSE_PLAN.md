# Kế hoạch chống DDoS & spam phá hoại

> Mục tiêu: một VPS nhỏ (2 vCPU / 4 GB, xem [DEPLOY.md](DEPLOY.md)) vẫn **bán hàng được** khi bị phá — máy POS chạy offline-first nên
> bán tại quầy không dừng, nhưng đồng bộ, VietQR tự xác nhận, gọi món QR, cổng chủ shop và form đăng ký cần máy chủ sống.
> Nguyên tắc: **chặn càng sớm càng rẻ** — Cloudflare chặn trước khi tới VPS, Caddy chặn trước khi tới Node, app chặn trước khi tới Postgres.

## 1. Hiện trạng (đã có trong code)

| Chỗ | Đang chống | Thiếu |
|---|---|---|
| `/pos`, `/sync` | Giới hạn 120 lượt / phút / máy (`http/rate-limit.ts`, theo `x-device-id` hoặc IP) | Thùng theo `x-device-id` — kẻ phá đổi id mỗi request là né được |
| Đăng nhập Admin / cổng chủ shop / thu ngân | Sai 10 lần / 15 phút → khoá **theo email**; ✅ 20 lượt / phút / **IP** (`authRateLimit`, gồm `/pos/activate`, `/auth/zalo`) | Chưa giới hạn số phép băm mật khẩu đồng thời |
| `/pos/activate` (mã kích hoạt) | Khoá theo IP khi sai nhiều | — |
| `/public/order/:token` (khách gọi món QR) | Giới hạn yêu cầu đang chờ theo bàn & theo quán; ✅ mọi `/public/*` 600 lượt / phút / IP (`publicRateLimit`, web chuyển tiếp IP khách) | Token bàn lộ ra (ảnh chụp mã QR) vẫn spam được tới ngưỡng |
| `/public/leads` (form đăng ký) | 5 lần / 10 phút / IP, ô bẫy bot, chỉ tin `x-client-ip` từ mạng nội bộ | Bot đổi IP (proxy / botnet) vẫn spam được; chưa có captcha |
| WebSocket `/pos/stream` | `maxPayload` 16 KB, xác thực license | Chưa giới hạn số kết nối / IP |
| Body request | `express.json` tối đa 5 MB; ✅ route công khai / đăng nhập 64 KB (backend + Caddy) | — |
| Caddy | HTTPS, nén; ✅ `trusted_proxies` Cloudflare + `CF-Connecting-IP`, timeout chống Slowloris, giới hạn body | Cloudflare proxy + tường lửa `deploy/firewall-cloudflare.sh`: chủ dự án làm theo DEPLOY.md mục 1b |

Các giới hạn đều **trong bộ nhớ** — mất khi khởi động lại, chỉ đúng khi chạy 1 tiến trình backend (hiện đúng vậy).

## 2. Các lớp bảo vệ

### Lớp 0 — Cloudflare trước VPS (miễn phí, quan trọng nhất với DDoS)
- Chuyển DNS 2 tên miền (`WEB_DOMAIN`, `API_DOMAIN`) sang Cloudflare, bật **Proxy (đám mây cam)** → giấu IP thật của VPS, Cloudflare hấp thụ DDoS tầng mạng (L3/L4) và lọc HTTP flood (L7) miễn phí.
- **Tường lửa VPS chỉ nhận cổng 80/443 từ dải IP của Cloudflare** (ufw / firewall của nhà cung cấp VPS); SSH chỉ từ IP của bạn hoặc qua khoá. Không làm bước này thì kẻ phá biết IP cũ vẫn đánh thẳng được.
- Caddy đứng sau Cloudflare: đặt `trusted_proxies` = dải IP Cloudflare để lấy IP thật của khách (`CF-Connecting-IP`); backend `TRUST_PROXY` tính đúng số tầng proxy.
- Quy tắc WAF / Rate Limiting của Cloudflare (gói Free có 1 quy tắc rate limit, đủ dùng):
  - `POST /public/*` và `/portal/auth/login`, `/admin/auth/login`: tối đa ~20 request / 10 giây / IP → chặn 1 phút.
  - Bật **Bot Fight Mode**; chặn quốc gia lạ cho trang Admin nếu cần (`/admin`, `/login`, `/tech` chỉ Việt Nam).
- Khi đang bị đánh mạnh: bật **Under Attack Mode** cho `WEB_DOMAIN` (trang thách thức JS 5 giây). **Không bật cho `API_DOMAIN`** — máy POS và webhook ngân hàng không chạy được JS; với API dùng quy tắc chặn theo đường dẫn.
- Lưu ý webhook SePay (`/webhooks/*`): cho qua mọi kiểm tra bot (quy tắc "Skip" theo đường dẫn), vẫn kiểm API key như hiện tại.

### Lớp 1 — Caddy (trên VPS)
- Giới hạn kích thước body: `request_body { max_size 64KB }` cho route công khai, 6 MB cho `/sync` và ảnh.
- Timeout chống Slowloris: `servers { timeouts { read_header 10s  read_body 30s  idle 2m } }`.
- (Tuỳ chọn) plugin `caddy-ratelimit` nếu không dùng Cloudflare: giới hạn theo IP cho `/public/*`, `/*/auth/login`.

### Lớp 2 — Ứng dụng (backend Node)
- **Giới hạn chung theo IP** cho mọi route công khai / chưa đăng nhập (`/public/*`, `/*/auth/*`, `/pos/activate`, `/pos/login`): thùng token theo IP thật (sau Cloudflare), vd 60 lượt / phút; trả 429 + `Retry-After`. Giữ giới hạn theo máy cho `/pos`, `/sync` nhưng **thêm trần theo IP** để không né bằng đổi `x-device-id`.
- **Đăng nhập**: khoá theo cả email lẫn IP; giới hạn số phép băm mật khẩu đồng thời (hàng đợi nhỏ, vd 4) để kẻ phá không đốt hết CPU.
- **Body nhỏ cho route công khai**: `express.json({ limit: '16kb' })` riêng cho `/public` và các route đăng nhập.
- **Captcha vô hình Cloudflare Turnstile** (miễn phí) cho form đăng ký và trang gọi món QR — chỉ bật khi cần qua cờ cấu hình (`TURNSTILE_SECRET` trống = tắt), để bình thường khách không phải làm gì.
- **Form đăng ký**: gộp các lần gửi trùng SĐT trong 10 phút thành 1 dòng; trần số khách mới / ngày (vd 300) → quá thì vẫn nhận nhưng gắn cờ "nghi spam" để Admin lọc; báo Admin qua Zalo / email khi vượt ngưỡng.
- **WebSocket**: tối đa vài kết nối / máy POS, tối đa ~20 / IP; đóng kết nối không xác thực sau 10 giây.
- **Postgres**: `statement_timeout` (vd 15 giây) cho role ứng dụng, giới hạn số kết nối pool — truy vấn nặng do bị phá không kéo sập cả hệ thống.

### Lớp 3 — Giám sát & ứng phó
- Đếm số 429 / phút, số khách đăng ký / giờ, CPU, RAM → hiện trên Tổng quan Admin; vượt ngưỡng thì nhắn Zalo cho chủ hệ thống (đã có kênh gửi tin ở `notify/`).
- **Công tắc khẩn cấp** trong Admin (không cần sửa code): đóng form đăng ký, bắt buộc captcha, tạm tắt gọi món QR.
- Sổ tay khi bị đánh: (1) bật Under Attack Mode cho web, (2) bật công tắc khẩn cấp, (3) xem log Caddy tìm đường dẫn / IP bị đánh, (4) thêm quy tắc chặn trên Cloudflare, (5) gỡ khi yên.
- Sao lưu hằng ngày (đã có `deploy/backup.sh`) — phòng trường hợp bị phá dữ liệu.

## 3. Thứ tự làm

| Đợt | Việc | Công sức | Chi phí |
|---|---|---|---|
| **1 — trước khi mở bán** ✅ phần repo xong 2026-10-22; còn bật Cloudflare + chạy script tường lửa ([DEPLOY.md mục 1b](DEPLOY.md#1b-cloudflare--tường-lửa-chống-ddos)) | Cloudflare proxy + tường lửa chỉ nhận IP Cloudflare + `trusted_proxies`; Caddy body / timeout; giới hạn theo IP cho route công khai & đăng nhập; body 16 KB cho `/public` | ~1 ngày | 0đ |
| **2 — khi có khách thật** | Turnstile cho form đăng ký (bật / tắt bằng cấu hình); gộp lead trùng, trần lead / ngày, cờ nghi spam; trần theo IP cho `/pos`, `/sync`; giới hạn WebSocket | ~1–2 ngày | 0đ |
| **3 — vận hành** | Bảng giám sát + nhắn Zalo khi vượt ngưỡng; công tắc khẩn cấp; `statement_timeout`; sổ tay ứng phó | ~1–2 ngày | 0đ |
| Khi > 1 máy chủ | Chuyển bộ đếm giới hạn từ bộ nhớ sang Postgres / Redis | tuỳ | Redis nhỏ ~0–100k/tháng |

Khác kế hoạch ban đầu khi làm Đợt 1: body route công khai 64 KB (không phải 16 KB — gọi món nhiều món kèm ghi chú cần vài chục KB);
**không bật Bot Fight Mode** (gói Free không miễn được theo đường dẫn → chặn nhầm máy POS / webhook SePay); quy tắc rate limit gói Free
chỉ chặn được 10 giây (không phải 1 phút) — đủ để làm chậm dò mật khẩu, phần còn lại do giới hạn trong app.

Đợt 1 phần Cloudflare / tường lửa là cấu hình tài khoản & VPS (chủ dự án làm theo hướng dẫn trong [DEPLOY.md](DEPLOY.md));
phần Caddy và code backend làm trong repo.
