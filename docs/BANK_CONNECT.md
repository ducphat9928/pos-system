# Kết nối tài khoản ngân hàng của shop — tự biết khách đã chuyển khoản

Dành cho: nhân viên triển khai / hỗ trợ khi cài cho shop.

**Dịch vụ thêm, không nằm trong giá gói** (landing page ghi là dịch vụ thêm): phí SePay do **shop đăng ký và trả trực tiếp**. Gói của shop phải bật cờ `bankWebhook` (tự xác nhận đơn) và `tts` (loa đọc tiền) — Admin → Gói cước. Shop không dùng dịch vụ này: hướng dẫn dùng **loa thanh toán miễn phí của ngân hàng** (vd loa MB cho tài khoản hộ kinh doanh) và bấm **"Đã nhận tiền"** trên POS; app ẩn thẻ loa khi gói không có hai cờ trên.

## Cách hoạt động

```
Khách quét VietQR (màn hình POS hoặc in trên bill) ──► chuyển khoản, nội dung = mã đơn HD…
Ngân hàng của shop ──► SePay (đọc biến động số dư) ──► webhook POST https://API_DOMAIN/webhooks/sepay/shop
Backend: kiểm API key của shop, chống trùng theo mã giao dịch, tìm mã HD… ──► WebSocket ──► máy POS (≈0,3 giây)
Máy POS: đủ tiền → đơn "Đã thanh toán", đóng mã QR, loa đọc "Đã nhận … đồng"; chuyển thiếu → cộng dồn, báo còn thiếu
```

- Phần mềm **không giữ mật khẩu / tài khoản đăng nhập ngân hàng** của shop. SePay chỉ đọc lịch sử tiền vào, shop tự liên kết trên my.sepay.vn.
- Mỗi shop dùng **API key riêng** (dạng `shk_…`). Tiền vào của shop này không bao giờ hiện ở shop khác.
- Mất mạng thì máy POS tự hỏi lại máy chủ khi có mạng (mỗi 15–60 giây), không mất giao dịch. Giao dịch cũ hơn 10 phút vẫn xác nhận đơn nhưng không đọc loa.
- Không có webhook thì thu ngân vẫn bấm **"Đã nhận tiền"** sau khi tự kiểm tra trong app ngân hàng.
- Loa đọc bằng giọng nữ thu sẵn trong app (không cần cài giọng đọc của Windows). App Android đọc được cả khi tắt màn hình nếu đã cài Firebase — xem [LOA_BAO_TIEN.md](LOA_BAO_TIEN.md).

## Các bước cài cho một shop (~10 phút)

