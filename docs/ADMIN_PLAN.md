# 📋 KẾ HOẠCH & BẢN THIẾT KẾ ADMIN QUẢN LÝ POS & THIẾT BỊ (ADMIN_PLAN.md)

> **Mục tiêu:** Xây dựng hệ thống Admin Panel giúp quản lý tập trung: Khách hàng (Store/Tenant), Gói cước (Subscriptions), Thiết bị (Hardware) và Lịch sử Thu tiền (Payments).

> **Trạng thái:** Bản ý tưởng — chưa code. Các mục đánh dấu ❓ cần chủ dự án quyết định (xem mục 10).

---

## 🎯 1. TỔNG QUAN HỆ THỐNG & LUỒNG QUẢN LÝ (CORE IDEA)

Hệ thống xoay quanh 4 trục quản lý chính:

```text
               ┌──────────────────────────────────────┐
               │         1. QUẢN LÝ KHÁCH HÀNG        │
               │    (Tên shop, Chủ shop, SĐT, Địa chỉ)│
               └──────────────────┬───────────────────┘
                                  │
    ┌─────────────────────────────┼─────────────────────────────┐
    │                             │                             │
    ▼                             ▼                             ▼
┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐
│  2. QUẢN LÝ GÓI CƯỚC │ │  3. QUẢN LÝ THIẾT BỊ │ │ 4. QUẢN LÝ THU TIỀN  │
│ (Starter/Pro/Enterprise│ │(Máy in, Máy quét, Két│ │(Tiền máy + Tiền cước │
│  Hạn đóng tiền tiếp) │ │ IMEI/Serial, Bảo hành)│ │ Lịch sử, Mã VietQR)  │
└──────────────────────┘ └──────────────────────┘ └──────────────────────┘
```

---

## 🧭 2. BỐI CẢNH & THAY ĐỔI KIẾN TRÚC

Kế hoạch này **mở rộng hướng đi** của dự án:

| | Trước (HANDOVER.md) | Sau (ADMIN_PLAN) |
|---|---|---|
| Ai dùng POS | Một cửa hàng — của chủ dự án | Nhiều cửa hàng khách thuê/mua |
| Backend | Đồng bộ dữ liệu cho 1 shop | **Multi-tenant**: mọi bảng có `tenant_id` |
| Web | Landing + dashboard của shop | Landing + **Admin Panel** (quản lý tất cả shop) + cổng chủ shop (sau) |
| Desktop | Chạy tự do | **Kích hoạt bản quyền** theo gói cước |

**Nguyên tắc giữ nguyên:**
- **Offline-first không đổi.** Hết hạn gói cước **không bao giờ chặn bán hàng đột ngột** — shop đang đông khách mà máy khoá là mất uy tín. Chỉ giới hạn tính năng cao cấp (xem mục 5.2).
- **Cửa hàng của chủ dự án là tenant #1** — tự dùng sản phẩm của mình hằng ngày để phát hiện lỗi trước khách.
- Tái sử dụng những gì đã có: `shared/vietqr.ts` để thu tiền cước, khái niệm serial/bảo hành của POS cho kho thiết bị, quy ước `SyncMeta` cho bảng đồng bộ.

---

## 👥 3. VAI TRÒ NGƯỜI DÙNG

| Vai trò | Dùng ở đâu | Quyền |
|---|---|---|
| **Super Admin** (chủ dự án) | Web Admin | Toàn quyền: shop, gói cước, giá, thiết bị, thu tiền |
| **Kỹ thuật viên** | Web Admin (giao diện rút gọn, dùng được trên điện thoại) | Xem shop được giao, ghi nhận lắp đặt / bảo hành thiết bị |
| **Chủ shop** (giai đoạn sau) | Cổng chủ shop trên Web | Xem gói đang dùng, hoá đơn, quét QR gia hạn, thiết bị đã mua |
| Nhân viên shop | Desktop POS | Như hiện tại — không thấy gì của Admin |

---

## 🗄️ 4. MÔ HÌNH DỮ LIỆU (Postgres — backend)

> Tiền: số nguyên VND. Thời gian: `timestamptz`. Khoá chính: UUID. Mọi bảng có `created_at`, `updated_at`.

### 4.0 Tách dữ liệu theo cửa hàng (đã chốt)

Mọi dữ liệu nghiệp vụ của shop (sản phẩm, đơn hàng, khách hàng, kho… — các bảng sync từ desktop) đều có **`tenant_id NOT NULL`**:

