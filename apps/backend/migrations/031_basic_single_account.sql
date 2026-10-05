-- 031: Gói thấp nhất (Bán lẻ Bình dân) chỉ có 1 tài khoản — chủ shop, không tạo được tài khoản thu ngân.
-- limits.maxStaff = số tài khoản thu ngân / nhân viên ngoài chủ shop (0 = chỉ chủ shop).
UPDATE plans SET limits = jsonb_set(limits, '{maxStaff}', '0') WHERE code = 'retail_basic';