1. **Shop đăng ký SePay** tại [my.sepay.vn](https://my.sepay.vn) và **liên kết tài khoản ngân hàng nhận tiền bán hàng** (MB, VCB, ACB, TPBank, VPBank, BIDV… — xem danh sách SePay hỗ trợ). Gói miễn phí của SePay giới hạn số giao dịch / tháng; shop đông khách nên mua gói SePay phù hợp.
2. **Web Admin** → Cửa hàng → mở shop → thẻ **"Webhook ngân hàng"** → **Bật webhook** → chép **URL** (`…/webhooks/sepay/shop`) và **API key** (chỉ hiện một lần; mất thì bấm tạo key mới).
3. **Trên my.sepay.vn của shop**: Tích hợp Webhooks → Thêm webhook:
   - Sự kiện: **Có tiền vào**
   - URL: dán URL ở bước 2
   - Kiểu chứng thực: **API Key** → dán API key
   - Chọn đúng tài khoản ngân hàng đã liên kết ở bước 1
4. **App POS** của shop → Cài đặt → **Tài khoản nhận chuyển khoản**: chọn ngân hàng + số tài khoản + tên chủ tài khoản **trùng với tài khoản ở bước 1** (VietQR in ra phải trỏ về đúng tài khoản SePay đang theo dõi).
5. **Kiểm tra**: tạo một đơn nhỏ (vd 2.000đ) → chọn Chuyển khoản → quét mã → chuyển → máy POS phải tự báo "Đã nhận" trong vài giây. Thẻ "Webhook ngân hàng" trên Admin hiện giao dịch vừa nhận.

## Nguồn nhận tiền: SePay hoặc máy Android (thông báo MB)

Web Admin → Cửa hàng → thẻ **"Kết nối ngân hàng"** → công tắc **Nguồn nhận tiền**, chuyển qua lại được (chuyển sang Android thì key SePay cũ hết tác dụng ngay; chuyển về SePay thì cấp key mới).

- **SePay**: như các bước trên.
- **Máy Android (MB)** — miễn phí, không cần SePay: một máy Android ở quầy cài **app bán hàng bản APK ≥ 0.1.10** (đã đăng nhập shop) và **app MB Bank** (tài khoản nhận tiền bán hàng, bật thông báo biến động số dư). Trong app bán hàng: **Thêm → Nhận tiền từ thông báo MB** → tích bật → **Cấp quyền** "Truy cập thông báo". Nên bỏ giới hạn pin + bật tự khởi động (thẻ Loa báo tiền).
  - Luồng: thông báo MB → `BankNotifyService.java` chuyển nguyên văn lên `POST /pos/bank-notify` (license máy) → máy chủ tách số tiền + nội dung (`apps/backend/src/bank/notify-parse.ts`) → như webhook SePay (máy POS khác nhận qua WebSocket, tin đẩy loa, đếm lượt tính phí).
  - Chống trùng theo nội dung thông báo (dòng số dư khác nhau mỗi giao dịch) → hai máy cùng bật vẫn một giao dịch. Mất mạng → máy giữ hàng đợi, gửi lại khi có mạng.
  - **MB đổi mẫu thông báo** → chỉ sửa `notify-parse.ts` trên máy chủ, không cần phát hành lại APK. Thêm ngân hàng khác → thêm gói app vào `NOTIFY_PACKAGES` (backend) + `BankNotifySender.PACKAGES` và `<queries>` trong AndroidManifest (APK mới).
  - Đánh đổi: máy phải luôn bật, có mạng, được chạy nền; khách sửa nội dung chuyển khoản → loa vẫn đọc nhưng đơn phải bấm "Đã nhận tiền" tay.
  - **Chưa thử với thông báo MB thật** — mẫu trong `notify-parse.ts` theo dạng `TK …|GD: +150,000VND …|SD: …|ND: …`; lần đầu cài cho shop: chuyển thử 2.000đ, xem Admin có hiện giao dịch không.

## Thu phí dịch vụ: theo tháng / theo lượt

Cùng thẻ "Kết nối ngân hàng" → **Thu phí dịch vụ**: Admin chọn cho từng shop (chỉ Admin đổi được), đơn giá đặt riêng từng shop:

- **Theo tháng**: trọn gói mỗi tháng có dùng (đang bật kết nối hoặc có tiền vào trong tháng).
- **Theo lượt**: mỗi giao dịch tiền vào = một lượt (SePay gửi lại / nhiều máy cùng đọc vẫn một lượt) × đơn giá.
- **Trả sau**: đầu tháng job billing chốt tháng trước thành hoá đơn INV… (hạn 7 ngày, hiện ở cổng chủ shop), mỗi tháng một lần (`bank_addon_bills`). Đơn giá 0đ → không tạo hoá đơn.
- Đổi chế độ khi đang thu → **áp từ tháng sau** (tháng này vẫn tính chế độ cũ); đổi đơn giá → áp ngay cho tháng chưa chốt. Lần đầu đặt → áp ngay tháng này (tháng đầu theo tháng thu trọn gói).
- **Thôi thu phí** → các tháng đã qua vẫn chốt hoá đơn; tháng đang dùng dở không thu.
- Mã nguồn: `apps/backend/src/bank/billing.ts`.

## Chạy thử trên máy dev (chưa có VPS)

SePay phải gọi được tới backend qua internet — `http://localhost:4000` thì không. Hai cách:

**a) Mở tunnel tạm** để thử với SePay thật:

```
cloudflared tunnel --url http://localhost:4000
```

