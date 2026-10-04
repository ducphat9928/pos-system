-- 022: Loại hình cửa hàng (cafe, quán ăn, nail/spa, điện thoại, petshop, tạp hoá, thời trang, khác) — packages/shared-types/src/shop-types.ts.
-- Chọn loại hình lúc tạo shop → Admin tự gợi ý gói + combo thiết bị (chọn lại được); app bán hàng đọc loại hình
-- trong license để chọn màn hình mở đầu, tên gọi bàn / ghế.
ALTER TABLE tenants ADD COLUMN shop_type TEXT NOT NULL DEFAULT 'other'
  CHECK (shop_type IN ('cafe', 'restaurant', 'beauty', 'phone', 'petshop', 'grocery', 'fashion', 'other'));

-- Gói đã chọn cho shop: dùng thử 14 ngày theo gói này (thay vì luôn Bán lẻ Nâng cao), là gói mặc định khi đăng ký.
ALTER TABLE tenants ADD COLUMN preferred_plan_id UUID REFERENCES plans(id) ON DELETE SET NULL;

-- Combo thiết bị đã báo khách (bán đứt) — chỉ để ghi nhận / báo giá, không tự xuất kho.
ALTER TABLE tenants ADD COLUMN hardware_combo TEXT NOT NULL DEFAULT 'none'
  CHECK (hardware_combo IN ('none', 'saver', 'fnb_full'));

CREATE INDEX tenants_shop_type_idx ON tenants(shop_type);
