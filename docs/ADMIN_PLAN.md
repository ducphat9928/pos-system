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

**`plans`** — bảng giá. Gói cụ thể theo [BOOTSTRAPPED_POS_PLAN.md](BOOTSTRAPPED_POS_PLAN.md): `retail_basic` 99k, `retail_pro` 149k, `fnb_basic` 129k, `fnb_pro` 189k (giá/tháng)

| Cột | Ghi chú |
|---|---|
| `code`, `name`, `description` | |
| `vertical` | `retail` / `fnb` — tab ngành trên trang giá |
| `price_semiannual` | Giá đóng 6 tháng |
| `price_monthly`, `price_yearly` | Năm thường rẻ hơn ~2 tháng |
| `limits` (jsonb) | `{ "maxPosDevices": 1, "maxStaff": 3, "maxProducts": 2000 }` |
| `features` (jsonb) | `{ "cloudSync": false, "webReports": false, "bankWebhook": false, "tts": false, "multiWarehouse": false }` |
| `is_public`, `sort_order` | Ẩn gói nội bộ / gói khuyến mãi |

**`subscriptions`** — gói một shop đang dùng (mỗi shop tối đa một bản ghi `active`)

| Cột | Ghi chú |
|---|---|
| `tenant_id`, `plan_id` | |
| `billing_cycle` | `monthly` / `semiannual` / `yearly` |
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
 trial ─┐
        ├─(hết hạn H)─► overdue_grace ─(H+4)─► soft_locked ─(H+8)─► suspended ─(H+180)─► archived
 active ┘      │                │                    │                   │
   ▲           └────────────────┴──────(trả tiền)────┴───────────────────┘
   └──────────────────────────── (trả tiền: khôi phục cả từ archived) ─────────────────┘
 Chủ shop xin nghỉ ở bất kỳ trạng thái nào ─► cancelled (dữ liệu xử lý như archived)