Lệnh in ra địa chỉ dạng `https://xxxx.trycloudflare.com` → URL webhook trên my.sepay.vn là `https://xxxx.trycloudflare.com/webhooks/sepay/shop`. Địa chỉ đổi mỗi lần chạy lại lệnh → phải sửa lại trong SePay. **Chỉ để thử**, shop thật dùng `https://API_DOMAIN` (xem [DEPLOY.md](DEPLOY.md)).

**b) Giả webhook bằng lệnh**, không cần SePay hay chuyển tiền thật (API key lấy ở bước 2; mã đơn lấy trên màn hình QR của máy POS):

```
curl -X POST http://localhost:4000/webhooks/sepay/shop \
  -H "Content-Type: application/json" -H "Authorization: Apikey shk_..." \
  -d '{"id":"test-1","gateway":"MBBank","transactionDate":"2026-10-05 10:00:00","accountNumber":"0123456789","content":"HD261005010001 chuyen khoan","transferType":"in","transferAmount":70000}'
```

Mỗi lần gửi đổi `id` (trùng `id` thì bị coi là giao dịch đã nhận). Bỏ mã HD… trong `content` để thử tiền vào không kèm đơn; `transferAmount` nhỏ hơn tổng đơn để thử "chuyển thiếu". `transactionDate` là giờ Việt Nam — cũ hơn 10 phút thì đơn vẫn xác nhận nhưng loa không đọc.

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| Tiền đã về nhưng POS không tự xác nhận | Khách sửa / xoá nội dung chuyển khoản → không có mã HD…. Thu ngân bấm "Đã nhận tiền" bằng tay. |
| Thẻ Webhook trên Admin không thấy giao dịch nào | Sai URL / API key trong SePay, hoặc SePay chưa liên kết xong tài khoản. Bấm "Gửi thử" trong SePay. |
| Có giao dịch trên Admin nhưng máy POS không nhận | Gói của shop không có `bankWebhook`, hoặc máy POS chưa kích hoạt / mất mạng (thẻ Loa đọc tiền trong Cài đặt hiện trạng thái). |
| Báo "chuyển thiếu" | Khách chuyển ít hơn tổng đơn — đơn vẫn chờ, khách chuyển bù sẽ cộng dồn. |
| Loa không đọc | Gói không có `tts`; loa bị tắt trong Cài đặt (desktop: Thiết bị quầy → Loa đọc tiền; Android: Thêm → Loa báo tiền); âm lượng máy / loa ngoài đang tắt. Giao dịch cũ hơn 10 phút thì không đọc. |
| Android không đọc khi tắt màn hình | Bản APK chưa có Firebase ("Bản app chưa hỗ trợ"), backend chưa đặt `FCM_SERVICE_ACCOUNT`, hoặc máy chặn chạy nền — bấm "Bỏ giới hạn pin" và "Mở cài đặt tự khởi động" trong thẻ Loa báo tiền. Xem [LOA_BAO_TIEN.md](LOA_BAO_TIEN.md). |

## Phương án khác (chưa làm)

- **Casso** (casso.vn): tương tự SePay (có gói miễn phí giới hạn) — thêm được bằng một route webhook mới nếu shop đã dùng Casso.
- **Open API trực tiếp của ngân hàng** (MB, VietinBank, BIDV…): cần ký hợp đồng doanh nghiệp với từng ngân hàng — chỉ đáng làm khi có nhiều shop dùng cùng một ngân hàng.
- **Email báo giao dịch** của ngân hàng (đọc hộp thư qua IMAP): miễn phí với ngân hàng có gửi email, nhưng thường trễ hơn và mỗi ngân hàng một mẫu.
- SMS Banking: ngân hàng thu phí SMS hàng tháng — không lợi hơn SePay.

Mã nguồn: `apps/backend/src/modules/webhooks.ts` (nhận webhook), `src/modules/pos.ts` (`/pos/bank-notify`), `src/modules/bank-webhooks.ts` (Admin bật / đổi key), `apps/desktop/src/main/bank-feed.ts` + `realtime.ts` (máy POS nhận và xác nhận đơn).
