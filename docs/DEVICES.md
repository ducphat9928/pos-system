# Thiết bị cấu hình được trong app / web (hiện trạng 2026-10-05)

Tổng hợp các thiết bị ngoại vi mà app hiện **đã** cấu hình được, ở đâu, kết nối kiểu gì, và cái gì **chưa** làm.

## Tổng quan

| # | Thiết bị | Desktop (Electron) | Mobile (PWA / APK) | Web |
|---|----------|:---:|:---:|:---:|
| 1 | Máy in hoá đơn (K80/K58) | ✅ | ✅ (Bluetooth / hộp thoại in) | — |
| 2 | Két tiền | ✅ | — | — |
| 3 | Máy in bếp / bar | ✅ (gói có `kitchenPrint`) | — | — |
| 4 | Máy in tem mã vạch | ✅ | — | — |
| 5 | Tem ly (cafe / trà sữa) | ✅ | — | — |
| 6 | Màn hình khách (màn phụ) | ✅ | — | — |
| 7 | Hộp QR (tablet/điện thoại cũ làm màn khách) | ✅ ghép cặp | — | ✅ `/man-hinh-khach` |
| 8 | Loa đọc tiền về (TTS) | ✅ (gói có `tts` + `bankWebhook`) | — | — |
| 9 | Máy quét mã vạch | ✅ USB kiểu bàn phím | ✅ camera | — |

Trên desktop, mọi thiết bị nằm ở màn **Thiết bị quầy** (sidebar, Alt+8) — `apps/desktop/src/renderer/src/features/devices/DevicesPage.tsx`. Cấu hình lưu **theo từng máy** trong bảng `settings` SQLite cục bộ, không đồng bộ lên server.

Trên web, `/admin/devices` và `/tech/devices` chỉ quản lý **kho / bảo hành** thiết bị, không phải cấu hình.

---

## 1. Máy in hoá đơn

### Desktop
- In qua **driver Windows**: render HTML rồi `webContents.print` ở chế độ im lặng. **Không** gửi ESC/POS thô.
- Kết nối: USB / LAN / Bluetooth (COM), miễn là máy in đã được cài trong Windows.
- Tuỳ chọn:
  - Tên máy in (để trống = máy in mặc định)
  - Khổ giấy 80 / 58 mm
  - Tự in sau thanh toán
  - Số liên
- Đơn chờ chuyển khoản được in kèm mã VietQR.
- Code:
  - `apps/desktop/src/main/printing.ts` (key `printer_settings`)
  - `features/printing/PrinterSettingsCard.tsx`
  - `shared/receipt.ts`
- Hạn chế:
  - Chưa test trên máy in nhiệt thật.
  - Không có in A4 / hoá đơn VAT.
  - Số liên: backend cho 1–5 nhưng UI chỉ cho chọn 1–3.

### Mobile
- **APK**: máy in Bluetooth Classic (SPP), kể cả máy in liền của Sunmi (`InnerPrinter`).
  - Chỉ liệt kê thiết bị **đã ghép đôi** trong cài đặt Android.
  - HTML được raster thành ảnh rồi gửi lệnh ESC/POS `GS v 0` (384 điểm cho 58 mm, 576 điểm cho 80 mm), sau đó cắt giấy.
- **PWA**, hoặc APK chưa chọn máy in: dùng hộp thoại in của trình duyệt / Android (Mopria, máy in Wi-Fi, lưu PDF).
- Tuỳ chọn (localStorage):
  - `pos.btPrinter`
  - `pos.paperWidth` = 58 | 80 (mặc định 58)
- Code:
  - `apps/mobile/src/print.ts`, `escpos.ts`, `native.ts`
  - `android/.../BtPrinterPlugin.java`
  - `screens/PrinterCard.tsx`, `screens/ShopSettingsCard.tsx`
- Hạn chế: không có Web Bluetooth, BLE hay tìm thiết bị.

## 2. Két tiền (desktop, chỉ Windows)
- Két cắm vào cổng RJ11 của máy in hoá đơn. App gửi lệnh mở két ESC/POS `ESC p` (chân 2 và 5) qua spooler Windows, bằng PowerShell + `winspool.drv`; không cần module native.
- Tuỳ chọn:
  - Tự mở két sau khi thu tiền mặt
  - Máy in dùng để mở két (để trống = máy in hoá đơn)
  - Có nút **Mở két thử**
- Code:
  - `apps/desktop/src/main/devices.ts` (key `counter_devices.cashDrawer`)
  - `CashDrawerCard` trong `DevicesPage.tsx`
- Ghi chú: dòng về két tiền trong `NEXT_STEPS.md`, và mẹo trong `PrinterSettingsCard.tsx`, vẫn bảo phải mở két qua tuỳ chọn driver — thông tin này đã cũ.

## 3. Máy in bếp / bar (desktop)
- Cần gói có `kitchenPrint` và bật `enabled`. In qua driver Windows (LAN hoặc USB).
- In phiếu khi gửi bếp, và in phiếu huỷ món.
- Tuỳ chọn:
  - Bật / tắt
  - Tên máy in
  - Khổ 80 / 58 mm
  - Số liên 1–3
- Code:
  - `apps/desktop/src/main/kitchen.ts` (key `kitchen_printer`)
  - `features/tables/KitchenPrinterCard.tsx`
  - `shared/kitchen.ts`
- Hạn chế:
  - Mỗi máy chỉ **1** máy in bếp; chưa chia phiếu theo khu / nhóm món.
  - Cờ `kds` (màn hình bếp) có trong license nhưng chưa có thiết bị nào dùng.

