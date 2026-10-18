# App bán hàng trên điện thoại / máy POS Android + Đăng nhập Zalo

Chốt với chủ dự án (2026-10-03):
- App mobile làm **PWA trước** (mở link trên Chrome → "Cài đặt ứng dụng", không cần CH Play / APK), **APK sau** (bọc Capacitor để dùng máy in gắn sẵn của máy POS Sunmi…).
- **Không mua thiết bị vẫn dùng được**: điện thoại Android / iPhone của chủ shop là đủ (camera quét mã, in qua máy in Bluetooth / app RawBT, hoặc không in).
- **Đăng nhập Zalo dùng chung**, Admin cấu hình 1 Zalo App và bật / tắt cho **từng ứng dụng**: Web Admin, Cổng chủ shop, App bán hàng, Kỹ thuật viên.
- App mobile: **chủ shop / nhân viên đăng nhập** (mật khẩu hoặc Zalo) → máy tự kích hoạt cho shop (tính vào số máy POS của gói), không cần xin mã kích hoạt.

## Kiến trúc app mobile (`apps/mobile`)

```
UI React (màn điện thoại)  ──RPC postMessage──►  Web Worker "main"
                                                   ├─ chính các module desktop: repos/*, sync.ts, sync-apply.ts, reports, returns, batches, license
                                                   ├─ node:sqlite  → bản thay: sqlite-wasm + OPFS (lưu bền trong trình duyệt, chạy offline)
                                                   ├─ node:crypto / node:os / electron → bản thay cho trình duyệt (randomUUID, Ed25519 thuần JS…)
                                                   └─ đồng bộ / realtime với backend như máy POS desktop
```

- Dùng lại logic bán hàng, kho, lô, trả hàng, đồng bộ, gộp trùng — sửa một chỗ, desktop và mobile cùng đúng.
- Giao diện riêng cho màn 360–480px: Bán hàng (ô tìm / quét camera, lưới Chọn nhanh, giỏ dạng ngăn kéo, thanh toán tiền mặt / VietQR), Đơn hàng, Sản phẩm (xem, thêm nhanh, nhập kho), Báo cáo, Cài đặt.
- PWA: service worker giữ khung app để mở khi mất mạng; build ra `apps/web/public/app/` → phục vụ tại `https://WEB_DOMAIN/app/` (cùng tên miền web → callback Zalo dùng chung).
- In: in bill bằng in của Android (Chrome → máy in Bluetooth qua RawBT / Mopria); giai đoạn sau: Web Bluetooth ESC/POS, máy in gắn sẵn (APK).

## Đăng nhập Zalo (dùng chung các ứng dụng)

- Admin → **Tích hợp** → Zalo Login: App ID, Secret Key (ẩn sau khi lưu), callback `https://WEB_DOMAIN/auth/zalo/callback`, bật / tắt từng ứng dụng. Lưu trong DB (`system_settings`), không cần sửa `.env`.
- Tài khoản Zalo **liên kết** với tài khoản có sẵn (Admin / kỹ thuật viên / chủ shop / nhân viên): đăng nhập bằng mật khẩu → "Liên kết Zalo"; lần sau bấm "Đăng nhập bằng Zalo". Không tự tạo tài khoản mới từ Zalo (tránh người lạ vào hệ thống).
- Luồng OAuth v4 + PKCE: `oauth.zaloapp.com/v4/permission` → callback (web) → backend đổi code lấy token (`/v4/access_token`, header `secret_key`) → `graph.zalo.me/v2.0/me` lấy id, tên, ảnh → tìm liên kết → phát hành phiên của đúng ứng dụng. App mobile nhận vé dùng 1 lần qua `/app/#zalo=<vé>`.

## Bật đăng nhập Zalo (chủ dự án làm một lần)

1. Vào https://developers.zalo.me → tạo **một ứng dụng cho mỗi nơi muốn bật** (Web Admin, Cổng chủ shop, App bán hàng, Kỹ thuật viên — có thể chỉ bật vài nơi).
2. Trong từng ứng dụng Zalo: bật sản phẩm **"Đăng nhập với Zalo"**, khai **Callback URL** = `https://<API_DOMAIN>/auth/zalo/callback` (Admin → Tích hợp hiện sẵn địa chỉ này), khai tên miền web.
3. Web Admin → **Tích hợp** → nhập App ID + Secret key cho từng ứng dụng → tick "Bật đăng nhập Zalo" → Lưu. Secret được mã hoá trong DB, không hiện lại.
4. Mỗi người đăng nhập bằng email **một lần**, rồi bấm **Liên kết Zalo** (Admin: Tích hợp; kỹ thuật viên: cuối trang /tech; chủ shop: Cổng chủ shop → Bảo mật; thu ngân / chủ shop trên app điện thoại: tab Thêm). Từ lần sau chỉ cần bấm "Đăng nhập bằng Zalo"; app điện thoại đăng nhập Zalo trên máy mới cũng tự kích hoạt máy.
5. Chạy thử không cần Zalo thật: đặt `ZALO_OAUTH_URL` / `ZALO_GRAPH_URL` của backend về một Zalo giả (xem HANDOVER 2026-10-03, Z2).

## Bản APK (bước M4)

