-- 029: Bảo lưu dữ liệu cloud 12 tháng kể từ ngày hết hạn gói (thay cho 24 tháng kể từ lúc nén),
-- báo trước 30 và 7 ngày bằng tin 'data_purge'. Hạn xoá do backend tính khi nén (billing/archive.ts).

ALTER TABLE notifications DROP CONSTRAINT notifications_template_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_template_check
  CHECK (template IN ('renewal_reminder', 'payment_thanks', 'overdue', 'data_purge'));

ALTER TABLE tenant_archives ALTER COLUMN expires_at DROP DEFAULT;

-- Bản lưu đang có: tính lại theo ngày hết hạn gói, nhưng chừa ít nhất 30 ngày để kịp báo shop trước khi xoá.
UPDATE tenant_archives a
SET expires_at = GREATEST(s.current_period_end + interval '365 days', now() + interval '30 days')
FROM subscriptions s
WHERE s.tenant_id = a.tenant_id AND s.status <> 'cancelled' AND a.restored_at IS NULL;
