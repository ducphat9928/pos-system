# 🚀 POS Monorepo Project Handover & Context Document

## 1. TỔNG QUAN DỰ ÁN & MỤC TIÊU (Project Intent)
- **Chủ dự án:** Lập trình viên chuẩn bị chuyển đổi mô hình kinh doanh về quê mở Cửa hàng Linh kiện PC & Dịch vụ kỹ thuật IT / IoT.
- **Mục tiêu:** Tự phát triển hệ thống POS thương mại chuyên sâu cho ngành PC với tiêu chí **Local-First (Offline-First)**, tự động cập nhật UI ngầm (**Auto-Update**), tích hợp **VietQR**, **In bill nhiệt K80** và **Loa đọc tiền chuyển khoản (TTS)**.
- **Kiến trúc Monorepo (pnpm Workspaces):** Tách bạch 3 dự án độc lập nhưng chia sẻ chung TypeScript Types để tối ưu vận hành và bảo trì.

---

## 2. CẤU TRÚC MONOREPO & CHẾ ĐỘ HOẠT ĐỘNG
```text
pos-system/
├── pnpm-workspace.yaml
├── package.json               # Quản lý scripts dev/build tập trung
├── packages/
│   └── shared-types/          # Package TypeScript Models dùng chung (@pos/shared-types)
└── apps/
    ├── desktop/               # [App 1] Electron + React + SQLite (POS Bán hàng Offline)
    ├── backend/               # [App 2] Node.js Express (Sync API + Webhook Ngân hàng)
    └── web/                   # [App 3] Next.js (Landing Page PR + Web Admin Dashboard)
```

> **Kế hoạch Admin (SaaS nhiều cửa hàng, gói cước, thiết bị, thu tiền):** [docs/ADMIN_PLAN.md](docs/ADMIN_PLAN.md) — bản ý tưởng, còn câu hỏi chờ quyết định ở mục 10.

> **Mô hình giá (4 gói, 2 ngành, combo phần cứng):** [docs/BOOTSTRAPPED_POS_PLAN.md](docs/BOOTSTRAPPED_POS_PLAN.md) — điểm cần đối chiếu ở mục 6.

> **Quy trình Git:** làm việc trên nhánh `feat/…`, `fix/…` rồi merge vào `master`; commit theo Conventional Commits. Chi tiết: [docs/GIT_WORKFLOW.md](docs/GIT_WORKFLOW.md).

---

## 3. LỘ TRÌNH (Roadmap)

### Giai đoạn 0 — Khung monorepo
- `package.json` gốc (scripts `dev:*`, `build`, `typecheck`), `tsconfig.base.json`, `.gitignore`, `.npmrc`, `git init`.

### Giai đoạn 1 — `@pos/shared-types`
- Models: `Product` (SKU, serial/IMEI, bảo hành tháng, giá nhập/bán), `Category`, `Customer`, `Order`/`OrderItem`, `Payment` (cash / VietQR), `WarrantyTicket`, `ServiceTicket` (sửa chữa), `StockMovement`.
- Sync: mọi bản ghi có `id` (UUID tạo ở client), `updatedAt`, `deletedAt`, `version`; type `SyncPushRequest`, `SyncPullResponse`.
- Event webhook: `BankTransferEvent`.

### Giai đoạn 2 — Desktop (Electron + React + SQLite) — ưu tiên cao nhất
1. Scaffold electron-vite + React + TS; SQLite dùng `node:sqlite` có sẵn trong Electron (không cần build native), IPC typed qua preload.
2. Migrations SQLite; CRUD sản phẩm/kho, quét mã vạch.
3. Màn hình bán hàng: giỏ hàng, chiết khấu, thanh toán tiền mặt.
4. VietQR: sinh QR động theo chuẩn EMVCo/NAPAS (mã ngân hàng + STK + số tiền + nội dung = mã đơn).
5. In bill K80 qua ESC/POS (USB/LAN), có in QR trên bill.
6. Phiếu bảo hành theo serial, phiếu nhận máy sửa chữa.
7. Auto-update: `electron-updater`.

### Giai đoạn 3 — Backend (Express + Postgres)
1. Auth thiết bị/nhân viên (JWT).
2. Sync API: `POST /sync/push`, `GET /sync/pull?since=` — last-write-wins theo `updatedAt`/`version`.
3. Webhook ngân hàng (SePay/Casso): xác thực chữ ký, khớp nội dung CK ↔ mã đơn, đẩy realtime xuống desktop (WebSocket).
4. Desktop nhận event → đánh dấu đơn đã thanh toán + TTS đọc "Đã nhận X đồng".

### Giai đoạn 4 — Web (Next.js)
- Landing page cửa hàng; Admin dashboard: doanh thu, tồn kho, bảo hành, nhân viên/thiết bị.

### Giai đoạn 5 — Vận hành
- Backup SQLite tự động, đóng gói installer Windows, log lỗi, CI build.

---

## 4. NHẬT KÝ TIẾN ĐỘ
- 2026-10-03: Tạo HANDOVER.md, khung monorepo (Giai đoạn 0) và `@pos/shared-types` (Giai đoạn 1, build OK). `git init` xong, chưa commit.
  - Lưu ý: `C:\Users\TCOM\package.json` có field `packageManager` (yarn) → root repo phải giữ `"packageManager": "pnpm@..."` thì pnpm mới chạy.
- 2026-10-03: Giai đoạn 2 bước 1–2 xong — `apps/desktop` (Electron 44, electron-vite 5, Vite 7, React 19).
  - SQLite: `node:sqlite` (Node 24 trong Electron), WAL, migration theo `PRAGMA user_version` ở `src/main/db/migrations.ts` (chỉ thêm, không sửa migration cũ). DB tại `%APPDATA%/<app>/pos.sqlite`.
  - IPC: khai báo `PosApi` + `IPC_CHANNELS` ở `src/shared/ipc.ts` → handler ở `src/main/ipc.ts` → preload tự map vào `window.pos`. Lỗi trả về dạng `{ok:false,error}`.
  - Mọi thay đổi tồn kho đi qua `createStockMovement()` (`src/main/repos/stock.ts`). Xoá = xoá mềm. Cột `dirty` đánh dấu bản ghi chưa đồng bộ.
  - Màn Sản phẩm & Kho: tìm/quét mã vạch (F2), thêm (F3), sửa (nhấp đúp), xoá, danh mục, thông số kỹ thuật. Đã smoke test qua CDP.
  - Lưu ý: nếu chạy Electron từ tiến trình con của VS Code, biến `ELECTRON_RUN_AS_NODE=1` bị kế thừa → app chạy như Node và crash; bỏ biến này khi chạy.
