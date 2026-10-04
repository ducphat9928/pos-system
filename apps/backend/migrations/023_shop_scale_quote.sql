-- 023: Quy mô cửa hàng + báo giá khởi đầu (gói cước + thiết bị) lúc tạo shop.
-- Admin chọn loại hình (022) + quy mô → bấm "Gợi ý cấu hình" (packages/shared-types/src/shop-types.ts suggestSetup)
-- → gói + danh sách thiết bị lấy giá từ device_models, sửa lại được, lưu thành báo giá để báo khách.
-- Cột hardware_combo (022, combo cố định) không dùng nữa — thay bằng hardware_quote.
ALTER TABLE tenants ADD COLUMN shop_scale TEXT NOT NULL DEFAULT 'small' CHECK (shop_scale IN ('small', 'medium', 'large'));

-- { cycle: 'monthly'|'semiannual'|'yearly', items: [{ modelId, type, name, qty, unitPrice }] } — giá chụp lúc báo, không tự đổi theo bảng giá.
ALTER TABLE tenants ADD COLUMN hardware_quote JSONB;
