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
- **Miễn phí hoàn toàn — đọc thông báo app ngân hàng trên điện thoại Android**: một máy Android ở quán đăng nhập app ngân hàng của shop, bật thông báo biến động số dư; app POS Android (quyền "Truy cập thông báo", `NotificationListenerService`) đọc số tiền + nội dung rồi gửi lên backend như một webhook. Đánh đổi: mỗi ngân hàng một mẫu thông báo (đổi mẫu là phải sửa), vài ngân hàng không ghi nội dung chuyển khoản (đọc được số tiền nhưng không khớp được mã HD…), máy phải luôn bật và được chạy nền. Hợp cho shop nhỏ không muốn trả phí SePay.
- **Email báo giao dịch** của ngân hàng (đọc hộp thư qua IMAP): miễn phí với ngân hàng có gửi email, nhưng thường trễ hơn và mỗi ngân hàng một mẫu.
- SMS Banking: ngân hàng thu phí SMS hàng tháng — không lợi hơn SePay.

Mã nguồn: `apps/backend/src/modules/webhooks.ts` (nhận webhook), `src/modules/bank-webhooks.ts` (Admin bật / đổi key), `apps/desktop/src/main/bank-feed.ts` + `realtime.ts` (máy POS nhận và xác nhận đơn).