```

- **Trial:** 14 ngày, gói Pro đầy đủ. ✅
- **Tạo hoá đơn tự động:** trước `current_period_end` **7 ngày** → hoá đơn `open` + gửi nhắc (Zalo/SMS ở giai đoạn sau, trước mắt hiện trên Dashboard).
- **Các mốc hết hạn:** ân hạn H → H+3, khoá mềm H+4 → H+7, khoá cứng từ H+8, đóng băng cloud từ H+180, xoá dữ liệu cloud ở H+365 (báo trước 30 và 7 ngày). ✅ Chi tiết mục 11.
- **Kỳ nghỉ (Tết, lễ dài):** Admin cấu hình các khoảng nghỉ (bảng `holiday_windows`); nếu một mốc rơi vào kỳ nghỉ thì mốc đó **lùi sang ngày đầu tiên sau kỳ nghỉ**. Không kéo dài ân hạn cho mọi shop quanh năm.
- **Trả tiền** → kéo dài **một kỳ theo `billing_cycle`**, **tính từ ngày hết hạn cũ**, không phải ngày trả (trả muộn không được lợi).
- **Đổi gói giữa kỳ:** nâng cấp có hiệu lực ngay, tính phần chênh lệch theo số ngày còn lại; hạ cấp có hiệu lực từ kỳ sau.

### 5.2 Desktop xử lý thế nào theo trạng thái

> ✅ **Đã chốt lần cuối (2026-10-03)** — thay cho quyết định cũ "không chặn bán hàng": **khoá bán hàng theo bậc, mềm và muộn**.
> Lý do: app chạy offline, nếu không bao giờ khoá thì shop có thể ngừng trả cước mà vẫn dùng mãi; chỉ dừng đồng bộ/cập nhật không đủ sức ép với shop nhỏ.

| Trạng thái | Mốc | Bán hàng & in bill | Xem lịch sử, xuất Excel, sổ thu chi | Đồng bộ lên DB chung | Tự cập nhật app | Hiển thị |
|---|---|---|---|---|---|---|
| `trial` / `active` | — | ✅ | ✅ | ✅ | ✅ | Từ H−7: banner nhẹ + QR gia hạn |
| `overdue_grace` | H → H+3 | ✅ | ✅ | ✅ | ✅ | Banner vàng |
| `soft_locked` | H+4 → H+7 | ✅ sau khi bấm "Dùng tạm hôm nay" (1 lần/ngày) | ✅ | ✅ | ❌ | Pop-up mỗi lần mở app + QR |
| `suspended` | từ H+8 | ❌ (trừ đơn chờ tạo trước đó) | ✅ | ❌ dừng push | ❌ | Banner đỏ cố định + QR, giao diện Read-Only |
| `archived` / `cancelled` | từ H+180 | ❌ | ✅ (dữ liệu trên máy) | ❌ | ❌ | Như `suspended` + ngày xoá dữ liệu cloud (H+365) |

**Nguyên tắc bắt buộc khi khoá:**
1. **Không bao giờ khoá giữa một đơn đang bán** — chỉ kiểm tra trạng thái lúc mở app và lúc bắt đầu đơn mới.
2. **Đơn đã tạo trước khi khoá** (đơn chờ chuyển khoản) vẫn được xác nhận đã nhận tiền hoặc huỷ.
3. **Mã mở khoá khẩn cấp:** Admin cấp qua Zalo, hiệu lực **72 giờ**, desktop tự kiểm chữ ký offline (cùng cơ chế license, mục 5.3). Dùng khi shop mất mạng / ngân hàng lỗi.
4. **Gia hạn xong mở khoá ngay** qua webhook + WebSocket; máy offline mở ở lần online kế tiếp (mục 11.5).

**Cách làm ở desktop:**
- Bản ghi vẫn đánh `dirty = 1` khi đang bị khoá → **gia hạn lại thì đồng bộ bù** toàn bộ phần còn thiếu. ✅
- `electron-updater` chỉ kiểm tra bản mới khi trạng thái là `trial` / `active` / `overdue_grace`.
- Backend cũng tự chặn: `/sync/push` từ shop `suspended` trở đi trả `402` — không phụ thuộc vào desktop.

> Dữ liệu bán hàng **thuộc về shop** — luôn cho xuất Excel kể cả khi đã huỷ gói.

### 5.3 Giấy phép (license) chạy offline

1. Admin tạo shop → hệ thống sinh **mã kích hoạt** ngắn (vd `MINHPHAT-7K2Q`), hết hạn sau 7 ngày.
2. Lần đầu mở app desktop → màn "Kích hoạt" → nhập mã → gửi `device_id`, tên máy, phiên bản app.
3. Backend kiểm tra giới hạn `maxPosDevices` → tạo `pos_installations` → trả **license token đã ký** (Ed25519) chứa: `tenantId`, `deviceId`, `plan`, `features`, `limits`, `periodEnd`, `issuedAt`.
4. Desktop lưu token, **tự kiểm chữ ký bằng public key nhúng trong app** — không cần mạng.
5. Token mang sẵn `periodEnd` → desktop **tự tính trạng thái theo mốc ngày (mục 5.2) kể cả khi offline**. Mỗi lần online thì làm mới token.
6. Sửa giờ máy để "gia hạn" → chặn bằng cách lưu `max(thời gian đã thấy)`; giờ máy lùi bất thường → yêu cầu online. ✅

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

### 8.1 Việc phải làm (checklist)

- [x] **A1** Danh sách đơn hàng + xử lý đơn chờ chuyển khoản — `feat/desktop-orders-list`
- [x] **A2** In hoá đơn K80/K58 qua driver Windows — `feat/desktop-print-k80`
- [x] **A3** Sổ thu/chi cơ bản trên desktop (mục 11.1 yêu cầu vẫn dùng được khi hết hạn) — `feat/desktop-cashbook`
- [x] **A4** Xuất Excel (7 sheet) + sao lưu DB `.sqlite` (mục 11.1: miễn phí kể cả khi hết hạn) — `feat/desktop-export`
- [x] **B** Backend scaffold + multi-tenant (mục 4.0): auth Admin, CRUD shop & gói, RLS + test tách dữ liệu — `feat/backend-scaffold`
- [x] **C** Web Admin: đăng nhập, Khách hàng (danh sách/lọc/tạo/sửa), Gói cước (sửa giá, giới hạn, tính năng) — `feat/web-admin`
- [x] **D1** License token ký Ed25519 + màn Kích hoạt desktop + cấp mã / thu hồi máy trên Web Admin — `feat/backend-license`, `feat/web-activation`, `feat/desktop-activation`
- [x] **D2** **Chính sách hết hạn (mục 5.2 + 11, đã chốt)** — `feat/backend-expiration`, `feat/web-expiration`, `feat/desktop-expiration`:
  - [x] Backend: job hằng ngày tính trạng thái `active → overdue_grace (H) → soft_locked (H+4) → suspended (H+8) → archived (H+180)`
  - [x] Bảng `holiday_windows` + màn cấu hình kỳ nghỉ trên Web Admin; job lùi mốc rơi vào kỳ nghỉ
  - [x] License token mang `periodEnd` → desktop tự tính trạng thái khi offline; chống lùi giờ máy
  - [x] Desktop: banner nhắc H−7 và ân hạn, pop-up soft-lock + nút "Dùng tạm hôm nay" (1 lần/ngày)
  - [x] Desktop: khoá cứng — chặn tạo đơn mới & in bill; vẫn xem lịch sử, xuất Excel, sổ thu chi, xử lý đơn chờ cũ; **không khoá giữa đơn đang bán**
  - [x] Desktop: chặn thêm sản phẩm mới khi ≥ 20 sản phẩm lúc hết hạn
  - [x] Mã mở khoá khẩn cấp 72 giờ: Admin cấp, desktop kiểm chữ ký offline, ghi `audit_logs`
  - [x] Web Admin: cột trạng thái + lọc shop theo giai đoạn hết hạn
  - [x] Cold storage: nén & khôi phục dữ liệu cloud của shop `archived` (bản trên máy shop không xoá) — `feat/backend-cold-storage`
- [x] **E** Hoá đơn cước + VietQR + webhook SePay + đối soát + gia hạn trên desktop (mục 11.5) — `feat/backend-billing`, `feat/backend-bank-webhook`, `feat/web-billing`, `feat/desktop-renewal`
  - [x] Đẩy realtime (WebSocket) xuống desktop — `feat/realtime-ws`
  - [x] Zalo ZNS cảm ơn / nhắc gia hạn / báo quá hạn — `feat/notifications` (cần OA + mẫu được duyệt mới gửi thật; SMS chưa có nhà mạng)
- [x] **F** Webhook xác nhận đơn POS + loa TTS — `feat/backend-pos-bank-events`, `feat/web-shop-bank-webhook`, `feat/desktop-bank-push-tts`
- [x] **G** Kho thiết bị & bảo hành (mục 11.3: chỉ áp dụng nhánh "bán đứt") — `feat/backend-devices`, `feat/web-admin-devices`
  - [x] Ảnh chụp khi lắp đặt / bảo hành (`device_events.photos`, lưu ổ đĩa VPS) — `feat/devices-photos`
  - [x] Giao diện kỹ thuật viên trên điện thoại `/tech` + tài khoản kỹ thuật viên (chỉ thấy thiết bị) — `feat/web-tech-mobile`
- [x] **Tồn đọng sau F** — `feat/pos-terminal-code`, `fix/partial-transfer`, `feat/realtime-ws`:
  - [x] Mã đơn có số máy POS: backend cấp `terminal_no` 01–99 lúc kích hoạt (migration 007), license mang `terminalNo`, desktop sinh `HD` + yyMMdd + số máy + STT 4 số; webhook nhận cả mã cũ 10 số và mã mới 12 số
  - [x] Cộng dồn nhiều lần chuyển thiếu (`orders.paid_amount`), đủ tiền thì tự xác nhận
  - [x] Toast có `key` để thông báo "chuyển thiếu" được thay bằng "đã nhận đủ"
  - [x] WebSocket `/pos/stream` (Postgres `LISTEN/NOTIFY` → máy POS): tiền về + gia hạn / thu hồi máy đẩy ngay; giữ hỏi máy chủ làm dự phòng
- [x] **H** Đồng bộ cloud, cổng chủ shop, Zalo ZNS — `feat/backend-sync`, `feat/desktop-sync`, `feat/backend-cold-storage`, `feat/owner-portal`, `feat/notifications`, `feat/web-landing-pricing`
  - [x] Đồng bộ: bảng `sync_records` (JSONB theo shop, RLS), `POST /sync/push` + `GET /sync/pull` (ghi đè theo `updated_at`), chặn `402` khi shop từ `suspended`, chỉ gói có `cloudSync`; desktop đẩy bản ghi `dirty`, kéo bản ghi máy khác, tồn kho tính lại từ `stock_movements`; thẻ "Đồng bộ cloud" trong Cài đặt
  - [x] Lưu trữ lạnh shop `archived` (H+180): nén dữ liệu cloud vào `tenant_archives`, tự khôi phục khi gia hạn (còn lại từ D2)
  - [x] Cổng chủ shop `/portal`: tài khoản `tenant_users` do Admin tạo; xem gói/hạn, hoá đơn + QR, máy POS, thiết bị & bảo hành, báo cáo doanh thu từ dữ liệu đồng bộ
  - [x] Zalo ZNS / SMS: hàng đợi `notifications` + job gửi (nhắc H−7, cảm ơn thanh toán, báo quá hạn); chưa có tài khoản ZNS thì chỉ ghi log — cần OA + mẫu tin được duyệt mới gửi thật (còn lại từ E)
  - [x] Trang giá trên web landing (`/`, 2 tab ngành) đọc từ `GET /public/plans`
  - [x] Áp `features.bankWebhook` / `features.tts` (trước đây gói Bình dân cũng được tự xác nhận + loa)
  - [x] Dashboard "Tổng quan" Admin (MRR, tiền đã thu, hoá đơn chờ thu, shop sắp hết hạn, cảnh báo — mục 6) — `feat/web-admin-dashboard`
  - [x] Gộp dữ liệu trùng khoá khi kéo về (SKU / mã vạch / serial / SĐT / tên danh mục tạo ở hai máy → giữ bản tạo trước, tồn kho cộng dồn) — `fix/sync-unique-merge`
  - [x] SMS dự phòng qua eSMS.vn khi Zalo lỗi / chưa cấu hình — `feat/notify-sms` (cần tài khoản eSMS + Brandname CSKH)
- [ ] **Giá & gói** (theo BOOTSTRAPPED_POS_PLAN.md) — còn video hướng dẫn:
  - [x] Seed 4 gói (2 ngành) + chu kỳ 6 tháng — làm cùng bước B
  - [x] Desktop bật/tắt tính năng theo `plans.features` (vd serial/IMEI chỉ gói Bán lẻ Nâng cao) — cùng D1 (đã có: serialTracking; các cờ khác gắn khi làm tính năng tương ứng)
  - [x] Màn "Gói cước" trong desktop: hạn dùng + nút Gia hạn hiện VietQR — cùng E
  - [x] Trang giá trên web landing (2 tab ngành, combo phần cứng) — `feat/web-landing-pricing`
  - [ ] Video / tài liệu hướng dẫn cài đặt 3 phút — khi đóng gói bản cài
- [ ] **K** Đóng gói & phát hành (xem NEXT_STEPS.md mục 3):
  - [x] K1 Bản cài Windows (electron-builder NSIS, dữ liệu `%APPDATA%\PosLinhKien`, hướng dẫn `docs/INSTALL_WINDOWS.md`) — `feat/desktop-installer`
  - [x] K2 Tự cập nhật app (electron-updater, nguồn generic `<máy chủ>/updates`, chỉ cài khi không có đơn dở) — `feat/desktop-auto-update`
  - [x] K3 Triển khai backend + web + sao lưu Postgres (Docker Compose + Caddy, `docs/DEPLOY.md`) — `feat/deploy`
  - [x] K4 Log lỗi & sao lưu SQLite tự động trên desktop (giữ 7 bản, xuất log gửi hỗ trợ) — `feat/desktop-ops`
- [ ] **I** Ngành F&B / Spa: sơ đồ bàn, order tại bàn, phiếu bếp, KDS, định lượng, hoa hồng thợ — sau khi bản Bán lẻ có khách trả tiền ổn định
- [ ] **J** Lô / hạn dùng, Zalo OA
  - [x] Lô / hạn dùng (`batchExpiry`): nhập kho theo lô + hạn, bán FEFO, chặn bán hàng hết hạn, cảnh báo 30 ngày — `feat/desktop-batch-expiry`
  - [ ] Zalo OA: shop gửi tin cho khách của shop (cần thiết kế riêng)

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
2. ~~Hết hạn có chặn bán hàng không?~~ → ✅ **Đã chốt lần cuối:** khoá theo bậc — ân hạn 3 ngày, khoá mềm 4 ngày, khoá cứng từ H+8; mốc tự lùi khi rơi vào kỳ nghỉ Tết/lễ; có mã mở khoá khẩn cấp 72 giờ; gia hạn thì đồng bộ bù (mục 5.2, 11).
3. **Giá & giới hạn từng gói** Starter / Pro / Enterprise (số máy POS, nhân viên, tính năng nào).
4. ~~Số ngày trial, ân hạn, offline tối đa~~ → ✅ trial 14 ngày; ân hạn/khoá theo mục 5.2; offline không giới hạn (desktop tự tính mốc theo token).
5. ~~Bán đứt hay cho thuê thiết bị?~~ → ✅ **Đã chốt (giữ nguyên sau mục 11):** chỉ bán đứt; cân nhắc cho thuê khi có 20–30 shop ổn định.
6. ~~Nhà cung cấp webhook ngân hàng~~ → ✅ dùng **SePay** trước (`POST /webhooks/sepay`); lớp chuyển đổi `BankEvent` tách riêng để thêm Casso sau.
7. Hosting backend: VPS (ở đâu), tên miền?
8. Có cần **xuất hoá đơn GTGT điện tử** cho khách không?

---

## ⏳ 11. CHÍNH SÁCH HẾT HẠN GÓI CƯỚC (POS EXPIRATION POLICY)

> Bổ sung 2026-10-03. **Triết lý vận hành:** "Không xoá dữ liệu — Không ép khoá tuyệt đối — Phân tầng quyền hạn & Chuyển giao rủi ro".
> Mục tiêu: giữ hình ảnh chuyên nghiệp, cho khách dễ gia hạn lại, bảo vệ dòng tiền/tài sản của hệ thống.
>
> ✅ **Đã chốt (2026-10-03)** theo phương án điều chỉnh ở 11.4: mốc ngày dài hơn bản gốc, chỉ bán đứt thiết bị, đóng băng cloud ở H+180. Bảng trạng thái chuẩn ở **mục 5.2**.

### 11.1 Ma trận phân tầng quyền hạn

Khi hết hạn, hệ thống **không xoá** tài khoản/dữ liệu mà chuyển sang chế độ **Freemium / Read-Only**:

| Tính năng / Hành động | Còn hạn (`active`) | Hết hạn (`suspended` trở đi) | Mục đích & logic |
|---|---|---|---|
| Tạo đơn hàng mới & bán hàng | 🟢 Cho phép | 🔴 Khoá | Giá trị cốt lõi — bắt buộc trả cước để bán hàng |
| In hoá đơn bán hàng K80 | 🟢 Cho phép | 🔴 Khoá | Chặn lách luật dùng phần mềm chỉ để in phiếu |
| Xem báo cáo / hoá đơn cũ | 🟢 Cho phép | 🟢 Cho phép | Dữ liệu là tài sản của khách, luôn tra cứu được |
| Xuất file data (Excel / Zip) | 🟢 Cho phép | 🟢 Cho phép (miễn phí) | Khách xuất toàn bộ sản phẩm/khách hàng bất kỳ lúc nào |
| Thêm mới sản phẩm / kho | 🟢 Cho phép | 🟡 Giới hạn (tối đa 20 sp) | Chỉ chặn **thêm mới** khi đã ≥ 20 sp; không ẩn/xoá sản phẩm cũ |
| Sổ thu / chi cơ bản | 🟢 Cho phép | 🟢 Cho phép | Giữ app làm sổ thu chi nhẹ cho cửa hàng nhỏ |

### 11.2 Quy trình theo thời gian

```text
 [H − 7 ngày]        [Ngày H: hết hạn]      [H + 4 ngày]          [H + 8 ngày]             [H + 180 ngày]           [H + 365 ngày]