- 2026-10-03: Giai đoạn 2 bước 3 xong.
  - Nhập kho (`stock.receive`): theo số lượng hoặc danh sách serial; serial lưu IN HOA; lỗi → rollback cả phiếu.
  - Migration 2: `staff`, `customers`, `orders`, `order_items`, `payments`. Chưa có đăng nhập → mọi đơn ghi cho nhân viên mặc định "Chủ cửa hàng" (`repos/staff.ts`).
  - Bán hàng (`orders.checkout`): kiểm tra lại giá/tồn/serial ở main process, trừ kho + đánh dấu serial `sold` trong một transaction. Mã đơn `HD` + yyMMdd + STT 4 số (TODO: thêm mã máy khi có nhiều máy POS).
  - Màn Bán hàng: quét mã vạch/serial (F2), chọn khách theo SĐT hoặc tạo mới (F4), giảm giá dòng/đơn, gợi ý tiền khách đưa, thanh toán tiền mặt (F9). Trang luôn mounted nên chuyển sang xem kho không mất giỏ.
  - Cấu hình cửa hàng (tên, địa chỉ, tài khoản ngân hàng) sẽ lưu trong bảng `settings` + màn Cài đặt, không dùng `.env` cho desktop. `.env` dành cho backend.
- 2026-10-03: Làm mới giao diện + Giai đoạn 2 bước 4 (VietQR) xong.
  - Renderer chia: `ui/` (bộ component dùng chung + design tokens trong `ui/styles/tokens.css`), `hooks/`, `layout/`, `features/<màn hình>/`. Thêm màn mới: tạo `features/<tên>/`, dùng component từ `ui/`.
  - `useHotkeys` + chồng modal: Esc chỉ đóng modal trên cùng; phím tắt trang tắt khi có modal. Phím tắt riêng của modal truyền qua prop `hotkeys`.
  - Cài đặt cửa hàng: JSON trong `settings` (key `shop_settings`), màn Cài đặt (Alt+3) có xem trước QR.
  - VietQR sinh offline (`src/shared/vietqr.ts`, đã kiểm tra CRC16 + cấu trúc EMVCo). Danh sách BIN ngân hàng: `src/shared/banks.ts`.
  - Luồng chuyển khoản: checkout `vietqr` → đơn `pending_payment` (đã trừ kho để giữ hàng) → `orders.confirmPayment` (bấm "Đã nhận tiền", sau này webhook gọi) hoặc `orders.cancel` (hoàn kho, serial về `in_stock`).
  - Còn thiếu: danh sách đơn đang chờ chuyển khoản để mở lại khi lỡ tắt app.
  - Tiếp theo: bước 5 — in bill K80 (ESC/POS), danh sách đơn hàng/đơn chờ.
- 2026-10-03: Bước A (ADMIN_PLAN) xong phần A1–A2.
  - Màn Đơn hàng (Alt+2): lọc ngày/trạng thái, tìm mã/tên/SĐT; mở lại QR hoặc huỷ đơn chờ; số đơn chờ trên menu + banner ở màn Bán hàng.
  - In hoá đơn: HTML qua driver Windows (`src/shared/receipt.ts` + `src/main/printing.ts`), không dùng ESC/POS thô để tiếng Việt luôn đúng. Cài đặt máy in lưu theo máy (key `printer_settings`). **Chưa thử trên máy in nhiệt thật.**
  - Kế hoạch: checklist việc phải làm ở `docs/ADMIN_PLAN.md` mục 8.1; chính sách hết hạn ở mục 11 — **đang mâu thuẫn** với quyết định "không chặn bán hàng", chờ chốt (mục 11.4).
  - Tiếp theo: A3 sổ thu/chi, A4 xuất Excel — hoặc sang B (backend).
- 2026-10-03: Chốt chính sách hết hạn (ADMIN_PLAN mục 5.2 + 11): khoá bán theo bậc (sau đó chỉnh lại: ân hạn H→H+3, khoá mềm H+4→H+7, khoá cứng từ H+8, Tết/lễ tự lùi mốc), chỉ bán đứt thiết bị. A3–A4 xong → **bước A hoàn tất**.
  - Sổ thu chi (Alt+4): bảng `cash_entries` (migration 3); tiền bán hàng lấy từ `payments` đã xác nhận, không nhập trùng.
  - Xuất dữ liệu (Cài đặt): Excel 7 sheet qua `exceljs` (dependency runtime của main), sao lưu DB bằng `VACUUM INTO`. Kiểm thử tự động dùng biến `POS_E2E_SAVE_DIR` để bỏ qua hộp thoại lưu.
  - Chromium chạy `--lang=vi` để ô ngày giờ hiện dd/mm/yyyy.
  - Tiếp theo: bước B — dựng backend (Express + Postgres multi-tenant), cần tạo `.env.example`.
- 2026-10-03: Bước B xong — `apps/backend` (Express 5, pg, zod 4, jose), Postgres 17 local.
  - Chạy lần đầu: chép `apps/backend/.env.example` → `.env`, điền `PG_SUPERUSER_PASSWORD`, rồi `pnpm db:setup` (tạo DB `pos_system`, role `pos_app`, migration, seed 4 gói + admin). Chạy server: `pnpm dev:backend` (cổng 4000). Test: `pnpm test:backend`.
  - Hai tài khoản DB: `postgres` chỉ để setup/migrate; backend chạy bằng `pos_app` (NOBYPASSRLS) để **Row-Level Security** có hiệu lực.
  - Bảng theo cửa hàng: có `tenant_id` + bật RLS theo mẫu `pos_installations` trong `migrations/001_admin_core.sql`. Truy vấn qua `withTenant(tenantId, fn)` / `withAdmin(fn)` (`src/db/pool.ts`); không đặt ngữ cảnh → không thấy dòng nào.
  - Migration backend: file SQL trong `apps/backend/migrations/`, chỉ thêm file mới; `:app_user` được thay bằng tên role backend.
  - API: `/health`, `/admin/auth/login|me`, `/admin/tenants`, `/admin/plans` (JWT 12h, scrypt, khoá 15 phút sau 10 lần sai, ghi `audit_logs`).
  - Tiếp theo: C — Web Admin (Next.js) cho màn Khách hàng + Gói cước, hoặc D1 — license/kích hoạt desktop.
