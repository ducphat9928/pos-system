# Luồng tiếp theo — điểm xuất phát cho phiên làm việc mới

> Cập nhật: 2026-10-03 · HEAD lúc viết: `dedc929` (master, sạch, **không có remote — không push**).
> Đọc kèm: [HANDOVER.md](../HANDOVER.md) (nhật ký), [ADMIN_PLAN.md](ADMIN_PLAN.md) mục 8.1 (checklist), [GIT_WORKFLOW.md](GIT_WORKFLOW.md).

---

## 0. Bắt đầu phiên mới

```bash
git status                      # phải sạch, đang ở master
pnpm install
pnpm build:types                # @pos/shared-types
pnpm test:backend               # kỳ vọng 131/131 pass (cần Postgres + apps/backend/.env)
pnpm test:desktop               # kỳ vọng 33/33 — chạy bằng Node của Electron (node:sqlite)
pnpm dev:backend                # :PORT trong .env
pnpm dev:web                    # Next.js 16 — Admin /admin, cổng chủ shop /portal, trang chủ /
pnpm dist:desktop               # bản cài Windows → apps/desktop/release/<version>/
pnpm dev:desktop                # Electron — nhớ bỏ biến ELECTRON_RUN_AS_NODE nếu chạy từ terminal VS Code
```

Quy tắc bắt buộc:
- Mỗi việc một nhánh `feat/…` · `fix/…` · `docs/…` → commit Conventional Commits **tiếng Việt** (`git commit -F msg.txt`) → `git merge --no-ff` vào master → xoá nhánh. **Không push, không thêm remote.**
- Trước khi commit: `git status` kiểm tra **không có `.env` / `.env.local`** bị stage.
- Không hỏi mật khẩu trong chat; biến bí mật chủ dự án tự điền.
- Migration backend chỉ thêm file mới (`012_…sql`), desktop chỉ thêm migration mới theo `PRAGMA user_version`.
- Bảng không có RLS (`activation_codes`, `tenant_users`, `tenant_bank_webhooks`, `invoices`) → luôn lọc `tenant_id` thủ công.
- Sau mỗi bước: thêm 1 mục vào HANDOVER.md §4 và tick ADMIN_PLAN.md §8.1.

---

## 1. Trạng thái hiện tại (tóm tắt)

Đã xong A1–A4, B, C, D1, D2, E, F (+ tồn đọng), G, G+, H, K1–K4, L, M, N, J (lô / hạn dùng). Backend 115/115 test, desktop 25/25.

| Khối | Có gì |
|---|---|
| Desktop | Bán hàng, kho, serial, in K80, sổ thu chi, xuất Excel, kích hoạt license, khoá theo giai đoạn hết hạn, mã mở khoá 72h, VietQR + tự xác nhận đơn + loa TTS, WebSocket, đồng bộ cloud |
| Backend | Multi-tenant RLS, gói/giá, license EdDSA, hoá đơn + SePay, job hết hạn + kỳ nghỉ, thiết bị & bảo hành, sync, lưu trữ lạnh, cổng chủ shop, Zalo ZNS (hàng đợi), `/public/plans` |
| Web | Admin (tổng quan, shop, gói, hoá đơn, đối soát, kỳ nghỉ, thiết bị + ảnh, tin nhắn, tài khoản), `/portal`, `/tech` (kỹ thuật viên), trang chủ bảng giá |