- **Index bắt đầu bằng `tenant_id`**: `(tenant_id, updated_at)`, `(tenant_id, code)`… — truy vấn một shop không quét dữ liệu shop khác.
- **Unique theo shop**: `UNIQUE (tenant_id, sku)`, `UNIQUE (tenant_id, code)` — hai shop có thể trùng SKU/mã đơn.
- **Postgres Row-Level Security** bật trên các bảng này; mỗi request đặt `SET app.tenant_id = …` → lỡ quên `WHERE tenant_id` cũng không lộ dữ liệu shop khác.
- `tenant_id` **lấy từ license token / JWT**, không bao giờ nhận từ body request.
- Bảng của Admin (`tenants`, `plans`, `invoices`…) nằm riêng, không bật RLS, chỉ role Admin truy cập.
- Desktop **không cần** cột `tenant_id` — mỗi máy chỉ thuộc một shop; backend gắn vào khi nhận `/sync/push`.

### 4.1 Khách hàng (Tenant)

**`tenants`** — một cửa hàng dùng POS

| Cột | Ghi chú |
|---|---|
| `code` | Mã ngắn, vd `MINHPHAT` — dùng trong nội dung chuyển khoản, mã kích hoạt |
| `name`, `owner_name`, `phone`, `email`, `address`, `province` | |
| `status` | `lead` → `trial` → `active` → `suspended` → `closed` |
| `assigned_tech_id` | Kỹ thuật viên phụ trách |
| `note`, `tags` | Ghi chú nội bộ, nhãn (vd "shop PC", "tạp hoá") |

### 4.2 Gói cước

**`plans`** — bảng giá (Starter / Pro / Enterprise)

| Cột | Ghi chú |
|---|---|
| `code`, `name`, `description` | |
| `price_monthly`, `price_yearly` | Năm thường rẻ hơn ~2 tháng |
| `limits` (jsonb) | `{ "maxPosDevices": 1, "maxStaff": 3, "maxProducts": 2000 }` |
| `features` (jsonb) | `{ "cloudSync": false, "webReports": false, "bankWebhook": false, "tts": false, "multiWarehouse": false }` |
| `is_public`, `sort_order` | Ẩn gói nội bộ / gói khuyến mãi |

**`subscriptions`** — gói một shop đang dùng (mỗi shop tối đa một bản ghi `active`)

| Cột | Ghi chú |
|---|---|
| `tenant_id`, `plan_id` | |
| `billing_cycle` | `monthly` / `yearly` |
| `price` | **Chụp lại giá lúc ký** — đổi bảng giá không ảnh hưởng khách cũ |
| `status` | `trial` / `active` / `past_due` / `suspended` / `cancelled` |
| `current_period_start`, `current_period_end` | Kỳ đã trả tiền |
| `trial_ends_at`, `grace_ends_at`, `cancelled_at` | |

### 4.3 Thiết bị (Hardware)

**`device_models`** — danh mục mẫu máy: `type` (`printer_k80` / `scanner` / `cash_drawer` / `pos_pc` / `display` / `iot`), `brand`, `model`, `cost_price`, `sale_price`, `warranty_months`

**`devices`** — từng máy cụ thể (theo serial)

| Cột | Ghi chú |
|---|---|
| `model_id`, `serial`, `imei` | |
| `status` | `in_stock` → `installed` → `repairing` → `returned` / `retired` |
| `ownership` | `sold` (bán đứt — mô hình đã chốt) / `loan` (cho mượn tạm khi bảo hành) |
| `tenant_id`, `installed_at`, `installed_by` | |
| `warranty_until` | Tính khi bán: `installed_at + warranty_months` |

**`device_events`** — nhật ký từng máy: `installed`, `warranty_in`, `warranty_out`, `swapped`, `returned`, `note` — có `technician_id`, `photos` (sau)

**`pos_installations`** — **máy cài app POS desktop** (khác máy in/máy quét)

| Cột | Ghi chú |
|---|---|
| `tenant_id` | |
| `device_id` | Chính là `device_id` desktop đang tự sinh trong bảng `settings` |
| `machine_name`, `app_version`, `os` | Desktop gửi lên khi kích hoạt / đồng bộ |
| `activated_at`, `last_seen_at`, `revoked_at` | Biết máy nào lâu không online, thu hồi máy bị mất |

### 4.4 Thu tiền

**`invoices`** — hoá đơn thu của Admin (đừng nhầm với đơn bán hàng `orders` của shop)

