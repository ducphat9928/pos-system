# Kết nối tài khoản ngân hàng của shop — tự biết khách đã chuyển khoản

Dành cho: nhân viên triển khai / hỗ trợ khi cài cho shop. Tính năng có ở gói **Bán lẻ Nâng cao** (cờ `bankWebhook`, kèm loa đọc tiền `tts`).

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

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| Tiền đã về nhưng POS không tự xác nhận | Khách sửa / xoá nội dung chuyển khoản → không có mã HD…. Thu ngân bấm "Đã nhận tiền" bằng tay. |
| Thẻ Webhook trên Admin không thấy giao dịch nào | Sai URL / API key trong SePay, hoặc SePay chưa liên kết xong tài khoản. Bấm "Gửi thử" trong SePay. |
| Có giao dịch trên Admin nhưng máy POS không nhận | Gói của shop không có `bankWebhook`, hoặc máy POS chưa kích hoạt / mất mạng (thẻ Loa đọc tiền trong Cài đặt hiện trạng thái). |
| Báo "chuyển thiếu" | Khách chuyển ít hơn tổng đơn — đơn vẫn chờ, khách chuyển bù sẽ cộng dồn. |
| Loa không đọc | Máy chưa cài giọng đọc Tiếng Việt (Windows Settings → Time & Language → Speech), hoặc gói không có `tts`. |

## Phương án khác (chưa làm)

- **Casso** (casso.vn): tương tự SePay — thêm được bằng một route webhook mới nếu shop đã dùng Casso.
- **Open API trực tiếp của ngân hàng** (MB, VietinBank, BIDV…): cần ký hợp đồng doanh nghiệp với từng ngân hàng — chỉ đáng làm khi có nhiều shop dùng cùng một ngân hàng.

Mã nguồn: `apps/backend/src/modules/webhooks.ts` (nhận webhook), `src/modules/bank-webhooks.ts` (Admin bật / đổi key), `apps/desktop/src/main/bank-feed.ts` + `realtime.ts` (máy POS nhận và xác nhận đơn).