──────┼────────────────────┼─────────────────────┼─────────────────────┼────────────────────────┼────────────────────────┼──────────►
 Nhắc cước nhẹ        Ân hạn 3 ngày          Bật Soft-Lock         Bật Hard-Lock            Chuyển Cold Storage      Xoá dữ liệu cloud
 (Banner/Zalo ZNS)    (vẫn bán bình thường)  (pop-up ép chọn)      (khoá bán, Read-Only)    (nén lại)                (báo trước 30 & 7 ngày)
```

| Giai đoạn | Thời điểm | `status` | Hành động |
|---|---|---|---|
| 1. Cảnh báo sớm | H−7 → H | `active` | Thanh thông báo nhẹ góc màn hình POS: *"Cước POS sẽ hết hạn trong 7 ngày tới. Quét VietQR để gia hạn nhận ưu đãi."* |
| 2. Ân hạn | H → H+3 | `overdue_grace` | Vẫn bán hàng và in bill bình thường — xử lý thanh toán muộn, ngân hàng lỗi. Tết/lễ dài: mốc tự lùi theo `holiday_windows` |
| 3. Khoá mềm | H+4 → H+7 | `soft_locked` | Mỗi lần mở app hiện pop-up + QR. Bấm **"Dùng tạm hôm nay"** (tối đa **1 lần/ngày**) thì bán được tới hết ngày |
| 4. Khoá cứng | Từ H+8 | `suspended` | Khoá tạo đơn mới & in bill. Chuyển **Read-Only**: xem lịch sử, xuất Excel, sổ thu chi vẫn dùng được. Đơn chờ tạo trước đó vẫn xử lý được |
| 5. Đóng băng | Từ H+180 | `archived` | **Chỉ bản sao trên cloud** được nén. Dữ liệu trên máy shop **không bao giờ tự xoá**. Khách đóng phí → khôi phục trong vài phút |
| 6. Xoá cloud | H+365 | `archived` | Bảo lưu 12 tháng kể từ ngày hết hạn (đã chốt 2026-10-05). Báo shop qua Zalo/SMS (`data_purge`) trước **30 và 7 ngày**, banner khoá trên POS ghi ngày xoá. Quá hạn chưa gia hạn → xoá bản nén. Admin nén tay shop đã hết hạn lâu → vẫn chừa ít nhất 30 ngày |

**Mã mở khoá khẩn cấp:** ở giai đoạn 3–4, Admin có thể cấp mã (gửi qua Zalo) mở khoá **72 giờ**; desktop tự kiểm chữ ký offline. Mọi lần cấp đều ghi `audit_logs`.

### 11.3 Thiết bị phần cứng khi khách ngưng dùng

```text
              ┌────────────────────────────────────────┐
              │ KHÁCH NGƯNG DÙNG / TẠM KHOÁ PHẦN MỀM   │
              └───────────────────┬────────────────────┘
                                  ▼
              ┌────────────────────────────────────────┐
              │ THIẾT BỊ BÁN ĐỨT (`sold`) — mô hình duy nhất │
              ├────────────────────────────────────────┤
              │ • Thuộc sở hữu của khách, không thu hồi.│
              │ • Báo khách có thể tận dụng cho việc khác.│
              │ • Bảo hành vẫn theo `warranty_until`.   │
              └────────────────────────────────────────┘