- 2026-10-03: Bước C xong — `apps/web` (Next.js 16, App Router) + package dùng chung `packages/ui`.
  - `@pos/ui`: bộ component chuyển từ desktop sang (desktop & web dùng chung). Import `'@pos/ui'` (có `'use client'`), hàm thuần cho Server Component từ `'@pos/ui/utils'`, CSS từ `'@pos/ui/styles.css'`.
  - Chạy: `pnpm dev:backend` + `pnpm dev:web` → http://localhost:3000 (đăng nhập `admin@pos.local`, mật khẩu `ADMIN_PASSWORD` trong `apps/backend/.env`). Cấu hình web: `apps/web/.env.local` (`BACKEND_URL`).
  - Token Admin trong cookie httpOnly; mọi lời gọi backend đi từ server Next (`src/lib/backend.ts`), trình duyệt không gọi backend trực tiếp → không cần CORS.
  - Lưu ý Next: không truyền icon/hàm từ Server Component sang client component (bọc trong client component riêng); form action trả lại `values` khi lỗi để React 19 không xoá chữ đã gõ.
  - Tiếp theo: D1 — mã kích hoạt + license token ký Ed25519 + màn Kích hoạt trên desktop.
- 2026-10-03: Bước D1 xong — kích hoạt bản quyền.
  - Khoá ký: `pnpm --filter @pos/backend license:keygen` (chạy 1 lần). Private key chỉ trong `apps/backend/.env` (`LICENSE_PRIVATE_KEY`) — **mất là mọi máy phải kích hoạt lại**, nên sao lưu riêng. Public key: `apps/desktop/src/main/license/public-key.ts`.
  - Luồng: Web Admin → trang cửa hàng → "Cấp mã kích hoạt" (dạng `MÃSHOP-XXXXXX`, dùng 1 lần, hạn 7 ngày, DB chỉ lưu SHA-256) → nhập vào màn Kích hoạt của desktop → `POST /pos/activate` → license JWS EdDSA lưu trong bảng `settings` của desktop.
  - Shop chưa có gói: lần kích hoạt đầu tự tạo dùng thử 14 ngày gói `retail_pro`. Giới hạn số máy theo `limits.maxPosDevices`; kích hoạt lại đúng máy cũ không tính thêm suất.
  - Desktop kiểm chữ ký offline (`src/main/license/verify.ts`), license gắn `deviceId`; làm mới ngầm lúc mở app + mỗi 6 giờ; bị thu hồi (403) → màn "Máy đã bị thu hồi". Chống lùi giờ: tính hạn theo `max(giờ máy, mốc lớn nhất từng thấy)`.
  - Giai đoạn hết hạn tính bằng `src/shared/license-phase.ts` (đã kiểm các mốc ranh giới) — **D1 chỉ hiển thị**, chưa khoá tính năng (D2).
  - Tính năng theo gói: `requireFeature()` ở main (chặn thật) + `useFeature()` ở renderer (ẩn/disable). Đang áp cho serial/IMEI.
  - **Desktop đang dùng thật cần kích hoạt** khi mở bản mới: tạo cửa hàng của bạn trên Web Admin → cấp mã → nhập vào app.
  - Node 20 in cảnh báo "Ed25519 Web Crypto is experimental" ở backend — vô hại, hết khi lên Node 22+.
  - Tiếp theo: D2 — khoá theo giai đoạn hết hạn (banner, khoá mềm, khoá cứng, mã mở khoá khẩn cấp, holiday_windows) hoặc E — hoá đơn cước + VietQR + webhook.
- 2026-10-03: Bước E xong — thu tiền cước tự động.
  - VietQR + danh sách ngân hàng chuyển vào `@pos/shared-types`; `VietQrImage` vào `@pos/ui` (desktop & web dùng chung).
  - Backend: migration 003 (`invoices`, `invoice_items`, `billing_payments`, `bank_transactions`). Mã hoá đơn `INV` + yyMM + 5 số = nội dung chuyển khoản. Nghiệp vụ ở `src/billing/service.ts`: gói chỉ có hiệu lực khi thu đủ; gia hạn đúng hạn nối tiếp từ hạn cũ, quá hạn > 8 ngày / hết dùng thử / đổi gói thì tính từ lúc trả; đổi gói giữa kỳ trừ tiền cũ chưa dùng. Job mỗi giờ tạo hoá đơn gia hạn trước hạn 7 ngày.
  - Webhook SePay `POST /webhooks/sepay` (header `Authorization: Apikey <SEPAY_API_KEY>`): chống trùng theo mã giao dịch, tìm `INV…` trong nội dung → gạch nợ; `HD…` → đánh dấu đơn POS (bước F); không khớp → màn Đối soát.
  - **Cần cấu hình trước khi thu tiền thật** trong `apps/backend/.env`: `BILLING_BANK_BIN`, `BILLING_ACCOUNT_NO`, `BILLING_ACCOUNT_NAME` (tài khoản nhận cước) và `SEPAY_API_KEY`; trên my.sepay.vn đặt webhook trỏ về `https://<tên miền>/webhooks/sepay` (cần backend có tên miền public — làm khi lên VPS).
  - Web Admin: Hoá đơn cước, Đối soát, nút Đăng ký/Gia hạn gói ở trang cửa hàng. Desktop: nút Gia hạn trong thẻ Bản quyền → QR → tự báo thành công khi tiền về (kiểm tra mỗi 5 giây).
  - Test backend: 46/46. Biến môi trường test tách ở `apps/backend/src/testing/env.ts`.
  - Tiếp theo: D2 — khoá theo giai đoạn hết hạn.
- 2026-10-03: Bước D2 xong — khoá theo giai đoạn hết hạn (ADMIN_PLAN mục 5.2 + 11).
  - Backend: job mỗi giờ cập nhật trạng thái shop; bảng `holiday_windows` lùi mốc khoá (license mang `lockFrom`); `POST /admin/tenants/:id/emergency-unlock` cấp mã 72 giờ (JWS `pos-unlock`, ghi `audit_logs`). Web Admin: màn Kỳ nghỉ + nút "Mở khoá khẩn cấp" ở trang cửa hàng.
  - Desktop tính giai đoạn từ `lockFrom` (offline, chống lùi giờ). `LicenseState.canSell` = ok/sắp hết hạn/ân hạn, hoặc khoá mềm đã bấm "Dùng tạm hôm nay" (lưu ngày trong `settings`), hoặc mã mở khoá còn hạn.
  - Chặn thật ở main (`src/main/license/index.ts`): `assertCanCheckout` (orders.checkout), `assertCanPrint` (in bill; đơn vừa bán ≤ 1 giờ vẫn in được), `assertCanAddProduct` (khoá: tối đa 20 sản phẩm). Xác nhận / huỷ đơn chờ chuyển khoản cũ **không** bị chặn.
  - Không khoá giữa đơn: thêm món đầu tiên vào giỏ gọi `license.beginSale()` → cấp "suất bán" 12 giờ cho đơn đó; đang khoá thì hiện modal khoá ngay lúc quét, không đợi tới lúc thanh toán.
  - UI: dải `ExpiryBanner` trên cùng (sắp hết hạn → ân hạn → khoá mềm → khoá → đang dùng mã mở khoá), popup khoá mềm khi mở app, `UnlockModal` dán mã, thẻ Bản quyền có nút "Nhập mã mở khoá".
  - Còn lại của D2: cold storage dữ liệu cloud shop `archived` (làm cùng H — đồng bộ).
  - Tiếp theo: F — webhook xác nhận đơn POS + loa TTS.
