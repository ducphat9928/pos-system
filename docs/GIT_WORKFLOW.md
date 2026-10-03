# Quy trình Git & Quy ước Commit

Áp dụng cho toàn bộ monorepo. Mục tiêu: `master` luôn chạy được, lịch sử đọc được, và sau này sinh changelog / gắn version cho auto-update dễ dàng.

---

## 1. Nhánh (Branch)

| Nhánh | Mục đích |
|---|---|
| `master` | Nhánh chính. **Luôn build được, chạy được.** Không commit trực tiếp (trừ commit khởi tạo repo). |
| `<loại>/<tên-ngắn>` | Nhánh làm việc, tạo từ `master`, merge lại vào `master` khi xong. |

### Đặt tên nhánh

```
<loại>/<phạm-vi>-<mô-tả-ngắn>
```

- Chữ thường, không dấu, nối bằng gạch ngang `-`.
- `<phạm-vi>` là app/package bị ảnh hưởng (xem bảng phạm vi ở mục 2). Bỏ qua nếu đụng nhiều nơi.

| Loại | Khi nào dùng | Ví dụ |
|---|---|---|
| `feat/` | Thêm chức năng mới | `feat/desktop-sales-screen`, `feat/backend-bank-webhook` |
| `fix/` | Sửa lỗi | `fix/desktop-stock-negative`, `fix/vietqr-wrong-amount` |
| `hotfix/` | Sửa lỗi gấp đang ảnh hưởng cửa hàng | `hotfix/desktop-print-crash` |
| `refactor/` | Sắp xếp lại code, không đổi hành vi | `refactor/desktop-ipc-handlers` |
| `perf/` | Tối ưu hiệu năng | `perf/desktop-product-search` |
| `chore/` | Cấu hình, công cụ, dependency | `chore/upgrade-electron-45` |
| `docs/` | Chỉ sửa tài liệu | `docs/git-workflow` |
| `test/` | Chỉ thêm/sửa test | `test/desktop-products-repo` |

**Một nhánh = một chức năng / một lỗi.** Không gom nhiều việc không liên quan vào một nhánh.

---

## 2. Commit message (Conventional Commits)

```
<loại>(<phạm-vi>): <mô tả ngắn>

<thân — tuỳ chọn: giải thích VÌ SAO, không lặp lại code làm gì>

<chân — tuỳ chọn: BREAKING CHANGE, tham chiếu issue>
```

### Loại

`feat` · `fix` · `refactor` · `perf` · `chore` · `docs` · `test` · `build` · `ci` · `revert`

(giống loại nhánh; `build` = cấu hình đóng gói/installer, `ci` = pipeline CI)

### Phạm vi

| Phạm vi | Thư mục |
|---|---|
| `desktop` | `apps/desktop` |
| `backend` | `apps/backend` |
| `web` | `apps/web` |
| `types` | `packages/shared-types` |
| `db` | migration SQLite / Postgres |
| `deps` | dependency |
| *(bỏ trống)* | thay đổi ở gốc repo hoặc nhiều nơi |

### Quy tắc dòng tiêu đề

- Tối đa **72 ký tự**, không chấm cuối câu.
- Viết thường chữ đầu, dạng mệnh lệnh: "thêm…", "sửa…", "bỏ…" (không viết "đã thêm…").
- Tiếng Việt có dấu được phép; loại và phạm vi luôn viết tiếng Anh như bảng trên.

### Ví dụ

```
feat(desktop): thêm màn hình bán hàng với giỏ hàng và thanh toán tiền mặt
fix(desktop): chặn bán vượt số lượng tồn kho
feat(types): thêm BankTransferEvent cho webhook ngân hàng
feat(db): thêm migration bảng orders và order_items
refactor(desktop): tách handler IPC theo nhóm chức năng
chore(deps): nâng electron lên 45
docs: cập nhật lộ trình trong HANDOVER.md
```

### Thay đổi phá vỡ tương thích

Thêm `!` sau phạm vi và ghi rõ ở chân commit. Bắt buộc với thay đổi API sync hoặc schema làm bản desktop cũ không tương thích:

```
feat(backend)!: đổi định dạng cursor của /sync/pull

BREAKING CHANGE: cursor chuyển từ ISO string sang số thứ tự; desktop < 0.3.0 cần cập nhật.
```

---

## 3. Quy trình làm việc

```bash
# 1. Bắt đầu từ master mới nhất
git checkout master
git pull                     # khi đã có remote

# 2. Tạo nhánh
git checkout -b feat/desktop-sales-screen

# 3. Làm việc, commit nhỏ và thường xuyên
git add <file>
git commit -m "feat(desktop): thêm giỏ hàng"

# 4. Kiểm tra trước khi merge
pnpm typecheck
pnpm build

# 5. Merge vào master (giữ commit merge để nhìn rõ từng chức năng)
git checkout master
git merge --no-ff feat/desktop-sales-screen -m "Merge branch 'feat/desktop-sales-screen'"

# 6. Xoá nhánh đã merge
git branch -d feat/desktop-sales-screen
```

Khi có remote (GitHub/GitLab): đẩy nhánh lên và mở Pull Request thay cho bước 5.

---

## 4. Checklist trước khi merge vào `master`

- [ ] `pnpm typecheck` không lỗi.
- [ ] `pnpm build` thành công.
- [ ] Đã chạy thử chức năng trên app.
- [ ] Không commit `.env`, file `*.sqlite`, `node_modules`, `out/`, `dist/`.
- [ ] Migration chỉ **thêm mới**, không sửa migration đã merge vào `master`.
- [ ] Đổi type trong `@pos/shared-types` → đã kiểm tra cả desktop / backend / web đang dùng.
- [ ] Cập nhật mục "Nhật ký tiến độ" trong `HANDOVER.md` nếu xong một bước của lộ trình.

---

## 5. Phát hành (Release)

- Version theo **SemVer** `MAJOR.MINOR.PATCH` trong `apps/desktop/package.json` (auto-update so sánh theo số này).
  - `PATCH`: chỉ có `fix`. `MINOR`: có `feat`. `MAJOR`: có thay đổi phá vỡ tương thích (`!`).
- Gắn tag trên `master` sau khi merge: `git tag desktop-v0.2.0`.
- Mỗi app có tag riêng: `desktop-vX.Y.Z`, `backend-vX.Y.Z`, `web-vX.Y.Z`.