- **Build:** `POS_SERVER_URL=https://api.<tên miền> pnpm --filter @pos/mobile apk` → `apps/mobile/release/pos-banhang-<phiên bản>.apk`
  (cần JDK 17 + Android SDK platform 34 / build-tools 34 — máy dev đã cài ở `C:\Users\TCOM\Android\Sdk`).
  Không truyền POS_SERVER_URL thì người dùng bấm "Đổi địa chỉ máy chủ" ở màn đăng nhập.
- **Khoá ký phát hành** (đã tạo 2026-10-05): `apps/mobile/keystore/` (`release.jks` + `keystore.properties`, git bỏ qua). Có khoá thì `apk` build bản
  release ký khoá này; chưa có thì ra `pos-banhang-<v>-debug.apk` chỉ để chạy thử. **Sao lưu thư mục keystore ra ngoài máy** — mất khoá thì bản sau
  không cài đè được, khách phải gỡ app (mất dữ liệu chưa đồng bộ). Máy mới: chép lại thư mục này, không chạy `apk:keygen` lại.
- **Cài lần đầu:** chép file .apk vào máy (Zalo / USB / link tải) → mở → cho phép "cài ứng dụng không rõ nguồn". Chưa lên CH Play.
- **Tự cập nhật:** tăng `version` trong `apps/mobile/package.json` rồi push `master` → GitHub Actions tự build + phát hành ([DEPLOY.md](DEPLOY.md) mục 8).
  Làm tay (không qua CI): `pnpm --filter @pos/mobile apk` →
  `pnpm --filter @pos/mobile release:publish deploy/updates` (VPS; mặc định `apps/backend/updates`). Script ghi `android/latest.json`,
  backend phục vụ ở `/updates/android/`. App kiểm lúc mở + mỗi 6 giờ: có bản mới → thanh "Tải về" (mở Chrome tải APK, bấm cài đè, dữ liệu giữ nguyên).
  Backend đổi API không tương thích bản cũ → phát hành kèm `--required` (hoặc `--min=x.y.z`): máy cũ hơn bị chặn bằng màn "Cần cập nhật app".
- **iPhone / iPad:** không cài được APK → dùng bản web `https://<tên miền>/app/` trên Safari → Chia sẻ → "Thêm vào Màn hình chính"
  (app tự hiện hướng dẫn này khi mở bằng Safari). Không in Bluetooth trực tiếp được (Safari không có Web Bluetooth) — in qua hộp thoại in (AirPrint).
- **Máy in:** tab Thêm → Máy in hoá đơn → Chọn máy in. Máy POS Sunmi chọn "Máy in gắn sẵn (Sunmi)" (InnerPrinter 00:11:22:33:44:55);
  máy in nhiệt Bluetooth rời: ghép đôi trong Cài đặt → Bluetooth của Android trước. Khổ giấy 58 / 80 mm ở "Cửa hàng & hoá đơn".
  Hoá đơn được vẽ thành ảnh từ cùng mẫu HTML với máy tính tiền rồi in raster ESC/POS → tiếng Việt có dấu luôn đúng.
  Chưa chọn máy in → dùng hộp thoại in của Android như bản web.
- **Chạy thử với máy chủ http://** (máy ảo: `http://10.0.2.2:4000`): thêm `POS_ALLOW_HTTP=1` khi build — bản phát hành KHÔNG dùng cờ này.
- Đăng nhập Zalo trong APK: trang Zalo mở ngay trong app rồi quay về `https://localhost/app/` (backend cho phép riêng app bán hàng).

## Các bước

| # | Việc | Nhánh |
|---|---|---|
| M1 | Backend: nhân viên shop (`tenant_users.role` owner / cashier), chủ shop tạo nhân viên ở cổng chủ shop; `POST /pos/login` (mật khẩu → tự kích hoạt máy, trả license + người dùng) | `feat/pos-login` |
| M2 ✅ | App mobile lõi: Vite + React + PWA, Worker chạy module desktop trên sqlite-wasm, đăng nhập, đồng bộ lần đầu | `feat/mobile-core` |
| M3 ✅ | Màn Bán hàng mobile (tìm / quét camera, chọn nhanh, giỏ, tiền mặt / VietQR, in bill), Đơn hàng, Báo cáo | `feat/mobile-sales` |
| M3b ✅ | Mobile: thêm / sửa sản phẩm + chụp ảnh, chọn khách hàng, trả hàng; đồng bộ thông tin cửa hàng (tên, tài khoản ngân hàng) giữa các máy thay vì cài riêng từng máy | `feat/mobile-products` |
| Z1 ✅ | Backend Zalo: cấu hình trong Admin, liên kết tài khoản, đăng nhập cho từng ứng dụng | `feat/zalo-login` |
| Z2 ✅ | Web: nút "Đăng nhập bằng Zalo" + "Liên kết Zalo" ở Admin / Cổng chủ shop / Kỹ thuật viên; App mobile đăng nhập Zalo | `feat/zalo-login-ui` |
| M4 ✅ | APK (Capacitor) + máy in gắn sẵn Sunmi; in Bluetooth ESC/POS trực tiếp | `feat/mobile-apk` |

Thiết lập Zalo App (chủ dự án): developers.zalo.me → tạo ứng dụng → Đăng nhập (Social API) → khai báo callback `https://WEB_DOMAIN/auth/zalo/callback` → lấy App ID + Secret Key → nhập ở Admin → Tích hợp.
