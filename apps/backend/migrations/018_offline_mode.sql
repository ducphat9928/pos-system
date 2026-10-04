-- 018: Chế độ mạng của cửa hàng — máy bán hàng phải lên mạng xác thực ít nhất mỗi N ngày
-- (license ghi maxOfflineDays, máy tự khoá khi quá hạn chưa có mạng, có mạng là mở lại):
--   normal: 7 ngày (mặc định)
--   market: 30 ngày — tiểu thương ở chợ / nơi ít mạng; chỉ có hiệu lực khi shop đã trả tiền (không áp dụng dùng thử)
ALTER TABLE tenants ADD COLUMN offline_mode TEXT NOT NULL DEFAULT 'normal' CHECK (offline_mode IN ('normal', 'market'));