| Cột | Ghi chú |
|---|---|
| `code` | `INV` + yyMM + STT, vd `INV26100007` — **nội dung chuyển khoản** |
| `tenant_id`, `subscription_id` | |
| `status` | `draft` / `open` / `paid` / `void` / `overdue` |
| `subtotal`, `discount`, `total`, `paid_amount` | |
| `due_date`, `paid_at` | |

**`invoice_items`** — `type` (`subscription` / `device_sale` / `service` / `other`), `description`, `qty`, `unit_price`, `device_id`, `period_start`, `period_end`

**`billing_payments`** — `invoice_id`, `method` (`vietqr` / `cash` / `bank_manual`), `amount`, `bank_txn_id`, `received_at`, `recorded_by`

**`bank_transactions`** — mọi giao dịch webhook ngân hàng gửi về (kể cả không khớp) để đối soát: `provider`, `txn_id` (unique — chống ghi trùng), `amount`, `description`, `matched_type` (`invoice` / `pos_order` / `none`), `matched_id`, `raw` (jsonb)

**`audit_logs`** — ai làm gì lúc nào (đổi giá, huỷ hoá đơn, thu hồi máy) — bắt buộc vì liên quan tiền.

---

## ⚙️ 5. QUY TẮC NGHIỆP VỤ

### 5.1 Vòng đời gói cước

```text
 trial ──(trả tiền)──► active ──(quá hạn)──► past_due ──(hết ân hạn)──► suspended
   │                     ▲                       │                          │
   │                     └──────(trả tiền)───────┴──────────(trả tiền)──────┘
   └──(hết trial, không trả)──► suspended ──(chủ shop xin nghỉ)──► cancelled
```

- **Trial:** 14 ngày, gói Pro đầy đủ. ❓ số ngày
- **Tạo hoá đơn tự động:** trước `current_period_end` **7 ngày** → hoá đơn `open` + gửi nhắc (Zalo/SMS ở giai đoạn sau, trước mắt hiện trên Dashboard).
- **Ân hạn (`past_due`):** 7 ngày sau hạn. ❓
- **Trả tiền** → kéo dài kỳ **tính từ ngày hết hạn cũ**, không phải ngày trả (trả muộn không được lợi).
- **Đổi gói giữa kỳ:** nâng cấp có hiệu lực ngay, tính phần chênh lệch theo số ngày còn lại; hạ cấp có hiệu lực từ kỳ sau.

### 5.2 Desktop xử lý thế nào theo trạng thái

> ✅ **Đã chốt (2026-10-03):** hết hạn **không chặn bán hàng**. Chỉ dừng **cập nhật phiên bản mới** và dừng **đồng bộ dữ liệu lên DB chung** — dữ liệu vẫn lưu đầy đủ ở máy khách.

| Trạng thái | Bán hàng, in bill, dữ liệu local | Đồng bộ lên DB chung | Tự cập nhật app | Tính năng theo gói (webhook, TTS…) | Hiển thị |
|---|---|---|---|---|---|
| `trial` / `active` | ✅ | ✅ | ✅ | ✅ theo `features` của gói | — |
| `past_due` (ân hạn) | ✅ | ✅ | ✅ | ✅ | Banner vàng "Gói cước hết hạn ngày …, quét QR để gia hạn" |
| `suspended` | ✅ | ❌ dừng push | ❌ | ❌ | Banner đỏ cố định + mã QR gia hạn |
| `cancelled` | ✅ | ❌ | ❌ | ❌ | Banner đỏ |

**Cách làm ở desktop:**
- Bản ghi vẫn được đánh `dirty = 1` như bình thường khi đang `suspended` → **gia hạn lại thì đồng bộ bù** toàn bộ phần còn thiếu, không mất dữ liệu. ❓ xác nhận có muốn đồng bộ bù không.
- `electron-updater` chỉ kiểm tra bản mới khi license còn hiệu lực.
- Backend cũng tự chặn: `/sync/push` từ shop `suspended` trả `402` — không phụ thuộc vào việc desktop có tự giác hay không.

> Dữ liệu bán hàng **thuộc về shop** — luôn cho xuất Excel kể cả khi đã huỷ gói.

### 5.3 Giấy phép (license) chạy offline