- 2026-10-03: Bước F xong — tiền về tự xác nhận đơn + loa đọc tiền.
  - Mỗi shop một webhook riêng: Web Admin → trang cửa hàng → thẻ "Webhook ngân hàng" → "Bật webhook" → URL `…/webhooks/sepay/shop` + API key `shk_…` (hiện 1 lần, DB giữ SHA-256). Shop dán vào SePay của tài khoản nhận tiền bán hàng (sự kiện "Có tiền vào", chứng thực API Key). Địa chỉ public đặt bằng `PUBLIC_BACKEND_URL` trong `apps/web/.env.local` (khi lên VPS).
  - Backend: migration 005 (`tenant_bank_webhooks`, `pos_bank_events` có RLS). Máy POS lấy tiền vào qua `GET /pos/bank-events?after=<id>` (license + `x-device-id`).
  - Desktop `src/main/bank-feed.ts`: hỏi máy chủ 3 giây/lần khi có đơn chờ chuyển khoản, 5 giây khi không; con trỏ lưu trong `settings` (`bank_events_cursor`). Mã `HD…` khớp đơn chờ và đủ tiền → `confirmPayment` (bankTxnId `bank:<id>`), modal QR tự đóng; chuyển thiếu → cảnh báo, đơn vẫn chờ. Đẩy xuống renderer qua kênh `bank:event` (`window.posEvents.onBankEvent`).
  - Loa (`src/renderer/src/lib/speech.ts`): giọng Windows tiếng Việt qua `speechSynthesis`, đọc "Đã nhận … đồng" (`readVnd` trong `@pos/shared-types`). Máy không có giọng tiếng Việt → chỉ phát "ting ting" (thẻ Cài đặt hướng dẫn cài: Windows Settings → Language → Tiếng Việt + Text-to-speech). Cài đặt loa lưu theo từng máy (localStorage).
  - Giao dịch cũ hơn 10 phút (lấy bù lúc mở app) vẫn xác nhận đơn nhưng không đọc loa.
  - Còn lại: WebSocket; mã đơn có mã máy (nhiều máy POS/shop); cộng dồn nhiều lần chuyển thiếu.
  - Tiếp theo: G — kho thiết bị & bảo hành, hoặc H — đồng bộ cloud.
- 2026-10-03: Bước G xong — kho thiết bị & bảo hành (chỉ bán đứt).
  - Backend: migration 006 (`device_models`, `devices`, `device_events`; RLS để cổng chủ shop chỉ thấy máy của mình, máy trong kho chỉ Admin thấy). API `/admin/device-models`, `/admin/devices` (nhập kho hàng loạt, bán kèm hoá đơn `device_sale`, nhận / trả bảo hành, cho mượn máy, phí sửa → hoá đơn `service`, trả nhà phân phối / thanh lý, cảnh báo). Hàm `createInvoice` dùng chung cho hoá đơn tay. Test backend: 68/68.
  - Web Admin: menu Thiết bị (lọc, cảnh báo sửa quá 7 ngày / hết bảo hành trong 30 ngày, nhập kho quét serial, bán máy), Mẫu máy, chi tiết máy có nhật ký; thẻ Thiết bị ở trang cửa hàng. Menu "Hoá đơn cước" đổi thành "Hoá đơn".
  - **Tạm dừng tại đây (theo yêu cầu).** Việc còn lại xem ADMIN_PLAN mục 8.1: "Tồn đọng sau F" (mã đơn có số máy POS → cộng dồn chuyển thiếu → toast có key → WebSocket), rồi H (đồng bộ cloud → lưu trữ lạnh → cổng chủ shop → Zalo ZNS → trang giá landing).
- 2026-10-03: Xong tồn đọng của F.
  - Mã đơn có số máy POS: migration 007 `pos_installations.terminal_no` (01–99, cấp lúc kích hoạt, không dùng lại số của máy đã thu hồi); license mang `terminalNo`; mã đơn mới `HD` + yyMMdd + số máy + STT 4 số (vd `HD261003010001`). Máy dùng license cũ vẫn sinh mã 10 số cho tới lần làm mới license kế tiếp; webhook nhận cả hai.
  - Chuyển thiếu cộng dồn vào `orders.paid_amount` (`receiveTransfer`), đủ thì tự xác nhận. `transaction()` của desktop nay gọi lồng được (SAVEPOINT). Toast có `key` để thay thông báo cũ.
  - WebSocket `/pos/stream` (`apps/backend/src/realtime`): `notifyTenant()` gọi `pg_notify` trong transaction → chỉ phát khi commit; sự kiện `bank` (tiền vào), `license` (thu đủ hoá đơn gói, thu hồi máy). Desktop `src/main/realtime.ts` tự nối lại; có WebSocket thì bank-feed chỉ hỏi định kỳ 15/60 giây làm dự phòng. Đo e2e: tiền về → đơn xác nhận 0,3 giây; gia hạn → mở khoá 0,3 giây.
  - Test backend: 75/75.
  - Tiếp theo: H — đồng bộ cloud.
