-- 033: Đồng bộ bảng giá giờ + phiên tính giờ của máy POS (karaoke, bida…).
ALTER TABLE sync_records DROP CONSTRAINT sync_records_entity_check;
ALTER TABLE sync_records ADD CONSTRAINT sync_records_entity_check CHECK (entity IN
  ('categories', 'products', 'product_serials', 'product_batches', 'stock_movements', 'staff',
   'customers', 'time_rates', 'dining_tables', 'orders', 'time_sessions', 'order_items', 'payments',
   'order_returns', 'order_return_items', 'cash_entries'));
