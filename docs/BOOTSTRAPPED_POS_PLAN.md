# 🚀 BẢN THIẾT KẾ CƠ CẤU GIÁ & MÔ HÌNH POS GIÁ TỐT (BOOTSTRAPPED_POS_PLAN.md)

> Dành cho Developer tự phát triển, tự vận hành: **Chi phí duy trì thấp – Giá cực kỳ cạnh tranh – Thu hồi vốn nhanh.**
>
> Nguyên tắc **"No-Bullshit Pricing"**: giá mềm, đánh thẳng vào tâm lý thích mua đứt / giá rẻ của chủ shop nhỏ; cắt tối đa chi phí hoa hồng sale/telesale bằng cách cho khách **tự trải nghiệm và tự thanh toán**.
>
> Liên quan: [ADMIN_PLAN.md](ADMIN_PLAN.md) (hệ thống quản lý gói cước, thu tiền, hết hạn). Các điểm cần đối chiếu nằm ở **mục 6**.

---

## 💡 1. ĐIỂM ĐỨNG SẢN PHẨM & LỢI THẾ CẠNH TRANH

So với các bên lớn (Sapo, KiotViet ~170k–250k/tháng, bắt đóng 1–2 năm + phí khởi tạo 1–3 triệu):

- **Không phí khởi tạo (No Setup Fee):** khách tự cài Desktop App hoặc dùng Web, không tốn 1–2 triệu tiền "triển khai".
- **Cho đóng theo tháng / 6 tháng:** cửa hàng mới mở không phải bỏ ra cục tiền lớn.
- **VietQR tự động gạch nợ:** khách tự chuyển khoản, hệ thống tự gia hạn 24/7 — không phải đi thu tiền tay.

---

## 💰 2. BẢNG GIÁ ĐỀ XUẤT CHO 2 TAB TÍNH NĂNG

### 🛒 Tab 1: Bán lẻ & Thiết bị lẻ (Retail & Hardware)

Phù hợp: tạp hoá, shop quần áo, linh kiện / điện thoại, siêu thị mini.

| Gói cước | Giá (VNĐ) | Quy mô & quyền lợi | Tính năng nổi bật |
|---|---|---|---|
| **BÁN LẺ BÌNH DÂN** | **99.000đ/tháng**<br>Đóng năm: 990.000đ | 1 cửa hàng / 1 máy POS | Bán hàng siêu tốc, in bill K80, VietQR động, quản lý kho, báo cáo lãi/lỗ |
| **BÁN LẺ NÂNG CAO** | **149.000đ/tháng**<br>Đóng năm: 1.490.000đ | 1 cửa hàng + đa thiết bị | Thêm quản lý **Serial / IMEI** (đồ điện tử), quản lý **Lô / Hạn dùng**, Zalo OA |

### 🍲 Tab 2: Nhà hàng & Dịch vụ (F&B, Spa, Nail)

Phù hợp: quán cafe, quán ăn, trà sữa, tiệm nail, spa, barber shop.

| Gói cước | Giá (VNĐ) | Quy mô & quyền lợi | Tính năng nổi bật |
|---|---|---|---|
| **F&B / SPA CƠ BẢN** | **129.000đ/tháng**<br>Đóng năm: 1.290.000đ | 1 chi nhánh | Sơ đồ bàn/phòng, order tại bàn, in phiếu bếp/bar, quản lý thu chi |
| **F&B / SPA CHUYÊN NGHIỆP** | **189.000đ/tháng**<br>Đóng năm: 1.890.000đ | 1 chi nhánh + đa quầy | Định lượng nguyên vật liệu, màn hình bếp (KDS), tính hoa hồng thợ/KTV |

> Đóng năm = giá 10 tháng (tặng 2 tháng). Giá 6 tháng: ❓ chưa định — đề xuất 6 × giá tháng − 5% (vd 99k → 564.000đ).

---

## 📦 3. COMBO PHẦN CỨNG BÁO KHÁCH (TỐI ƯU CHI PHÍ)

Không cho thuê máy (tránh giam vốn, khỏi đi thu hồi máy lẻ tẻ). Chỉ **bán đứt thiết bị giá gốc + chênh lệch ~10%**, hoặc chỉ tư vấn để khách tự mua.

| Combo | Thiết bị | Phần mềm (1 năm) | Tổng khởi đầu |
|---|---|---|---|
| **1. TIẾT KIỆM** (khách tận dụng laptop/PC sẵn có) | Máy in bill K80 USB + ngăn kéo đựng tiền = 1.350.000đ | Bán lẻ Bình dân = 990.000đ | **2.340.000đ** (≈ 1/3 các bên lớn) |
| **2. F&B / SPA ĐẦY ĐỦ** | Máy POS cảm ứng 1 màn hình + máy in K80 LAN (in bếp) + két tiền = 4.800.000đ | F&B Cơ bản = 1.290.000đ | **6.090.000đ** |

