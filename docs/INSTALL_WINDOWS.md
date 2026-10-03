# Bản cài Windows — đóng gói & cài đặt

## 1. Đóng gói (người phát triển)

```bash
pnpm install
pnpm dist:desktop
# hoặc đặt sẵn máy chủ mặc định cho màn Kích hoạt:
MAIN_VITE_DEFAULT_SERVER=https://api.<tên miền> pnpm dist:desktop
```

Kết quả: `apps/desktop/release/<version>/PosLinhKien-Setup-<version>.exe` (~110 MB, x64).
`pnpm --filter @pos/desktop dist:dir` chỉ tạo thư mục `win-unpacked/` để chạy thử nhanh, không tạo bộ cài.

- Phiên bản lấy từ `version` trong `apps/desktop/package.json` — tăng trước mỗi lần phát hành.
- Cấu hình: `apps/desktop/electron-builder.yml`. Icon: `apps/desktop/build/icon.svg` → `icon.png` (512 px).
- Không có native module (SQLite là `node:sqlite` có sẵn trong Electron) nên không cần rebuild.
- `@pos/shared-types`, `@pos/ui` được bundle vào `out/` nên để ở `devDependencies`; chỉ `dependencies` (vd `exceljs`) được chép vào gói.
- Public key license nhúng ở `apps/desktop/src/main/license/public-key.ts` — phải khớp `LICENSE_PRIVATE_KEY` của backend thật.
- Chưa ký số (code-signing): electron-builder bỏ qua bước ký khi không có chứng thư.

## 2. Cài trên máy cửa hàng

1. Chạy `PosLinhKien-Setup-<version>.exe`.
2. Windows SmartScreen báo "Windows protected your PC" (do chưa ký số) → bấm **More info** → **Run anyway**.
3. Chọn cài cho người dùng hiện tại, chọn thư mục (mặc định `%LOCALAPPDATA%\Programs\POS Linh kiện`) → Cài đặt.
4. Mở app từ shortcut Desktop / Start Menu → nhập mã kích hoạt do nhà cung cấp gửi (kiểm địa chỉ máy chủ ở dòng "Máy chủ … · đổi").
5. Cài đặt (Alt+3): tên cửa hàng, tài khoản ngân hàng, máy in K80; cài giọng đọc Tiếng Việt nếu dùng loa báo tiền.

## 3. Dữ liệu

- CSDL: `%APPDATA%\PosLinhKien\pos.sqlite` (cố định, không phụ thuộc tên app).
- Gỡ app **không xoá** dữ liệu; cài lại / cài bản mới dùng tiếp dữ liệu cũ.
- Chuyển máy: Cài đặt → Sao lưu DB, chép file `.sqlite` sang máy mới vào thư mục trên (khi app đang tắt).
- Bản chạy dev (`pnpm dev:desktop`) dùng thư mục dữ liệu khác, không đụng tới dữ liệu bản cài.

## 4. Kiểm trước khi phát hành

- [ ] Cài trên máy sạch / Windows Sandbox → kích hoạt → bán 1 đơn → in bill → xuất Excel.
- [ ] Gỡ app → kiểm `%APPDATA%\PosLinhKien` còn nguyên → cài lại → dữ liệu còn.