- 2026-10-03: Bước H xong — đồng bộ cloud, lưu trữ lạnh, cổng chủ shop, Zalo ZNS, trang giá.
  - **Đồng bộ** (migration 008 `sync_records`: JSONB theo shop/bảng/id, RLS): `POST /sync/push` ghi đè theo (updated_at, version), `GET /sync/pull` trả bản ghi máy khác theo con trỏ `seq` (bỏ bản vừa ghi < `SYNC_SETTLE_SECONDS`, mặc định 3 giây, để không lỡ giao dịch commit muộn). Shop `suspended` → push 402 (desktop giữ dirty, gia hạn xong tự đẩy bù); `archived` → cả pull 402; gói tắt `cloudSync` → 403. Desktop `src/main/sync.ts` mỗi 30 giây + khi máy khác đẩy (sự kiện realtime `sync`); tồn kho tính lại từ `stock_movements`; trùng khoá duy nhất (cùng SKU ở hai máy) thì bỏ qua và báo trong thẻ "Đồng bộ cloud". `transaction()` desktop lồng được (SAVEPOINT).
  - **Lưu trữ lạnh** (migration 009 `tenant_archives`): job mỗi giờ nén gzip dữ liệu cloud của shop `archived`, giữ 24 tháng; thu đủ hoá đơn gói → tự khôi phục. Admin xem / lưu trữ / khôi phục tay ở thẻ "Dữ liệu cloud".
  - **Cổng chủ shop** `/portal` (migration 010 `tenant_users`, JWT audience `pos-owner` tách khỏi Admin): Admin tạo tài khoản ở trang cửa hàng (mật khẩu tạm hiện 1 lần, bắt đổi lần đầu); chủ shop xem gói/hạn, hoá đơn chờ kèm VietQR, máy POS, thiết bị & bảo hành, doanh thu theo ngày (giờ VN) / bán chạy / phương thức thanh toán từ dữ liệu đồng bộ. Biến `PUBLIC_WEB_URL` (link gửi khách).
  - **Zalo ZNS** (migration 011 `notifications`, `integration_tokens`): tự tạo tin nhắc gia hạn (khi job tạo hoá đơn trước 7 ngày), cảm ơn thanh toán, báo quá hạn (mỗi mốc 1 lần); job mỗi phút gửi, tự làm mới access token Zalo OA (refresh token xoay vòng lưu DB), thử lại 3 lần. **Chưa cấu hình `ZALO_*` thì tin chỉ ghi lại trạng thái "Bỏ qua"** — cần OA đã xác thực + mẫu ZNS được duyệt với tham số ghi trong `src/notify/index.ts`. Trang Web Admin "Tin nhắn". Phần gửi thật mới kiểm bằng Zalo giả lập trong test.
  - **Trang chủ** `/`: bảng giá 2 tab ngành × 3 chu kỳ đọc từ `GET /public/plans`, combo phần cứng, liên hệ (`PUBLIC_CONTACT_PHONE`, `PUBLIC_CONTACT_ZALO` trong `apps/web/.env.local`).
  - **Fix kèm:** gói không có `bankWebhook` / `tts` (Bình dân) không còn được tự xác nhận đơn / đọc loa; giới hạn chống dò mã kích hoạt chỉ đếm lần nhập sai.
  - Test backend: 97/97. E2E: đồng bộ 2 máy (tồn kho 10 → 8 → 7 khớp cả hai máy), cổng chủ shop, trang giá.
  - Còn lại: gộp dữ liệu trùng khoá khi đồng bộ; Dashboard Tổng quan Admin (MRR); ảnh lắp đặt / giao diện kỹ thuật viên di động (G); video hướng dẫn; tự cập nhật app (electron-updater); I (F&B); J.