Chủ dự án còn phải tự làm (không phải code):
- [ ] Điền `BILLING_*`, `SEPAY_API_KEY` thật trong `apps/backend/.env`.
- [ ] Đăng ký eSMS.vn + Brandname CSKH, đăng ký 3 mẫu tin (nội dung không dấu theo `renderPreview`) → điền `ESMS_*`.
- [ ] Đăng ký Zalo OA + duyệt 4 mẫu ZNS → điền `ZALO_*`, `ZNS_TEMPLATE_*` (tham số mẫu ghi ở `apps/backend/src/notify/index.ts`).
- [ ] Điền `PUBLIC_BACKEND_URL`, `PUBLIC_WEB_URL`, `PUBLIC_CONTACT_PHONE`, `PUBLIC_CONTACT_ZALO` trong `apps/web/.env.local`.
- [ ] Máy bán hàng cài giọng đọc Tiếng Việt (Windows Settings → Time & Language → Speech).
- [ ] **Trước khi mở bán trên VPS — chống DDoS (phần còn lại của Đợt 1, [DEPLOY.md mục 1b](DEPLOY.md#1b-cloudflare--tường-lửa-chống-ddos))**. Phần trong repo đã xong 2026-10-22, còn:
  - [ ] Đưa tên miền lên Cloudflare (gói Free), bản ghi A `WEB_DOMAIN` + `API_DOMAIN` bật **Proxy (đám mây cam)**.
  - [ ] SSL/TLS: **Full (strict)**; thêm 1 quy tắc Rate limiting (POST trên web + `/pos/login`, `/pos/activate`); **không** bật Bot Fight Mode.
  - [ ] SAU KHI Proxy đã bật: `sudo bash /root/pos-system/deploy/firewall-cloudflare.sh install` (làm ngược thứ tự là web/API không vào được).
  - [ ] SSH chỉ đăng nhập bằng khoá; kiểm tra gọi thẳng IP VPS không còn trả lời.

---

### Dùng trên điện thoại & in ấn — hiện trạng (2026-10-03)

| Phần | Điện thoại | Ghi chú |
|---|---|---|
| App bán hàng (POS) | ❌ chỉ Windows | Electron + SQLite offline. Bản cho điện thoại / máy POS Android chưa làm — xem mục 2, bước **P** |
| Web Admin | ✅ | Từ < 900px thanh bên thành thanh điều hướng ngang, trang chi tiết 1 cột |
| Cổng chủ shop `/portal` | ✅ | Doanh thu, lọc khoảng ngày, xem đã bán theo ngày |
| Kỹ thuật viên `/tech` | ✅ | Thiết kế cho điện thoại: quét serial bằng camera, chụp ảnh |

| In ấn | Trạng thái |
|---|---|
| Hoá đơn K80 / K58 qua driver Windows | ✅ in đúng khổ cuộn giấy × chiều dài bill (không đẩy giấy trắng A4), tiếng Việt có dấu, serial + hạn bảo hành, tiền khách đưa / thừa, số liên, tự in sau thanh toán, in lại |
| Bill chờ chuyển khoản | ✅ in kèm VietQR đúng số tiền, nội dung = mã đơn (webhook tự xác nhận) |
| Kiểm mẫu in không cần máy in | ✅ `POS_E2E_PRINT_DIR=<thư mục>` → lệnh in ghi PDF đúng khổ |
| Thử trên máy in nhiệt thật (Xprinter / Epson TM) | ❌ **chưa** — chủ dự án thử: Thiết bị quầy (Alt+8) → Máy in hoá đơn → In thử, rồi in 1 đơn |
| Mở két tiền | ✅ app gửi lệnh ESC/POS mở két (chân 2 + 5) qua máy in nối két, tự mở sau khi thu tiền mặt, nút "Mở két thử" — Thiết bị quầy → Ngăn kéo đựng tiền (chưa thử với két thật) |
| In tem mã vạch sản phẩm (máy in tem 40×30 / 50×30 / 35×22) | ✅ Sản phẩm → nút tem; EAN-13 / Code 128, giá, tên shop; Thiết bị quầy → Máy in tem mã vạch |
| Phiếu bếp / bar (F&B) | ✅ gói có in bếp: in phiếu khi gửi bếp + phiếu huỷ món, 1 máy in bếp / máy — Thiết bị quầy → Máy in bếp / bar |
| Hoá đơn A4 / hoá đơn VAT điện tử | ❌ chưa làm (VAT điện tử cần nhà cung cấp — ADMIN_PLAN §9) |

Kết nối tài khoản ngân hàng của shop để tự biết khách đã chuyển khoản: **đã có** (SePay webhook) — hướng dẫn cài: [BANK_CONNECT.md](BANK_CONNECT.md).

---

## 2. Thứ tự đề xuất cho luồng tiếp theo

Lý do sắp xếp: phần mềm đã đủ tính năng để bán cho shop bán lẻ, nhưng **chưa cài được lên máy khách** (chưa có bản cài, chưa tự cập nhật, chưa có chỗ chạy backend). Vì vậy làm **K — Đóng gói & phát hành** trước, rồi tới các việc giúp vận hành (L, M), cuối cùng mới mở ngành mới (I, J).

| # | Bước | Nhánh gợi ý | Ước lượng |
|---|---|---|---|
| 1 | ~~**K1** Bản cài Windows (electron-builder NSIS)~~ ✅ | `feat/desktop-installer` | xong |
| 2 | ~~**K2** Tự cập nhật app (electron-updater)~~ ✅ | `feat/desktop-auto-update` | xong |
| 3 | ~~**K3** Triển khai backend + web + sao lưu Postgres~~ ✅ | `feat/deploy` | xong |
| 4 | ~~**K4** Log lỗi & sao lưu SQLite tự động trên desktop~~ ✅ | `feat/desktop-ops` | xong |
| 5 | ~~**L** Dashboard "Tổng quan" Admin (MRR, shop sắp hết hạn)~~ ✅ | `feat/web-admin-dashboard` | xong |
| 6 | ~~**M** Gộp dữ liệu trùng khoá khi đồng bộ~~ ✅ | `fix/sync-unique-merge` | xong |
| 7 | ~~**N** SMS dự phòng khi không gửi được Zalo~~ ✅ (eSMS.vn) | `feat/notify-sms` | xong |
| 8 | ~~**G+** Ảnh lắp đặt / bảo hành + giao diện kỹ thuật viên di động~~ ✅ | `feat/devices-photos`, `feat/web-tech-mobile` | xong |
| 9 | ~~**R** Báo cáo doanh thu trên app desktop (lọc khoảng ngày, đã bán theo ngày)~~ ✅ | `feat/desktop-reports` | xong |
| 9b | ~~**Q** In tem mã vạch sản phẩm~~ ✅ | `feat/desktop-barcode-labels` | xong |
| 9c | ✅ **U** Bộ lọc thời gian dạng ô chọn (Select): chọn "Tuỳ chọn" thì hiện thêm ô từ ngày / đến ngày — Báo cáo, Đơn hàng, Thu chi (desktop), Doanh thu (`/portal`) | `feat/range-select` | nhỏ |
| 9d | ✅ **V** Ảnh sản phẩm: thu nhỏ trên máy POS (~400px WebP, 15–30KB), lưu file theo mã băm nội dung, đồng bộ lên máy chủ chỉ khi máy chủ chưa có (không trùng, cache lâu dài) | `feat/product-images` | vừa |
| 9e | ✅ **S** Kiểu sản phẩm **Dịch vụ** (không trừ kho — nail, spa, sửa chữa, công lắp đặt) + lưới **Chọn nhanh** (ô có ảnh theo danh mục) ở màn Bán hàng | `feat/sales-quick-pick` | vừa |
| 9f | ✅ **T** **Trả hàng / đổi hàng** cho đơn đã thanh toán (trả một phần, hoàn kho / serial / lô, hoàn tiền ghi sổ thu chi, báo cáo trừ theo ngày trả). Còn lại: "Sửa đơn" chờ chuyển khoản (hiện: huỷ rồi bán lại) | `feat/order-returns` | vừa |
| 9g | ✅ **I1** Sơ đồ bàn / phòng, đơn mở tại bàn (thêm món nhiều lần), phiếu bếp, chuyển / gộp bàn, thanh toán theo bàn | `feat/desktop-tables` | lớn |
| 9g2 | ✅ **I1+** **QR gọi món tại bàn**: mỗi bàn một mã QR → khách mở trang web xem thực đơn, gọi món → máy POS báo ngay, nhân viên bấm Nhận → món vào đơn của bàn (+ in phiếu bếp) | `feat/qr-order` | lớn |
| 9g3 | **I2 / I3** Định lượng nguyên liệu, KDS, hoa hồng thợ / KTV | nhiều nhánh | lớn |
| 9h | **P** POS trên điện thoại / máy POS Android + đăng nhập Zalo — đã chốt, kế hoạch chi tiết [MOBILE_ZALO_PLAN.md](MOBILE_ZALO_PLAN.md) (M1 ✅, M2 ✅, M3 ✅, Z1 ✅, Z2 ✅, M3b ✅, M4 ✅ (APK: `pnpm --filter @pos/mobile apk`) — xong kế hoạch; app ở `apps/mobile`, chạy thử `pnpm --filter @pos/mobile dev` → http://localhost:5180/app/) | nhiều nhánh | lớn |
| 10 | **J** ~~Lô / hạn dùng~~ ✅, Zalo OA | `feat/desktop-batch-expiry`, … | Zalo OA còn lại |
| 11 | **HĐ** Sổ sách kế toán hộ kinh doanh + số liệu kê khai thuế (HĐ1), hoá đơn điện tử qua nhà cung cấp được cấp phép (HĐ2) — **chưa làm**, chờ chủ dự án quyết (mục 3 → HĐ, mục 4 câu 6–9) | `feat/desktop-hkd-ledger`, `feat/einvoice-misa` | lớn |

Video hướng dẫn cài 3 phút: quay sau khi K1 xong (chủ dự án làm, có thể nhờ viết kịch bản).

---

### Ghi chú của chủ dự án (2026-10-03) → bước tương ứng

- "Dùng điện thoại được không?" → web dùng được (Admin, `/portal`, `/tech`); app bán hàng chỉ Windows → **P**.
- "In và format in đã hoàn thiện chưa?" → bảng "In ấn" ở trên; còn thiếu thử máy in nhiệt thật (chủ dự án), phiếu bếp (I1), hoá đơn A4 / VAT.
- "Kết nối tài khoản ngân hàng khách để biết đã nhận chuyển khoản?" → đã có (SePay), hướng dẫn [BANK_CONNECT.md](BANK_CONNECT.md).
- "Lọc doanh thu tuỳ ý + xem đã bán theo ngày" → đã có ở `/portal` và màn Báo cáo desktop (**R**).
- "Order sao không sửa được số lượng?" → giỏ hàng sửa được (dòng serial cố định 1); đơn đã tạo chưa sửa / trả được → **T**.
- "Làm nail không có mục chọn kiểu order cho dễ" → **S** (dịch vụ không trừ kho + lưới chọn nhanh), sau đó **I** (sơ đồ ghế / bàn, nhân viên làm, hoa hồng).
- "Filter đổi thành select, chọn tuỳ chọn thì hiện input" → **U**.
- "Sản phẩm có nên thêm hình ảnh? cách lưu không nặng server" → **V**.

## 3. Chi tiết từng bước

### K1 — Bản cài Windows ✅ (xong — xem [INSTALL_WINDOWS.md](INSTALL_WINDOWS.md))
- Thêm `electron-builder` vào `apps/desktop`, cấu hình NSIS (`oneClick: false`, chọn thư mục, tạo shortcut Desktop + Start Menu), `appId`, `productName` "POS Linh kiện", icon.
- Script `pnpm --filter @pos/desktop dist` → `electron-vite build && electron-builder --win`.
- Lưu ý `node:sqlite` nằm sẵn trong Electron (không có native module cần rebuild) — kiểm lại khi đóng gói.
- DB vẫn ở `%APPDATA%/<app>/pos.sqlite` → gỡ app **không xoá** dữ liệu (`deleteAppDataOnUninstall: false`).
- Public key license đã nhúng ở `src/main/license/public-key.ts` — đảm bảo là key thật (sinh bằng `license:keygen`).
- ❓ Ký số code-signing (chống SmartScreen): cần chứng thư — chủ dự án quyết; tạm thời bỏ qua, ghi hướng dẫn "More info → Run anyway".
- Kiểm: cài trên máy sạch / Windows Sandbox → kích hoạt → bán 1 đơn → in bill.

### K2 — Tự cập nhật (electron-updater) ✅ (xong — xem [INSTALL_WINDOWS.md](INSTALL_WINDOWS.md) mục 3)
- Nguồn cập nhật: **generic provider** trỏ về backend hoặc thư mục tĩnh (`/updates/latest.yml` + file `.exe`), không dùng GitHub vì repo không có remote.
- Kiểm cập nhật lúc mở app + mỗi 6 giờ; tải nền; **chỉ cài khi không có đơn đang bán** (dùng chung cờ `beginSale` của license — không khoá / khởi động lại giữa đơn).
- UI: banner "Có bản mới x.y.z — Cài khi đóng app / Cài ngay".
- Backend (tuỳ chọn): Admin xem phiên bản app của từng máy (`pos_installations.app_version`, migration 012, gửi kèm khi gọi `/pos/*`).

### K3 — Triển khai ✅ (xong — xem [DEPLOY.md](DEPLOY.md); còn chờ chủ dự án chọn VPS + tên miền)
- Chọn hạ tầng (❓ chủ dự án): VPS (Docker Compose: postgres + backend + web + Caddy HTTPS) là rẻ nhất.
- `Dockerfile` cho backend và web, `docker-compose.yml`, `Caddyfile` (tên miền → web, `/api` hoặc subdomain → backend, WebSocket `/pos/stream` qua proxy).
- Chạy `db:migrate` khi khởi động container; `db:seed` chỉ lần đầu.
- Sao lưu Postgres hằng ngày (`pg_dump` nén, giữ 30 bản, chép ra ngoài máy chủ) — rủi ro ghi ở ADMIN_PLAN §9.
- Webhook SePay trỏ về `https://<tên miền>/webhooks/sepay` và `/webhooks/sepay/shop`.

### K4 — Vận hành desktop ✅ (xong)
- Tự sao lưu `pos.sqlite` hằng ngày (giữ 7 bản) bằng `VACUUM INTO`, kèm nút "Mở thư mục sao lưu".
- Ghi log lỗi main process ra file xoay vòng (`%APPDATA%/<app>/logs`), nút "Xuất log gửi hỗ trợ" trong Cài đặt.

### L — Dashboard Tổng quan Admin ✅ (xong — `/admin/overview`)
- Hiện `apps/web/src/app/admin/page.tsx` đang redirect về `/admin/tenants` → thay bằng trang thật.
- Backend `GET /admin/overview`: MRR (quy đổi tháng từ chu kỳ gói của các subscription đang active), số shop theo trạng thái hết hạn, doanh thu đã thu tháng này / tháng trước, hoá đơn chờ thu, shop hết hạn trong 7 ngày tới, tin ZNS lỗi, thiết bị quá hạn sửa.
- Web: các thẻ số liệu + bảng "Sắp hết hạn" (link sang trang shop).
- Thêm test backend cho phép tính MRR.

### M — Gộp dữ liệu trùng khoá khi đồng bộ ✅ (xong — `src/main/sync-apply.ts`)
- Hiện tại: `apps/desktop/src/main/sync.ts` (khối `catch` trong vòng áp bản ghi kéo về) **bỏ qua** bản ghi vi phạm UNIQUE (vd cùng SKU / barcode tạo ở hai máy) và chỉ đếm `status.conflicts`.
- Hướng làm: khi trùng khoá duy nhất ở `products` (sku/barcode), `categories` (tên), `customers` (SĐT):
  1. Coi bản ghi có `created_at` sớm hơn là bản gốc;
  2. Ghi bảng ánh xạ `sync_aliases (entity, from_id, to_id)` (migration desktop mới) và trỏ các bảng con (`stock_movements`, `order_items`, `serials`…) sang id gốc;
  3. Đánh dấu bản thua `deleted_at` + `dirty = 1` để máy kia cũng nhận;
  4. Tồn kho tính lại từ `stock_movements` như hiện tại.
- Thẻ "Đồng bộ cloud" hiển thị danh sách đã gộp thay cho số "bỏ qua".
- E2E: 2 máy cùng tạo SKU `RAM-8G` khi offline → bật mạng → còn 1 sản phẩm, tồn = tổng nhập hai máy.

### N — SMS dự phòng ✅ (xong — eSMS.vn, `apps/backend/src/notify/sms.ts`)
- ❓ Chọn nhà cung cấp (eSMS, SpeedSMS, Stringee…) + brandname.
- Trong `apps/backend/src/notify/index.ts`: khi ZNS lỗi hẳn (`failed`) hoặc shop không dùng Zalo → gửi SMS bằng `preview` (đã sẵn nội dung). Thêm kênh `channel` vào bảng `notifications` (migration 012/013).

### G+ — Ảnh & giao diện kỹ thuật viên ✅ (xong)
- Lưu ảnh: thư mục trên máy chủ hoặc S3-compatible (❓); `device_events.photos` lưu danh sách URL.
- Trang `/tech` trên web, bố cục điện thoại: quét serial bằng camera, nhận/trả bảo hành, chụp ảnh lắp đặt. Tài khoản kỹ thuật viên là admin role mới (`technician`) chỉ thấy thiết bị.

### I — F&B / Spa (khi bản Bán lẻ đã có khách trả tiền ổn định)
- Cờ gói: `tableMap`, `kitchenPrint`, `kds`, `recipes`, `commissions` (đã có nhãn ở `apps/web/src/app/Landing.tsx`).
- Desktop: sơ đồ bàn/phòng, order tại bàn (đơn mở nhiều lần thêm món), in phiếu bếp/bar qua máy in LAN, KDS, định lượng nguyên liệu trừ kho, hoa hồng thợ/KTV.
- Nên tách thành I1 (bàn + order + phiếu bếp) → I1+ (QR gọi món) → I2 (định lượng) → I3 (KDS, hoa hồng).

#### I1 — Bàn + order tại bàn + phiếu bếp (`feat/desktop-tables`) ✅
- Bảng `dining_tables` (tên, khu vực, thứ tự) đồng bộ như dữ liệu khác; `orders.table_id` + đơn `draft` = bàn đang phục vụ.
- Thêm món nhiều lần (mỗi lần gọi là dòng mới, có ghi chú "ít đá…"); **Gửi bếp** in phiếu các món chưa gửi; xoá món đã gửi → in phiếu HUỶ.
- Chưa trừ kho lúc gọi món — trừ khi thanh toán (FEFO / dịch vụ như bán tại quầy). Không nhận hàng serial tại bàn.
- Chuyển bàn / gộp bàn; thanh toán tiền mặt hoặc VietQR (huỷ QR → bàn quay lại đang phục vụ); hoá đơn in tên bàn.
- Gói: `tableMap` (sơ đồ bàn), `kitchenPrint` (phiếu bếp — máy in bếp cài trong Windows, máy in LAN cũng được).

#### I1+ — QR gọi món tại bàn (`feat/qr-order`) ✅
- Lưu ý vận hành: backend cần `PUBLIC_WEB_URL` (docker-compose tự lấy từ `WEB_DOMAIN`); món phải đã đồng bộ lên cloud mới hiện trên thực đơn QR. Dùng thử 14 ngày là gói Bán lẻ Pro (không có bàn / QR) — shop F&B cần Admin đổi sang gói F&B.
- Cờ gói mới `qrOrder`. Máy POS đăng ký mã QR của bàn với máy chủ (cần mạng) → mã ngẫu nhiên khó đoán, in ra dán bàn.
- Trang web công khai `/order/<mã>` (điện thoại): thực đơn lấy từ dữ liệu đồng bộ (sản phẩm đang bán, theo danh mục, có ảnh), giỏ món + ghi chú → gửi.
- Máy chủ tính giá theo dữ liệu của shop (không tin giá từ trình duyệt), giới hạn số yêu cầu chờ mỗi bàn, báo máy POS qua WebSocket.
- Máy POS: thông báo + đọc loa "Bàn 5 gọi món", nhân viên **Nhận** (món vào đơn của bàn, tự gửi bếp nếu bật) hoặc **Từ chối**; khách thấy trạng thái trên điện thoại.
- Nhiều máy cùng shop: máy chủ chỉ cho một máy nhận mỗi yêu cầu.

#### I1++ — Danh mục + tuỳ chọn món (size, topping, mức đường…) (`feat/product-options`) ✅ máy POS
- Sản phẩm → **Danh mục & tuỳ chọn**: đổi tên / sắp xếp / xoá danh mục (món thành chưa phân loại); thứ tự = thứ tự tab Chọn nhanh.
- Nhóm tuỳ chọn (desktop migration 13 `option_groups`, backend 037 đồng bộ): chọn một / chọn nhiều (tối đa N), bắt buộc, lựa chọn mặc định, giá cộng thêm; gắn theo danh mục và / hoặc từng món. Có mẫu nhanh Size / Topping / Mức đường / Mức đá.
- Bán tại quầy + gọi món tại bàn: món có nhóm → hộp chọn tuỳ chọn; đơn giá = giá món + tuỳ chọn; `order_items.options` (JSON) chụp lại tuỳ chọn → hoá đơn cũ không đổi. Hoá đơn, phiếu bếp, phiếu huỷ, tem ly, màn hình khách, chi tiết đơn, xuất Excel đều có tuỳ chọn.
- **Còn lại** (chưa làm):
  - QR gọi món (`apps/web/.../OrderApp.tsx` + `apps/backend/src/modules/qr-order.ts`): khách chọn tuỳ chọn; máy chủ tính giá từ `option_groups` đã đồng bộ; `qr-orders.ts` truyền `options` vào `addTableItems`.
  - App mobile: thêm nhóm `options` vào `apps/mobile/src/rpc.ts` + worker, hộp chọn ở màn bán hàng mobile.
  - Topping trừ kho / định lượng (gắn tuỳ chọn với sản phẩm nguyên liệu — làm cùng I2 định lượng).
  - Báo cáo "topping bán chạy" (đọc JSON `order_items.options`); đổi tuỳ chọn của món đã gọi tại bàn (hiện phải bỏ món rồi gọi lại).

### J — Lô / hạn dùng ✅ (xong), Zalo OA (chưa làm)
- `batchExpiry`: bảng lô trên desktop, nhập kho theo lô + hạn, xuất FEFO, cảnh báo sắp hết hạn.
- `zaloOa`: shop gửi tin cho **khách của shop** (khác ZNS tới chủ shop) — cần thiết kế riêng.

### HĐ — Hoá đơn điện tử & kế toán hộ kinh doanh (chưa làm — ghi 2026-10-17)

Bối cảnh (nguồn thứ cấp, **chưa đối chiếu văn bản gốc**): từ 01/01/2026 bỏ thuế khoán, hộ kinh doanh tự khai theo doanh thu thực tế; chế độ kế toán hộ theo **Thông tư 152/2025/TT-BTC** (thay TT 88/2021), sổ S2b–S2e-HKD. Hộ vượt ngưỡng doanh thu phải dùng **hoá đơn điện tử khởi tạo từ máy tính tiền** kết nối cơ quan thuế. Các nguồn ghi ngưỡng **không thống nhất** (200 triệu / 500 triệu / 1 tỷ) → ngưỡng và tỷ lệ thuế phải **chỉnh được ở Admin**, không ghi cứng; nhờ kế toán đối chiếu trước khi mở cho khách.

**HĐ1 — Sổ sách + số liệu kê khai** (tự làm được, không phụ thuộc bên ngoài):
- Hồ sơ thuế của shop: mã số thuế, ngành nghề chính, kỳ kê khai (tháng / quý), nhóm doanh thu.
- Ngành nghề / tỷ lệ thuế trên từng sản phẩm hoặc danh mục (ăn uống tại quán ≠ bán lẻ hàng hoá — vd quán cafe bán thêm hạt đóng gói).
- Màn "Thuế & sổ sách" trên desktop (+ `/portal`): tự lập sổ theo TT 152 từ dữ liệu có sẵn (đơn bán, trả hàng, sổ thu chi, nhập / xuất kho), bảng doanh thu + thuế ước tính theo kỳ, xuất Excel / PDF để nộp hoặc gửi kế toán. Lưu chứng từ ≥ 5 năm (dữ liệu cloud).
- Nhắc khi doanh thu luỹ kế năm sắp vượt ngưỡng phải dùng hoá đơn điện tử.
- **Không** nộp tờ khai thẳng lên cơ quan thuế (không có cổng kết nối công khai) — chủ shop nộp qua eTax với số liệu đã chuẩn bị. Sau có thể xuất XML theo định dạng HTKK.

**HĐ2 — Hoá đơn điện tử** (phải qua nhà cung cấp HĐĐT được cấp phép, POS không tự phát hành):
- Shop đăng ký dịch vụ với nhà cung cấp, nhập thông tin kết nối vào Mở Hàng; đơn đã thanh toán → gửi dữ liệu hoá đơn → nhận mã cơ quan thuế / số hoá đơn → in mã tra cứu + QR trên bill.
- Mất mạng: xếp hàng chờ, có mạng gửi bù (cùng kiểu đồng bộ hiện có); kiểm quy định thời hạn gửi dữ liệu hoá đơn máy tính tiền.
- Trả hàng / huỷ đơn → hoá đơn điều chỉnh / thay thế theo API nhà cung cấp.
- Đề xuất làm trước: **MISA meInvoice** (có tài liệu API công khai doc.meinvoice.vn, hỗ trợ HĐ máy tính tiền). Viettel S-Invoice, VNPT, EasyInvoice: chưa xác nhận API. Cần tài khoản thử nghiệm (sandbox) của nhà cung cấp.
- Có thể thương lượng hoa hồng giới thiệu với nhà cung cấp.

Truyền thông: nói "kê khai đúng, đỡ mất công" — **không** dùng "tối ưu thuế" (dễ hiểu là lách thuế).

Nguồn tham khảo: [Tuổi Trẻ](https://tuoitre.vn/plo/bo-thue-khoan-tu-nam-2026-ho-kinh-doanh-can-lam-gi-109885846.htm) · [TVPL — TT 152/2025](https://thuvienphapluat.vn/phap-luat-doanh-nghiep/bai-viet/thong-tu-huong-dan-che-do-ke-toan-cho-ho-kinh-doanh-tu-01-01-2026-17924.html) · [minvoice — TT 152](https://minvoice.vn/thong-tu-152-2025-tt-btc-huong-dan-ke-toan-cho-ho-kinh-doanh-tu-nam-2026/) · [MISA meInvoice API](https://doc.meinvoice.vn/about)

---

## 4. Câu hỏi cần chủ dự án quyết trước khi làm

1. K1: có mua chứng thư code-signing không? Tên hiển thị của app ("POS Linh kiện" hay tên thương hiệu khác)?
2. K3: chạy trên VPS nào, tên miền gì? (đã làm sẵn Docker Compose — chỉ cần VPS + DNS, xem DEPLOY.md)
3. ~~N: nhà cung cấp SMS nào?~~ → eSMS.vn (đã chốt 2026-10-03)
4. ~~G+: lưu ảnh ở đâu?~~ → ổ đĩa VPS (đã chốt 2026-10-03)
5. Bước tiếp theo bắt đầu từ đâu — K, L, M, N, G+, J (lô / hạn dùng) đã xong. Còn: I (F&B — đợi chủ dự án quyết thời điểm), Zalo OA tới khách của shop (cần thiết kế).
6. HĐ1: bắt đầu làm sổ sách + số liệu kê khai khi nào?
7. HĐ2: chọn nhà cung cấp hoá đơn điện tử nào (đề xuất MISA meInvoice) — chủ dự án xin tài khoản thử nghiệm / bàn hợp tác.
8. HĐ: thu phí thế nào — dịch vụ thêm (như kết nối ngân hàng) hay gộp vào gói cao?
9. HĐ: nhờ kế toán đối chiếu văn bản gốc (ngưỡng doanh thu, tỷ lệ thuế theo ngành, mẫu sổ TT 152) trước khi mở cho khách.