1. Admin tạo shop → hệ thống sinh **mã kích hoạt** ngắn (vd `MINHPHAT-7K2Q`), hết hạn sau 7 ngày.
2. Lần đầu mở app desktop → màn "Kích hoạt" → nhập mã → gửi `device_id`, tên máy, phiên bản app.
3. Backend kiểm tra giới hạn `maxPosDevices` → tạo `pos_installations` → trả **license token đã ký** (Ed25519) chứa: `tenantId`, `deviceId`, `plan`, `features`, `limits`, `periodEnd`, `issuedAt`.
4. Desktop lưu token, **tự kiểm chữ ký bằng public key nhúng trong app** — không cần mạng.
5. Mỗi lần online: làm mới token. Không online quá **30 ngày** → coi như hết hạn: vẫn bán được, chỉ dừng cập nhật app. ❓ số ngày
6. Sửa giờ máy để "gia hạn" → chặn bằng cách lưu `max(thời gian đã thấy)`; giờ máy lùi bất thường → yêu cầu online.

### 5.4 Thu tiền

- **VietQR:** dùng lại `shared/vietqr.ts` (chuyển vào `@pos/shared-types` hoặc package `@pos/vietqr` để backend + web dùng chung). Nội dung = mã hoá đơn `INV…`.
- **Một webhook ngân hàng chung** (`POST /webhooks/bank`), phân loại theo tiền tố nội dung:
  - `INV…` → hoá đơn Admin → `billing_payments` → gia hạn gói.
  - `HD…` → đơn POS của shop → đẩy xuống desktop đúng shop (thay cho nút "Đã nhận tiền" bấm tay) + loa TTS.
  - Không khớp → `bank_transactions.matched_type = 'none'` → hiện ở mục "Cần đối soát".
- **Thiếu / thừa tiền:** thiếu → hoá đơn ở `open` với `paid_amount` một phần; thừa → ghi chú, Admin xử lý tay.
- **Thu tiền mặt** khi kỹ thuật viên lắp đặt: ghi `billing_payments.method = cash`, `recorded_by` = kỹ thuật viên.

### 5.5 Thiết bị

- Bán máy → `invoice_items.type = device_sale`, `devices.ownership = sold`, tính `warranty_until`.
- Bảo hành: tạo `device_events(warranty_in)`, có thể cho mượn máy khác (`ownership = loan`), trả lại thì `warranty_out`.
- Dashboard cảnh báo: máy sắp hết bảo hành, máy đang sửa quá 7 ngày.

---

## 🖥️ 6. MÀN HÌNH WEB ADMIN (Next.js)

| Màn | Nội dung chính |
|---|---|
| **Tổng quan** | MRR (doanh thu cước định kỳ/tháng), số shop theo trạng thái, **hoá đơn quá hạn**, **shop sắp hết hạn 7 ngày tới**, giao dịch cần đối soát, máy đang bảo hành |
| **Khách hàng** | Danh sách + lọc theo trạng thái/tỉnh/kỹ thuật viên. Chi tiết shop gồm các tab: Thông tin · Gói cước · Máy POS đã kích hoạt · Thiết bị · Hoá đơn · Nhật ký |
| **Gói cước** | Bảng giá, chỉnh giới hạn & tính năng từng gói (không ảnh hưởng giá đã chụp của khách cũ) |
| **Thiết bị** | Kho thiết bị theo serial, lọc theo trạng thái; nhập kho hàng loạt (quét serial liên tục — giống màn Nhập kho của desktop) |
| **Hoá đơn & Thu tiền** | Danh sách hoá đơn, tạo hoá đơn tay (bán máy, phí lắp đặt), hiện mã VietQR, ghi nhận tiền mặt, mục "Cần đối soát" |
| **Cài đặt** | Tài khoản nhận tiền, mẫu tin nhắn nhắc hạn, quản lý nhân viên Admin |

UI: dùng lại design tokens của desktop (`ui/styles/tokens.css`) để hai app cùng một phong cách.

---

## 🔌 7. API BACKEND (dự kiến)

```text
# Admin (JWT, role super_admin / technician)
GET/POST        /admin/tenants              GET/PATCH /admin/tenants/:id
POST            /admin/tenants/:id/activation-codes
GET/POST/PATCH  /admin/plans
POST            /admin/tenants/:id/subscription        # đăng ký / đổi gói
GET/POST        /admin/devices              POST /admin/devices/:id/events
GET/POST        /admin/invoices             POST /admin/invoices/:id/payments
GET             /admin/bank-transactions?matched=none
GET             /admin/dashboard

# Desktop (license token)
POST            /pos/activate               # mã kích hoạt + device_id → license token
POST            /pos/license/refresh
POST            /pos/heartbeat              # app_version, last_seen
POST/GET        /sync/push | /sync/pull     # như lộ trình cũ, thêm lọc theo tenant_id

# Ngân hàng
POST            /webhooks/bank              # xác thực chữ ký, chống trùng theo txn_id
```