- 2026-10-03: Viết `docs/NEXT_STEPS.md` — điểm xuất phát cho phiên mới: lệnh chạy, quy tắc, trạng thái, thứ tự đề xuất (K1 bản cài → K2 tự cập nhật → K3 triển khai → K4 log/sao lưu → L Dashboard → M gộp trùng khoá → N SMS → G+ → I → J) và câu hỏi cần chủ dự án quyết.
- 2026-10-03: K1 xong — bản cài Windows `PosLinhKien-Setup-<version>.exe` (electron-builder NSIS, `pnpm dist:desktop`, tên "POS Linh kiện", chưa ký số → hướng dẫn "More info → Run anyway"); bản cài lưu dữ liệu cố định ở `%APPDATA%\PosLinhKien` (gỡ app không xoá), máy chủ mặc định đặt lúc build bằng `MAIN_VITE_DEFAULT_SERVER`; đã chạy thử bản win-unpacked (mở màn Kích hoạt, tạo DB) — **chưa thử cài trên máy sạch / Windows Sandbox**. Chi tiết: `docs/INSTALL_WINDOWS.md`. Tiếp theo: K2 tự cập nhật.
- 2026-10-03: K2 xong — tự cập nhật desktop (electron-updater, nguồn generic `<máy chủ đã kích hoạt>/updates`; backend phục vụ thư mục `UPDATES_DIR`, phát hành bằng `pnpm --filter @pos/desktop release:publish`). Kiểm lúc mở app + mỗi 6 giờ khi gói còn dùng được, tải nền, dải "Cài ngay" + thẻ Phiên bản trong Cài đặt; giỏ trống gọi `license.endSale()`, "Cài ngay" bị chặn khi có đơn dở. Thư mục cài đổi thành `%LOCALAPPDATA%\Programs\pos-linh-kien`. Đã kiểm thật: 0.1.0 → tải 0.1.1 → cài im lặng, tự mở lại, dữ liệu còn → gỡ cài vẫn giữ `%APPDATA%\PosLinhKien` (kiểm luôn bộ cài K1). Backend 98/98. Tiếp theo: K3 triển khai.
- 2026-10-03: K3 xong — triển khai bằng Docker Compose (`deploy/`): Postgres 17 + backend + web + Caddy HTTPS tự động (2 tên miền `WEB_DOMAIN` / `API_DOMAIN`) + dịch vụ sao lưu `pg_dump` mỗi 24 giờ giữ 30 bản. `Dockerfile` ở gốc (target `backend` / `web`, Node 22); backend tự setup + migrate + seed khi khởi động. Thêm `TRUST_PROXY` (backend sau Caddy dùng IP thật cho giới hạn dò mã kích hoạt). Đã chạy thử trên Docker Desktop (`localhost` / `api.localhost`): migration, đăng nhập Admin, kích hoạt máy POS, WebSocket, `/updates`, web bảng giá, sao lưu + xoay vòng — đều qua HTTPS. **Chủ dự án còn phải chọn VPS + tên miền** và cấu hình chép bản sao lưu ra ngoài (rclone). Hướng dẫn: `docs/DEPLOY.md`. Tiếp theo: K4.
- 2026-10-03: K4 xong — desktop tự sao lưu `pos.sqlite` mỗi ngày (`VACUUM INTO` → `<userData>/backups/pos-YYYYMMDD.sqlite`, lần đầu sau 60 giây, kiểm mỗi giờ, giữ 7 bản) và ghi log `console.warn/error` + lỗi không bắt được ra `<userData>/logs/main.log` (xoay 5 × 1 MB) — `src/main/ops.ts`, `src/main/logging.ts`. Cài đặt có thẻ "Sao lưu tự động & hỗ trợ" (Sao lưu ngay, Mở thư mục, Xuất log gửi hỗ trợ); màn Kích hoạt hiện link xuất log khi kích hoạt lỗi. Lưu ý: từ K1 `package.json` có `productName` nên bản dev lưu dữ liệu ở `%APPDATA%\POS Linh kiện` (bản cài ở `%APPDATA%\PosLinhKien`). Tiếp theo: L — Dashboard Tổng quan Admin.
- 2026-10-03: L xong — trang Tổng quan Admin `/admin/overview` (đăng nhập xong vào thẳng đây, `/admin` cũng chuyển về đây). Backend `GET /admin/overview` (`src/modules/overview.ts`): MRR = giá gói đã trả quy về tháng (6 tháng ÷ 6, năm ÷ 12) của shop đang dùng / ân hạn / khoá mềm, tách "MRR rủi ro" của shop quá hạn; tiền cước đã thu tháng này so tháng trước (giờ VN); hoá đơn chờ thu; shop mới; danh sách hết hạn trong 7 ngày tới hoặc quá hạn ≤ 8 ngày (kèm đã có hoá đơn gia hạn chưa); cảnh báo tin Zalo lỗi 30 ngày, máy bảo hành > 7 ngày, máy hết bảo hành trong 30 ngày, hoá đơn quá hạn. `Stat` của `@pos/ui` có thêm `hint`. Test backend 100/100.
- 2026-10-03: M xong — gộp dữ liệu trùng khoá khi đồng bộ (`apps/desktop/src/main/sync-apply.ts`, tách từ `sync.ts`). Trùng SKU / mã vạch (products), sản phẩm + serial (product_serials), SĐT (customers), tên + danh mục cha (categories) giữa hai máy → giữ bản `created_at` sớm hơn (bằng nhau thì id nhỏ hơn — mọi máy tự ra cùng kết quả); bản thua xoá mềm + dirty, dòng con (stock_movements, order_items, serial, orders.customer_id, products.category_id) trỏ sang bản gốc + dirty; migration desktop 4 `sync_aliases` lưu id cũ → id gốc để dòng con kéo về sau được trỏ lại. Tồn kho tính lại từ phiếu kho nên = tổng hai máy. Trùng không gộp được (mã đơn, username) vẫn bỏ qua + đếm. Thẻ "Đồng bộ cloud" hiện danh sách đã gộp. **Desktop có bộ test đầu tiên**: `pnpm test:desktop` (Node của Electron + tsx, mô phỏng 2 máy + máy chủ) 7/7. `openDatabase` nay đóng kết nối cũ trước khi mở.
- 2026-10-03: N xong — SMS dự phòng qua **eSMS.vn** (chủ dự án chọn). `src/notify/sms.ts` gọi `SendMultipleMessage_V4_post_json` (Brandname CSKH, SmsType 2, nội dung = preview bỏ dấu, SĐT dạng 0…, `RequestId` = id tin để chống gửi trùng). Dùng cột `notifications.channel` có sẵn (không cần migration): ZNS lỗi hẳn 3 lần → thêm tin `sms` (dedupe_key + `:sms`); chưa cấu hình Zalo / thiếu ID mẫu → chuyển thẳng tin sang SMS. Biến `ESMS_API_KEY`, `ESMS_SECRET_KEY`, `ESMS_BRANDNAME`, `ESMS_SANDBOX` (bỏ trống = không gửi). Trang Admin "Tin nhắn" hiện kênh. Phần gửi thật mới kiểm bằng eSMS giả lập; **tin CSKH phải khớp mẫu đã đăng ký** (eSMS báo lỗi 146 nếu sai). Test backend 103/103.
- 2026-10-03: G+ xong (ảnh lưu ổ đĩa VPS — chủ dự án chọn). (1) Ảnh thiết bị: migration 012 (`device_events.photos`, loại `photo`), `src/modules/device-photos.ts` nhận ảnh JPEG/PNG/WEBP ≤ 8 MB (kiểm byte đầu) lưu `UPLOADS_DIR/devices/<id>/`, xem ảnh chỉ khi có trong nhật ký đúng máy; web chuyển tiếp qua `/api/devices/:id/photos[/:file]` (cookie), nút "Chụp ảnh" thu nhỏ ≤ 1600px JPEG trên trình duyệt; Docker volume `deploy/uploads` + hướng dẫn sao lưu. (2) Kỹ thuật viên: trang Admin "Tài khoản" (`/admin/users`, tạo / cấp lại mật khẩu tạm / khoá), `POST /admin/auth/password` đổi mật khẩu của mình; role `technician` chỉ gọi được API thiết bị (các router khác `requireAdmin('super_admin')`, router thiết bị mount trước trong `app.ts` — **thêm router /admin mới phải đặt sau 2 router thiết bị**). Đăng nhập technician → `/tech` (bố cục điện thoại: tìm / quét serial bằng camera qua BarcodeDetector — Chrome Android, nhận / trả bảo hành, ghi chú, chụp ảnh). Đã chạy thử trên Edge 390px. Test backend 108/108.
- 2026-10-03: J (phần lô / hạn dùng) xong — chủ dự án chọn làm J trước I. Desktop migration 5: `products.track_batches`, bảng đồng bộ `product_batches` (số lô, hạn dùng YYYY-MM-DD, giá vốn), `stock_movements.batch_id`; tồn mỗi lô = tổng phiếu kho của lô (`src/main/repos/batches.ts`). Sản phẩm "Theo lô" (gói có `batchExpiry`, chỉ kiểu số lượng): nhập kho bắt buộc hạn dùng (cùng số lô + hạn → cộng vào lô cũ); bán trừ FEFO, bỏ qua lô hết hạn (báo "N đã hết hạn — không được bán"), hàng tồn từ trước khi bật lô trừ sau cùng; huỷ đơn chờ hoàn đúng lô. Màn Sản phẩm cảnh báo lô đã / sắp hết hạn (30 ngày), Nhập kho có tab "Lô còn hàng"; Excel thêm sheet "Lô hàng". Đồng bộ: thêm `product_batches` (backend migration 013 mở CHECK `sync_records.entity`), gộp lô trùng giữa hai máy. Đã chạy thử trên app thật + backend local. Test backend 109/109, desktop 13/13. Còn lại của J: Zalo OA tới khách của shop. I (F&B) chờ chủ dự án quyết thời điểm.
- 2026-10-03: Cổng chủ shop — trang Doanh thu thêm bộ lọc "Tháng trước" và "Tuỳ chọn" (từ ngày → đến ngày, tối đa 1 năm; URL `?from=&to=`), bảng "Từng ngày" và chi tiết một ngày (`&day=`, bấm cột biểu đồ hoặc dòng): mặt hàng đã bán (SL, thành tiền) + danh sách đơn (giờ, mã, thanh toán, tổng). Backend `GET /portal/reports/day?date=`. Test 110/110. Trang quảng cáo + bảng giá đã có sẵn ở `/` (`apps/web/src/app/page.tsx`, `Landing.tsx`).
- 2026-10-03: Rà UI toàn bộ (web 21 trang × 2 cỡ màn, desktop 5 màn × 1024/1280/1366, không lỗi console). Sửa: Web Admin responsive (< 900px thanh điều hướng ngang, < 1100px trang chi tiết 1 cột, PageHeader tự xuống dòng — `@pos/ui`), cột phải trang shop 380px + chữ dài tự ngắt; desktop < 1280px thanh bên chỉ icon (title làm tooltip), giỏ hàng / khung thanh toán gọn để tên sản phẩm không bị ép ở 1024. In: trang in = khổ cuộn × chiều cao bill đo được (trước đây không đặt pageSize → driver có thể đẩy giấy trắng A4), bill chờ chuyển khoản in kèm VietQR (số tiền còn thiếu, nội dung = mã đơn), `POS_E2E_PRINT_DIR` ghi PDF để kiểm mẫu in; đã kiểm PDF K80 / K58 / bill chờ CK. Cửa sổ in ẩn bật JavaScript để đo chiều cao (HTML tĩnh, đã escape, sandbox). Thêm `docs/BANK_CONNECT.md` (kết nối ngân hàng shop qua SePay) và mục "Điện thoại & in ấn" trong NEXT_STEPS. Chưa thử máy in nhiệt thật.
- 2026-10-03: R xong — màn **Báo cáo** trên app desktop (Alt+5; Cài đặt chuyển sang **Alt+6**): lọc Hôm nay / 7 / 30 ngày / Tháng này / Tháng trước / Tuỳ chọn (≤ 1 năm), doanh thu, **lãi gộp** (doanh thu − giá vốn theo phiếu kho lúc bán, `src/main/repos/reports.ts`), số đơn, biểu đồ theo ngày, bảng từng ngày, chi tiết ngày (mặt hàng SL / doanh thu / lãi + danh sách đơn, bấm mở chi tiết đơn), bán chạy, phương thức thanh toán. Đọc SQLite tại máy (gồm đơn máy khác đã đồng bộ), ngày theo giờ máy. Test desktop 16/16.
- 2026-10-03: Q xong — in tem mã vạch sản phẩm (`apps/desktop/src/main/labels.ts`, thư viện `bwip-js`): EAN-13 nếu mã vạch 13 số hợp lệ, còn lại Code 128 theo mã vạch / SKU (mã có ký tự ngoài ASCII → chỉ in chữ); mỗi tem một trang đúng khổ 40×30 / 50×30 / 35×22mm, tên shop, tên (2 dòng), giá. Sản phẩm → nút tem (xem trước, số tem mặc định = tồn kho, tối đa 500); Cài đặt → "Máy in tem mã vạch" (máy riêng, khổ, in giá / tên shop). `printing.ts` tách `printHtml(html, {printerName, copies, page: {roll} | {fixedMm}})` dùng chung bill và tem. Test desktop chạy với `TSX_TSCONFIG_PATH=tsconfig.node.json` (alias @shared). Test 19/19. Ghi các yêu cầu mới của chủ dự án vào NEXT_STEPS (bước U, V, S, T, P).
- 2026-10-03: U xong — bộ lọc thời gian dạng ô chọn `RangeSelect` (`@pos/ui`): Hôm nay / Hôm qua / 7 ngày / 30 ngày / Tháng này / Tháng trước / Tất cả / **Tuỳ chọn…** (hiện ô Từ ngày – Đến ngày + Xem). Áp dụng: Đơn hàng, Thu chi, Báo cáo (desktop), Doanh thu (`/portal`). `lib/dates.ts` thêm `presetDays`, `dayRange`, `ymd`.
- 2026-10-03: V xong — ảnh sản phẩm. Renderer thu nhỏ ảnh (chọn file hoặc dán Ctrl+V) về cạnh 400px WebP 0.8 (`lib/image.ts`, ảnh chụp vài MB → ~15–30 KB); main lưu `<userData>/product-images/<sha256>.webp` (`src/main/product-images.ts`), migration desktop 6 `products.image` (đồng bộ như cột thường), hiển thị qua giao thức `posimg://` (CSP img-src thêm posimg:). Đồng bộ: trước khi đẩy sản phẩm, ảnh máy chủ chưa có (GET 404) mới PUT lên; sau khi kéo, ảnh thiếu tải về nền; lỗi ảnh không chặn đồng bộ. Backend `GET/PUT /sync/images/<sha256>.webp` (license máy POS, WebP ≤ 200 KB, tên phải = SHA-256 nội dung, lưu `UPLOADS_DIR/products/<tenant>/`, cache immutable) — ảnh trùng chỉ lưu 1 lần. Danh sách Sản phẩm có ảnh nhỏ, form có ô ảnh. Test backend 111/111.
- 2026-10-03: S xong — **Dịch vụ** + **Chọn nhanh**. Migration desktop 7: `products.is_service`, `products.pinned` (không đổi CHECK của tracking_mode vì SQLite phải dựng lại bảng — dịch vụ = tracking_mode quantity + is_service 1). Dịch vụ: không kiểm tồn khi bán, không sinh phiếu kho, không nhập kho, huỷ đơn không hoàn kho, lãi gộp = doanh thu. Form sản phẩm: Quản lý kho có thêm "Dịch vụ (không quản lý kho)", ô "Hiện ở lưới Chọn nhanh" (dịch vụ mặc định bật). Màn Bán hàng: lưới Chọn nhanh (ảnh, tên, giá; tab theo danh mục; thu gọn được, nhớ trong localStorage) giữa ô tìm và giỏ. Chạy thử với dịch vụ nail.
- 2026-10-03: T xong — **trả hàng** đơn đã thanh toán (`src/main/repos/returns.ts`, migration desktop 8 `order_returns` + `order_return_items`, đồng bộ — backend migration 014 mở CHECK). Chi tiết đơn → "Trả hàng": chọn SL từng dòng (≤ đã bán − đã trả), tiền hoàn gợi ý chia đều giảm giá cả đơn (sửa được, ≤ phần còn hoàn được), hoàn tiền mặt / chuyển khoản / không hoàn (→ 0đ), nhập lại kho (serial về trong kho, theo lô về đúng lô đã trừ) hoặc hàng lỗi (serial "khách trả"). Mã phiếu `TH` + yyMMdd + số máy + STT. Hoàn tiền → phiếu chi "Hoàn tiền trả hàng". Báo cáo desktop: doanh thu − tiền hoàn, giá vốn − hàng nhập lại theo ngày trả (`refunds`). Đổi hàng = trả + bán đơn mới. Test desktop 25/25 (bắt được lỗi: "không hoàn tiền" vẫn ghi tiền hoàn — đã sửa). Còn: sửa đơn chờ chuyển khoản; báo cáo cổng chủ shop chưa trừ trả hàng.
- 2026-10-03: Cổng chủ shop — Doanh thu trừ tiền hoàn của phiếu trả hàng (entity `order_returns` đồng bộ từ máy POS) theo ngày trả (giờ VN), có `refunds`; ô Doanh thu hiện "đã trừ trả hàng". Test backend 112/112.
- 2026-10-03: Chủ dự án chốt: app bán hàng mobile làm **PWA trước, APK sau**; đăng nhập Zalo cấu hình theo **từng ứng dụng** trong Admin; app mobile **đăng nhập là tự kích hoạt máy**. Kế hoạch: `docs/MOBILE_ZALO_PLAN.md` (M1–M4, Z1–Z2). M1 xong — backend migration 015 (`tenant_users.role` owner / cashier, `pos_installations.last_user_id`); `POST /pos/login` (email + mật khẩu → `activateInstallation` dùng chung với /pos/activate, giới hạn số máy của gói, trả license + user); thu ngân không vào cổng chủ shop; cổng chủ shop có trang **Nhân viên** (tạo thu ngân, cấp lại mật khẩu tạm, khoá). Test backend 115/115.
- 2026-10-03: M2 xong — **app bán hàng mobile lõi (PWA)** `apps/mobile` (Vite + React). Worker chạy lại nguyên repos / sync / license / realtime / bank-feed của desktop: shim `node:sqlite` → sqlite-wasm (OPFS SAH pool, không cần COOP/COEP; chỉ một tab mở app), `node:crypto`/`node:os`/`electron` (BrowserWindow giả chuyển sự kiện về giao diện); plugin Vite thay `license/verify.ts` (noble-ed25519) và `product-images.ts` (Cache Storage, service worker trả `/app/img/<sha256>.webp`). Desktop license thêm `login/logout/currentUser` (POST /pos/login). Backend: CORS mở cho /pos, /sync (Bearer, không cookie). Web: `/app-config` trả địa chỉ backend để điền sẵn ở màn đăng nhập; build `pnpm --filter @pos/mobile build` → `apps/web/public/app` (gitignore), Caddy `/app/` → index.html, Dockerfile build mobile trước web. Thử trên Chrome headless (390×844): đăng nhập thu ngân → tự kích hoạt máy, kéo sản phẩm về, tải lại vẫn giữ dữ liệu. Test backend 117/117, desktop 33/33. Kế tiếp M3 (màn bán hàng mobile).
- 2026-10-03: M3 xong — **màn bán hàng app mobile** (`apps/mobile`): thanh tab Bán hàng / Đơn hàng / Báo cáo / Thêm. Bán hàng: lưới chọn nhanh (ghim trước, ảnh, tồn), tìm tên / mã vạch / SKU, quét camera (BarcodeDetector — Chrome Android), chọn serial; giỏ tăng giảm SL, giảm giá đơn, tiền khách đưa + gợi ý, tiền mặt / VietQR (bank-feed của desktop chạy trong Worker → tự xác nhận khi có webhook), in bill bằng lệnh in trình duyệt cùng mẫu `shared/receipt.ts` (khổ 58/80 lưu theo máy). Đơn hàng theo ngày (chi tiết, in lại, thu tiền đơn chờ CK), báo cáo ngày (thu ngân không thấy vốn / lãi), tab Thêm: thông tin cửa hàng + tài khoản ngân hàng (settings là của từng máy, chưa đồng bộ — ghi vào M3b). Nhân viên mặc định của máy mang tên người đăng nhập. **Sửa rủi ro mất dữ liệu**: sqlite-wasm cài SAH pool lỗi (tab khác còn giữ file) sẽ gọi removeVfs() xoá thư mục dữ liệu → Worker giữ Web Lock "pos-db" và chỉ cài pool sau khi có khoá; tab thứ hai báo "App đang mở ở tab khác". Thử Chrome headless 390×844 trên shop thử riêng M3TEST: bán tiền mặt (tiền thừa), VietQR, đơn hàng, báo cáo; đơn đã lên máy chủ qua /sync. Test backend 124/124, desktop 33/33.
- 2026-10-03: Z1 xong — **backend đăng nhập Zalo** theo từng ứng dụng (`src/modules/zalo-login.ts`, migration 016: `system_settings`, `oauth_identities`, `oauth_flows`). Admin cấu hình App ID + Secret key cho Web Admin / Cổng chủ shop / App bán hàng / Kỹ thuật viên (GET /admin/integrations/zalo, PUT /admin/integrations/zalo/:app — chỉ super_admin; secret mã hoá AES-GCM bằng khoá suy từ JWT_SECRET, không bao giờ trả ra). Luồng OAuth v4 + PKCE: POST /auth/zalo/start (kèm Bearer = liên kết tài khoản đang đăng nhập; app bán hàng gửi thông tin máy) → Zalo → GET /auth/zalo/callback → quay về trang web với `zalo_ticket` (dùng một lần, 2 phút) / `zalo_linked` / `zalo_error` → POST /auth/zalo/redeem trả token Admin / chủ shop hoặc license máy bán hàng (đăng nhập = tự kích hoạt máy, audit `pos.login` via zalo). Zalo phải liên kết trước (đăng nhập email một lần rồi “Liên kết Zalo”); GET/DELETE /auth/zalo/link?app= xem / gỡ. Chỉ quay về PUBLIC_WEB_URL (hoặc localhost khi chạy thử). Config mới `PUBLIC_API_URL` (compose lấy từ API_DOMAIN) = địa chỉ callback khai trong Zalo for Developers. CORS mở thêm /auth cho PWA. Test backend 130/130 (Zalo giả qua setZaloHttp).
