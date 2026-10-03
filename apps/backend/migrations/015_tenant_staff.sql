-- 015: Nhân viên shop đăng nhập app bán hàng (bước M1). Chủ shop (owner) tạo tài khoản thu ngân (cashier) ở cổng chủ shop.
-- Thu ngân chỉ đăng nhập app bán hàng, không vào cổng chủ shop (doanh thu, hoá đơn cước).
ALTER TABLE tenant_users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'cashier'));
-- Máy POS kích hoạt bằng đăng nhập (không dùng mã) → ghi lại ai đăng nhập lần gần nhất
ALTER TABLE pos_installations ADD COLUMN last_user_id UUID REFERENCES tenant_users(id);