---

## ⚙️ 4. TỰ ĐỘNG HOÁ VẬN HÀNH (1 NGƯỜI CHẠY ĐƯỢC 100+ KHÁCH)

- **Khoá / gia hạn tự động (VietQR webhook):** khách bấm "Gia hạn" trên app → hiện QR → chuyển khoản → server tự cộng thời gian sử dụng. Không cần ngồi soát tiền.
- **Hết hạn mềm dẻo:** khoá tạo đơn mới nhưng vẫn xem báo cáo & xuất Excel; đóng tiền bất kỳ lúc nào → app tự mở khoá ngay.
  > ⚠️ Bản gốc ghi "quá hạn **1–5 ngày** → Read-Only", **khác** mốc đã chốt ở ADMIN_PLAN mục 5.2 (khoá cứng từ **H+15**). Xem mục 6.
- **Cắt giảm hỗ trợ tận nơi:**
  - Bộ video / tài liệu hướng dẫn cài đặt trong 3 phút.
  - Hỗ trợ kỹ thuật qua UltraViewer / Zalo thay vì chạy xe tới quầy.
  - Hỗ trợ tận nơi tính phí triển khai **300k–500k/lượt**.

---

## 🧮 5. ƯỚC TÍNH NHANH (để tự kiểm tra mô hình)

| Chỉ số | Giả định | Kết quả |
|---|---|---|
| 50 shop × gói 99k–149k (trung bình ~120k) | 70% đóng tháng, 30% đóng năm | MRR ≈ **6 triệu/tháng** |
| 100 shop | như trên | MRR ≈ **12 triệu/tháng** |
| Chi phí cố định | VPS 2 vCPU/4GB + tên miền + webhook ngân hàng | ≈ 300–600k/tháng |
| Hoà vốn chi phí server | | ≈ **5 shop** |

> Con số chỉ để định hướng; cập nhật khi có dữ liệu thật trên Web Admin (MRR ở Dashboard — ADMIN_PLAN mục 6).

---

## 🔗 6. ĐỐI CHIẾU VỚI ADMIN_PLAN & HIỆN TRẠNG CODE

| # | Điểm | Hiện trạng | Đề xuất |
|---|---|---|---|
| 1 | **Mốc khoá khi hết hạn**: "1–5 ngày → Read-Only" vs đã chốt "khoá cứng từ H+15" | ❓ **Mâu thuẫn — cần chủ dự án chọn** | Giữ H+15 (đã chốt, an toàn với Tết/lễ). Nếu muốn chặt hơn: ân hạn H→H+3, khoá cứng từ H+6 (bỏ khoá mềm) |
| 2 | **Chu kỳ 6 tháng** | `billing_cycle` mới có `monthly` / `yearly` | Thêm `semiannual` |
| 3 | **4 gói theo 2 ngành** | `plans` có `features` / `limits` dạng JSON | Seed 4 gói; thêm cột `vertical` (`retail` / `fnb`) |
| 4 | **Serial/IMEI chỉ ở gói Nâng cao** | Desktop đã có serial cho mọi shop | Bật/tắt bằng `features.serialTracking`; cửa hàng linh kiện PC của chủ dự án dùng gói Nâng cao |
| 5 | **Lô / Hạn dùng**, **Zalo OA** | Chưa có | Thêm vào lộ trình (sau bước H) |
| 6 | **Tab F&B / Spa** (sơ đồ bàn, phiếu bếp, KDS, định lượng, hoa hồng) | Chưa có — gần như **một sản phẩm thứ hai** | Lùi sau khi bản Bán lẻ có khách trả tiền ổn định (bước I) |
| 7 | **"Đa thiết bị"** ở gói Nâng cao | `limits.maxPosDevices` | Bình dân: 1 máy; Nâng cao: ❓ bao nhiêu máy (đề xuất 3) |
| 8 | **Nút "Gia hạn" trong app** | Chưa có | Làm cùng bước D/E: màn "Gói cước" trên desktop hiện hạn dùng + QR gia hạn |
| 9 | **Video / tài liệu hướng dẫn 3 phút** | Chưa có | Làm khi đóng gói bản cài đặt (Giai đoạn 5 trong HANDOVER) |
| 10 | **Bán thiết bị giá gốc + ~10%** | Khớp quyết định "chỉ bán đứt" | Giữ nguyên |
