# Loa báo tiền (giọng nữ, chạy nền trên Android)

Khách chuyển khoản → SePay gọi webhook → máy chủ lưu `pos_bank_events` → máy bán hàng đọc "ting… Đã nhận một trăm năm mươi nghìn đồng".

| Nơi chạy | App đang mở | App chạy nền / tắt màn hình |
|---|---|---|
| Desktop (Windows) | đọc bằng đoạn âm có sẵn (WebSocket / hỏi định kỳ) | — (máy quầy luôn mở app) |
| Android (APK) | đọc bằng đoạn âm có sẵn | tin đẩy Firebase → phần Java đọc (`PosMessagingService`) |
| Web điện thoại (PWA) | đọc bằng đoạn âm có sẵn | không |

## Đoạn âm giọng nữ

- Danh sách đoạn: `packages/shared-types/src/voice-clips.ts` (126 đoạn: `n0`–`n99`, `h0`–`h9` "… trăm", `l1`–`l9` "linh …", nghìn/triệu/tỷ/đồng, "Đã nhận", "Đơn còn thiếu") + `ting`.
- File: `packages/ui/src/voice/clips/*.mp3` (~540 KB). Desktop/web nhúng qua `packages/ui/src/voice/clips.ts` (tự sinh); APK chép vào `assets/voice/` lúc build.
- Tạo lại (đổi giọng, thêm câu): `node packages/ui/scripts/gen-voice.mjs` — cần `pnpm --filter @pos/shared-types build` và ffmpeg.
  - Mặc định dùng **edge-tts** (`python -m pip install edge-tts`), không cần key — **chỉ để phát triển**, không có giấy phép thương mại rõ ràng.
  - **Trước khi phát hành** tạo lại bằng **Azure Speech** (cùng giọng `vi-VN-HoaiMyNeural`, có giấy phép thương mại; gói miễn phí F0 500.000 ký tự/tháng, cả bộ ~1.000 ký tự):
    ```
    AZURE_SPEECH_KEY=... AZURE_SPEECH_REGION=southeastasia node packages/ui/scripts/gen-voice.mjs
    ```
  - `VOICE=vi-VN-NamMinhNeural` để đổi sang giọng nam.

## Bật loa chạy nền cho Android (Firebase, miễn phí)

1. https://console.firebase.google.com → **Add project** (tắt Google Analytics cũng được).
2. **Project settings → General → Add app → Android**, package name `vn.poslinhkien.banhang` → tải `google-services.json` → đặt vào `apps/mobile/android/app/google-services.json`.
3. **Project settings → Service accounts → Generate new private key** → lưu file JSON trên máy chủ (KHÔNG đưa vào git), rồi trong `apps/backend/.env`:
   ```
   FCM_SERVICE_ACCOUNT=secrets/fcm-service-account.json
   ```
   (đường dẫn tính từ `apps/backend`, hoặc dán nguyên nội dung JSON). Khởi động lại backend.
4. Build lại APK: `pnpm --filter @pos/mobile apk`, cài cho máy khách.
5. Trên máy: tab **Thêm → Loa báo tiền** phải hiện "Khi tắt màn hình: **Đang nhận**". Bấm **Bỏ giới hạn pin** và **Mở cài đặt tự khởi động** (Xiaomi, Oppo, Vivo… hay diệt app chạy nền).

Chưa làm bước 2 → app vẫn chạy, chỉ đọc khi đang mở ("Bản app chưa hỗ trợ"). Chưa làm bước 3 → máy chủ không gửi tin đẩy.

Chi tiết: tin đẩy là tin *data* ưu tiên cao, sống 120 giây (đến trễ hơn thì bỏ, tránh báo tiền lệch thời điểm). Máy chủ không biết đơn trên máy còn thiếu bao nhiêu nên tin đẩy chỉ đọc "Đã nhận … đồng"; app đang mở thì đọc cả "Đơn còn thiếu …". Chỉ gửi cho shop có gói loa đọc tiền (`features.tts`). Máy gỡ app → Firebase báo `UNREGISTERED` → máy chủ tự bỏ token.
