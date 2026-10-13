-- 037: Đồng bộ nhóm tuỳ chọn món (size, topping, mức đường…) của máy POS.
ALTER TABLE sync_records DROP CONSTRAINT sync_records_entity_check;
ALTER TABLE sync_records ADD CONSTRAINT sync_records_entity_check CHECK (entity IN
  ('categories', 'products', 'option_groups', 'product_serials', 'product_batches', 'stock_movements', 'staff',
   'customers', 'time_rates', 'dining_tables', 'orders', 'time_sessions', 'reservations', 'order_items', 'payments',
   'order_returns', 'order_return_items', 'cash_entries'));
