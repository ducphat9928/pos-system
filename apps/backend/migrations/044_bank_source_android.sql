-- 044: Nguồn nhận tiền vào của shop — SePay (webhook, key riêng) hoặc máy Android của shop đọc thông báo app ngân hàng MB
-- (NotificationListenerService trong APK → POST /pos/bank-notify bằng license máy, bank/notify-parse.ts tách số tiền + nội dung).
-- Nguồn Android không có API key → key_hash / key_hint để trống.
ALTER TABLE tenant_bank_webhooks DROP CONSTRAINT tenant_bank_webhooks_provider_check;
ALTER TABLE tenant_bank_webhooks
  ADD CONSTRAINT tenant_bank_webhooks_provider_check CHECK (provider IN ('sepay', 'android_notify')),
  ALTER COLUMN key_hash DROP NOT NULL,
  ALTER COLUMN key_hint DROP NOT NULL,
  ADD CONSTRAINT tenant_bank_webhooks_key_check CHECK (provider <> 'sepay' OR key_hash IS NOT NULL);
