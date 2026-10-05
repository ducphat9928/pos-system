-- 034: Đặt chỗ / lịch hẹn (giữ bàn / phòng / ghế, nhân viên làm, tiền cọc) — cờ gói reservations bật cho 2 gói F&B / Spa,
-- và máy POS đồng bộ bảng reservations.
UPDATE plans SET features = features || '{"reservations": true}'::jsonb WHERE code IN ('fnb_basic', 'fnb_pro');

ALTER TABLE sync_records DROP CONSTRAINT sync_records_entity_check;
ALTER TABLE sync_records ADD CONSTRAINT sync_records_entity_check CHECK (entity IN
  ('categories', 'products', 'product_serials', 'product_batches', 'stock_movements', 'staff',
   'customers', 'time_rates', 'dining_tables', 'orders', 'time_sessions', 'reservations', 'order_items', 'payments',
   'order_returns', 'order_return_items', 'cash_entries'));
