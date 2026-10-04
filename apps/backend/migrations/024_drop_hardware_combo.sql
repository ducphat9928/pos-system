-- 024: Bỏ cột hardware_combo (022, combo thiết bị cố định) — đã thay bằng tenants.hardware_quote (023):
-- gợi ý thiết bị theo loại hình + quy mô, giá lấy từ danh mục Mẫu máy, sửa lại được.
ALTER TABLE tenants DROP COLUMN IF EXISTS hardware_combo;