```

> Nhánh **cho thuê + cọc** (`rented`) trong bản gốc **tạm hoãn**: cần vốn mua máy, thu hồi máy, xử lý cọc và tranh chấp hư hỏng. Cân nhắc lại khi có 20–30 shop ổn định — lúc đó thêm `ownership = rented` và bảng `deposits` (cọc 70–100% giá trị máy).

**Bảo vệ dòng tiền & tránh hao mòn thiết bị:**

1. **Bảo hành chuyển thẳng nhà phân phối** (pass-through): máy lỗi kỹ thuật gửi về trung tâm bảo hành hãng (Xprinter, Sunmi…) — không tốn linh kiện.
2. **Thu phí sửa chữa / hao mòn do người dùng** (cháy đầu in, chập nguồn, rơi vỡ) theo bảng giá kỹ thuật niêm yết.
3. **Mô hình đối tác (affiliate / drop-shipping)** cho mặt hàng không có sẵn: bên thứ ba giao, thu tiền, bảo hành — nhận 10–20% hoa hồng.

### 11.4 Các điểm đã chốt (2026-10-03)

| # | Vấn đề | Quyết định |
|---|---|---|
| 1 | Có khoá bán hàng khi hết hạn không | **Có, theo bậc** — ân hạn H→H+3, khoá mềm H+4→H+7, khoá cứng từ H+8 (thay quyết định cũ "không chặn" và mốc H+15 trước đó). Lý do: gia hạn tính từ ngày hết hạn cũ nên ân hạn không làm mất tiền của khách trả muộn; thanh toán đã tự động nên phần lớn quá hạn là do quên |
| 1b | Tết / nghỉ lễ dài | Không kéo dài ân hạn chung — Admin cấu hình `holiday_windows`, mốc rơi vào kỳ nghỉ tự lùi sang sau kỳ nghỉ |
| 2 | Bán đứt hay cho thuê thiết bị | **Chỉ bán đứt**; cho thuê tạm hoãn (11.3) |
| 3 | Mốc đóng băng 30 ngày hay H+180 | **H+180**, lưu cloud 24 tháng; chỉ áp dụng bản sao cloud |
| 4 | "Dùng tạm hôm nay" giới hạn thế nào | **1 lần/ngày**, hiệu lực tới hết ngày đó |
| 5 | Khoá khi máy offline | License token mang mốc ngày + chống lùi giờ máy → desktop tự khoá đúng hạn không cần mạng |
| 6 | Giới hạn 20 sản phẩm với shop đã có nhiều sản phẩm | Không ẩn/xoá sản phẩm cũ, chỉ chặn **thêm mới** khi ≥ 20 |
| 7 | Đơn chờ chuyển khoản lúc bị khoá | Vẫn được xác nhận / huỷ |
| 8 | Webhook cộng +12 tháng cố định | Cộng **1 kỳ theo `billing_cycle`**, tính từ ngày hết hạn cũ |
| 9 | Khoá giữa chừng khi đang bán | **Không bao giờ** — chỉ kiểm tra lúc mở app và bắt đầu đơn mới |
| 10 | Shop mất mạng / ngân hàng lỗi đúng lúc bị khoá | **Mã mở khoá khẩn cấp 72 giờ**, Admin cấp qua Zalo, ghi `audit_logs` |

### 11.5 Tự động mở khoá qua VietQR webhook

```text
[Khách quét VietQR gia hạn] ──► [Bank webhook gọi server] ──► [Parse nội dung INV… & số tiền]
                                                                         │
 ┌───────────────────────────────────────────────────────────────────────┘
 ▼
 ├─► 1. Cập nhật subscriptions.current_period_end (+1 kỳ theo billing_cycle)
 ├─► 2. Đổi tenants.status = "active"
 ├─► 3. Gửi lệnh realtime (WebSocket) xuống app POS desktop → cấp license token mới → MỞ KHOÁ NGAY
 └─► 4. Gửi Zalo ZNS / SMS cảm ơn + hoá đơn gia hạn
```

- Desktop đang offline: mở khoá ở lần online kế tiếp (làm mới token), hoặc chủ shop nhập **mã gia hạn** in trên hoá đơn để mở khoá không cần mạng. ❓
- Số tiền chuyển **thiếu** → không mở khoá, hoá đơn ghi nhận một phần (mục 5.4).
