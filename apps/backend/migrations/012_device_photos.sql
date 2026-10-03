-- Ảnh lắp đặt / bảo hành thiết bị (bước G+): file lưu trên ổ đĩa máy chủ (UPLOADS_DIR/devices/<device_id>/),
-- device_events.photos giữ tên file. Mỗi lần chụp = một sự kiện 'photo' (kèm chú thích trong note).
ALTER TABLE device_events ADD COLUMN photos TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE device_events DROP CONSTRAINT device_events_type_check;
ALTER TABLE device_events ADD CONSTRAINT device_events_type_check CHECK (type IN
  ('stocked', 'sold', 'warranty_in', 'warranty_out', 'loaned', 'loan_returned', 'returned', 'retired', 'note', 'photo'));