## 4. Máy in tem mã vạch (desktop)
- In qua driver Windows (ví dụ Xprinter XP-365B, Godex). Mỗi tem là một trang khổ cố định.
- Mã vạch: dùng EAN-13 nếu mã sản phẩm hợp lệ, còn lại dùng Code 128 (bwip-js). Mã có ký tự ngoài ASCII thì chỉ in chữ.
- Tuỳ chọn:
  - Tên máy in
  - Khổ tem `40x30`, `50x30` hoặc `35x22`
  - Hiện giá
  - Hiện tên shop
  - Tối đa 500 tem mỗi lần in
- Code:
  - `apps/desktop/src/main/labels.ts` (key `label_settings`)
  - `features/printing/LabelSettingsCard.tsx`, `LabelPrintModal.tsx`
- Hạn chế: khổ tem phải được chỉnh trùng trong driver.

## 5. Tem ly (desktop, cafe / trà sữa)
- In trên máy in tem ở mục 4.
- Tuỳ chọn:
  - Bật / tắt
  - In khi thanh toán
  - In khi gửi bếp
  - Khổ tem
  - Hiện giá
  - Hiện tên shop
- Code:
  - `apps/desktop/src/main/cup-labels.ts` (key `cup_label`)
  - `features/printing/CupLabelCard.tsx`
  - `shared/cup-label.ts`

## 6. Màn hình khách trên màn phụ (desktop)
- Mở một cửa sổ toàn màn hình trên màn hình thứ hai. Các trạng thái: chờ / giỏ hàng / QR / đã thanh toán.
- Tuỳ chọn:
  - Bật / tắt
  - Chọn màn hình (`displayId`; null = tự chọn màn phụ). Tự mở khi khởi động app.
- Code:
  - `devices.ts` (`listScreens`, `openCustomerScreen`)
  - `features/devices/CustomerScreenApp.tsx`
  - `packages/ui/src/CustomerDisplay.tsx`
- Hạn chế: không hỗ trợ màn hình VFD / pole (cổng COM).

## 7. Hộp QR — tablet / điện thoại làm màn hình khách từ xa
- Ghép cặp từ desktop bằng mã 6 số (hiệu lực 10 phút) hoặc quét QR. Trên tablet, mở web `/man-hinh-khach`.
- Desktop đẩy trạng thái → backend → tablet qua WebSocket `/pos/stream`.
- Tablet giữ màn hình luôn sáng (Wake Lock) và đọc số tiền bằng giọng tiếng Việt.
- Có thể đổi tên, xoá thiết bị, và xem trạng thái online.
- Code:
  - `QrBoxesCard` trong `DevicesPage.tsx`
  - `apps/backend/src/modules/display.ts` (migration `019_display_devices.sql`)
  - `apps/web/src/app/man-hinh-khach/`
- Biến môi trường:
  - Backend: `PUBLIC_WEB_URL`
  - Web: `PUBLIC_BACKEND_URL` / `BACKEND_URL`
- Hạn chế:
  - Cần Internet.
  - Trạng thái lưu trong RAM (chỉ chạy được một server).
  - Chỉ desktop đẩy trạng thái, app mobile chưa đẩy.

## 8. Loa đọc tiền về (desktop)
- Dùng Web Speech; nếu máy không có giọng tiếng Việt thì phát tiếng chuông.
- Cần gói có `tts` + `bankWebhook`.
- Tuỳ chọn (localStorage):
  - Bật / tắt
  - Giọng đọc
  - Âm lượng
  - Tốc độ
- Code:
  - `apps/desktop/src/renderer/src/lib/speech.ts`
  - `features/bank-alerts/SpeakerSettingsCard.tsx`

## 9. Máy quét mã vạch
- **Desktop**: máy quét USB / HID kiểu bàn phím, không cần cấu hình. Quét vào ô tìm kiếm rồi Enter sẽ khớp barcode / SKU / serial (`features/sales/ProductSearch.tsx`). Không hỗ trợ máy quét qua cổng COM.
- **Mobile**: quét bằng camera (`BarcodeDetector`). Đọc được EAN-13/8, UPC-A/E, Code 128/39, QR, ITF, Codabar (`apps/mobile/src/components/Scanner.tsx`).
  - Chạy trên Chrome Android và APK.
  - **Không** chạy trên iOS Safari.

## Không phải thiết bị nhưng liên quan
- **Thanh toán VietQR**: mã QR hiện trên màn hình, màn khách, hộp QR, hoặc in trên hoá đơn. Thông tin ngân hàng lấy từ cài đặt shop (`bankBin`, `bankAccountNo`, `bankAccountName`); xác nhận tiền về qua webhook ngân hàng (xem `BANK_CONNECT.md`).

## Chưa hỗ trợ
- **Máy POS quẹt thẻ / NFC / SoftPOS**: phương thức `card` có trong DB nhưng màn bán hàng chỉ có tiền mặt và VietQR.
- **Cân điện tử**: chưa có.
- **Màn hình VFD / pole**, **máy quét qua cổng COM**: chưa có.
  - Trong repo chưa dùng WebUSB / WebSerial / serialport / node-hid.
- **Mobile**: chưa có két tiền, máy in bếp, máy in tem, màn hình khách.
- **Màn hình bếp (KDS)**: mới có cờ license.

## Biến môi trường liên quan
- `POS_E2E_PRINT_DIR`: ghi lệnh in ra file PDF thay vì in thật (dùng khi chạy e2e).
- `PUBLIC_WEB_URL` (backend), `PUBLIC_BACKEND_URL` / `BACKEND_URL` (web): dùng cho hộp QR.
- `POS_ALLOW_HTTP=1`: chỉ dùng khi build APK.
