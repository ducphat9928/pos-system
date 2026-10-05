-- 032: Tính tiền theo giờ (karaoke, bida, phòng game, spa) — cờ gói timeBilling bật cho 2 gói F&B / Spa,
-- và loại hình cửa hàng mới "karaoke" (Karaoke / bida / game, mở app vào sơ đồ Phòng).
UPDATE plans SET features = features || '{"timeBilling": true}'::jsonb WHERE code IN ('fnb_basic', 'fnb_pro');

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_shop_type_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_shop_type_check
  CHECK (shop_type IN ('cafe', 'restaurant', 'beauty', 'karaoke', 'phone', 'petshop', 'grocery', 'fashion', 'other'));