---

## 🗺️ 8. LỘ TRÌNH THỰC HIỆN

Ghép vào lộ trình trong `HANDOVER.md`. Mỗi bước là một nhánh theo `docs/GIT_WORKFLOW.md`.

| Bước | Nội dung | Nhánh dự kiến |
|---|---|---|
| **A** | Hoàn thiện desktop cho tenant #1: danh sách đơn/đơn chờ CK, in bill K80 | `feat/desktop-orders-list`, `feat/desktop-print-k80` |
| **B** | Dựng backend: Express + Postgres + migration, auth Admin, CRUD tenants/plans | `feat/backend-scaffold`, `feat/backend-admin-tenants` |
| **C** | Web Admin: khung Next.js, đăng nhập, màn Khách hàng + Gói cước | `feat/web-admin-scaffold`, `feat/web-admin-tenants` |
| **D** | License: mã kích hoạt, token ký Ed25519, màn Kích hoạt + banner hạn trên desktop | `feat/backend-license`, `feat/desktop-activation` |
| **E** | Hoá đơn & thu tiền: tự tạo hoá đơn định kỳ, VietQR, webhook ngân hàng, đối soát | `feat/backend-billing`, `feat/backend-bank-webhook` |
| **F** | Webhook tự xác nhận đơn POS + loa TTS trên desktop | `feat/desktop-bank-push-tts` |
| **G** | Kho thiết bị & bảo hành | `feat/backend-devices`, `feat/web-admin-devices` |
| **H** | Đồng bộ dữ liệu POS lên cloud (theo gói), cổng chủ shop | `feat/sync-*`, `feat/web-portal` |

> Vì sao **A trước**: cửa hàng thật cần bán được và in bill trước; Admin chỉ có giá trị khi đã có shop thứ hai.
> Vì sao **E trước F**: cùng một webhook — làm phần thu cước trước (ít rủi ro hơn, chỉ ảnh hưởng chủ dự án) rồi mới áp cho đơn bán hàng của shop.

---

## 🔐 9. RỦI RO & LƯU Ý

- **Bảo mật webhook:** bắt buộc kiểm chữ ký/API key của nhà cung cấp; chống ghi trùng bằng `txn_id` unique; không bao giờ tin số tiền gửi từ client.
- **Private key ký license** chỉ nằm trên server (biến môi trường), không commit. Public key nhúng trong app desktop.
- **Dữ liệu cá nhân** (SĐT, địa chỉ khách): chỉ Admin xem; có `audit_logs`.
- **Sao lưu Postgres** hằng ngày — mất bảng `subscriptions`/`invoices` là mất doanh thu.
- **Hoá đơn VAT điện tử:** hoá đơn `INV…` ở đây là chứng từ nội bộ, **không phải hoá đơn GTGT** theo quy định. ❓ Cần tích hợp nhà cung cấp hoá đơn điện tử nếu khách yêu cầu.
- **Biến môi trường backend** (sẽ có `.env.example`): `DATABASE_URL`, `JWT_SECRET`, `LICENSE_PRIVATE_KEY`, `BANK_WEBHOOK_SECRET`, `PORT`.

---

## ❓ 10. CÂU HỎI CẦN CHỦ DỰ ÁN QUYẾT ĐỊNH

1. ~~Mô hình kinh doanh~~ → ✅ **Đã chốt:** bán POS cho shop khác, backend tách dữ liệu theo cửa hàng (mục 4.0).
2. ~~Hết hạn có chặn bán hàng không?~~ → ✅ **Đã chốt:** không chặn; chỉ dừng cập nhật app và dừng đồng bộ lên DB chung, dữ liệu vẫn ở máy khách (mục 5.2). Còn hỏi: gia hạn lại có **đồng bộ bù** phần dữ liệu trong thời gian hết hạn không?
3. **Giá & giới hạn từng gói** Starter / Pro / Enterprise (số máy POS, nhân viên, tính năng nào).
4. Số ngày **trial**, **ân hạn**, **offline tối đa**.
5. ~~Bán đứt hay cho thuê thiết bị?~~ → ✅ **Đã chốt:** bán đứt.
6. Nhà cung cấp webhook ngân hàng: **SePay**, **Casso**, hay API ngân hàng trực tiếp?
7. Hosting backend: VPS (ở đâu), tên miền?
8. Có cần **xuất hoá đơn GTGT điện tử** cho khách không?
