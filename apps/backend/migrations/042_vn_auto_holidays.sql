-- 042: Lễ Việt Nam tự sinh mỗi năm (billing/vn-holidays.ts). auto_key = 'vn:<năm>:<lễ>' để không thêm trùng;
-- admin không xoá được lễ tự động mà chỉ tắt (disabled) — xoá thì lần đồng bộ sau sẽ thêm lại.
ALTER TABLE holiday_windows
  ADD COLUMN auto_key TEXT UNIQUE,
  ADD COLUMN disabled BOOLEAN NOT NULL DEFAULT false;

GRANT UPDATE ON holiday_windows TO :app_user;
