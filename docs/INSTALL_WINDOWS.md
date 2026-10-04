# Bản cài Windows — đóng gói & cài đặt

## 1. Đóng gói (người phát triển)

```bash
pnpm install
pnpm dist:desktop
# hoặc đặt sẵn máy chủ mặc định cho màn Kích hoạt:
MAIN_VITE_DEFAULT_SERVER=https://api.<tên miền> pnpm dist:desktop
```

Kết quả: `apps/desktop/release/<version>/MoHang-Setup-<version>.exe` (~110 MB, x64).
`pnpm --filter @pos/desktop dist:dir` chỉ tạo thư mục `win-unpacked/` để chạy thử nhanh, không tạo bộ cài.

- Phiên bản lấy từ `version` trong `apps/desktop/package.json` — tăng trước mỗi lần phát hành.
- Cấu hình: `apps/desktop/electron-builder.yml`. Icon: `apps/desktop/build/icon.svg` → `icon.png` (512 px).
- Không có native module (SQLite là `node:sqlite` có sẵn trong Electron) nên không cần rebuild.
- `@pos/shared-types`, `@pos/ui` được bundle vào `out/` nên để ở `devDependencies`; chỉ `dependencies` (vd `exceljs`) được chép vào gói.
- Public key license nhúng ở `apps/desktop/src/main/license/public-key.ts` — phải khớp `LICENSE_PRIVATE_KEY` của backend thật.
- Chưa ký số (code-signing): electron-builder bỏ qua bước ký khi không có chứng thư.

## 2. Cài trên máy cửa hàng

1. Chạy `MoHang-Setup-<version>.exe`.
2. Windows SmartScreen báo "Windows protected your PC" (do chưa ký số) → bấm **More info** → **Run anyway**.
3. Chọn cài cho người dùng hiện tại, chọn thư mục (mặc định `%LOCALAPPDATA%\Programs\pos-linh-kien`) → Cài đặt.
4. Mở app từ shortcut Desktop / Start Menu → nhập mã kích hoạt do nhà cung cấp gửi (kiểm địa chỉ máy chủ ở dòng "Máy chủ … · đổi").
5. Cài đặt (Alt+3): tên cửa hàng, tài khoản ngân hàng, máy in K80; cài giọng đọc Tiếng Việt nếu dùng loa báo tiền.

## 3. Tự cập nhật (electron-updater)

Máy POS tự kiểm `<máy chủ đã kích hoạt>/updates/latest.yml` lúc mở app (sau 15 giây) và mỗi 6 giờ, chỉ khi gói còn dùng được (dùng thử / đang hoạt động / sắp hết hạn / ân hạn). Có bản mới → tải nền → dải xanh "Đã tải bản mới x.y.z — tự cài khi đóng app" + nút **Cài ngay** (bị chặn khi giỏ hàng đang có món). Thẻ **Phiên bản** trong Cài đặt có nút "Kiểm tra cập nhật".

Phát hành bản mới:

1. Tăng `version` trong `apps/desktop/package.json` (vd 0.1.0 → 0.1.1).
2. `pnpm dist:desktop`
3. `pnpm --filter @pos/desktop release:publish [thư mục]` — chép `.exe`, `.blockmap` rồi mới tới `latest.yml` vào thư mục `UPDATES_DIR` của backend (mặc định `apps/backend/updates`, phục vụ tại `/updates`, `latest.yml` không cache).

- Bản cập nhật cài im lặng vào đúng thư mục cũ và tự mở lại app; dữ liệu `%APPDATA%\PosLinhKien` giữ nguyên.
- Bản chạy dev (`pnpm dev:desktop`) không tự cập nhật.
- Chưa ký số nên electron-updater không kiểm chữ ký nhà phát hành — chỉ kiểm SHA-512 ghi trong `latest.yml`. Thư mục `UPDATES_DIR` chỉ để người phát hành ghi được.

## 4. Dữ liệu

- CSDL: `%APPDATA%\PosLinhKien\pos.sqlite` (cố định, không phụ thuộc tên app — vẫn là thư mục cũ dù app đã đổi tên thành Mở Hàng).
- Sao lưu tự động: mỗi ngày 1 bản `%APPDATA%\PosLinhKien\backups\pos-YYYYMMDD.sqlite`, giữ 7 bản (Cài đặt → "Sao lưu tự động & hỗ trợ"). Khôi phục: tắt app, chép bản muốn dùng đè lên `pos.sqlite` (xoá `pos.sqlite-wal`, `pos.sqlite-shm` nếu có).
- Log lỗi: `%APPDATA%\PosLinhKien\logs\main.log` (xoay vòng 5 file × 1 MB). Khách gửi bằng nút "Xuất log gửi hỗ trợ" (Cài đặt, hoặc ngay màn Kích hoạt khi kích hoạt lỗi).
- Gỡ app **không xoá** dữ liệu; cài lại / cài bản mới dùng tiếp dữ liệu cũ.
- Chuyển máy: Cài đặt → Sao lưu DB, chép file `.sqlite` sang máy mới vào thư mục trên (khi app đang tắt).
- Bản chạy dev (`pnpm dev:desktop`) dùng thư mục dữ liệu khác, không đụng tới dữ liệu bản cài.

## 5. Kiểm trước khi phát hành

- [ ] Cài trên máy sạch / Windows Sandbox → kích hoạt → bán 1 đơn → in bill → xuất Excel.
- [ ] Gỡ app → kiểm `%APPDATA%\PosLinhKien` còn nguyên → cài lại → dữ liệu còn.
- [ ] Máy đang chạy bản cũ nhận được bản mới (dải "Đã tải bản mới") → Cài ngay → app mở lại đúng phiên bản.
