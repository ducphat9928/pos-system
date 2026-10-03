-- 020: Đồng bộ bàn / phòng của máy POS (bước I1). Số 016–019 dành cho nhánh app mobile / Zalo làm song song.
ALTER TABLE sync_records DROP CONSTRAINT sync_records_entity_check;
ALTER TABLE sync_records ADD CONSTRAINT sync_records_entity_check CHECK (entity IN
  ('categories', 'products', 'product_serials', 'product_batches', 'stock_movements', 'staff',
   'customers', 'dining_tables', 'orders', 'order_items', 'payments', 'order_returns', 'order_return_items', 'cash_entries'));
